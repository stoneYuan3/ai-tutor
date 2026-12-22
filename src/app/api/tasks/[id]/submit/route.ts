import { z } from "zod";
import { route } from "@/lib/errors";
import { submitTask } from "@/lib/tutor";

export const maxDuration = 300;
const body = z.object({ answers: z.array(z.string().max(20_000)).max(3).optional(), work: z.string().max(200_000).optional(), link: z.string().max(500).optional() });
export const POST = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => submitTask((await params).id, body.parse(await request.json())));
