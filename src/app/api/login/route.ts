import { cookies } from "next/headers";
import { z } from "zod";
import { createSession, safeEqual, sessionSeconds } from "@/lib/crypto";
import { LOCAL_USER } from "@/lib/migrations";
import { accountsOn } from "@/lib/context";
import { publicRoute, UserError } from "@/lib/errors";

export const POST = publicRoute(async (request) => {
  const { password } = z.object({ password: z.string().max(500) }).parse(await request.json());
  if (accountsOn() || !process.env.APP_PASSWORD || !safeEqual(password, process.env.APP_PASSWORD)) {
    await new Promise((r) => setTimeout(r, 1000)); // slows down guessing
    throw new UserError("That password isn't right.", 401);
  }
  const secure = (request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol).startsWith("https");
  (await cookies()).set("session", createSession(LOCAL_USER, 1), { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: sessionSeconds });
});
