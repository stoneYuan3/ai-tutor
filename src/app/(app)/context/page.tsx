import type { Metadata } from "next";
import { AddContext, ContextRow } from "@/components/context";
import { listDocuments, READ_LIMIT } from "@/lib/documents";
export const metadata: Metadata = { title: "Context" };

export default async function Context() {
  const documents = await listDocuments();
  const always = documents.filter((d) => d.everywhere).reduce((n, d) => n + d.length, 0);
  return <div className="page stack wide">
    <header className="stack"><h1>Context</h1><p className="soft">Things your tutor should know: a résumé, course notes, a project brief. Add Markdown, text or PDF files, or paste text. Only the text is kept, and it's sent to your AI provider when it's used.</p>
      <AddContext /></header>
    {always > 60_000 && <p className="error">You have a lot of text switched on for every chat. Replies will be slower and cost more. Turn off what you don't need every time.</p>}
    {documents.length > 0 && <ul className="list">{documents.map((d) => <ContextRow key={d.id} item={d} limit={READ_LIMIT} />)}</ul>}
  </div>;
}
