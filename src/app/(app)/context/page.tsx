import type { Metadata } from "next";
import { ContextBox, ContextRow } from "@/components/context";
import { listDocuments, TOTAL_LIMIT } from "@/lib/documents";
export const metadata: Metadata = { title: "Context" };

export default async function Context() {
  const documents = await listDocuments();
  const some = documents.filter((d) => !d.everywhere);
  return <div className="page stack wide"><h1>Context</h1>
    <ContextBox items={documents.filter((d) => d.everywhere)} limit={TOTAL_LIMIT} title="About you" />
    {some.length > 0 && <section className="stack"><h2>Attached to chats</h2><p className="soft">These are only used in the chat you added them to, and in plans made there.</p><ul className="list">{some.map((d) => <ContextRow key={d.id} item={d} />)}</ul></section>}
  </div>;
}
