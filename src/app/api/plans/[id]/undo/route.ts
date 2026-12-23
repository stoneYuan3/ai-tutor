import { z } from "zod";
import { getPlan } from "@/lib/data";
import { route, UserError } from "@/lib/errors";
import { undoChange } from "@/lib/tutor";

/** Undoes one change to a plan, if nothing newer was built on it. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const plan = await getPlan((await params).id);
  if (!plan) throw new UserError("That plan no longer exists.", 404);
  const { version } = z.object({ version: z.uuid() }).parse(await request.json());
  await undoChange(plan.id, version);
});
