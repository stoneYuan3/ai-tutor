/**
 * How the tutor offers to do something in chat. It ends its message with a fenced block, for example
 *   ```plan
 *   { "goal": "...", "period_days": 14, "minutes": 60, "days": ["Mon", "Tue"] }
 *   ```
 * The block is shown as a card with a button. Plain text works with every model, unlike provider-specific tools.
 */
export type PlanProposal = { kind: "plan"; goal: string; periodDays: number; minutes: number; weekdays: number[]; learned: string };
export type Proposal = PlanProposal | { kind: "change"; note: string } | { kind: "unreadable" };

const NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const number = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : fallback;
};
const string = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Splits a reply into the words to show and what it offers. Works on half-finished replies too. */
export function parseReply(reply: string): { text: string; proposal?: Proposal } {
  const visible = reply.replace(/<think>[\s\S]*?(<\/think>|$)/g, "");
  const block = visible.match(/```(plan|change)[ \t]*\r?\n([\s\S]*?)(?:```|$)/);
  // While a reply streams in, hold back an opening fence until it's clear what it is.
  if (!block) {
    const opening = visible.match(/(^|\n)`{1,3}(p|pl|pla|plan|c|ch|cha|chan|chang|change)?\s*$/);
    const insideCode = opening && (visible.slice(0, opening.index).match(/```/g)?.length ?? 0) % 2 === 1;
    return { text: (opening && !insideCode ? visible.slice(0, opening.index) : visible).trim() };
  }
  const text = (visible.slice(0, block.index) + visible.slice(block.index! + block[0].length)).trim();
  let data: any;
  try { data = JSON.parse(block[2].slice(block[2].indexOf("{"), block[2].lastIndexOf("}") + 1)); } catch { return { text, proposal: { kind: "unreadable" } }; }
  if (block[1] === "change") {
    const note = string(data.note, 2000);
    return { text, proposal: note ? { kind: "change", note } : { kind: "unreadable" } };
  }
  const days: number[] = Array.isArray(data.days) ? data.days.map((d: unknown) => NAMES.indexOf(String(d).slice(0, 3).toLowerCase())).filter((d: number) => d >= 0) : [];
  return { text, proposal: {
    kind: "plan", goal: string(data.goal, 2000), periodDays: number(data.period_days, 1, 56, 14), minutes: number(data.minutes, 10, 480, 60),
    weekdays: days.length ? [...new Set(days)].sort() : [1, 2, 3, 4, 5], learned: string(data.learned, 1500),
  } };
}

export function describeSchedule({ periodDays, minutes, weekdays }: PlanProposal) {
  const length = periodDays % 7 ? `${periodDays} ${periodDays === 1 ? "day" : "days"}` : `${periodDays / 7} ${periodDays === 7 ? "week" : "weeks"}`;
  const days = weekdays.length === 7 ? "every day" : weekdays.join() === "1,2,3,4,5" ? "Monday to Friday"
    : [...weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ");
  return `${length}, ${days}, ${minutes} minutes a day`;
}
export const dayNames = (weekdays: number[]) => weekdays.map((d) => NAMES[d][0].toUpperCase() + NAMES[d].slice(1));
