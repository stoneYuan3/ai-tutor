import { z } from "zod";
import { signOut, startSignIn } from "@/lib/chatgpt";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";
import { isLocalHost } from "@/lib/local";

export const POST = route(async (request) => {
  const host = request.headers.get("host") ?? "";
  if (!isLocalHost(host)) throw new UserError("Sign in from the laptop that runs the app, at http://localhost:3000.");
  const { differentAccount } = z.object({ differentAccount: z.boolean().default(false) }).parse(await request.json());
  return { url: await startSignIn(`http://${host}`, differentAccount) };
});

export const DELETE = route(async () => {
  const confirmed = await signOut();
  await query(`delete from connections where provider = 'chatgpt'`);
  await query(`update settings set active_provider = (select provider from connections order by updated_at desc limit 1) where active_provider = 'chatgpt'`);
  return { confirmed };
});
