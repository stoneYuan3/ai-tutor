import { getDays, getPlan, type Task } from "@/lib/data";
import { query } from "@/lib/db";
import { route, UserError } from "@/lib/errors";
import { exportPlan } from "@/lib/plan-file";

/** Downloads a plan as Markdown. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const plan = await getPlan((await params).id);
  if (!plan) throw new UserError("That plan no longer exists.", 404);
  const tasks = await query<Task>(`select t.* from tasks t join days d on d.id = t.day_id where d.plan_id = $1 order by t.position`, [plan.id]);
  const days = (await getDays(plan.id)).map((d) => ({ ...d, tasks: tasks.filter((t) => t.day_id === d.id).map((t) => ({ ...t, done: !!t.done_at })) }));
  const name = plan.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "plan";
  return new Response(exportPlan({ ...plan, days }, new URL(request.url).searchParams.get("progress") === "1"), { headers: {
    "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store",
    "Content-Disposition": `attachment; filename="plan.md"; filename*=UTF-8''${encodeURIComponent(name)}.plan.md`,
  } });
});
