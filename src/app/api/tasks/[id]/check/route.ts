import { z } from "zod";
import { route } from "@/lib/errors";
import { checkAnswer } from "@/lib/tutor";

export const maxDuration = 300;
const body = z.object({ question: z.number().int().min(0).max(2), answer: z.string().max(20_000) });
/** Feedback on the answer to one question. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { question, answer } = body.parse(await request.json());
  await checkAnswer((await params).id, question, answer);
});
