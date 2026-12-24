import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Inline, Tick, Stars } from "@/components/bits";
import { ChangeInChat, PlanSwitch, PlanTools } from "@/components/plans";
import { FOCUS, getActivePlans, getDays, getPlan, type Task } from "@/lib/data";
import { partLabel, starCount } from "@/lib/progress";
import { query } from "@/lib/db";
import { describeDays } from "@/lib/proposal";
import { formatDate, formatMinutes } from "@/lib/schedule";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await getPlan((await params).id))?.title }; }

export default async function PlanPage({ params }: Props) {
  await getActivePlans(); // moves missed days forward first
  const plan = await getPlan((await params).id);
  if (!plan) notFound();
  const days = await getDays(plan.id);
  const tasks = await query<{ id: string; day_id: string; title: string; done: boolean } & Pick<Task, "kind" | "questions" | "checks" | "stars" | "feedback" | "done_at">>(`select t.id, t.day_id, t.title, t.kind, t.questions, t.checks, t.stars, t.feedback, t.done_at, t.done_at is not null as done from tasks t join days d on d.id = t.day_id where d.plan_id = $1 order by t.position`, [plan.id]);
  const next = days.find((d) => !d.completed_on)?.id;
  return <div className="page stack wide">
    <header className="stack"><h1>{plan.title}</h1><p>{plan.summary}</p>{plan.why && <p className="soft">{plan.why}</p>}
      <p className="soft small">{FOCUS[plan.focus]}, {formatMinutes(plan.minutes_per_day)} a day, {describeDays(plan.weekdays)}</p></header>
    <div className="row">{plan.status === "completed" ? <p>You finished every day of this plan.</p> : <PlanSwitch id={plan.id} title={plan.title} active={plan.active} note="Switching it on schedules the remaining days from today" />}<ChangeInChat title={plan.title} /></div>
    <ol className="list">{days.map((d) => { const date = d.completed_on ?? d.date; return (
      <li key={d.id} className={`day${plan.active && d.id === next ? " current" : ""}`}>
        {date ? <time className="soft small" dateTime={date}>{formatDate(date)}</time> : <span className="soft small">Day {d.position + 1}</span>}
        <div><p className="day-title">{d.title}</p><p className="soft">{d.objective}</p>
          <ul className="small">{tasks.filter((t) => t.day_id === d.id).map((t) => <li key={t.id}><Link href={`/task/${t.id}`}><Inline>{t.title}</Inline></Link>{starCount(t) && <> <Stars {...starCount(t)!} short /></>}{partLabel(t) && <span className="soft">, {partLabel(t)}</span>}</li>)}</ul></div>
        <Tick done={!!d.completed_on} now={plan.active && d.id === next} />
      </li>); })}</ol>
    {plan.active && <p className="soft">Days you miss slide forward, so nothing becomes overdue.</p>}
    <PlanTools id={plan.id} started={tasks.some((t) => t.done)} />
  </div>;
}
