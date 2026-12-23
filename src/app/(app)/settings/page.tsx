import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Avatar } from "@/components/bits";
import { ModelSettings, ProfileSettings, ReminderSettings, type SavedConnection } from "@/components/settings";
import { chatgptStatus } from "@/lib/chatgpt";
import { getProfile, getSettings } from "@/lib/data";
import { query } from "@/lib/db";
import { isLocalHost } from "@/lib/local";
export const metadata: Metadata = { title: "Settings" };
export default async function Settings({ searchParams }: { searchParams: Promise<{ chatgpt?: string }> }) {
  const { chatgpt: result } = await searchParams;
  const chatgpt = { ...(await chatgptStatus()), local: isLocalHost((await headers()).get("host") ?? ""), result };
  const s = await getSettings();
  const profile = await getProfile();
  const saved = await query<SavedConnection>(`select provider, base_url, model, api_key is not null as has_key from connections order by provider`);
  const [{ plans }] = await query<{ plans: number }>(`select count(*)::int as plans from plans`);
  return <div className="page stack" style={{ gap: "4rem" }}><h1>Settings</h1>
    <Link className="profile-row phone-only" href="/profile"><Avatar label={profile.name || profile.email || "You"} /><span><span className="task-title">{profile.name || profile.email || "Your profile"}</span><br /><span className="soft small">Profile, what your tutor knows about you, and signing out</span></span></Link>
    <ModelSettings saved={saved} active={s.active_provider} hasPlan={plans > 0} chatgpt={chatgpt} />
    <ReminderSettings on={s.reminder_on} time={s.reminder_time} hosted={!!process.env.VERCEL} />
    <ProfileSettings instructions={s.instructions} language={s.language} hasToken={!!s.github_token} /></div>;
}
