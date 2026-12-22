import { z } from "zod";
import { query } from "@/lib/db";
import { route } from "@/lib/errors";
import { notify, publicKey, rearm } from "@/lib/reminders";

const subscription = z.object({ endpoint: z.url({ protocol: /^https$/ }).max(2000), keys: z.object({ p256dh: z.string().max(300), auth: z.string().max(300) }) });

export const GET = route(async () => ({ key: await publicKey() }));
export const POST = route(async (request) => {
  const data = subscription.parse(await request.json());
  await query(`insert into push_subscriptions (endpoint, data) values ($1, $2::jsonb) on conflict (endpoint) do update set data = excluded.data`, [data.endpoint, JSON.stringify(data)]);
  await query(`update settings set reminder_on = true`);
  await rearm();
});
export const PUT = route(async () => ({ sent: await notify("Notifications work", "Your daily list will arrive like this.") }));
export const DELETE = route(async (request) => {
  const { endpoint } = z.object({ endpoint: z.string() }).parse(await request.json());
  await query(`delete from push_subscriptions where endpoint = $1`, [endpoint]);
});
