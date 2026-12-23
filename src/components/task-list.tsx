import Link from "next/link";
import type { TodayItem } from "@/lib/data";
import { formatMinutes } from "@/lib/schedule";
import { kindLabel, Tick } from "./bits";

type Row = Pick<TodayItem["tasks"][number], "id" | "title" | "minutes" | "kind" | "device" | "done_at" | "feedback">;

export function TaskList({ tasks }: { tasks: Row[] }) {
  const following = tasks.find((t) => !t.done_at);
  return <ul className="list">{tasks.map((t) => (
    <li key={t.id}><Link className={`task${t.done_at ? " done" : ""}`} href={`/task/${t.id}`}>
      <Tick done={!!t.done_at} now={t === following} />
      <span><span className="task-title">{t.title}</span><br />
        <span className="soft small">{kindLabel[t.kind]}{t.device === "laptop" ? ", needs your laptop" : ""}{!t.done_at && t.feedback ? ", changes suggested" : ""}</span></span>
      <span className="soft small">{t.minutes} min</span>
    </Link></li>))}</ul>;
}

/** All of today's time, cut into tasks, with a wider gap between plans. */
export function Hours({ items }: { items: TodayItem[] }) {
  const tasks = items.flatMap((i) => i.tasks);
  const sum = (list: typeof tasks) => list.reduce((n, t) => n + t.minutes, 0);
  const done = sum(tasks.filter((t) => t.done_at)), total = sum(tasks);
  if (!tasks.length) return null;
  return <div className="stack tight">
    <div className="hours" aria-hidden>{items.filter((i) => i.tasks.length).map((i) => (
      <div key={i.plan.id} className="hour" style={{ flexGrow: sum(i.tasks) }}>{i.tasks.map((t) => <span key={t.id} className={t.done_at ? "done" : ""} style={{ flexGrow: t.minutes }} />)}</div>))}</div>
    <p className="soft small">{done === total ? `All ${formatMinutes(total)} done` : `${done ? formatMinutes(done) : "0"} of ${formatMinutes(total)} done`}{items.length > 1 ? ` across ${items.length} plans` : ""}</p>
  </div>;
}
