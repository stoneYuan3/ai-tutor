import type { Metadata } from "next";
import Link from "next/link";
import { Tick } from "@/components/bits";
import { PlanActions } from "@/components/plan-form";
import { getActivePlan, getDays, type Plan as PlanRow } from "@/lib/data";
import { query } from "@/lib/db";
import { formatDate } from "@/lib/schedule";
export const metadata: Metadata = { title: "Plan" };

export default async function Plan({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const active = id ? undefined : await getActivePlan();
  const plan = active?.plan ?? (await query<PlanRow>(id ? `select * from plans where id::text = $1` : `select * from plans where status = 'completed' order by created_at desc limit 1`, id ? [id] : []))[0];
  if (!plan) return <div className="page stack wide"><div className="stack"><h1>No plan yet</h1><p className="soft">A plan splits a goal into one small milestone per study day.</p></div><div><Link className="btn primary" href="/new">Create a plan</Link></div></div>;
  const days = active?.days ?? (await getDays(plan.id));
  const tasks = await query<{ id: string; day_id: string; title: string }>(`select t.id, t.day_id, t.title from tasks t join days d on d.id = t.day_id where d.plan_id = $1 order by t.position`, [plan.id]);
  const isCurrent = plan.status === "active";
  return (
    <div className="page stack wide">
      <header className="stack"><h1>{plan.title}</h1><p>{plan.summary}</p>{plan.why && <p className="soft">{plan.why}</p>}
        {plan.status === "completed" && <p>You finished every day of this plan.</p>}</header>
      {isCurrent ? <PlanActions /> : <div><Link className="btn primary" href="/new">Create a new plan</Link></div>}
      <ol className="list">{days.map((d) => (
        <li key={d.id} className={`day${isCurrent && d.id === active?.next?.id ? " current" : ""}`}>
          <time className="soft small" dateTime={d.completed_on ?? d.date}>{formatDate(d.completed_on ?? d.date)}</time>
          <div><p className="day-title">{d.title}</p><p className="soft">{d.objective}</p>
            <ul className="small">{tasks.filter((t) => t.day_id === d.id).map((t) => <li key={t.id}><Link href={`/task/${t.id}`}>{t.title}</Link></li>)}</ul></div>
          <Tick done={!!d.completed_on} now={isCurrent && d.id === active?.next?.id} />
        </li>))}</ol>
      {isCurrent && <p className="soft">Days you miss slide forward, so nothing becomes overdue. <Link href="/new">Create a different plan</Link></p>}
    </div>
  );
}
