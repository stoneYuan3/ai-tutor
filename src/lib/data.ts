import type { Failed, Play, Puzzle } from "./puzzle";
import { accountsOn, currentUser } from "./context";
import { query, system, tx, type Query } from "./db";
import { addDays, nextStudyDates, rollForward, today } from "./schedule";

export type Resource = { title: string; url: string; section: string; why: string; status: "ok" | "unverified" | "dead" };
export type Feedback = { verdict: "pass" | "revise"; summary: string; strengths: string[]; improvements: { title: string; detail: string }[]; next_step: string; source?: string };
/** Feedback on one answer. `answer` is the text it was about. */
export type Check = { verdict: "pass" | "revise"; comment: string; improve: string; answer: string };
export type Draft = { answers?: string[]; work?: string; link?: string };
export type Task = {
  id: string; day_id: string; position: number; kind: "read" | "practice" | "build"; device: "any" | "laptop"; title: string; minutes: number; brief: string;
  lesson_topic: string | null; lesson: string | null; resources: Resource[]; look_for: string[]; criteria: string[]; questions: string[];
  draft: Draft; feedback: Feedback | null; checks: Record<number, Check>;
  /** By question, for readings: its puzzle, how that went, and its stars. */
  puzzles: Record<number, Puzzle | Failed>; plays: Record<number, Play>; stars: Record<number, number>; reviewed: boolean; scroll: number; done_at: string | null;
};
/** `date` is empty while the plan is off. */
export type Day = { id: string; plan_id: string; position: number; date: string | null; title: string; objective: string; intro: string; completed_on: string | null };
export type Focus = "practical" | "balanced" | "learning";
export type Plan = { id: string; title: string; summary: string; why: string; interest: string; focus: Focus; minutes_per_day: number; weekdays: number[]; active: boolean; status: "open" | "completed"; created_at: string };
export type Skill = { id: string; name: string; level: number; evidence: { note: string; date: string }[]; updated_at: string };
export type Settings = {
  name: string; instructions: string; language: string; timezone: string; minutes_per_day: number; weekdays: number[]; reminder_time: string; reminder_on: boolean;
  last_reminder: string; active_provider: string | null; github_token: string | null; web_search: boolean; search_backup: "off" | "deepseek" | "tavily"; search_key: string | null;
};

export const LEVELS = ["Introduced", "Practised", "Comfortable", "Solid"];
export { FOCUS } from "./labels";

export const getSettings = async () => (await query<Settings>(`select * from settings`))[0];
/** Who is signed in, for the sidebar and the profile page. There is no email without accounts. */
export async function getProfile() {
  const { name } = await getSettings();
  const [account] = accountsOn() ? await system.query<{ email: string; created_at: string }>(`select email, created_at from accounts where id = $1`, [await currentUser()]) : [];
  return { name, email: account?.email, since: account?.created_at, canSignOut: !!account || !!process.env.APP_PASSWORD };
}
export const getSkills = () => query<Skill>(`select * from skills order by level desc, updated_at desc`);
export const getTasks = (dayId: string) => query<Task>(`select * from tasks where day_id = $1 order by position`, [dayId]);
/** A day is started once something in it has been worked on or asked about. Those are never rewritten. */
export const startedDays = async (q: Query = query) => new Set((await q<{ day_id: string }>(
  `select distinct day_id from tasks where done_at is not null or feedback is not null or draft <> '{}'::jsonb or plays <> '{}'::jsonb or exists (select 1 from messages m where m.task_id = tasks.id)`)).map((r) => r.day_id));
/** The tasks they asked their tutor about, newest question first. */
export const recentQuestions = () => query<{ id: string; title: string }>(`select t.id, t.title from tasks t join (select task_id, max(id) as last from messages group by task_id) m on m.task_id = t.id order by m.last desc limit 6`);
export const getDays = (planId: string) => query<Day>(`select * from days where plan_id = $1 order by position`, [planId]);
export const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export async function getTask(id: string) {
  if (!isId(id)) return undefined;
  const [task] = await query<Task>(`select * from tasks where id = $1`, [id]);
  if (!task) return undefined;
  const [day] = await query<Day>(`select * from days where id = $1`, [task.day_id]);
  const [plan] = await query<Plan>(`select * from plans where id = $1`, [day.plan_id]);
  return { task, day, plan };
}

export type PlanSummary = Plan & { total: number; done: number };
export const getPlans = () => query<PlanSummary>(`select p.*, count(d.id)::int as total, count(d.completed_on)::int as done from plans p left join days d on d.plan_id = p.id group by p.id order by p.active desc, p.status = 'completed', p.created_at desc`);
/** For each changed plan: the change that can be undone next, and those that already were. */
export async function getChanges() {
  const changes = new Map<string, { undo?: string; undone: string[] }>();
  for (const v of await query<{ id: string; plan_id: string; undone: boolean }>(`select id, plan_id, undone_at is not null as undone from plan_versions order by number`)) {
    const plan = changes.get(v.plan_id) ?? { undone: [] };
    if (v.undone) plan.undone.push(v.id); else plan.undo = v.id;
    changes.set(v.plan_id, plan);
  }
  return changes;
}
export async function getPlan(id: string) {
  if (!isId(id)) return undefined;
  return (await query<Plan>(`select * from plans where id = $1`, [id]))[0];
}

/** Gives a plan's remaining days their dates, starting from today. */
export async function schedulePlan(id: string) {
  const { timezone } = await getSettings();
  const now = today(timezone);
  await tx(async (q) => {
    const [plan] = await q<Plan>(`select * from plans where id = $1 for update`, [id]);
    const days = await q<Day>(`select * from days where plan_id = $1 order by position`, [id]);
    const open = days.filter((d) => !d.completed_on);
    const start = days.some((d) => d.completed_on === now) ? addDays(now, 1) : now;
    const dates = plan.active ? nextStudyDates(start, open.length, plan.weekdays) : [];
    for (const [i, day] of open.entries()) await q(`update days set date = $2 where id = $1`, [day.id, dates[i] ?? null]);
  });
}

export async function setActive(id: string, active: boolean, timezone: string) {
  await query(`update settings set timezone = $1`, [timezone]);
  await query(`update plans set active = $2 where id = $1 and (status = 'open' or not $2)`, [id, active]);
  await schedulePlan(id);
}

export type ActivePlan = { plan: Plan; days: Day[]; now: string; current?: Day; next?: Day; finishedToday?: Day };

/** Plans that are on, or reached their last day today, after sliding any missed days forward. */
export async function getActivePlans(): Promise<ActivePlan[]> {
  const { timezone } = await getSettings();
  const now = today(timezone);
  const { plans, days } = await tx(async (q) => {
    const wanted = `(active or status = 'completed' and exists (select 1 from days x where x.plan_id = plans.id and x.completed_on = $1))`;
    const plans = await q<Plan>(`select * from plans where ${wanted} order by created_at`, [now]);
    let days = await q<Day>(`select * from days where plan_id in (select id from plans where ${wanted}) order by position`, [now]);
    for (const plan of plans.filter((p) => p.active)) {
      for (const moved of rollForward(days.filter((d) => d.plan_id === plan.id), now, plan.weekdays)) {
        await q(`update days set date = $2 where id = $1`, [moved.id, moved.date]);
        days = days.map((d) => (d.id === moved.id ? { ...d, date: moved.date } : d));
      }
    }
    return { plans, days };
  });
  return plans.map((plan) => {
    const own = days.filter((d) => d.plan_id === plan.id);
    const next = plan.active ? own.find((d) => !d.completed_on) : undefined;
    return { plan, days: own, now, next, current: next?.date && next.date <= now ? next : undefined, finishedToday: own.filter((d) => d.completed_on === now).at(-1) };
  });
}

export type TodayItem = { plan: { id: string; title: string }; day: { id: string; title: string; about: string; number: number }; total: number; tasks: Task[]; started: boolean; finished: boolean; next?: { id: string; title: string; date: string } };

/** What to study today, for each plan that is on. */
export async function getToday() {
  const active = await getActivePlans();
  const started = await startedDays();
  const items: TodayItem[] = [];
  const later: { plan: string; id: string; title: string; date: string }[] = [];
  for (const { plan, days, current, next, finishedToday } of active) {
    const day = current ?? finishedToday;
    if (day) items.push({
      plan: { id: plan.id, title: plan.title }, day: { id: day.id, title: day.title, about: day.intro || day.objective, number: day.position + 1 }, total: days.length,
      tasks: await getTasks(day.id), started: started.has(day.id), finished: !current, next: !current && next?.date ? { id: next.id, title: next.title, date: next.date } : undefined,
    });
    else if (next?.date) later.push({ plan: plan.title, id: next.id, title: next.title, date: next.date });
  }
  return { items, later, now: active[0]?.now ?? today((await getSettings()).timezone) };
}
