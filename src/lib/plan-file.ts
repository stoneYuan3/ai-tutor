import { parse, stringify } from "yaml";
import type { Day, Feedback, Plan, Resource, Task } from "./data";
import { dayNames, MAX_DAYS, readFocus, readWeekdays } from "./proposal";

/**
 * Plans as Markdown files. People and other AI agents can read and edit them, and the app can load them back.
 * The settings at the top are YAML. Everything else is ordinary headings and lists.
 */
export const FORMAT = "tutor-plan/1";

type FileTask = Pick<Task, "kind" | "device" | "title" | "minutes" | "brief" | "lesson_topic" | "lesson" | "resources" | "look_for" | "criteria" | "questions" | "feedback"> & { done: boolean };
type FileDay = Pick<Day, "title" | "objective" | "intro" | "completed_on"> & { tasks: FileTask[] };
export type PlanFile = Pick<Plan, "title" | "summary" | "why" | "interest" | "focus" | "minutes_per_day" | "weekdays"> & { days: FileDay[] };

const line = (text: string) => text.replace(/\s+/g, " ").trim();
const bullets = (items: string[]) => items.map((i) => `- ${line(i)}`).join("\n");

/** Runs over text line by line, leaving code blocks alone. */
function outsideCode(text: string, change: (line: string) => string) {
  let fence = "";
  const out = text.split(/\r?\n/).map((l) => {
    const mark = l.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = "";
    else if (!fence) return change(l);
    return l;
  });
  if (fence) out.push(fence); // an unclosed code block would swallow the rest of the file
  return out.join("\n");
}
/** Headings inside a task go below the ones that give the file its structure. */
const nested = (text: string) => outsideCode(text.trim(), (l) => l.replace(/^#{1,4}(?=\s)/, "#####"));

export function exportPlan(plan: PlanFile, progress: boolean) {
  const done = plan.days.filter((d) => d.completed_on).length;
  const header = stringify({
    format: FORMAT, title: plan.title, focus: plan.focus, minutes_per_day: plan.minutes_per_day, study_days: dayNames(plan.weekdays), total_days: plan.days.length,
    ...(progress ? { days_done: done } : {}),
  });
  const task = (t: FileTask, i: number) => [
    `### Task ${i + 1}: ${line(t.title)}`,
    [progress && `- [${t.done ? "x" : " "}] Done`, `- Type: ${t.kind}`, `- Time: ${t.minutes} minutes`, `- Device: ${t.device}`].filter(Boolean).join("\n"),
    nested(t.brief),
    t.resources.length && `#### Reading\n\n${t.resources.map((r) => [`- [${line(r.title).replace(/[[\]]/g, "")}](<${r.url.replace(/[<>\s]/g, "")}>)`, r.section && `  - Section: ${line(r.section)}`, r.why && `  - Why: ${line(r.why)}`].filter(Boolean).join("\n")).join("\n")}`,
    t.look_for.length && `#### Keep in mind\n\n${bullets(t.look_for)}`,
    t.criteria.length && `#### Done when\n\n${bullets(t.criteria)}`,
    t.questions.length && `#### Questions\n\n${bullets(t.questions)}`,
    t.lesson_topic && `#### Lesson: ${line(t.lesson_topic)}\n\n${t.lesson ? nested(t.lesson) : ""}`,
    progress && t.feedback && `#### Review\n\n- Result: ${t.feedback.verdict}\n- Summary: ${line(t.feedback.summary)}\n${t.feedback.improvements.map((i) => `- Improve: ${line(i.title)}\n`).join("")}- Next: ${line(t.feedback.next_step)}`,
  ].filter(Boolean).join("\n\n");
  const day = (d: FileDay, i: number) => [
    `## Day ${i + 1}: ${line(d.title)}`,
    [progress && `- Status: ${d.completed_on ? `done on ${d.completed_on}` : d.tasks.some((t) => t.done) ? "in progress" : "not started"}`, `- Objective: ${line(d.objective)}`].filter(Boolean).join("\n"),
    d.intro && nested(d.intro),
    ...d.tasks.map(task),
  ].filter(Boolean).join("\n\n");

  return `---\n${header}---\n\n# ${line(plan.title)}\n\n${nested(plan.summary)}\n${plan.why ? `\n## Why this plan\n\n${nested(plan.why)}\n` : ""}${plan.interest ? `\n## What was asked for\n\n${nested(plan.interest)}\n` : ""}
## How to continue this plan

For a person or an AI agent picking this up:

- Work through the days in order. Each one takes about ${plan.minutes_per_day} minutes and ends with something you can check.
- ${progress ? "Start at the first day that isn't done." : "Start at day 1."} A day without tasks is only a milestone: break it into two to four tasks when you reach it.
- A task counts as done when everything under "Done when" is true, or its questions are answered well. Give hints before answers.
- To load this file back into Tutor, keep the block at the top and the "Day" and "Task" headings as they are.

${plan.days.map(day).join("\n\n")}\n`;
}

const HTTP = /^https?:\/\//i;

/** Reads a file made by exportPlan, including one that was edited by hand. Returns undefined for anything else. */
export function importPlan(text: string): PlanFile | undefined {
  const parts = text.replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!parts) return undefined;
  let header: any;
  try { header = parse(parts[1], { maxAliasCount: 0 }); } catch { return undefined; }
  if (header?.format !== FORMAT) return undefined;

  // Split the body into sections by the headings the format uses, ignoring anything inside code blocks.
  const sections: { level: number; name: string; lines: string[] }[] = [{ level: 0, name: "", lines: [] }];
  outsideCode(parts[2], (l) => l.replace(/^(?=#{1,4}\s)/, "\u0000")).split("\n").forEach((l) => {
    const heading = l.match(/^\u0000(#{1,4})\s+(.+?)\s*$/);
    if (heading) sections.push({ level: heading[1].length, name: heading[2], lines: [] });
    else sections.at(-1)!.lines.push(l);
  });

  const plan: PlanFile = {
    title: "", summary: "", why: "", interest: "", focus: readFocus(header.focus) ?? "balanced",
    minutes_per_day: Math.min(480, Math.max(10, Math.round(Number(header.minutes_per_day)) || 60)), weekdays: readWeekdays(header.study_days) ?? [1, 2, 3, 4, 5], days: [],
  };
  let day: FileDay | undefined, task: FileTask | undefined;
  for (const { level, name, lines } of sections) {
    const body = lines.join("\n").trim();
    const items = lines.map((l) => l.match(/^\s*[-*]\s+(.+)$/)?.[1].trim()).filter((i): i is string => !!i);
    // "- Name: value" lines at the start of a section, and the text that follows them.
    const facts: Record<string, string> = {};
    let rest = [...lines];
    while (rest.length && (!rest[0].trim() || /^-\s+(\[[ xX]\]\s+Done|(Status|Objective|Type|Time|Device):)/.test(rest[0]))) {
      const l = rest.shift()!;
      const box = l.match(/^-\s+\[([ xX])\]/), fact = l.match(/^-\s+(\w+):\s*(.*)$/);
      if (box) facts.done = box[1].trim() ? "yes" : "";
      else if (fact) facts[fact[1].toLowerCase()] = fact[2].trim();
    }
    const free = rest.join("\n").trim();

    const dayName = level === 2 && name.match(/^Day\s+\d+\s*[:.\-–]\s*(.+)$/i)?.[1];
    const taskName = level === 3 && day && name.match(/^Task\s+\d+\s*[:.\-–]\s*(.+)$/i)?.[1];
    if (level === 1) { plan.title = name.slice(0, 90); plan.summary = body.slice(0, 2000); }
    else if (dayName) {
      task = undefined;
      plan.days.push((day = { title: dayName.slice(0, 90), objective: (facts.objective ?? "").slice(0, 400), intro: free.slice(0, 1000), completed_on: facts.status?.match(/^done on (\d{4}-\d{2}-\d{2})$/)?.[1] ?? null, tasks: [] }));
    } else if (taskName) {
      day!.tasks.push((task = {
        title: taskName.slice(0, 110), kind: (["read", "practice", "build"] as const).find((k) => k === facts.type?.toLowerCase()) ?? "practice", device: facts.device?.toLowerCase() === "laptop" ? "laptop" : "any",
        minutes: Math.min(240, Math.max(5, parseInt(facts.time) || 20)), brief: (free || taskName).slice(0, 8000), done: !!facts.done,
        lesson_topic: null, lesson: null, resources: [], look_for: [], criteria: [], questions: [], feedback: null,
      }));
    } else if (level === 2) {
      day = task = undefined;
      if (/^why this plan$/i.test(name)) plan.why = body.slice(0, 2000);
      if (/^what was asked for$/i.test(name)) plan.interest = body.slice(0, 4000);
    } else if (level === 4 && task) {
      const key = name.toLowerCase(), short = items.map((i) => i.slice(0, 300));
      if (key === "reading") task.resources = readResources(lines);
      else if (key === "keep in mind") task.look_for = short.slice(0, 8);
      else if (key === "done when") task.criteria = short.slice(0, 12);
      else if (key === "questions") task.questions = short.slice(0, 3);
      else if (key.startsWith("lesson:")) { task.lesson_topic = name.slice(7).trim().slice(0, 200) || task.title; task.lesson = body.slice(0, 60_000) || null; }
      else if (key === "review") task.feedback = readReview(items);
    }
  }
  plan.title ||= String(header.title ?? "").slice(0, 90);
  plan.days = plan.days.slice(0, MAX_DAYS);
  for (const d of plan.days) { d.tasks = d.tasks.slice(0, 12); d.objective ||= d.title; }
  return plan.title && plan.days.length ? plan : undefined;
}

function readResources(lines: string[]): Resource[] {
  const out: Resource[] = [];
  for (const l of lines) {
    const link = l.match(/^[-*]\s+\[(.+?)\]\((?:<([^>]*)>|(\S+))\)\s*$/), detail = l.match(/^\s+[-*]\s+(Section|Why):\s*(.+)$/i);
    const url = link?.[2] ?? link?.[3] ?? "";
    if (link && HTTP.test(url)) out.push({ title: link[1].slice(0, 160), url: url.slice(0, 1000), section: "", why: "", status: "unverified" });
    else if (detail && out.length) out.at(-1)![detail[1].toLowerCase() as "section" | "why"] = detail[2].trim().slice(0, 500);
  }
  return out.slice(0, 8);
}

function readReview(items: string[]): Feedback | null {
  const all = (name: string) => items.filter((i) => i.startsWith(`${name}: `)).map((i) => i.slice(name.length + 2).slice(0, 700));
  const summary = all("Summary")[0];
  return summary ? { verdict: all("Result")[0] === "pass" ? "pass" : "revise", summary, strengths: [], improvements: all("Improve").map((title) => ({ title, detail: "" })), next_step: all("Next")[0] ?? "" } : null;
}
