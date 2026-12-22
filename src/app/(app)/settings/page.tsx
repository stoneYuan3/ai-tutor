import type { Metadata } from "next";
import { ModelSettings, ProfileSettings, ReminderSettings, type SavedConnection } from "@/components/settings";
import { getSettings } from "@/lib/data";
import { query } from "@/lib/db";
export const metadata: Metadata = { title: "Settings" };
export default async function Settings() {
  const s = await getSettings();
  const saved = await query<SavedConnection>(`select provider, base_url, model, api_key is not null as has_key from connections order by provider`);
  const [{ plans }] = await query<{ plans: number }>(`select count(*)::int as plans from plans`);
  return <div className="page stack" style={{ gap: "4rem" }}><h1>Settings</h1>
    <ModelSettings saved={saved} active={s.active_provider} hasPlan={plans > 0} />
    <ReminderSettings on={s.reminder_on} time={s.reminder_time} hosted={!!process.env.VERCEL} />
    <ProfileSettings about={s.about} language={s.language} hasToken={!!s.github_token} /></div>;
}
