import Link from "next/link";
import type { TodayItem } from "@/lib/data";
import { partLabel, shareDone, starCount } from "@/lib/progress";
import { formatMinutes } from "@/lib/schedule";
import { Inline, kindLabel, Stars, Tick } from "./bits";

type Row = Pick<TodayItem["tasks"][number], "id" | "title" | "minutes" | "kind" | "device" | "done_at" | "feedback" | "questions" | "checks" | "stars">;

export function TaskList({ tasks }: { tasks: Row[] }) {
  const following = tasks.find((t) => !t.done_at);
  return <ul className="list">{tasks.map((t) => (
    <li key={t.id}><Link className={`task${t.done_at ? " done" : ""}`} href={`/task/${t.id}`}>
      <Tick done={!!t.done_at} part={shareDone(t) > 0} now={t === following} />
      <span><span className="task-title"><Inline>{t.title}</Inline></span><br />
        <span className="soft small">{kindLabel[t.kind]}{t.device === "laptop" ? ", needs your laptop" : ""}{partLabel(t) ? `, ${partLabel(t)}` : !t.done_at && (t.feedback || Object.keys(t.checks).length) ? ", changes suggested" : ""}{starCount(t) && <> <Stars {...starCount(t)!} short /></>}</span></span>
      <span className="soft small">{t.minutes} min</span>
    </Link></li>))}</ul>;
}

/** Names the plan first, then where it is today, so several to-do lists are easy to tell apart. */
export const PlanHead = ({ item: { plan, day, total } }: { item: TodayItem }) => <div className="plan-head">
  <h2><Link href={`/plans/${plan.id}`}>{plan.title}</Link></h2>
  <p><span className="soft">Day {day.number} of {total}:</span> {day.title}</p>
</div>;

const Bars = ({ items }: { items: TodayItem[] }) => <span className="hours" aria-hidden>{items.filter((i) => i.tasks.length).map((i) => (
  <span key={i.plan.id} className="hour" style={{ flexGrow: i.tasks.reduce((n, t) => n + t.minutes, 0) }}>{i.tasks.map((t) => <span key={t.id} className={t.done_at ? "done" : ""} style={{ flexGrow: t.minutes, ...(shareDone(t) > 0 && !t.done_at ? { background: `linear-gradient(to right, var(--accent) ${shareDone(t) * 100}%, var(--bar) 0)` } : {}) }} />)}</span>))}</span>;

/** One line above a new chat's message box that leads to the Today page. */
export function TodayStrip({ items }: { items: TodayItem[] }) {
  const tasks = items.flatMap((i) => i.tasks);
  const partly = tasks.filter((t) => !t.done_at && shareDone(t) > 0).length;
  return <Link className="today-strip" href="/today">
    <span className="row" style={{ justifyContent: "space-between" }}><span className="task-title">Today: {items.length > 1 ? `${items.length} plans` : items[0].day.title}</span>
      <span className="soft small">{tasks.length ? `${tasks.filter((t) => t.done_at).length} of ${tasks.length} tasks done${partly ? `, ${partly} partly` : ""}` : "Ready to start"}</span></span>
    {tasks.length > 0 && <Bars items={items} />}
  </Link>;
}

/** All of today's time, cut into tasks, with a wider gap between plans. */
export function Hours({ items }: { items: TodayItem[] }) {
  const tasks = items.flatMap((i) => i.tasks);
  const sum = (list: typeof tasks) => list.reduce((n, t) => n + t.minutes, 0);
  const total = sum(tasks), done = Math.round(tasks.reduce((n, t) => n + t.minutes * shareDone(t), 0));
  if (!tasks.length) return null;
  return <div className="stack tight">
    <Bars items={items} />
    <p className="soft small">{done === total ? `All ${formatMinutes(total)} done` : `${done ? formatMinutes(done) : "0"} of ${formatMinutes(total)} done`}{items.length > 1 ? ` across ${items.length} plans` : ""}</p>
  </div>;
}
