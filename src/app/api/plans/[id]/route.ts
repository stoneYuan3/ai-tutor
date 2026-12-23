import { z } from "zod";
import { getPlan, setActive } from "@/lib/data";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";

type Context = { params: Promise<{ id: string }> };
const timezone = z.string().refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } });
async function find({ params }: Context) {
  const plan = await getPlan((await params).id);
  if (!plan) throw new UserError("That plan no longer exists.", 404);
  return plan;
}

/** Switches a plan on or off. */
export const PATCH = route<Context>(async (request, context) => {
  const plan = await find(context);
  const body = z.object({ active: z.boolean(), timezone }).parse(await request.json());
  if (body.active && plan.status === "completed") throw new UserError("This plan is finished. Ask for more days in chat to continue it.");
  await setActive(plan.id, body.active, body.timezone);
});
export const DELETE = route<Context>(async (_, context) => { await query(`delete from plans where id = $1`, [(await find(context)).id]); });
