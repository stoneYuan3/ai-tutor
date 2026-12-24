import { route } from "@/lib/errors";
import { makePuzzles } from "@/lib/puzzles";

export const maxDuration = 300;
/** Writes the puzzles a reading still needs. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_, { params }) => makePuzzles((await params).id));
