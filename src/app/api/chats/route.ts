import { z } from "zod";
import { reply } from "@/lib/chat";
import { route } from "@/lib/errors";
import { timezone } from "@/lib/timezone";

export const maxDuration = 300;
export const POST = route(async (request) => {
  const { chatId, message, replace, documents, timezone: zone } = z.object({ chatId: z.uuid().optional(), message: z.string().trim().min(1).max(20_000), replace: z.boolean().default(false), documents: z.array(z.uuid()).max(20).default([]), timezone: timezone.optional() }).parse(await request.json());
  return reply(chatId, message, replace, documents, request.signal, zone);
});
