import { route } from "@/lib/errors";
import { writeLesson } from "@/lib/tutor";

export const maxDuration = 300;
export const POST = route<{ params: Promise<{ id: string }> }>(async (_, { params }) => writeLesson((await params).id));
