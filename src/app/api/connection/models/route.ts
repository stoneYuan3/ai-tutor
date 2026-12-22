import { listModels } from "@/lib/ai";
import { route } from "@/lib/errors";
import { resolveConnection } from "../resolve";

export const POST = route(async (request) => ({ models: await listModels(await resolveConnection(await request.json())) }));
