"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Check, Draft, Task } from "@/lib/data";
import { passedQuestions } from "@/lib/progress";
import { Icon, Inline, kindLabel, Looked, Looking, Problem, Sources, Waiting } from "./bits";
import { send, stream, useAction } from "./client";
import { parseReply } from "@/lib/proposal";
import { Prose } from "./prose";

type Message = { role: string; content: string };

export function TaskView({ task, day, messages }: { task: Task; day: string; messages: Message[] }) {
  const [asking, setAsking] = useState(false);
  const [draft, setDraft] = useState("");
  const [pick, setPick] = useState<{ text: string; x: number; y: number }>();
  const opener = useRef<HTMLButtonElement>(null);
  const openTutor = () => { showTutor(true); setAsking(true); };
  const closeTutor = () => { if (matchMedia("(min-width: 68.01rem)").matches) showTutor(false); setAsking(false); requestAnimationFrame(() => opener.current?.focus({ preventScroll: true })); };
  // Links under "Task questions" open the conversation too.
  const wanted = useSearchParams().has("ask");
  useEffect(() => { if (wanted) { openTutor(); history.replaceState(null, "", location.pathname); } }, [wanted]);
  const article = useRef<HTMLDivElement>(null);

  // Come back to where you stopped reading, on any device.
  useEffect(() => {
    const height = () => document.documentElement.scrollHeight - innerHeight;
    if (task.scroll > 0.02 && !task.done_at) scrollTo(0, task.scroll * height());
    let timer: ReturnType<typeof setTimeout>, last = task.scroll;
    const save = () => { clearTimeout(timer); timer = setTimeout(() => {
      const at = height() > 0 ? Math.min(1, Math.max(0, scrollY / height())) : 0;
      if (Math.abs(at - last) > 0.01) { last = at; send("PATCH", `/api/tasks/${task.id}`, { scroll: at }).catch(() => {}); }
    }, 800); };
    addEventListener("scroll", save, { passive: true });
    return () => { clearTimeout(timer); removeEventListener("scroll", save); };
  }, []);

  // Select any passage to ask about it.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const look = () => { clearTimeout(timer); timer = setTimeout(() => {
      const s = getSelection(), text = s?.toString().trim() ?? "";
      if (!s?.rangeCount || text.length < 3 || !article.current?.contains(s.anchorNode) || (document.activeElement?.matches("textarea, input") && article.current.contains(document.activeElement))) return setPick(undefined);
      const box = s.getRangeAt(0).getBoundingClientRect();
      setPick({ text: text.slice(0, 1500), x: Math.min(innerWidth - 90, Math.max(90, box.left + box.width / 2)) + scrollX, y: box.bottom + scrollY });
    }, 250); };
    document.addEventListener("selectionchange", look);
    return () => { clearTimeout(timer); document.removeEventListener("selectionchange", look); };
  }, []);

  return (
    <div className="page split">
      <div className="main-col stack wide" ref={article}>
        <header className="stack">
          <p className="soft"><Link href="/today">{day}</Link></p>
          <h1><Inline>{task.title}</Inline></h1>
          <div className="row soft small" style={{ justifyContent: "space-between" }}><span>{kindLabel[task.kind]}, about {task.minutes} minutes</span><TextSize /></div>
        </header>
        <Prose>{task.brief}</Prose>
        {task.look_for.length > 0 && <section className="stack"><h2>Keep in mind while you read</h2><ul className="points">{task.look_for.map((l) => <li key={l}><Inline>{l}</Inline></li>)}</ul></section>}
        {task.resources.length > 0 && <section className="stack"><h2>Reading</h2><ul className="list">{task.resources.map((r) => (
          <li key={r.url} className="source">
            {r.status === "dead" ? <><span>{r.title}</span><span className="soft small">This page couldn't be found. <a href={`https://duckduckgo.com/?q=${encodeURIComponent(r.title)}`} target="_blank" rel="noreferrer">Search for it</a></span></>
              : <><a href={r.url} target="_blank" rel="noreferrer">{r.title}</a>{r.section && <span>{r.section}</span>}{r.why && <span className="soft">{r.why}</span>}
                {r.status === "unverified" && <span className="soft small">This link couldn't be checked, so it may not open.</span>}</>}
          </li>))}</ul></section>}
        {task.lesson_topic && <Lesson id={task.id} topic={task.lesson_topic} saved={task.lesson} />}
        {task.criteria.length > 0 && <section className="stack"><h2>Done when</h2><ul className="points">{task.criteria.map((c) => <li key={c}><Inline>{c}</Inline></li>)}</ul></section>}
        <Submit task={task} />
      </div>
      {pick && <button className="quote-btn" style={{ left: pick.x, top: pick.y }} onPointerDown={(e) => e.preventDefault()} onClick={() => {
        setDraft(`> ${pick.text.replace(/\n+/g, "\n> ")}\n\n`); openTutor(); setPick(undefined); getSelection()?.removeAllRanges();
      }}>Ask about this</button>}
      <button className="btn ask-open" ref={opener} onClick={openTutor}>Ask your tutor</button>
      <Ask id={task.id} initial={messages} open={asking} close={closeTutor} draft={draft} setDraft={setDraft} />
    </div>
  );
}

/** On a wide screen the tutor sits beside the task. Closing it there is remembered on this device. */
function showTutor(show: boolean) {
  if (show) delete document.documentElement.dataset.tutor; else document.documentElement.dataset.tutor = "closed";
  try { if (show) localStorage.removeItem("tutor"); else localStorage.tutor = "closed"; } catch {}
}

function TextSize() {
  const change = (by: number) => {
    const root = document.documentElement;
    const next = Math.min(1.4, Math.max(0.85, Number(root.style.getPropertyValue("--scale") || 1) + by)).toFixed(2);
    root.style.setProperty("--scale", next);
    try { localStorage.scale = next; } catch {}
  };
  return <span className="row"><button className="link" onClick={() => change(-0.1)}>Smaller text</button><button className="link" onClick={() => change(0.1)}>Larger text</button></span>;
}

function Lesson({ id, topic, saved }: { id: string; topic: string; saved: string | null }) {
  const [text, setText] = useState(saved ?? "");
  const { busy, error, run } = useAction();
  const asked = useRef(!!saved);
  const write = () => run(async () => { setText(""); await stream(`/api/tasks/${id}/lesson`, {}, setText); }, false);
  useEffect(() => { if (!asked.current) { asked.current = true; write(); } }, []);
  return <section className="stack" aria-busy={busy}>
    <h2>{topic}</h2>
    {text && <Prose>{text}</Prose>}
    {busy && <Waiting>{text ? "Still writing" : "Writing this lesson for you"}</Waiting>}
    {error && <><Problem>{error}</Problem><div><button className="btn" onClick={write}>Try again</button></div></>}
  </section>;
}

/** The latest text of each task in this tab, so going back to a page never shows an older copy. */
const kept = new Map<string, Draft>();

/** Keeps what they type. It's saved a moment after they stop, and right away when they leave the page or the app. */
function useDraft(task: Task) {
  const [draft, setDraft] = useState<Draft>(() => { const from = kept.get(task.id) ?? task.draft; return { answers: task.questions.map((_, i) => from.answers?.[i] ?? ""), work: from.work ?? "", link: from.link ?? "" }; });
  const [state, setState] = useState<"" | "saving" | "saved" | "failed">("");
  const latest = useRef(draft), saved = useRef(JSON.stringify(draft)), retry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = async (leaving = false): Promise<boolean> => {
    clearTimeout(retry.current);
    const body = JSON.stringify(latest.current);
    if (body === saved.current) return true;
    try {
      await send("PATCH", `/api/tasks/${task.id}`, { draft: latest.current }, { keepalive: leaving && body.length < 20_000 });
      saved.current = body;
      if (body === JSON.stringify(latest.current)) setState("saved");
      return true;
    } catch { setState("failed"); retry.current = setTimeout(save, 5000); return false; }
  };
  const change = (next: Partial<Draft>) => { latest.current = { ...latest.current, ...next }; kept.set(task.id, latest.current); setDraft(latest.current); setState("saving"); };
  useEffect(() => { const timer = setTimeout(save, 800); return () => clearTimeout(timer); }, [draft]);
  useEffect(() => {
    const leave = () => { if (document.visibilityState === "hidden") save(true); }, back = () => { save(); };
    document.addEventListener("visibilitychange", leave); addEventListener("pagehide", leave); addEventListener("online", back);
    return () => { document.removeEventListener("visibilitychange", leave); removeEventListener("pagehide", leave); removeEventListener("online", back); save(true).then(() => clearTimeout(retry.current)); };
  }, []);
  return { draft, change, save, state };
}

const Saved = ({ state }: { state: string }) => <span className={state === "failed" ? "error small" : "soft small"} role="status">{{ saving: "Saving", saved: "Saved", failed: "Not saved yet. Trying again" }[state] ?? ""}</span>;

function CheckResult({ check, stale }: { check: Check; stale?: boolean }) {
  return <div className={`review answer ${check.verdict}`} role="status">
    <h3>{check.verdict === "pass" ? "This answer passes" : "Not there yet"}{stale && <span className="soft small">, before your latest edit</span>}</h3>
    <Prose compact>{check.comment}</Prose>
    {check.improve && <div className="stack tight"><p style={{ fontWeight: 550 }}>{check.verdict === "pass" ? "To make it sharper" : "Think about this"}</p><Prose compact>{check.improve}</Prose></div>}
  </div>;
}

/** One question with its own feedback. */
function Question({ task, index, value, onChange, save, state, optional }: { task: Task; index: number; value: string; onChange: (value: string) => void; save: () => Promise<boolean>; state: string; optional: boolean }) {
  const { busy, error, run } = useAction();
  const check = task.checks[index], stale = !!check && check.answer !== value.trim(), q = task.questions[index];
  return <div className="stack question">
    <div className="field"><label htmlFor={`q${index}`}><Inline>{q}</Inline></label>
      <textarea id={`q${index}`} value={value} onChange={(e) => onChange(e.target.value)} /></div>
    {check && !busy && <CheckResult check={check} stale={stale} />}
    <Problem>{error}</Problem>
    {busy ? <Waiting>Your tutor is reading this answer</Waiting> : <div className="row">
      <button type="button" className={check && !stale ? "link" : `btn${optional ? "" : " primary"}`} disabled={!value.trim()} aria-label={`${check ? "Check again" : "Get feedback"}: ${q}`}
        onClick={() => run(async () => { await save(); await send("POST", `/api/tasks/${task.id}/check`, { question: index, answer: value }); })}>{check ? "Check again" : "Get feedback"}</button>
      <Saved state={state} /></div>}
  </div>;
}

function Submit({ task }: { task: Task }) {
  const { draft, change, save, state } = useDraft(task);
  const [edited, setEdited] = useState<number | "work">();
  const { busy, error, run } = useAction();
  const result = useRef<HTMLDivElement>(null);
  const hands = task.kind !== "read", asks = task.questions.length > 0;

  const submit = async () => { if (await run(() => send("POST", `/api/tasks/${task.id}/submit`, draft))) setTimeout(() => result.current?.scrollIntoView({ block: "start" }), 300); };
  const mark = (done: boolean) => run(async () => {
    if (!(await save())) throw new Error("Your latest text couldn't be saved, so nothing was changed. Check your connection and try again.");
    await send("PATCH", `/api/tasks/${task.id}`, { done });
  });
  const f = task.feedback, passed = passedQuestions(task);
  const review = f && <div ref={result} className={`review ${f.verdict}`} style={{ scrollMarginTop: "calc(1.5rem + env(safe-area-inset-top))" }}>
      <div className="stack tight"><h2>{f.verdict === "pass" ? "This passes" : "Not there yet"}</h2><p><Inline>{f.summary}</Inline></p></div>
      {f.strengths.length > 0 && <div className="stack tight"><h3 style={{ fontSize: "1rem" }}>What works</h3><ul className="points">{f.strengths.map((s) => <li key={s}><Inline>{s}</Inline></li>)}</ul></div>}
      {f.improvements.length > 0 && <div className="stack tight"><h3 style={{ fontSize: "1rem" }}>What to improve</h3><div className="stack">{f.improvements.map((i) => <div key={i.title}><p style={{ fontWeight: 550 }}><Inline>{i.title}</Inline></p><Prose compact>{i.detail}</Prose></div>)}</div></div>}
      <div className="stack tight"><h3 style={{ fontSize: "1rem" }}>Do this next</h3><p><Inline>{f.next_step}</Inline></p></div>
      {f.source && <p className="soft small">Reviewed: {f.source}</p>}
    </div>;
  const questions = asks && <section className="stack wide">
    <div className="row" style={{ justifyContent: "space-between" }}><h2>{hands ? "Questions" : "Check your understanding"}</h2>{passed > 0 && <span className="soft small" role="status">{passed} of {task.questions.length} passed</span>}</div>
    {task.questions.map((q, i) => <Question key={q} task={task} index={i} value={draft.answers![i]} optional={hands} save={() => save()} state={edited === i ? state : ""}
      onChange={(value) => { setEdited(i); change({ answers: draft.answers!.map((a, j) => (j === i ? value : a)) }); }} />)}</section>;

  return <section className="stack wide">
    {review && (!hands && asks && Object.keys(task.checks).length > 0 ? <details><summary className="soft">Earlier feedback on all your answers</summary><div style={{ marginTop: "1rem" }}>{review}</div></details> : review)}

    {task.done_at && <>
      <YourWork task={task} draft={draft} />
      <Problem>{error}</Problem>
      <div className="row"><p>This task is done.</p><button className="link" disabled={busy} onClick={() => mark(false)}>Reopen it</button><Link className="btn" href="/today">Back to today</Link></div></>}
    {!task.done_at && <>
      {questions}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {(hands || !asks) && <h2>{f ? "Submit again" : hands ? "Submit your work" : "Check your understanding"}</h2>}
        {hands && <><div className="field"><label htmlFor="link">GitHub link</label><p className="soft small" id="link-help">A repository or branch to review its files as they are now, or a pull request, commit or file.</p>
            <input id="link" type="url" aria-describedby="link-help" value={draft.link} onChange={(e) => { setEdited("work"); change({ link: e.target.value }); }} placeholder="https://github.com/…" /></div></>}
        {(hands || !asks) && <div className="field"><label htmlFor="work">{hands ? "Code or notes" : "What did you take away from this?"}</label>
            <textarea id="work" className={hands ? "code-input" : ""} value={draft.work} onChange={(e) => { setEdited("work"); change({ work: e.target.value }); }} placeholder={hands ? "Paste code here if it isn't on GitHub, or explain a decision you made" : ""} /></div>}
        <Problem>{error}</Problem>
        {busy ? <Waiting>One moment</Waiting> : <div className="row">{(hands || !asks) && <button className="btn primary">{hands && asks ? "Get feedback on your work" : "Get feedback"}</button>}
          <button type="button" className="link" onClick={() => mark(true)}>{!hands && asks && passed ? "Mark the rest done without feedback" : "Mark done without feedback"}</button><Saved state={edited === "work" ? state : ""} /></div>}
      </form></>}
  </section>;
}

/** What they wrote, still there once the task is done. */
function YourWork({ task, draft }: { task: Task; draft: Draft }) {
  const answered = task.questions.map((q, i) => ({ q, answer: draft.answers?.[i]?.trim(), check: task.checks[i] })).filter((a) => a.answer);
  if (!answered.length && !draft.work?.trim() && !draft.link?.trim()) return null;
  return <section className="stack wide"><h2>{answered.length && !draft.work?.trim() && !draft.link?.trim() ? "Your answers" : "Your work"}</h2>
    {draft.link?.trim() && <p style={{ overflowWrap: "anywhere" }}>{/^https?:/.test(draft.link) ? <a href={draft.link} target="_blank" rel="noreferrer">{draft.link}</a> : draft.link}</p>}
    {draft.work?.trim() && <p className="written">{draft.work}</p>}
    {answered.map(({ q, answer, check }) => <div className="stack question" key={q}><h3><Inline>{q}</Inline></h3><p className="written">{answer}</p>{check && <CheckResult check={check} stale={check.answer !== answer} />}</div>)}
  </section>;
}

function Answer({ content, live }: { content: string; live: boolean }) {
  const { text, looked, looking, sources } = parseReply(content);
  return <div className="stack"><Looked at={looked} />{text && <Prose compact>{text}</Prose>}<Looking at={looking} live={live} /><Sources pages={sources} /></div>;
}

function Ask({ id, initial, open, close, draft, setDraft }: { id: string; initial: Message[]; open: boolean; close: () => void; draft: string; setDraft: (d: string) => void }) {
  const [messages, setMessages] = useState(initial);
  const { busy, error, run } = useAction();
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { end.current?.scrollTo(0, end.current.scrollHeight); }, [messages, open, error]);
  useEffect(() => { if (open || draft.startsWith(">")) { input.current?.focus(); input.current?.setSelectionRange(1e6, 1e6); } }, [open, draft.startsWith(">")]);
  const ask = async () => {
    const question = draft.trim();
    if (!question || busy) return;
    const before = messages;
    setDraft("");
    setMessages([...before, { role: "user", content: question }]);
    const ok = await run(() => stream(`/api/tasks/${id}/chat`, { message: question }, (content) => setMessages([...before, { role: "user", content: question }, { role: "assistant", content }]))); // also refreshes the sidebar
    if (!ok) { setMessages(before); setDraft(question); }
  };
  return <aside className={`ask${open ? " open" : ""}`} aria-label="Ask your tutor">
    <header><h2>Ask your tutor</h2><button type="button" className="icon-btn ask-close" onClick={close} title="Close" aria-label="Close"><Icon name="close" /></button></header>
    <div className="talk" ref={end} aria-live="polite">
      {!messages.length && <p className="soft">Stuck, or curious? You'll get a hint first. Select any text on the page to ask about it. I can also read your code on GitHub.</p>}
      {messages.map((m, i) => (m.role === "user" ? <p className="you" key={i}>{m.content}</p> : <Answer key={i} content={m.content} live={busy && i === messages.length - 1} />))}
      {busy && messages.at(-1)?.role === "user" && <Waiting>Thinking</Waiting>}
    </div>
    <form onSubmit={(e) => { e.preventDefault(); ask(); }}>
      <Problem>{error}</Problem>
      <label className="sr" htmlFor="ask">Your question</label>
      <textarea id="ask" ref={input} rows={2} value={draft} placeholder="Ask a question" onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); ask(); } }} />
      <button className="btn primary" disabled={busy || !draft.trim()}>Ask</button>
    </form>
  </aside>;
}
