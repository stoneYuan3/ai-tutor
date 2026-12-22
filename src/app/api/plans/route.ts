import { z } from "zod";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";
import { createPlan } from "@/lib/tutor";

export const maxDuration = 300;
const timezone = z.string().refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } });
const body = z.object({
  interest: z.string().trim().max(2000), about: z.string().trim().max(6000), periodDays: z.number().int().min(1).max(56),
  minutes: z.number().int().min(10).max(480), weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7), timezone,
});

export const POST = route(async (request) => {
  const parsed = body.safeParse(await request.json());
  if (!parsed.success) throw new UserError("Check the form: pick at least one day, and between 10 and 480 minutes.");
  const input = parsed.data;
  await query(`update settings set about = $1, timezone = $2, minutes_per_day = $3, weekdays = $4::jsonb`, [input.about, input.timezone, input.minutes, JSON.stringify(input.weekdays)]);
  return { id: await createPlan(input) };
});
