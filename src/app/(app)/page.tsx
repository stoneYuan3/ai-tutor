import { ChatPage } from "@/components/chat-page";
import { isId } from "@/lib/data";

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const text = (name: string) => (typeof params[name] === "string" ? params[name].slice(0, 300) : undefined);
  const id = text("document");
  return <ChatPage draft={text("draft")} document={id && isId(id) ? { id, name: text("name") || "Plan" } : undefined} />;
}
