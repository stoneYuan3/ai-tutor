import { z } from "zod";
import { query } from "@/lib/db";
import { route } from "@/lib/errors";
import { adjustPlan } from "@/lib/tutor";

export const maxDuration = 300;
export const PATCH = route(async (request) => {
  const { note } = z.object({ note: z.string().trim().min(1).max(2000) }).parse(await request.json());
  await adjustPlan(note);
});
export const DELETE = route(async () => { await query(`update plans set status = 'ended' where status = 'active'`); });
