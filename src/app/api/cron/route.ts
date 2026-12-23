import { safeEqual } from "@/lib/crypto";
import { publicRoute, UserError } from "@/lib/errors";
import { remindAll } from "@/lib/reminders";

export const maxDuration = 300;
export const GET = publicRoute(async (request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) throw new UserError("Not allowed.", 401);
  return { checked: (await remindAll(true)).length };
});
