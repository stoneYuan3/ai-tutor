import Link from "next/link";
import { kindLabel, Tick } from "@/components/bits";
import { DayButton, PrepareDay } from "@/components/today";
import { getActivePlan, getSettings, getTasks, type Task } from "@/lib/data";
import { formatDate } from "@/lib/schedule";

const sum = (tasks: Task[]) => tasks.reduce((n, t) => n + t.minutes, 0);

export default async function Today() {
  const settings = await getSettings();
  const active = await getActivePlan();

  if (!active) return (
    <div className="page stack wide">
      <div className="stack">
        <h1>{settings.active_provider ? "What do you want to get better at?" : "Learn like you have a senior engineer beside you"}</h1>
        <p className="soft">{settings.active_provider
          ? "Say how much time you have. You'll get a plan with a small, checkable milestone for each day."
          : "Start by connecting an AI model. You can use any provider, or a free model on your own computer, and switch whenever you like."}</p>
      </div>
      <div><Link className="btn primary" href={settings.active_provider ? "/new" : "/settings"}>{settings.active_provider ? "Create a plan" : "Connect a model"}</Link></div>
    </div>
  );

  const { plan, days, current, next, finishedToday, now } = active;
  const day = current ?? finishedToday;
  if (!day) return (
    <div className="page stack wide">
      <div className="stack"><p className="soft">{formatDate(now, "long")}</p><h1>Nothing to study today</h1>
        <p className="soft">Next is {next!.title}, on {formatDate(next!.date, "long")}.</p></div>
      <DayButton id={next!.id} action="start" working="Moving it to today">Do it today instead</DayButton>
    </div>
  );

  const tasks = await getTasks(day.id);
  const done = tasks.filter((t) => t.done_at);
  const following = tasks.find((t) => !t.done_at);
  return (
    <div className="page stack wide">
      <header className="stack">
        <p className="soft">{formatDate(now, "long")}, day {day.position + 1} of {days.length} in <Link href="/plan">{plan.title}</Link></p>
        <h1>{day.title}</h1>
        <p className="soft">{day.intro || day.objective}</p>
      </header>

      {!tasks.length ? <PrepareDay id={day.id} /> : <>
        <div className="stack tight">
          <div className="hour" aria-hidden>{tasks.map((t) => <span key={t.id} className={t.done_at ? "done" : ""} style={{ flexGrow: t.minutes }} />)}</div>
          <p className="soft small">{done.length === tasks.length ? `All ${sum(tasks)} minutes done` : `${sum(done)} of ${sum(tasks)} minutes done`}</p>
        </div>
        <ul className="list">{tasks.map((t) => (
          <li key={t.id}><Link className={`task${t.done_at ? " done" : ""}`} href={`/task/${t.id}`}>
            <Tick done={!!t.done_at} now={t === following} />
            <span><span className="task-title">{t.title}</span><br />
              <span className="soft small">{kindLabel[t.kind]}{t.device === "laptop" ? ", needs your laptop" : ""}{!t.done_at && t.feedback ? ", changes suggested" : ""}</span></span>
            <span className="soft small">{t.minutes} min</span>
          </Link></li>
        ))}</ul>
        {current && !tasks.some((t) => t.done_at || t.feedback) && tasks.some((t) => t.device === "laptop") &&
          <DayButton id={day.id} action="phone" working="Finding tasks that work on a phone">Away from your laptop? Swap for phone tasks</DayButton>}
        {!current && next && <div className="stack">
          <h2>That's today's work finished</h2>
          <p className="soft">Next is {next.title}, on {formatDate(next.date, "long")}.</p>
          <DayButton id={next.id} action="start" working="Moving it to today">Keep going today</DayButton>
        </div>}
      </>}
    </div>
  );
}
