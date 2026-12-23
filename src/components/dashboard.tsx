import Link from "next/link";
import type { getToday, PlanSummary } from "@/lib/data";
import { formatDate, formatMinutes } from "@/lib/schedule";
import { PlanSwitch } from "./plans";
import { Hours, TaskList } from "./task-list";
import { PrepareDays } from "./today";

/** What a new chat shows before the first message: today's work, as if the tutor had just said it. */
export function Dashboard({ today, plans }: { today: Awaited<ReturnType<typeof getToday>>; plans: PlanSummary[] }) {
  const { items, later, now } = today;
  const waiting = items.filter((i) => !i.tasks.length);
  const off = plans.filter((p) => !p.active && p.status === "open");
  if (!items.length && !later.length) return <div className="stack wide">
    <h1>Your plans are switched off</h1>
    <ul className="list">{off.slice(0, 5).map((p) => <li key={p.id} className="dash-off"><Link className="task-title" href={`/plans/${p.id}`}>{p.title}</Link><PlanSwitch id={p.id} title={p.title} active={false} note={`${formatMinutes(p.minutes_per_day)} a day`} /></li>)}</ul>
  </div>;
  return <div className="stack wide">
    <header className="stack"><p className="soft">{formatDate(now, "long")}</p>
      <h1>{!items.length ? "Nothing to study today" : items.every((i) => i.finished) ? "Today's work is finished" : "Here's today"}</h1><Hours items={items} /></header>
    {items.map((i) => <section key={i.plan.id} className="stack dash-plan">
      <div className="dash-head"><h2>{i.day.title}</h2><p className="soft small"><Link href={`/plans/${i.plan.id}`}>{i.plan.title}</Link>, day {i.day.number} of {i.total}</p></div>
      {i.tasks.length > 0 && <TaskList tasks={i.tasks} />}
    </section>)}
    {waiting.length > 0 && <PrepareDays key={waiting.map((i) => i.day.id).join()} ids={waiting.map((i) => i.day.id)} />}
    {later.length > 0 && <p className="soft small">{later.map((l) => `${l.plan} continues on ${formatDate(l.date, "long")}.`).join(" ")}</p>}
  </div>;
}
