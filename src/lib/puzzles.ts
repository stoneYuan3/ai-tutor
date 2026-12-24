import { z } from "zod";
import { askJson } from "./ai";
import type { Task } from "./data";
import { query } from "./db";
import { UserError } from "./errors";
import { drawnFrom, finishPuzzle, isPuzzle, lint, mark, MAX_ATTEMPTS, openPuzzle, plain, TRIES, type Drafted, type Failed, type Puzzle } from "./puzzle";
import { loadSkills } from "./skills";
import { award, describeTask, load, teacher } from "./tutor";

const kind = z.enum(["term", "verb", "connector"]);
const drafts = z.object({ puzzles: z.array(z.object({
  index: z.number().int().describe("The number of the question this is for"),
  question: z.string().trim().min(1).max(400), start: z.string().max(20).default("").describe('"The" or an empty string'),
  sentence: z.string().trim().min(1).max(400).describe("The whole answer, with punctuation"),
  blocks: z.array(z.object({ text: z.string().max(80), kind })).max(20).describe("In the right order, without decoys"),
  decoys: z.array(z.object({ text: z.string().max(80), kind, tempting: z.string().max(300), wrong: z.string().max(300) })).max(4).default([]),
  also: z.array(z.array(z.string().max(80)).max(20)).max(4).default([]).describe("Other orders of the same blocks that are just as right. Usually empty"),
  explain: z.string().trim().max(400).describe("The follow-up question"),
})).max(3) });
const solutions = z.object({ puzzles: z.array(z.object({
  index: z.number().int(),
  sentences: z.array(z.array(z.string().max(80)).max(20)).max(5).default([]).describe("Every different sentence that is true, natural and answers the question, each as its list of blocks in order. Your best one first"),
  problem: z.string().max(400).default("").describe("What makes the puzzle confusing, untrue or silly. Empty if nothing does"),
})).max(3) });

export const needed = (task: Task) => task.questions.flatMap((q, i) => {
  const now = task.puzzles[i];
  return task.kind === "read" && (task.stars[i] ?? 0) < 2 && !isPuzzle(now) && (now?.failed ?? 0) < MAX_ATTEMPTS ? [{ q, i, before: now as Failed | undefined }] : [];
});

/**
 * Makes one attempt at each puzzle a reading still needs, and says how many are left. The page asks while they read.
 * A second model turn solves every puzzle from its blocks alone. What it finds decides whether the puzzle is any good.
 */
export async function makePuzzles(id: string): Promise<{ left: number; busy?: boolean; made: number }> {
  let { task, day, plan } = await load(id);
  if (!needed(task).length) return { left: 0, made: 0 };
  const [claimed] = await query(`update tasks set puzzles_claimed = now() where id = $1 and (puzzles_claimed is null or puzzles_claimed < now() - interval '5 minutes') returning id`, [id]);
  if (!claimed) return { left: needed(task).length, busy: true, made: 0 };
  try {
    ({ task } = await load(id)); // someone else may have just finished
    const todo = needed(task);
    if (!todo.length) return { left: 0, made: 0 };
    const system = await teacher();
    const { puzzles } = await askJson(drafts, system, `${describeTask(task, day, plan)}
${task.lesson ? `\nTHE LESSON THEY READ\n${task.lesson.slice(0, 12_000)}` : ""}

${await loadSkills({}, "puzzles")}

TASK
Write the puzzles, one for each of these questions.
${todo.map(({ q, i, before }) => `Question ${i}: ${q}${before ? `\nYour last attempt had these problems, so write a different sentence:\n${before.problems.map((p) => `- ${p}`).join("\n")}` : ""}`).join("\n")}`);

    const found = new Map<number, { draft: Drafted; problems: string[] }>();
    for (const { i } of todo) {
      const draft = puzzles.find((p) => p.index === i);
      if (!draft) { found.set(i, { draft: undefined as never, problems: ["No puzzle came back for this question."] }); continue; }
      const { puzzle, problems } = lint(draft);
      found.set(i, { draft: puzzle, problems });
    }
    const sound = [...found].filter(([, f]) => !f.problems.length);
    const results = new Map<number, Puzzle | string[]>([...found].filter(([, f]) => f.problems.length).map(([i, f]) => [i, f.problems]));
    if (sound.length) {
      const shown = new Map(sound.map(([i, f]) => [i, finishPuzzle(f.draft)]));
      const { puzzles: solved } = await askJson(solutions, system, `TASK
Solve these puzzles. Each one asks a question that you answer by putting blocks in order to form one true sentence. Not every block has to be used: some may be wrong on purpose. Copy the blocks exactly.
Look for every sentence that someone could defend as true, not only the one you think was meant, including ones that leave blocks out.

${[...shown].map(([i, p]) => `Puzzle ${i}: ${p.question}\n${p.start ? `It starts with "${p.start}"\n` : ""}Blocks: ${JSON.stringify(p.blocks)}`).join("\n\n")}`);
      for (const [i, { draft }] of sound) results.set(i, judge(draft, shown.get(i)!, solved.find((s) => s.index === i), (todo.find((t) => t.i === i)!.before?.failed ?? 0) + 1 >= MAX_ATTEMPTS));
    }
    let made = 0;
    for (const { q, i, before } of todo) {
      const result = results.get(i)!;
      if (Array.isArray(result)) console.warn(`[puzzles] rejected: ${result.join(" ").slice(0, 400)}`); else made++;
      // Something they already wrote was about the original question, so that stays the one to explain.
      const value = Array.isArray(result) ? { failed: (before?.failed ?? 0) + 1, problems: result } satisfies Failed : result;
      await query(`update tasks set puzzles = jsonb_set(puzzles, array[$2::text], case when $3::jsonb ? 'explain' and (coalesce(draft->'answers'->>$2::int, '') <> '' or checks ? $2::text) then jsonb_set($3::jsonb, '{explain}', $4::jsonb) else $3::jsonb end) where id = $1`, [id, String(i), JSON.stringify(value), JSON.stringify(q)]);
    }
    return { left: needed((await load(id)).task).length, made };
  } finally {
    await query(`update tasks set puzzles_claimed = null where id = $1`, [id]).catch(() => {});
  }
}

/** Decides what a blind solve says about a puzzle: fine as it is, fine with a change, or a list of problems. */
export function judge(draft: Drafted, puzzle: Puzzle, solved: { sentences: string[][]; problem: string } | undefined, last: boolean): Puzzle | string[] {
  const answer = puzzle.accepted[0];
  // Forgive a solver that changes capitals, or repeats the word that is already there.
  const copy = (s: string[]) => (puzzle.start && s[0]?.toLowerCase() === puzzle.start.toLowerCase() && !drawnFrom(s, puzzle.blocks) ? s.slice(1) : s).map((b) => puzzle.blocks.find((own) => plain([own]) === plain([b])) ?? b);
  const real = (solved?.sentences ?? []).map(copy).filter((s) => drawnFrom(s, puzzle.blocks)).filter((s, i, all) => all.findIndex((o) => plain(o) === plain(s)) === i);
  const others = real.filter((s) => !puzzle.accepted.some((a) => plain(a) === plain(s)));
  if (real.length === others.length) return [`Someone who only saw the blocks didn't find the sentence you meant${others[0] ? `, but "${others[0].join(" ")}"` : ""}. ${solved?.problem ?? ""}`.trim()];
  const loose = draft.decoys.filter((d) => others.some((s) => s.includes(d.text)));
  const reordered = others.filter((s) => s.length === answer.length && drawnFrom(s, answer));
  if (!last && (others.length || solved?.problem)) return [...others.map((s) => `"${s.join(" ")}" can also be defended as true.`), ...(solved?.problem ? [solved.problem] : [])];
  // On the last attempt, keep a sound puzzle: leave out decoys that can be defended, and accept other right orders.
  return loose.length || reordered.length ? finishPuzzle({ ...draft, decoys: draft.decoys.filter((d) => !loose.includes(d)) }, reordered) : puzzle;
}

const verdict = z.object({ correct: z.boolean().describe("true only if the sentence is true, reads naturally and answers the question"), why: z.string().trim().max(400).describe("One or two sentences to the learner. If it's wrong, name the part that isn't true, without giving the right order") });

/** Marks an attempt. With `appeal`, a model decides whether an order nobody thought of is right as well. */
export async function play(id: string, index: number, order: string[], appeal: boolean) {
  const { task } = await load(id);
  const puzzle = task.puzzles[index];
  if (!isPuzzle(puzzle)) throw new UserError("That puzzle no longer exists. Reload the page.", 404);
  if (!order.length || !drawnFrom(order, puzzle.blocks)) throw new UserError("Those blocks don't belong to this puzzle. Reload the page.");
  const result = mark(puzzle, order);
  let why: string | undefined;
  if (!result.correct && appeal) {
    const said = await askJson(verdict, await teacher(), `A learner builds a sentence from word blocks to answer a question. The app didn't expect their order, and they say it is right too.

Question: ${puzzle.question}
The expected sentence: ${puzzle.sentence}
Their sentence: ${[puzzle.start, ...order].filter(Boolean).join(" ")}

TASK
Decide whether their sentence is right as well. Ignore missing punctuation. Be fair, but don't accept a sentence that is untrue, ungrammatical or only half an answer.`);
    why = said.why;
    if (said.correct) {
      await query(`update tasks set puzzles = jsonb_insert(puzzles, array[$2::text, 'accepted', '-1'], $3::jsonb, true) where id = $1`, [id, String(index), JSON.stringify(order)]);
      result.correct = true;
    }
  }
  const [{ plays }] = await query<Pick<Task, "plays">>(`update tasks set plays = jsonb_set(plays, array[$2::text], jsonb_build_object('tries', coalesce((plays->$2::text->>'tries')::int, 0) + $3::int, 'solved', coalesce((plays->$2::text->>'solved')::boolean, false) or $4::boolean)) where id = $1 returning plays`,
    [id, String(index), result.correct || appeal ? 0 : 1, result.correct]);
  if (result.correct) await award(id, index, 2);
  return { ...result, why, puzzle: openPuzzle(puzzle, plays[index]), answer: !result.correct && plays[index].tries >= TRIES };
}
