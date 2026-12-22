import { randomUUID } from "node:crypto";
import { streamReply, type Message } from "./ai";
import { getActivePlan, getSettings, getTasks, isId } from "./data";
import { query, tx } from "./db";
import { UserError } from "./errors";
import { dayNames, parseReply } from "./proposal";
import { formatDate } from "./schedule";
import { loadSkills } from "./skills";
import { adjustPlan, createPlan, learner } from "./tutor";

export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; result: { kind: "plan" | "change"; title: string } | null };

export const recentChats = () => query<{ id: string; title: string }>(`select id, title from chats order by updated_at desc limit 12`);
export async function getChat(id: string) {
  if (!isId(id)) return;
  const [chat] = await query<{ id: string; title: string }>(`select id, title from chats where id = $1`, [id]);
  if (!chat) return;
  return { ...chat, messages: await query<ChatMessage>(`select id::text, role, content, result from chat_messages where chat_id = $1 order by chat_messages.id`, [id]) };
}

async function instructions() {
  const settings = await getSettings();
  const active = await getActivePlan();
  const day = active?.current ?? active?.finishedToday;
  const tasks = day ? await getTasks(day.id) : [];
  return `You are a capable, friendly assistant in a personal chat app. Help with whatever they bring: questions, code, writing, ideas or conversation. Answer the way a knowledgeable person would in a normal chat. Match the length to the question, lead with the answer, and use Markdown when it helps. Say so when you're unsure. Don't steer unrelated conversations towards learning or plans.
${settings.language && settings.language !== "English" ? `Reply in ${settings.language} unless they write in another language.` : "Reply in the language they write in."}
${settings.instructions ? `\nTHEIR INSTRUCTIONS FOR EVERY CHAT\n${settings.instructions}\n` : ""}
You have skills. Follow one only when it fits what they're asking; otherwise ignore it.

${await loadSkills({ minutes: String(settings.minutes_per_day), days: dayNames(settings.weekdays).join(", ") })}

Background you may draw on when it's relevant. Don't recite it.

${await learner()}

${active ? `CURRENT PLAN: ${active.plan.title}. ${active.plan.summary}
${active.plan.minutes_per_day} minutes a day on ${dayNames(active.plan.weekdays).join(", ")}. Today is ${formatDate(active.now, "long")}.
${active.days.map((d) => `Day ${d.position + 1}, ${d.completed_on ? "done" : formatDate(d.date)}: ${d.title}`).join("\n")}
${tasks.length ? `TODAY'S TASKS\n${tasks.map((t) => `- ${t.title} (${t.minutes} minutes${t.done_at ? ", done" : ""})`).join("\n")}` : ""}` : "They have no current plan."}`;
}

/**
 * Answers a message, starting a new chat when there is no id. The exchange is saved once the reply ends or is stopped.
 * With `replace`, it takes the place of the last exchange: that's how trying again and editing work.
 */
export async function reply(chatId: string | undefined, message: string, replace: boolean, disconnected: AbortSignal) {
  const chat = chatId ? await getChat(chatId) : undefined;
  if (chatId && !chat) throw new UserError("That chat no longer exists.", 404);
  const id = chat?.id ?? randomUUID();
  const replaced = replace ? (chat?.messages.slice(-2) ?? []) : [];
  if (replaced.some((m) => m.result)) throw new UserError("That message already led to a plan, so it can't be replaced. Send a new one instead.");
  const history: Message[] = (chat?.messages ?? []).slice(0, replaced.length ? -replaced.length : undefined).slice(-30).map((m) => ({
    role: m.role, content: m.result ? `${m.content}\n\n(They pressed the button. ${m.result.kind === "plan" ? "Plan created" : "Plan changed"}: ${m.result.title})` : m.content,
  }));
  while (history[0]?.role === "assistant") history.shift();
  const response = await streamReply(await instructions(), [...history, { role: "user", content: message }], (text) => tx(async (q) => {
    const title = message.replace(/\s+/g, " ").slice(0, 80);
    await q(`insert into chats (id, title) values ($1, $2) on conflict (id) do update set updated_at = now()`, [id, title]);
    for (const old of replaced) await q(`delete from chat_messages where id = $1::bigint`, [old.id]);
    await q(`insert into chat_messages (chat_id, role, content) values ($1, 'user', $2)`, [id, message]);
    await q(`insert into chat_messages (chat_id, role, content) values ($1, 'assistant', $2)`, [id, text]);
  }), disconnected);
  response.headers.set("X-Chat-Id", id);
  return response;
}

/** Does what the latest message in a chat offered. */
export async function accept(chatId: string, timezone: string) {
  const message = (await getChat(chatId))?.messages.at(-1);
  const proposal = message?.role === "assistant" ? parseReply(message.content).proposal : undefined;
  if (!message || !proposal || proposal.kind === "unreadable" || message.result) throw new UserError("That offer is out of date. Ask for a new one.");
  // Claimed first, so a double click can't create two plans.
  const [claimed] = await query(`update chat_messages set started_at = now() where id = $1::bigint and result is null and (started_at is null or started_at < now() - interval '6 minutes') returning id`, [message.id]);
  if (!claimed) throw new UserError("This is already being worked on.", 409);
  try {
    if (proposal.kind === "plan") {
      const { about } = await getSettings();
      await query(`update settings set timezone = $1, minutes_per_day = $2, weekdays = $3::jsonb`, [timezone, proposal.minutes, JSON.stringify(proposal.weekdays)]);
      if (proposal.learned && !about.includes(proposal.learned)) await query(`update settings set about = $1`, [`${about}\n${proposal.learned}`.trim().slice(0, 6000)]);
      await createPlan({ interest: proposal.goal, periodDays: proposal.periodDays, minutes: proposal.minutes, weekdays: proposal.weekdays, timezone });
    } else await adjustPlan(proposal.note);
    const [plan] = await query<{ title: string }>(`select title from plans where status = 'active'`);
    await query(`update chat_messages set result = $2::jsonb where id = $1::bigint`, [message.id, JSON.stringify({ kind: proposal.kind, title: plan.title })]);
  } catch (error) {
    await query(`update chat_messages set started_at = null where id = $1::bigint`, [message.id]).catch(() => {});
    throw error;
  }
}
