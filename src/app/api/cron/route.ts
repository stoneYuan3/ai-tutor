import { safeEqual } from "@/lib/crypto";
import { route, UserError } from "@/lib/errors";
import { morning } from "@/lib/reminders";

export const maxDuration = 300;
export const GET = route(async (request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) throw new UserError("Not allowed.", 401);
  return { result: await morning(true) };
});
