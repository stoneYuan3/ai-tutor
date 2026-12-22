/** Dates are plain YYYY-MM-DD strings in the learner's own time zone. */
export function today(timezone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function clock(timezone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone || undefined, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Study dates inside a calendar period, e.g. two weeks of weekdays. */
export function studyDates(start: string, periodDays: number, weekdays: number[]) {
  return Array.from({ length: periodDays }, (_, i) => addDays(start, i)).filter((d) => weekdays.includes(weekday(d)));
}

/** The next `count` study dates from `start` onwards. */
export function nextStudyDates(start: string, count: number, weekdays: number[]) {
  const out: string[] = [];
  const allowed = weekdays.length ? weekdays : [0, 1, 2, 3, 4, 5, 6];
  for (let d = start; out.length < count; d = addDays(d, 1)) if (allowed.includes(weekday(d))) out.push(d);
  return out;
}

type Day = { id: string; date: string; completed_on: string | null };

/** Missed a day? Slide what is left forward, so nothing piles up as overdue. */
export function rollForward(days: Day[], now: string, weekdays: number[]) {
  const open = days.filter((d) => !d.completed_on);
  if (!open.some((d) => d.date < now)) return [];
  const start = days.some((d) => d.completed_on === now) ? addDays(now, 1) : now;
  const dates = nextStudyDates(start, open.length, weekdays);
  return open.map((d, i) => ({ id: d.id, date: dates[i] })).filter((d, i) => d.date !== open[i].date);
}

export function formatDate(date: string, style: "long" | "short" = "short") {
  return new Intl.DateTimeFormat("en", style === "long"
    ? { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }
    : { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}
