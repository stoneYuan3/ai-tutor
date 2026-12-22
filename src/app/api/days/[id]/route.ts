import { z } from "zod";
import { isId } from "@/lib/data";
import { route, UserError } from "@/lib/errors";
import { prepareDay, startDay } from "@/lib/tutor";

export const maxDuration = 300;
export const POST = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  if (!isId(id)) throw new UserError("That day no longer exists.", 404);
  const { action } = z.object({ action: z.enum(["prepare", "phone", "start"]) }).parse(await request.json());
  if (action === "start") return void (await startDay(id));
  await prepareDay(id, action === "phone");
});
