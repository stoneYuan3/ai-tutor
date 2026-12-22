import webpush from "web-push";
import { decrypt, encrypt } from "./crypto";
import { getActivePlan, getSettings, getTasks } from "./data";
import { query } from "./db";
import { describe, UserError } from "./errors";
import { clock, today } from "./schedule";
import { prepareDay } from "./tutor";

export async function publicKey() {
  const { vapid } = await getSettings();
  if (vapid) return vapid.publicKey;
  const keys = webpush.generateVAPIDKeys();
  const [row] = await query(`update settings set vapid = coalesce(vapid, $1::jsonb) returning vapid`, [JSON.stringify({ publicKey: keys.publicKey, privateKey: encrypt(keys.privateKey) })]);
  return row.vapid.publicKey as string;
}

export async function notify(title: string, body: string) {
  const { vapid } = await getSettings();
  const devices = await query<{ endpoint: string; data: webpush.PushSubscription }>(`select * from push_subscriptions`);
  if (!vapid || !devices.length) throw new UserError("Turn on notifications on at least one device first.");
  webpush.setVapidDetails("https://github.com", vapid.publicKey, decrypt(vapid.privateKey));
  let sent = 0;
  await Promise.all(devices.map(async (d) => {
    try {
      await webpush.sendNotification(d.data, JSON.stringify({ title, body, url: "/today" }), { TTL: 6 * 3600, timeout: 15_000 });
      sent++;
    } catch (error: any) {
      if (error.statusCode === 404 || error.statusCode === 410) await query(`delete from push_subscriptions where endpoint = $1`, [d.endpoint]);
      else console.warn("[push] not delivered:", error.statusCode ?? error.message);
    }
  }));
  return sent;
}

/** After a change to the reminder, wait for the next time it is due instead of firing straight away. */
export async function rearm() {
  const { timezone, reminder_time } = await getSettings();
  await query(`update settings set last_reminder = $1`, [clock(timezone) >= reminder_time ? today(timezone) : ""]);
}

/** Prepares today's list and announces it. Runs at most once per day. */
export async function morning(ignoreClock = false) {
  const settings = await getSettings();
  const date = today(settings.timezone);
  if (!settings.reminder_on || settings.last_reminder === date) return "nothing to do";
  if (!ignoreClock && clock(settings.timezone) < settings.reminder_time) return "too early";
  const [claimed] = await query(`update settings set last_reminder = $1 where last_reminder <> $1 returning id`, [date]);
  if (!claimed) return "already sent";

  const active = await getActivePlan();
  if (!active?.current) return "no study today";
  try {
    await prepareDay(active.current.id);
  } catch (error) {
    console.warn("[morning] today's tasks aren't ready:", describe(error).message);
  }
  const tasks = (await getTasks(active.current.id)).filter((t) => !t.done_at);
  const minutes = tasks.reduce((sum, t) => sum + t.minutes, 0);
  const sent = await notify(active.current.title, tasks.length ? `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}, about ${minutes} minutes:\n${tasks.map((t) => t.title).join("\n")}` : active.current.objective);
  return `sent to ${sent}`;
}
