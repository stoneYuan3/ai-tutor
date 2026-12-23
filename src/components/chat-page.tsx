import { recentChats, type ChatMessage } from "@/lib/chat";
import { getChanges, getPlans, getToday, recentQuestions } from "@/lib/data";
import { query } from "@/lib/db";
import { Chat } from "./chat";
import { TodayStrip } from "./task-list";

export async function ChatPage({ chat, draft, document }: { chat?: { id: string; messages: ChatMessage[] }; draft?: string; document?: { id: string; name: string } }) {
  const [model] = await query<{ provider: string; model: string }>(`select c.provider, c.model from settings s join connections c on c.provider = s.active_provider`);
  const plans = await getPlans();
  const changes = await getChanges();
  const today = chat ? undefined : await getToday();
  return <Chat key={chat?.id ?? `new ${draft ?? ""}${document?.id ?? ""}`} id={chat?.id} messages={chat?.messages ?? []} model={model} plans={plans.map((p) => ({ id: p.id, title: p.title, active: p.active, ...changes.get(p.id) }))}
    recent={chat ? [] : (await recentChats()).slice(0, 5)} questions={chat ? [] : (await recentQuestions()).slice(0, 3)} draft={draft} document={document}>
    {today && today.items.length > 0 && !draft && !document && <TodayStrip items={today.items} />}
  </Chat>;
}
