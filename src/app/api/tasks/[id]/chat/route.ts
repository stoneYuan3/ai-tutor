import { z } from "zod";
import { route } from "@/lib/errors";
import { chat } from "@/lib/tutor";

export const maxDuration = 300;
export const POST = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { message } = z.object({ message: z.string().trim().min(1).max(20_000) }).parse(await request.json());
  return chat((await params).id, message);
});
