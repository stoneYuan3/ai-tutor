import { z } from "zod";
import { approve, getChat } from "@/lib/chat";
import { isId } from "@/lib/data";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";

export const maxDuration = 300;
type Context = { params: Promise<{ id: string }> };
/** The id of the newest message, so the page knows when a stopped reply has been saved. */
export const GET = route<Context>(async (_, { params }) => ({ last: (await getChat((await params).id))?.messages.at(-1)?.id ?? null }));

/** Approves the overview in one message. */
export const POST = route<Context>(async (request, { params }) => {
  const { message } = z.object({ message: z.string().regex(/^\d{1,18}$/) }).parse(await request.json().catch(() => ({})));
  await approve((await params).id, message);
});
export const DELETE = route<Context>(async (_, { params }) => {
  const { id } = await params;
  if (!isId(id)) throw new UserError("That chat no longer exists.", 404);
  await query(`delete from chats where id = $1`, [id]);
});
