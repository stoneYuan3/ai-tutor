import type { Focus } from "./data";
import { describeRequest, readJsonList, readRequests } from "./github-request";
import { tidyBlocks } from "./blocks";
import { describeWebRequest, readSources, readWebRequests, type Lookup, type Source } from "./web-request";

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

/**
 * Something the tutor does itself because they told it to, sent in an "action" block. "save" approves the newest
 * overview in the chat, or the one with that title. Deleting only shows a button, since it can't be undone.
 */
export type Action =
  | { do: "save"; title?: string; on: boolean }
  | { do: "on" | "off" | "undo" | "delete"; plan: string }
  | { do: "edit"; plan: string; title?: string; summary?: string; focus?: Focus; minutes?: number; weekdays?: number[] };

export const MAX_DAYS = 60;
const MAX_ACTIONS = 12;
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

function readAction(data: any): Action | undefined {
  const plan = string(data?.plan, 90), title = string(data?.title, 90) || undefined;
  const kind = string(data?.do, 20).toLowerCase();
  if (kind === "save") return { do: kind, title, on: data.on === true };
  if (!plan) return;
  if (kind === "on" || kind === "off" || kind === "undo" || kind === "delete") return { do: kind, plan };
  if (kind !== "edit") return;
  const edit = { title, summary: string(data.summary, 600) || undefined, focus: readFocus(data.focus), minutes: number(data.minutes, 10, 480), weekdays: readWeekdays(data.days) };
  return Object.values(edit).some(Boolean) ? { do: kind, plan, ...edit } : undefined;
}

/** Reads one action, a list of them, or one on each line. Nothing is done unless all of it makes sense. */
function readActions(body: string): Action[] | undefined {
  const actions = readJsonList(body)?.map(readAction);
  return actions?.length && actions.length <= MAX_ACTIONS && actions.every((a) => a) ? (actions as Action[]) : undefined;
}

const BLOCK = /```(plan|change|action|github|web|sources)[ \t]*\r?\n([\s\S]*?)(?:\n[ \t]*```|$)/g;

const lookups = (block: RegExpMatchArray): Lookup[] => (block[1] === "web" ? readWebRequests(block[2])?.map(describeWebRequest) : readRequests(block[2])?.flatMap(describeRequest).map((text) => ({ kind: "github" as const, text }))) ?? [];

/** Splits a reply into the words to show, what it proposes and what it does. Works on half-finished replies too. */
export function parseReply(reply: string): { text: string; proposal?: Proposal; actions?: Action[] | "unreadable"; looked?: Lookup[]; looking?: Lookup[]; sources?: Source[] } {
  const visible = tidyBlocks(reply.replace(/<think>[\s\S]*?(<\/think>|$)/g, ""));
  const blocks = [...visible.matchAll(BLOCK)];
  const rest = visible.replace(BLOCK, "");
  // While a reply streams in, hold back an opening fence until it's clear what it is.
  const opening = rest.match(/(^|\n)[ \t]*(?:`{1,3}|<)(p|pl|pla|plan|c|ch|cha|chan|chang|change|a|ac|act|acti|actio|action|g|gi|git|gith|githu|github|w|we|web|s|so|sou|sour|sourc|source|sources)?>?\s*$/);
  const insideCode = opening && (rest.slice(0, opening.index).match(/```/g)?.length ?? 0) % 2 === 1;
  const text = (opening && !insideCode ? rest.slice(0, opening.index) : rest).trim();
  const overview = blocks.find((b) => b[1] === "plan" || b[1] === "change");
  const doing = blocks.filter((b) => b[1] === "action").map((b) => readActions(b[2]));
  const looks = blocks.filter((b) => b[1] === "github" || b[1] === "web");
  const end = looks.at(-1), answered = !!end && !!visible.slice(end.index + end[0].length).trim();
  return {
    text, ...(overview ? { proposal: readProposal(overview[1], overview[2]) } : {}),
    ...(doing.length ? { actions: doing.every((d) => d) ? doing.flatMap((d) => d!) : "unreadable" as const } : {}),
    // What it looked up, and what it has asked for without having said anything about it yet.
    ...(end ? { looked: looks.filter((b) => b !== end || answered).flatMap(lookups), ...(answered ? {} : { looking: lookups(end) }) } : {}),
    ...(blocks.at(-1)?.[1] === "sources" ? { sources: readSources(blocks.at(-1)![2]) } : {}),
  };
}

function readProposal(kind: string, body: string): Proposal {
  let data: any;
  try { data = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)); } catch { return { kind: "unreadable" }; }
  const milestones: Milestone[] = (Array.isArray(data.milestones) ? data.milestones : []).slice(0, MAX_DAYS)
    .map((m: any) => ({ title: string(m?.title, 90), objective: string(m?.objective, 400) })).filter((m: Milestone) => m.title);
  const shared = { title: string(data.title, 90), summary: string(data.summary, 600), focus: readFocus(data.focus), minutes: number(data.minutes, 10, 480), weekdays: readWeekdays(data.days), milestones };
  if (!milestones.length || (kind === "plan" ? !shared.title : !string(data.plan, 36))) return { kind: "unreadable" };
  if (kind === "change") return { kind, plan: string(data.plan, 36), ...shared, title: shared.title || undefined, summary: shared.summary || undefined };
  return {
    kind: "plan", ...shared, focus: shared.focus ?? "balanced", minutes: shared.minutes ?? 60, weekdays: shared.weekdays ?? [1, 2, 3, 4, 5],
    why: string(data.why, 600), goal: string(data.goal, 2000), learned: string(data.learned, 1500),
  };
}

export const dayNames = (weekdays: number[]) => [...weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => NAMES[d][0].toUpperCase() + NAMES[d].slice(1));
export const describeDays = (weekdays: number[]) => (weekdays.length === 7 ? "every day" : weekdays.join() === "1,2,3,4,5" ? "Monday to Friday" : dayNames(weekdays).join(", "));
