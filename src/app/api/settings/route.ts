import { z } from "zod";
import { encrypt } from "@/lib/crypto";
import { query } from "@/lib/db";
import { route } from "@/lib/errors";
import { checkToken } from "@/lib/github";
import { rearm } from "@/lib/reminders";

const body = z.object({
  name: z.string().trim().max(80), instructions: z.string().trim().max(6000), language: z.string().trim().max(60), timezone: z.string().max(80),
  reminder_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), reminder_on: z.boolean(), active_provider: z.string(), github_token: z.string().trim().max(400),
  web_search: z.boolean(), search_backup: z.enum(["off", "deepseek", "tavily"]), search_key: z.string().trim().max(400),
}).partial();

export const PATCH = route(async (request) => {
  const values = body.parse(await request.json());
  if (values.timezone) new Intl.DateTimeFormat("en", { timeZone: values.timezone });
  if (values.github_token) await checkToken(values.github_token);
  if (values.github_token) values.github_token = encrypt(values.github_token);
  if (values.search_key) values.search_key = encrypt(values.search_key);
  // Column names come from the schema above, never from the request.
  for (const name of Object.keys(body.shape) as (keyof typeof values)[]) {
    if (values[name] === undefined) continue;
    await query(`update settings set ${name} = $1`, [name === "github_token" || name === "search_key" ? values[name] || null : values[name]]);
  }
  if (values.reminder_time || values.reminder_on) await rearm();
});
