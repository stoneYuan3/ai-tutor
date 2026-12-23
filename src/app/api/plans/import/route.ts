import { z } from "zod";
import { addDocument } from "@/lib/documents";
import { route } from "@/lib/errors";
import { importPlan } from "@/lib/plan-file";
import { loadPlanFile } from "@/lib/tutor";

export const maxDuration = 60;
/** Loads a plan exported from here. Any other plan becomes a document for the tutor to turn into an overview. */
export const POST = route(async (request) => {
  const { name, content } = z.object({ name: z.string().max(300), content: z.string().max(2_000_000) }).parse(await request.json());
  const file = importPlan(content);
  return file ? { plan: await loadPlanFile(file) } : { document: await addDocument(name, content, false) };
});
