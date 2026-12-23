import type { Metadata } from "next";
import Link from "next/link";
import { Hours, PlanHead, TaskList } from "@/components/task-list";
import { DayButton, PrepareDays } from "@/components/today";
import { getToday } from "@/lib/data";
import { formatDate } from "@/lib/schedule";

export const metadata: Metadata = { title: "Today" };

export default async function Today() {
  const { items, later, now } = await getToday();
  const waiting = items.filter((i) => !i.tasks.length).map((i) => i.day.id);
  return <div className="page stack wide">
    <header className="stack"><p className="soft">{formatDate(now, "long")}</p>
      <h1>{!items.length ? (later.length ? "Nothing to study today" : "No plan is switched on") : items.length === 1 ? items[0].day.title : "Today"}</h1>
      <Hours items={items} /></header>
    {!items.length && !later.length && <div className="stack"><p className="soft">Switch on a plan, or tell your tutor what you want to learn.</p><div className="row"><Link className="btn primary" href="/plans">See my plans</Link><Link className="btn" href="/">Plan something in chat</Link></div></div>}
    {items.map((i) => <section key={i.plan.id} className={`stack${items.length > 1 ? " plan-today" : ""}`}>
      <div className="stack tight">{items.length > 1 ? <PlanHead item={i} /> : <p className="soft small"><Link href={`/plans/${i.plan.id}`}>{i.plan.title}</Link>, day {i.day.number} of {i.total}</p>}<p className="soft">{i.day.about}</p></div>
      {i.tasks.length > 0 && <TaskList tasks={i.tasks} />}
      {!i.finished && !i.tasks.some((t) => t.done_at || t.feedback) && i.tasks.some((t) => t.device === "laptop") &&
        <DayButton id={i.day.id} action="phone" working="Finding tasks that work on a phone">Away from your laptop? Swap for phone tasks</DayButton>}
      {i.next && <div className="stack"><p className="soft">Finished for today. Next is {i.next.title}, on {formatDate(i.next.date, "long")}.</p><DayButton id={i.next.id} action="start" working="Moving it to today">Keep going today</DayButton></div>}
      {i.finished && !i.next && <p className="soft">That was the last day of this plan.</p>}
    </section>)}
    {waiting.length > 0 && <PrepareDays key={waiting.join()} ids={waiting} auto />}
    {later.map((l) => <div key={l.id} className="stack tight"><p className="soft">{l.plan} continues with {l.title} on {formatDate(l.date, "long")}.</p><DayButton id={l.id} action="start" working="Moving it to today">Do it today instead</DayButton></div>)}
  </div>;
}
