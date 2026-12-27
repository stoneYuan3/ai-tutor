import { randomUUID } from "node:crypto";
import { streamReply, type Message } from "./ai";
import { FOCUS, getActivePlans, getChanges, getPlans, getSettings, getTasks, isId, setActive, startedDays, type Day } from "./data";
import { query, tx } from "./db";
import { addNote, readContext } from "./documents";
import { UserError } from "./errors";
import { partLabel } from "./progress";
import { githubAccess, lookUp } from "./github";
import { dayNames, describeDays, parseReply, type Action } from "./proposal";
import { formatDate, today } from "./schedule";
import { loadSkills } from "./skills";
import { changePlan, editPlan, learner, savePlan, undoChange } from "./tutor";

export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; attachments: { id: string; name: string }[]; result: { kind: "plan" | "change"; title: string; plan: string; version?: string } | null; outcomes: Outcome[] };
/** What came of an action. `version` is what undoes it. A delete has only been asked for: the plan goes once they press the button. */
export type Outcome = { do: Action["do"]; plan?: string; title?: string; on?: boolean; changed?: boolean; version?: string; error?: string };

export type Recent = { id: string; title: string; task: boolean };
/** Chats, and tasks they asked the tutor about, by the latest message. */
export const recentChats = () => query<Recent>(`select id, title, task from (
  select id, title, false as task, updated_at as last from chats
  union all select t.id, t.title, true, max(m.created_at) from tasks t join messages m on m.task_id = t.id group by t.id, t.title
) recent order by last desc limit 14`);
export async function getChat(id: string) {
  if (!isId(id)) return;
  const [chat] = await query<{ id: string; title: string }>(`select id, title from chats where id = $1`, [id]);
  if (!chat) return;
  return { ...chat, messages: await query<ChatMessage>(`select id::text, role, content, attachments, result, outcomes from chat_messages where chat_id = $1 order by chat_messages.id`, [id]) };
}

/** Every plan with its days, so the tutor can talk about them and propose changes. */
async function describePlans() {
  const plans = (await getPlans()).slice(0, 12);
  if (!plans.length) return "They have no plans yet.";
  const active = await getActivePlans(); // also moves missed days forward
  const days = await query<Day>(`select * from days order by position`);
  const started = await startedDays();
  const parts = await Promise.all(plans.map(async (p) => {
    const state = active.find((a) => a.plan.id === p.id);
    const day = state?.current ?? state?.finishedToday;
    const tasks = day ? await getTasks(day.id) : [];
    return `PLAN id ${p.id.slice(0, 8)}: ${p.title} (${p.active ? "on" : p.status === "completed" ? "finished" : "off"}, ${p.done} of ${p.total} days done)
${p.summary}
${FOCUS[p.focus]}, ${p.minutes_per_day} minutes, ${describeDays(p.weekdays)}
${days.filter((d) => d.plan_id === p.id).map((d) => `Day ${d.position + 1} [${d.completed_on ? "done" : started.has(d.id) ? "started" : "can change"}]${d.date && !d.completed_on ? ` ${formatDate(d.date)}` : ""}: ${d.title}`).join("\n")}
${tasks.length ? `Tasks today: ${tasks.map((t) => `${t.title} (${t.minutes} minutes${t.done_at ? ", done" : partLabel(t) ? `, ${partLabel(t)}` : ""})`).join("; ")}` : ""}`;
  }));
  return `Today is ${formatDate(active[0]?.now ?? today((await getSettings()).timezone), "long")}.\n\n${parts.join("\n\n")}`;
}

async function instructions(chat: string, extra: string[]) {
  const settings = await getSettings();
  return `You are a capable, friendly assistant in a personal chat app. Help with whatever they bring: questions, code, writing, ideas or conversation. Answer the way a knowledgeable person would in a normal chat. Match the length to the question, lead with the answer, and use Markdown when it helps. Say so when you're unsure. Your training knowledge may be out of date, so search online for the newest information when you find it appropriate, as WEB SEARCH below explains. Don't steer unrelated conversations towards learning or plans.
${settings.language && settings.language !== "English" ? `Reply in ${settings.language} unless they write in another language.` : "Reply in the language they write in."}
${settings.instructions ? `\nTHEIR INSTRUCTIONS FOR EVERY CHAT\n${settings.instructions}\n` : ""}
You have skills. Follow one only when it fits what they're asking; otherwise ignore it.

${await loadSkills({ minutes: String(settings.minutes_per_day), days: dayNames(settings.weekdays).join(", "), access: await githubAccess() })}

Background you may draw on when it's relevant. Don't recite it.

${await learner()}

${await describePlans()}

${await readContext({ chat, extra })}`;
}

/**
 * Answers a message, starting a new chat when there is no id. The exchange is saved once the reply ends or is stopped.
 * With `replace`, it takes the place of the last exchange: that's how trying again and editing work.
 */
export async function reply(chatId: string | undefined, message: string, replace: boolean, documents: string[], disconnected: AbortSignal, timezone?: string) {
  const chat = chatId ? await getChat(chatId) : undefined;
  if (chatId && !chat) throw new UserError("That chat no longer exists.", 404);
  const id = chat?.id ?? randomUUID();
  const replaced = replace ? (chat?.messages.slice(-2) ?? []) : [];
  if (replaced.some((m) => m.result || m.outcomes.length)) throw new UserError("That message already changed your plans, so it can't be replaced. Send a new one instead.");
  const added = documents.length ? await query<{ id: string; name: string }>(`select id, name from documents where id::text in (select jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(documents)]) : [];
  const attachments = [...(replaced[0]?.attachments ?? []), ...added];
  const withNames = (text: string, files: { name: string }[]) => (files.length ? `[Attached: ${files.map((f) => f.name).join(", ")}]\n${text}` : text);
  const existing = new Set((await getPlans()).map((p) => p.id));
  const undone = new Set([...(await getChanges()).values()].flatMap((c) => c.undone));
  const history: Message[] = (chat?.messages ?? []).slice(0, replaced.length ? -replaced.length : undefined).slice(-30).map((m) => ({
    role: m.role, content: [withNames(m.content, m.attachments), ...(m.result ? [`(${m.result.kind === "plan" ? "This plan was saved" : "This change was saved"}: ${m.result.title}${undone.has(m.result.version ?? "") ? ". It was undone later" : ""})`] : []), ...m.outcomes.map((o) => describeOutcome(o, existing, undone))].join("\n\n"),
  }));
  while (history[0]?.role === "assistant") history.shift();
  const response = await streamReply(await instructions(id, added.map((d) => d.id)), [...history, { role: "user", content: withNames(message, attachments) }], async (text, complete) => {
    await tx(async (q) => {
    const title = message.replace(/\s+/g, " ").slice(0, 80);
    await q(`insert into chats (id, title) values ($1, $2) on conflict (id) do update set updated_at = now()`, [id, title]);
    for (const old of replaced) await q(`delete from chat_messages where id = $1::bigint`, [old.id]);
    await q(`insert into chat_messages (chat_id, role, content, attachments) values ($1, 'user', $2, $3::jsonb)`, [id, message, JSON.stringify(attachments)]);
    for (const d of added) await q(`update documents set chat_id = $2 where id = $1`, [d.id, id]);
    await q(`insert into chat_messages (chat_id, role, content) values ($1, 'assistant', $2)`, [id, text]);
    });
    // A reply that was cut short does nothing, since they may have stopped it on purpose.
    if (complete) await carryOut(id, timezone).catch((error) => console.error("[chat] actions failed", error));
  }, { disconnected, tools: { github: lookUp }, search: true });
  response.headers.set("X-Chat-Id", id);
  return response;
}

function describeOutcome(o: Outcome, existing: Set<string>, undone: Set<string>) {
  const name = o.title ? `"${o.title}"` : "the plan";
  if (o.error) return `(Not done, ${o.do} ${name}: ${o.error})`;
  if (o.do === "delete") return existing.has(o.plan!) ? `(Waiting for them to press Delete for ${name}. It still exists.)` : `(${name} was deleted.)`;
  return `(Done: ${{ save: `saved ${o.changed ? "the change to " : ""}${name}${o.on ? " and switched it on" : ""}`, on: `switched ${name} on`, off: `switched ${name} off`, edit: `updated ${name}`, undo: `undid the latest change to ${name}` }[o.do]}${undone.has(o.version ?? "") ? ". It was undone later" : ""})`;
}

/** Finds a plan by the start of its id, or by its exact title. */
async function findPlan(name: string) {
  const plans = await getPlans(), wanted = name.toLowerCase();
  const matches = [plans.filter((p) => wanted.length >= 6 && p.id.startsWith(wanted)), plans.filter((p) => p.title.toLowerCase() === wanted)].find((m) => m.length);
  if (matches?.length !== 1) throw new UserError("I couldn't tell which plan this is about. Name the plan and ask again.");
  return matches[0];
}

/** Does what the newest reply says it's doing, one step at a time, and records how each went. */
async function carryOut(chatId: string, timezone?: string) {
  const message = (await getChat(chatId))?.messages.at(-1);
  const { actions } = message?.role === "assistant" ? parseReply(message.content) : {};
  if (!message || !actions || actions === "unreadable") return;
  const zone = timezone ?? (await getSettings()).timezone;
  const outcomes: Outcome[] = [];
  for (const action of actions) {
    const outcome: Outcome = { do: action.do, title: "title" in action ? action.title : undefined };
    outcomes.push(outcome);
    try {
      if (action.do === "save") {
        Object.assign(outcome, await approve(chatId, undefined, action.title));
        if (action.on) { await switchOn(outcome.plan!, zone); outcome.on = true; }
        continue;
      }
      const plan = await findPlan(action.plan);
      Object.assign(outcome, { plan: plan.id, title: plan.title });
      if (action.do === "on") await switchOn(plan.id, zone);
      else if (action.do === "off") await setActive(plan.id, false, zone);
      else if (action.do === "edit") { outcome.version = await editPlan(plan.id, action); outcome.title = action.title ?? plan.title; }
      else if (action.do === "undo") { await undoChange(plan.id); outcome.title = (await getPlans()).find((p) => p.id === plan.id)?.title; }
    } catch (error) {
      if (!(error instanceof UserError)) console.error("[chat] action failed", error);
      outcome.error = error instanceof UserError ? error.message : "Something went wrong. Try again.";
    }
  }
  await query(`update chat_messages set outcomes = $2::jsonb where id = $1::bigint`, [message.id, JSON.stringify(outcomes)]);
}

async function switchOn(id: string, timezone: string) {
  if ((await getPlans()).find((p) => p.id === id)?.status === "completed") throw new UserError("This plan is finished. Ask for more days to continue it.");
  await setActive(id, true, timezone);
}

/**
 * Saves what an overview proposed, exactly as it was shown: the one in `messageId`, or else the one called `title`, or the newest.
 * An earlier version of a plan can still be saved, but only the newest change can, because changes build on the plan as it was.
 */
export async function approve(chatId: string, messageId?: string, title?: string) {
  const overviews = ((await getChat(chatId))?.messages ?? []).flatMap((m) => {
    const proposal = m.role === "assistant" ? parseReply(m.content).proposal : undefined;
    return proposal && proposal.kind !== "unreadable" ? [{ message: m, proposal }] : [];
  });
  const newest = overviews.at(-1);
  const waiting = overviews.filter((o) => !o.message.result);
  const named = title && waiting.findLast((o) => o.proposal.title?.toLowerCase() === title.toLowerCase());
  if (title && !named && waiting.length > 1) throw new UserError("I couldn't tell which overview to save. Say its full name.");
  const { message, proposal } = (messageId ? overviews.find((o) => o.message.id === messageId) : named || newest) ?? {};
  if (!message || !proposal) throw new UserError("There's no overview to save. Ask for one first.");
  if (message.result) throw new UserError(`"${message.result.title}" is already saved.`);
  if (proposal.kind === "change" && message !== newest?.message) throw new UserError("There's a newer version of this change. Use that one, or ask for an update.");
  // Claimed first, so a double click can't save it twice.
  const [claimed] = await query(`update chat_messages set started_at = now() where id = $1::bigint and result is null and (started_at is null or started_at < now() - interval '1 minute') returning id`, [message.id]);
  if (!claimed) throw new UserError("This is already being saved.", 409);
  try {
    let id: string, version: string | undefined;
    if (proposal.kind === "plan") {
      id = await savePlan(proposal, chatId);
      await query(`update settings set minutes_per_day = $1, weekdays = $2::jsonb`, [proposal.minutes, JSON.stringify(proposal.weekdays)]);
      if (proposal.learned) await addNote(proposal.learned);
    } else {
      id = (await findPlan(proposal.plan)).id;
      const [worked] = await query(`select 1 from tasks t join days d on d.id = t.day_id where d.plan_id = $1 and t.done_at > (select created_at from chat_messages where id = $2::bigint) limit 1`, [id, message.id]);
      if (worked) throw new UserError("You've finished work in this plan since this was suggested. Ask for an updated version.");
      version = await changePlan(id, proposal, chatId);
    }
    const [plan] = await query<{ title: string }>(`select title from plans where id = $1`, [id]);
    await query(`update chat_messages set result = $2::jsonb where id = $1::bigint`, [message.id, JSON.stringify({ kind: proposal.kind, title: plan.title, plan: id, version })]);
    return { plan: id, title: plan.title, changed: proposal.kind === "change", version };
  } catch (error) {
    await query(`update chat_messages set started_at = null where id = $1::bigint`, [message.id]).catch(() => {});
    throw error;
  }
}
