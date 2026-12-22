import type { Metadata } from "next";
import Link from "next/link";
import { getSkills, LEVELS } from "@/lib/data";
import { query } from "@/lib/db";
export const metadata: Metadata = { title: "Progress" };

export default async function Progress() {
  const skills = await getSkills();
  const plans = await query<{ id: string; title: string; status: string; total: number; done: number }>(`select p.id, p.title, p.status, count(d.id)::int as total, count(d.completed_on)::int as done from plans p join days d on d.plan_id = p.id group by p.id order by p.created_at desc`);
  return (
    <div className="page stack wide">
      <header className="stack"><h1>Progress</h1><p className="soft">Skills appear here once your tutor has seen them in work you submitted. A skill can rise one step a day at most.</p></header>
      {skills.length ? <ul className="list">{skills.map((s) => (
        <li key={s.id} className="day skill"><div><div className="level" aria-hidden>{LEVELS.map((l, i) => <i key={l} className={i < s.level ? "on" : ""} />)}</div><span className="soft small">{LEVELS[s.level - 1]}</span></div>
          <div><p className="day-title">{s.name}</p><p className="soft">{s.evidence.at(-1)?.note}</p></div></li>))}</ul>
        : <p>Submit your first task for review to start your record.</p>}
      {plans.length > 0 && <section className="stack"><h2>Plans</h2><ul className="list">{plans.map((p) => (
        <li key={p.id}><Link className="task" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }} href={p.status === "active" ? "/plan" : `/plan?id=${p.id}`}><span className="task-title">{p.title}</span><span className="soft small">{p.done} of {p.total} days</span></Link></li>))}</ul></section>}
    </div>
  );
}
