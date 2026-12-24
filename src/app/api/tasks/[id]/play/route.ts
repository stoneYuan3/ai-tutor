import { z } from "zod";
import { route } from "@/lib/errors";
import { play } from "@/lib/puzzles";

export const maxDuration = 300;
const body = z.object({ question: z.number().int().min(0).max(2), order: z.array(z.string().max(80)).max(20), appeal: z.boolean().default(false) });
/** Marks one attempt at a puzzle. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { question, order, appeal } = body.parse(await request.json());
  return play((await params).id, question, order, appeal);
});
