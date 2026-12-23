import webpush from "web-push";
import { decrypt, encrypt } from "./crypto";
import { runAs } from "./context";
import { getActivePlans, getSettings, getTasks } from "./data";
import { query, system } from "./db";
import { describe, UserError } from "./errors";
import { clock, formatMinutes, today } from "./schedule";
import { prepareDay } from "./tutor";

type Vapid = { publicKey: string; privateKey: string };

/** One pair of keys identifies this app to all browsers. */
async function vapid(): Promise<Vapid> {
  const read = async () => (await system.query<{ value: Vapid }>(`select value from app_state where key = 'vapid'`))[0]?.value;
  const saved = await read();
  if (saved) return saved;
  const keys = webpush.generateVAPIDKeys();
  await system.query(`insert into app_state (key, value) values ('vapid', $1::jsonb) on conflict do nothing`, [JSON.stringify({ publicKey: keys.publicKey, privateKey: encrypt(keys.privateKey) })]);
  return (await read())!;
}
export const publicKey = async () => (await vapid()).publicKey;

export async function notify(title: string, body: string) {
  const devices = await query<{ endpoint: string; data: webpush.PushSubscription }>(`select * from push_subscriptions`);
  if (!devices.length) throw new UserError("Turn on notifications on at least one device first.");
  const keys = await vapid();
  webpush.setVapidDetails("https://github.com", keys.publicKey, decrypt(keys.privateKey));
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

/** Prepares today's list and announces it. Runs at most once per day for each person. */
export async function morning(ignoreClock = false) {
  const settings = await getSettings();
  const date = today(settings.timezone);
  if (!settings.reminder_on || settings.last_reminder === date) return "nothing to do";
  if (!ignoreClock && clock(settings.timezone) < settings.reminder_time) return "too early";
  const [claimed] = await query(`update settings set last_reminder = $1 where last_reminder <> $1 returning user_id`, [date]);
  if (!claimed) return "already sent";

  const due = (await getActivePlans()).filter((a) => a.current);
  if (!due.length) return "no study today";
  await Promise.all(due.map((a) => prepareDay(a.current!.id).catch((error) => console.warn("[morning] tasks aren't ready:", describe(error).message))));
  const lists = await Promise.all(due.map(async (a) => ({ ...a, tasks: (await getTasks(a.current!.id)).filter((t) => !t.done_at) })));
  const minutes = lists.reduce((sum, l) => sum + (l.tasks.length ? l.tasks.reduce((n, t) => n + t.minutes, 0) : l.plan.minutes_per_day), 0);
  const body = lists.map((l) => `${lists.length > 1 ? `${l.plan.title}: ` : ""}${l.tasks.length ? l.tasks.map((t) => t.title).join(", ") : l.current!.title}`).join("\n");
  return `sent to ${await notify(`Today: about ${formatMinutes(minutes)}`, body)}`;
}

/** Checks everyone who asked for a reminder, a few at a time. */
export async function remindAll(ignoreClock = false) {
  const people = (await system.query<{ user_id: string }>(`select user_id from settings where reminder_on`)).map((r) => r.user_id);
  const results: string[] = [];
  const work = async () => {
    for (let id = people.shift(); id; id = people.shift()) results.push(await runAs(id, () => morning(ignoreClock)).catch((error) => `failed: ${describe(error).message}`));
  };
  await Promise.all([work(), work(), work(), work()]);
  return results;
}
