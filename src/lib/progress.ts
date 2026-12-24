import type { Task } from "./data";

type Parts = Pick<Task, "kind" | "questions" | "checks" | "stars" | "done_at">;
const starred = (t: Parts) => t.kind === "read" && t.questions.length > 0;
/** Questions that count as done: two stars or more on a reading, a passed answer elsewhere. */
export const passedQuestions = (t: Parts) => t.questions.filter((_, i) => (starred(t) ? (t.stars[i] ?? 0) >= 2 : t.checks[i]?.verdict === "pass")).length;
/** How much of a task is done, from 0 to 1. Each question is one part, and so is the work itself when there's something to make. */
export const shareDone = (t: Parts) => (t.done_at ? 1 : t.questions.length ? passedQuestions(t) / (t.questions.length + (t.kind === "read" ? 0 : 1)) : 0);
export const partLabel = (t: Parts) => (!t.done_at && passedQuestions(t) ? `${passedQuestions(t)} of ${t.questions.length} ${t.questions.length === 1 ? "question" : "questions"} done` : "");
/** Stars of a reading, once it has some or is done. */
export const starCount = (t: Parts) => {
  const got = t.questions.reduce((n, _, i) => n + (t.stars[i] ?? 0), 0);
  return starred(t) && (got || t.done_at) ? { got, of: t.questions.length * 3 } : undefined;
};
