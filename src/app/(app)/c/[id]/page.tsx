import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChatPage } from "@/components/chat-page";
import { getChat } from "@/lib/chat";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await getChat((await params).id))?.title }; }
export default async function SavedChat({ params }: Props) {
  const chat = await getChat((await params).id);
  if (!chat) notFound();
  return <ChatPage chat={chat} />;
}
