import type { Metadata } from "next";
import { headers } from "next/headers";
import { ModelSettings, ProfileSettings, ReminderSettings, type SavedConnection } from "@/components/settings";
import { ContextBox } from "@/components/context";
import { listDocuments, TOTAL_LIMIT } from "@/lib/documents";
import { AccountSettings } from "@/components/account";
import { accountsOn, currentUser } from "@/lib/context";
import { chatgptStatus } from "@/lib/chatgpt";
import { getSettings } from "@/lib/data";
import { query, system } from "@/lib/db";
import { isLocalHost } from "@/lib/local";
export const metadata: Metadata = { title: "Settings" };
export default async function Settings({ searchParams }: { searchParams: Promise<{ chatgpt?: string }> }) {
  const { chatgpt: result } = await searchParams;
  const chatgpt = { ...(await chatgptStatus()), local: isLocalHost((await headers()).get("host") ?? ""), result };
  const s = await getSettings();
  const saved = await query<SavedConnection>(`select provider, base_url, model, api_key is not null as has_key from connections order by provider`);
  const [{ plans }] = await query<{ plans: number }>(`select count(*)::int as plans from plans`);
  const [account] = accountsOn() ? await system.query<{ email: string }>(`select email from accounts where id = $1`, [await currentUser()]) : [];
  return <div className="page stack" style={{ gap: "4rem" }}><h1>Settings</h1>
    <ModelSettings saved={saved} active={s.active_provider} hasPlan={plans > 0} chatgpt={chatgpt} />
    <ReminderSettings on={s.reminder_on} time={s.reminder_time} hosted={!!process.env.VERCEL} />
    <ContextBox items={(await listDocuments()).filter((d) => d.everywhere)} limit={TOTAL_LIMIT} title="About you" />
    <ProfileSettings instructions={s.instructions} language={s.language} hasToken={!!s.github_token} />
    {account && <AccountSettings email={account.email} />}</div>;
}
