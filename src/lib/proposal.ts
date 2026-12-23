import type { Focus } from "./data";

/**
 * How the tutor shows an overview for approval. It ends its message with a fenced block, "plan" for a new plan
 * or "change" for an existing one. The block is shown as a card, and approving it saves exactly what it says.
 * Plain text works with every model, unlike provider-specific tools.
 */
export type Milestone = { title: string; objective: string };
export type PlanProposal = { kind: "plan"; title: string; summary: string; why: string; goal: string; focus: Focus; minutes: number; weekdays: number[]; milestones: Milestone[]; learned: string };
/** Only what is present changes. `milestones` replace every day that hasn't been started. */
export type ChangeProposal = { kind: "change"; plan: string; summary?: string; title?: string; focus?: Focus; minutes?: number; weekdays?: number[]; milestones: Milestone[] };
export type Proposal = PlanProposal | ChangeProposal | { kind: "unreadable" };

export const MAX_DAYS = 60;
const NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const number = (value: unknown, min: number, max: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : undefined;
};
const string = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
export const readFocus = (value: unknown): Focus | undefined => (["practical", "balanced", "learning"] as const).find((f) => f === String(value).toLowerCase());
export function readWeekdays(value: unknown) {
  const days = (Array.isArray(value) ? value : []).map((d) => NAMES.indexOf(String(d).slice(0, 3).toLowerCase())).filter((d) => d >= 0);
  return days.length ? [...new Set(days)].sort() : undefined;
}

/** Splits a reply into the words to show and what it proposes. Works on half-finished replies too. */
export function parseReply(reply: string): { text: string; proposal?: Proposal } {
  const visible = reply.replace(/<think>[\s\S]*?(<\/think>|$)/g, "");
  const block = visible.match(/```(plan|change)[ \t]*\r?\n([\s\S]*?)(?:\n[ \t]*```|$)/);
  // While a reply streams in, hold back an opening fence until it's clear what it is.
  if (!block) {
    const opening = visible.match(/(^|\n)`{1,3}(p|pl|pla|plan|c|ch|cha|chan|chang|change)?\s*$/);
    const insideCode = opening && (visible.slice(0, opening.index).match(/```/g)?.length ?? 0) % 2 === 1;
    return { text: (opening && !insideCode ? visible.slice(0, opening.index) : visible).trim() };
  }
  const text = (visible.slice(0, block.index) + visible.slice(block.index! + block[0].length)).trim();
  let data: any;
  try { data = JSON.parse(block[2].slice(block[2].indexOf("{"), block[2].lastIndexOf("}") + 1)); } catch { return { text, proposal: { kind: "unreadable" } }; }
  const milestones: Milestone[] = (Array.isArray(data.milestones) ? data.milestones : []).slice(0, MAX_DAYS)
    .map((m: any) => ({ title: string(m?.title, 90), objective: string(m?.objective, 400) })).filter((m: Milestone) => m.title);
  const shared = { title: string(data.title, 90), summary: string(data.summary, 600), focus: readFocus(data.focus), minutes: number(data.minutes, 10, 480), weekdays: readWeekdays(data.days), milestones };
  if (!milestones.length || (block[1] === "plan" ? !shared.title : !string(data.plan, 36))) return { text, proposal: { kind: "unreadable" } };
  if (block[1] === "change") return { text, proposal: { kind: "change", plan: string(data.plan, 36), ...shared, title: shared.title || undefined, summary: shared.summary || undefined } };
  return { text, proposal: {
    kind: "plan", ...shared, focus: shared.focus ?? "balanced", minutes: shared.minutes ?? 60, weekdays: shared.weekdays ?? [1, 2, 3, 4, 5],
    why: string(data.why, 600), goal: string(data.goal, 2000), learned: string(data.learned, 1500),
  } };
}

export const dayNames = (weekdays: number[]) => [...weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => NAMES[d][0].toUpperCase() + NAMES[d].slice(1));
export const describeDays = (weekdays: number[]) => (weekdays.length === 7 ? "every day" : weekdays.join() === "1,2,3,4,5" ? "Monday to Friday" : dayNames(weekdays).join(", "));
