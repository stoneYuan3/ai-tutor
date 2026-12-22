import { z } from "zod";
import { isId } from "@/lib/data";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";
import { completeTask } from "@/lib/tutor";

const body = z.object({
  done: z.boolean().optional(), scroll: z.number().min(0).max(1).optional(),
  draft: z.object({ answers: z.array(z.string().max(20_000)).max(3).optional(), work: z.string().max(200_000).optional(), link: z.string().max(500).optional() }).optional(),
});
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  if (!isId(id)) throw new UserError("That task no longer exists.", 404);
  const { done, scroll, draft } = body.parse(await request.json());
  if (scroll !== undefined) await query(`update tasks set scroll = $2 where id = $1`, [id, scroll]);
  if (draft) await query(`update tasks set draft = $2::jsonb where id = $1`, [id, JSON.stringify(draft)]);
  if (done !== undefined) await completeTask(id, done);
});
