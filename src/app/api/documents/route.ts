import { z } from "zod";
import { addDocument } from "@/lib/documents";
import { route } from "@/lib/errors";

export const POST = route(async (request) => {
  const { name, content, everywhere } = z.object({ name: z.string().max(300), content: z.string().max(2_000_000), everywhere: z.boolean().default(false) }).parse(await request.json());
  return addDocument(name, content, everywhere);
});
