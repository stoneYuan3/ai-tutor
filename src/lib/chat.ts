import { randomUUID } from "node:crypto";
import { streamReply, type Message } from "./ai";
import { FOCUS, getActivePlans, getPlans, getSettings, getTasks, isId, type Day } from "./data";
import { query, tx } from "./db";
import { readContext } from "./documents";
import { UserError } from "./errors";
import { dayNames, describeDays, parseReply } from "./proposal";
import { formatDate, today } from "./schedule";
import { loadSkills } from "./skills";
import { changePlan, learner, savePlan, startedDays } from "./tutor";

export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; attachments: { id: string; name: string }[]; result: { kind: "plan" | "change"; title: string; plan: string } | null };

export const recentChats = () => query<{ id: string; title: string }>(`select id, title from chats order by updated_at desc limit 12`);
export async function getChat(id: string) {
  if (!isId(id)) return;
  const [chat] = await query<{ id: string; title: string }>(`select id, title from chats where id = $1`, [id]);
  if (!chat) return;
  return { ...chat, messages: await query<ChatMessage>(`select id::text, role, content, attachments, result from chat_messages where chat_id = $1 order by chat_messages.id`, [id]) };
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
${tasks.length ? `Tasks today: ${tasks.map((t) => `${t.title} (${t.minutes} minutes${t.done_at ? ", done" : ""})`).join("; ")}` : ""}`;
  }));
  return `Today is ${formatDate(active[0]?.now ?? today((await getSettings()).timezone), "long")}.\n\n${parts.join("\n\n")}`;
}

async function instructions(chat: string, extra: string[]) {
  const settings = await getSettings();
  return `You are a capable, friendly assistant in a personal chat app. Help with whatever they bring: questions, code, writing, ideas or conversation. Answer the way a knowledgeable person would in a normal chat. Match the length to the question, lead with the answer, and use Markdown when it helps. Say so when you're unsure. Don't steer unrelated conversations towards learning or plans.
${settings.language && settings.language !== "English" ? `Reply in ${settings.language} unless they write in another language.` : "Reply in the language they write in."}
${settings.instructions ? `\nTHEIR INSTRUCTIONS FOR EVERY CHAT\n${settings.instructions}\n` : ""}
You have skills. Follow one only when it fits what they're asking; otherwise ignore it.

${await loadSkills({ minutes: String(settings.minutes_per_day), days: dayNames(settings.weekdays).join(", ") })}

Background you may draw on when it's relevant. Don't recite it.

${await learner()}

${await describePlans()}

${await readContext({ chat, extra })}`;
}

/**
 * Answers a message, starting a new chat when there is no id. The exchange is saved once the reply ends or is stopped.
 * With `replace`, it takes the place of the last exchange: that's how trying again and editing work.
 */
export async function reply(chatId: string | undefined, message: string, replace: boolean, documents: string[], disconnected: AbortSignal) {
  const chat = chatId ? await getChat(chatId) : undefined;
  if (chatId && !chat) throw new UserError("That chat no longer exists.", 404);
  const id = chat?.id ?? randomUUID();
  const replaced = replace ? (chat?.messages.slice(-2) ?? []) : [];
  if (replaced.some((m) => m.result)) throw new UserError("That message already led to a plan, so it can't be replaced. Send a new one instead.");
  const added = documents.length ? await query<{ id: string; name: string }>(`select id, name from documents where id::text in (select jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(documents)]) : [];
  const attachments = [...(replaced[0]?.attachments ?? []), ...added];
  const withNames = (text: string, files: { name: string }[]) => (files.length ? `[Attached: ${files.map((f) => f.name).join(", ")}]\n${text}` : text);
  const history: Message[] = (chat?.messages ?? []).slice(0, replaced.length ? -replaced.length : undefined).slice(-30).map((m) => ({
    role: m.role, content: m.result ? `${m.content}\n\n(They approved this. ${m.result.kind === "plan" ? "Plan saved, switched off until they turn it on" : "Plan changed"}: ${m.result.title})` : withNames(m.content, m.attachments),
  }));
  while (history[0]?.role === "assistant") history.shift();
  const response = await streamReply(await instructions(id, added.map((d) => d.id)), [...history, { role: "user", content: withNames(message, attachments) }], (text) => tx(async (q) => {
    const title = message.replace(/\s+/g, " ").slice(0, 80);
    await q(`insert into chats (id, title) values ($1, $2) on conflict (id) do update set updated_at = now()`, [id, title]);
    for (const old of replaced) await q(`delete from chat_messages where id = $1::bigint`, [old.id]);
    await q(`insert into chat_messages (chat_id, role, content, attachments) values ($1, 'user', $2, $3::jsonb)`, [id, message, JSON.stringify(attachments)]);
    for (const d of added) await q(`update documents set chat_id = $2 where id = $1`, [d.id, id]);
    await q(`insert into chat_messages (chat_id, role, content) values ($1, 'assistant', $2)`, [id, text]);
  }), disconnected);
  response.headers.set("X-Chat-Id", id);
  return response;
}

/** Saves what the latest message in a chat proposed, exactly as it was shown. */
export async function approve(chatId: string) {
  const message = (await getChat(chatId))?.messages.at(-1);
  const proposal = message?.role === "assistant" ? parseReply(message.content).proposal : undefined;
  if (!message || !proposal || proposal.kind === "unreadable" || message.result) throw new UserError("That overview is out of date. Ask for a new one.");
  // Claimed first, so a double click can't save it twice.
  const [claimed] = await query(`update chat_messages set started_at = now() where id = $1::bigint and result is null and (started_at is null or started_at < now() - interval '1 minute') returning id`, [message.id]);
  if (!claimed) throw new UserError("This is already being saved.", 409);
  try {
    let id: string;
    if (proposal.kind === "plan") {
      id = await savePlan(proposal, chatId);
      await query(`update settings set minutes_per_day = $1, weekdays = $2::jsonb`, [proposal.minutes, JSON.stringify(proposal.weekdays)]);
      const { about } = await getSettings();
      if (proposal.learned && !about.includes(proposal.learned)) await query(`update settings set about = $1`, [`${about}\n${proposal.learned}`.trim().slice(0, 6000)]);
    } else {
      const matches = (await getPlans()).filter((p) => p.id.startsWith(proposal.plan.toLowerCase()));
      if (matches.length !== 1) throw new UserError("I couldn't tell which plan this changes. Ask for the change again and name the plan.");
      id = matches[0].id;
      await changePlan(id, proposal, chatId);
    }
    const [plan] = await query<{ title: string }>(`select title from plans where id = $1`, [id]);
    await query(`update chat_messages set result = $2::jsonb where id = $1::bigint`, [message.id, JSON.stringify({ kind: proposal.kind, title: plan.title, plan: id })]);
  } catch (error) {
    await query(`update chat_messages set started_at = null where id = $1::bigint`, [message.id]).catch(() => {});
    throw error;
  }
}
