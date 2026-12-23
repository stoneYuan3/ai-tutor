import { connection } from "next/server";
import { Nav } from "@/components/nav";
import { recentChats } from "@/lib/chat";
import { currentUser } from "@/lib/context";
import { getProfile, recentQuestions } from "@/lib/data";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await currentUser(); // sends signed-out visitors to the sign-in page
  await connection(); // everything here is personal and live, so nothing is prerendered
  const { name, email, canSignOut } = await getProfile();
  return <div className="shell"><Nav chats={await recentChats()} questions={await recentQuestions()} profile={{ name, email, canSignOut }} /><main>{children}</main></div>;
}
