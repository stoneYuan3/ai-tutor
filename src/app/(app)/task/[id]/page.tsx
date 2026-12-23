import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TaskView } from "@/components/task-view";
import { getTask } from "@/lib/data";
import { query } from "@/lib/db";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await getTask((await params).id))?.task.title.replace(/`/g, "") }; }
export default async function TaskPage({ params }: Props) {
  const found = await getTask((await params).id);
  if (!found) notFound();
  const messages = await query<{ role: string; content: string }>(`select role, content from messages where task_id = $1 order by id`, [found.task.id]);
  const plain = { ...found.task, done_at: found.task.done_at ? "yes" : null };
  return <TaskView key={plain.id} task={plain} day={found.day.title} messages={messages} />;
}
