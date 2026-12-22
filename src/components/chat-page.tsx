import { recentChats, type ChatMessage } from "@/lib/chat";
import { getActivePlan, getTasks } from "@/lib/data";
import { query } from "@/lib/db";
import { Chat } from "./chat";

export async function ChatPage({ chat }: { chat?: { id: string; messages: ChatMessage[] } }) {
  const [model] = await query<{ provider: string; model: string }>(`select c.provider, c.model from settings s join connections c on c.provider = s.active_provider`);
  const active = await getActivePlan();
  const day = active?.current;
  const tasks = !chat && day ? await getTasks(day.id) : [];
  return <Chat key={chat?.id ?? "new"} id={chat?.id} messages={chat?.messages ?? []} model={model} plan={active?.plan.title}
    today={!chat && day ? { title: day.title, tasks: tasks.map((t) => ({ minutes: t.minutes, done: !!t.done_at })) } : undefined}
    recent={chat ? [] : (await recentChats()).slice(0, 5)} />;
}
