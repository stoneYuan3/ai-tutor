import type { Metadata } from "next";
import Link from "next/link";
import { ImportPlan, PlanSwitch } from "@/components/plans";
import { FOCUS, getPlans } from "@/lib/data";
import { describeDays } from "@/lib/proposal";
import { busiestDay, formatMinutes } from "@/lib/schedule";
export const metadata: Metadata = { title: "Plans" };

export default async function Plans() {
  const plans = await getPlans();
  const active = plans.filter((p) => p.active);
  return <div className="page stack wide">
    <header className="stack"><h1>Plans</h1><p className="soft">{plans.length ? "Switch on as many as you have time for. Plans that are off keep their progress." : "A plan splits a goal into one small milestone for each study day."}</p>
      <div className="row"><Link className="btn primary" href="/">Plan something in chat</Link><ImportPlan /></div></header>
    {plans.length > 0 && <ul className="list">{plans.map((p) => {
      const top = busiestDay(p, active);
      return <li key={p.id} className="plan-row">
        <div className="stack tight"><Link className="task-title" href={`/plans/${p.id}`}>{p.title}</Link><p className="soft small">{FOCUS[p.focus]}, {formatMinutes(p.minutes_per_day)} a day, {describeDays(p.weekdays)}</p>
          <div className="meter" role="img" aria-label={`${p.done} of ${p.total} days done`}><i style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} /></div></div>
        <div className="plan-side"><span className="soft small">{p.done} of {p.total} days</span>
          {p.status === "completed" ? <span className="small">Finished</span> : <PlanSwitch id={p.id} title={p.title} active={p.active} note={active.length && top ? `Would bring ${top.day}s to ${formatMinutes(top.minutes)}` : undefined} />}</div>
      </li>; })}</ul>}
  </div>;
}
