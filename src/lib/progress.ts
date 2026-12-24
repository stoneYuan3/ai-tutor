import type { Task } from "./data";

type Parts = Pick<Task, "kind" | "questions" | "checks" | "done_at">;
export const passedQuestions = (t: Parts) => t.questions.filter((_, i) => t.checks[i]?.verdict === "pass").length;
/** How much of a task is done, from 0 to 1. Each question is one part, and so is the work itself when there's something to make. */
export const shareDone = (t: Parts) => (t.done_at ? 1 : t.questions.length ? passedQuestions(t) / (t.questions.length + (t.kind === "read" ? 0 : 1)) : 0);
export const partLabel = (t: Parts) => (!t.done_at && passedQuestions(t) ? `${passedQuestions(t)} of ${t.questions.length} ${t.questions.length === 1 ? "question" : "questions"} passed` : "");
