import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TaskView } from "@/components/task-view";
import { getTask } from "@/lib/data";
import { isPuzzle, openPuzzle } from "@/lib/puzzle";
import { needed } from "@/lib/puzzles";
import { query } from "@/lib/db";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await getTask((await params).id))?.task.title.replace(/`/g, "") }; }
export default async function TaskPage({ params }: Props) {
  const found = await getTask((await params).id);
  if (!found) notFound();
  const messages = await query<{ role: string; content: string }>(`select role, content from messages where task_id = $1 order by id`, [found.task.id]);
  const { puzzles, plays, puzzles_claimed: _, ...task } = found.task as typeof found.task & { puzzles_claimed: unknown };
  const open = Object.fromEntries(Object.entries(puzzles).flatMap(([i, p]) => (isPuzzle(p) ? [[i, openPuzzle(p, plays[Number(i)])]] : [])));
  const plain = { ...task, puzzles: open, making: needed(found.task).length > 0, done_at: found.task.done_at ? "yes" : null };
  return <TaskView key={plain.id} task={plain} day={found.day.title} messages={messages} />;
}
