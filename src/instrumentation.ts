/** While the app runs on your own computer it checks every minute whether the morning reminder is due. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL) return;
  const { remindAll } = await import("./lib/reminders");
  const store = globalThis as unknown as { __reminder?: NodeJS.Timeout };
  clearInterval(store.__reminder);
  store.__reminder = setInterval(() => remindAll().catch((error) => console.warn("[morning]", error?.message ?? error)), 60_000);
  store.__reminder.unref();
}
