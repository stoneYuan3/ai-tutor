import { recentChats, type ChatMessage } from "@/lib/chat";
import { getChanges, getPlans, getToday } from "@/lib/data";
import { query } from "@/lib/db";
import { Chat } from "./chat";
import { Dashboard } from "./dashboard";

export async function ChatPage({ chat, draft, document }: { chat?: { id: string; messages: ChatMessage[] }; draft?: string; document?: { id: string; name: string } }) {
  const [model] = await query<{ provider: string; model: string }>(`select c.provider, c.model from settings s join connections c on c.provider = s.active_provider`);
  const plans = await getPlans();
  const changes = await getChanges();
  const today = chat ? undefined : await getToday();
  const show = today && (today.items.length > 0 || today.later.length > 0 || plans.some((p) => p.status === "open"));
  return <Chat key={chat?.id ?? `new ${draft ?? ""}${document?.id ?? ""}`} id={chat?.id} messages={chat?.messages ?? []} model={model} plans={plans.map((p) => ({ id: p.id, title: p.title, active: p.active, ...changes.get(p.id) }))}
    recent={chat ? [] : (await recentChats()).slice(0, 5)} draft={draft} document={document}>
    {show && !draft && !document && <Dashboard today={today} plans={plans} />}
  </Chat>;
}
