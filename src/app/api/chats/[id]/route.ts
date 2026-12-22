import { z } from "zod";
import { accept, getChat } from "@/lib/chat";
import { isId } from "@/lib/data";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";

export const maxDuration = 300;
type Context = { params: Promise<{ id: string }> };
const timezone = z.string().refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } });

/** The id of the newest message, so the page knows when a stopped reply has been saved. */
export const GET = route<Context>(async (_, { params }) => ({ last: (await getChat((await params).id))?.messages.at(-1)?.id ?? null }));

/** Accepts what the tutor offered in its latest message. */
export const POST = route<Context>(async (request, { params }) => accept((await params).id, z.object({ timezone }).parse(await request.json()).timezone));
export const DELETE = route<Context>(async (_, { params }) => {
  const { id } = await params;
  if (!isId(id)) throw new UserError("That chat no longer exists.", 404);
  await query(`delete from chats where id = $1`, [id]);
});
