import { connection } from "next/server";
import { Nav } from "@/components/nav";
import { recentChats } from "@/lib/chat";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await connection(); // everything here is personal and live, so nothing is prerendered
  return <div className="shell"><Nav chats={await recentChats()} /><main>{children}</main></div>;
}
