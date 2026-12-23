import { z } from "zod";
import { isId } from "@/lib/data";
import { query } from "@/lib/db";
import { editDocument } from "@/lib/documents";
import { route, UserError } from "@/lib/errors";

type Context = { params: Promise<{ id: string }> };
const valid = async ({ params }: Context) => { const { id } = await params; if (!isId(id)) throw new UserError("That document no longer exists.", 404); return id; };
export const GET = route<Context>(async (_, context) => {
  const [row] = await query(`select name, content from documents where id = $1`, [await valid(context)]);
  if (!row) throw new UserError("That document no longer exists.", 404);
  return row;
});
export const PATCH = route<Context>(async (request, context) => {
  const changes = z.object({ name: z.string().max(300), content: z.string().max(2_000_000), everywhere: z.boolean() }).partial().parse(await request.json());
  await editDocument(await valid(context), changes);
});
export const DELETE = route<Context>(async (_, context) => { await query(`delete from documents where id = $1`, [await valid(context)]); });
