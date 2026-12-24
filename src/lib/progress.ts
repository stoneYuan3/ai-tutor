import type { Task } from "./data";

type Parts = Pick<Task, "kind" | "questions" | "checks" | "stars" | "feedback" | "done_at">;
const starred = (t: Parts) => t.kind === "read" && t.questions.length > 0;
/** Questions that count as done: two stars or more on a reading, a passed answer elsewhere. */
export const passedQuestions = (t: Parts) => t.questions.filter((_, i) => (starred(t) ? (t.stars[i] ?? 0) >= 2 : t.checks[i]?.verdict === "pass")).length;
/** Whether there is work to review next to the questions, and whether it passed. A reading without questions has its takeaway. */
const hasWork = (t: Parts) => t.kind !== "read" || !t.questions.length;
export const workPassed = (t: Parts) => hasWork(t) && t.feedback?.verdict === "pass";
const parts = (t: Parts) => t.questions.length + (hasWork(t) ? 1 : 0);
const passedParts = (t: Parts) => passedQuestions(t) + (workPassed(t) ? 1 : 0);
export const allPassed = (t: Parts) => passedParts(t) === parts(t);
/** How much of a task is done, from 0 to 1. Each question is one part, and so is the work itself when there's something to make. */
export const shareDone = (t: Parts) => (t.done_at ? 1 : passedParts(t) / parts(t));
export const partLabel = (t: Parts) => (t.done_at ? "" : [...(workPassed(t) ? ["work passed"] : []), ...(passedQuestions(t) || (workPassed(t) && t.questions.length) ? [`${passedQuestions(t)} of ${t.questions.length} ${t.questions.length === 1 ? "question" : "questions"} done`] : [])].join(", "));
/** Stars of a reading, once it has some or is done. */
export const starCount = (t: Parts) => {
  const got = t.questions.reduce((n, _, i) => n + (t.stars[i] ?? 0), 0);
  return starred(t) && (got || t.done_at) ? { got, of: t.questions.length * 3 } : undefined;
};
