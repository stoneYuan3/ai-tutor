const paths = {
  attach: "M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.4 3.4 0 0 1 4.8 4.8L10 17a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4", context: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0", leave: "M10 5H5v14h5M14 8l4 4-4 4M18 12H9",
  stop: "M7 7h10v10H7z", retry: "M19 12a7 7 0 1 1-2-5l2 2M19 4v5h-5", edit: "M5 19l1-4L16 5l3 3L9 18z", copy: "M9 9h10v10H9zM5 15V5h10", trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", plus: "M12 5v14M5 12h14",
  chat: "M5 5h14v10H11l-4 4v-4H5z", send: "M12 19V5M6 11l6-6 6 6", down: "M7 10l5 5 5-5",
  today: "M4 12h16M4 7h16M4 17h9", plan: "M6 4v16M6 6h12l-3 4 3 4H6", progress: "M5 19v-5M12 19V9M19 19V5",
  settings: "M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4", check: "M5 12.5l4.5 4.5L19 7.5", theme: "M12 4a8 8 0 1 0 0 16zM12 4a8 8 0 0 1 0 16", close: "M6 6l12 12M18 6L6 18",
};
export function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
/** The first letter of a name or email. */
export const Avatar = ({ label }: { label: string }) => <span className="avatar" aria-hidden>{[...label.trim()][0]?.toUpperCase()}</span>;
export const Tick = ({ done, now }: { done: boolean; now?: boolean }) => (
  <span className={`tick${done ? " done" : now ? " now" : ""}`}>{done && <Icon name="check" size={14} />}<span className="sr">{done ? "Done" : "To do"}</span></span>
);
export const Waiting = ({ children }: { children: React.ReactNode }) => <div className="wait" role="status"><span className="pulse" /><span>{children}</span></div>;
export const Problem = ({ children }: { children?: string }) => (children ? <p className="error" role="alert">{children}</p> : null);
const Page = ({ children }: { children: string }) => (/^https?:/.test(children) ? <a href={children} target="_blank" rel="noreferrer">{children.replace(/^https?:\/\/(www\.)?/, "")}</a> : <>{children}</>);
/** What the tutor looked up for a reply, on GitHub or the web. */
export const Looked = ({ at, busy }: { at?: string[]; busy?: boolean }) => (!at ? null : busy ? <Waiting>{`Checking ${(at.at(-1) ?? "that").replace(/^https?:\/\//, "")}`}</Waiting>
  : at.length === 1 ? <p className="looked soft small">Checked <Page>{at[0]}</Page></p>
  : at.length ? <details className="looked soft small"><summary>Checked {at.length} things</summary><ul>{at.map((a) => <li key={a}><Page>{a}</Page></li>)}</ul></details> : null);
/** The pages a model's own search used. */
export const Sources = ({ pages }: { pages?: { title: string; url: string }[] }) => (pages?.length ? <details className="looked soft small"><summary>{pages.length === 1 ? "1 source" : `${pages.length} sources`} from the web</summary>
  <ul>{pages.map((p) => <li key={p.url}><a href={p.url} target="_blank" rel="noreferrer">{p.title}</a></li>)}</ul></details> : null);
export const kindLabel = { read: "Read", practice: "Practise", build: "Build" };
/** Short generated text: shows `code` and drops stray bold markers. */
export const Inline = ({ children }: { children: string }) => <>{children.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i} className="inline-code">{part}</code> : part.replace(/\*\*/g, "")))}</>;
