"use client";
import { useEffect, useRef, useState } from "react";
import type { Decoy, OpenPuzzle } from "@/lib/puzzle";
import { Inline, Problem, Waiting } from "./bits";
import { send, useAction } from "./client";

type Result = { correct: boolean; right: number; short: boolean; decoys: Decoy[]; why?: string; answer: boolean; puzzle: OpenPuzzle };

/** Word blocks that are tapped into a sentence and dragged into order. Taking one out leaves a gap, and the next one goes there. */
export function PuzzleBoard({ id, index, puzzle }: { id: string; index: number; puzzle: OpenPuzzle }) {
  const [line, setLine] = useState<number[]>([]); // positions in the pile, so identical blocks stay apart
  const [at, setAt] = useState(0);
  const [result, setResult] = useState<Result>();
  const [asking, setAsking] = useState(false);
  const [drag, setDrag] = useState<{ block: number; left: number; top: number; width: number; height: number }>();
  const row = useRef<HTMLDivElement>(null);
  const moved = useRef(false); // the click that ends a drag must not take the block out
  const listening = useRef<AbortController>(undefined);
  useEffect(() => () => listening.current?.abort(), []);
  const move = (from: number, to: number) => {
    if (to === from || to < 0 || to >= line.length) return;
    const rest = line.filter((_, i) => i !== from);
    setLine([...rest.slice(0, to), line[from], ...rest.slice(to)]); setAt(line.length); setResult(undefined);
  };
  const latest = useRef(move);
  useEffect(() => { latest.current = move; });
  const { busy, error, run } = useAction();
  const now = result?.puzzle ?? puzzle;

  if (puzzle.solved || result?.correct) return <div className="review answer pass" role="status">
    <p className="sentence">{now.sentence}</p>
    {result?.why && <p>{result.why}</p>}
    {!!now.decoys?.length && <Decoys of={now.decoys} />}
  </div>;

  const put = (block: number) => { setLine([...line.slice(0, at), block, ...line.slice(at)]); setAt(at + 1); setResult(undefined); };
  const take = (place: number) => { setLine(line.filter((_, i) => i !== place)); setAt(place); setResult(undefined); };
  const grab = (e: React.PointerEvent<HTMLButtonElement>, block: number) => {
    if (!e.isPrimary || e.button) return;
    moved.current = false;
    const box = e.currentTarget.getBoundingClientRect(), { pointerId, clientX: x, clientY: y } = e;
    listening.current?.abort();
    const { signal } = (listening.current = new AbortController());
    // On the window, because a block that changes place on the page stops receiving its own events.
    addEventListener("pointermove", (m) => {
      if (m.pointerId !== pointerId || (!moved.current && Math.hypot(m.clientX - x, m.clientY - y) < 6)) return;
      moved.current = true;
      setDrag({ block, left: box.left + m.clientX - x, top: box.top + m.clientY - y, width: box.width, height: box.height });
      const slots = [...row.current!.querySelectorAll<HTMLElement>("[data-block]")];
      const before = slots.filter((s) => {
        const r = s.getBoundingClientRect();
        return s.dataset.block !== String(block) && (r.bottom < m.clientY || (r.top <= m.clientY && r.left + r.width / 2 < m.clientX));
      });
      latest.current(slots.findIndex((s) => s.dataset.block === String(block)), before.length);
    }, { signal });
    const drop = (end: PointerEvent) => { if (end.pointerId === pointerId) { listening.current?.abort(); setDrag(undefined); } };
    addEventListener("pointerup", drop, { signal });
    addEventListener("pointercancel", drop, { signal });
  };
  const check = (appeal = false) => run(async () => { setAsking(appeal); setResult(await send<Result>("POST", `/api/tasks/${id}/play`, { question: index, order: line.map((b) => puzzle.blocks[b]), appeal })); });
  const said = !result ? "" : result.why ? result.why : result.short ? "Right so far, but there's more to add."
    : result.right ? `The first ${result.right === 1 ? "block is" : `${result.right} blocks are`} right. Look again at the next one.` : "Look again at the first block.";

  return <div className="stack puzzle">
    <p className="soft small">Put the blocks in order. You may not need all of them. Drag a block in your sentence to move it.</p>
    <div className={`line${drag ? " dragging" : ""}`} ref={row} aria-label="Your sentence" role="group">
      {puzzle.start && <span className="given">{puzzle.start}</span>}
      {line.map((b, i) => <span key={b} className="slot">{at === i && at < line.length && <i className="caret" aria-hidden />}
        <button type="button" className={`block${result && i < result.right ? " right" : result && !result.why && i === result.right ? " wrong" : ""}${drag?.block === b ? " held" : ""}`} data-block={b} aria-label={`Take out ${puzzle.blocks[b]}`} aria-description="Left and right arrow keys move it" disabled={busy} onPointerDown={(e) => grab(e, b)}
          onKeyDown={(e) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by) { e.preventDefault(); move(i, i + by); } }} onClick={(e) => { if (!e.detail || !moved.current) take(i); }}>{puzzle.blocks[b]}</button></span>)}
      {!line.length && !puzzle.start && <span className="soft small">Tap a block to start</span>}
    </div>
    {drag && <span className="block lifted" aria-hidden style={{ left: drag.left, top: drag.top, width: drag.width, height: drag.height }}>{puzzle.blocks[drag.block]}</span>}
    <div className="pile" aria-label="Blocks" role="group">{puzzle.blocks.map((text, b) => <button type="button" key={b} className={`block${line.includes(b) ? " used" : ""}`} disabled={busy || line.includes(b)} onClick={() => put(b)}>{text}</button>)}</div>
    <div role="status">{result && <div className="review answer revise">
      <p>{said}</p>
      {!result.why && result.decoys.length > 0 && <Decoys of={result.decoys} />}
      {result.answer && now.sentence && <div className="stack tight"><p style={{ fontWeight: 550 }}>Here&apos;s the answer. Build it to finish.</p><p className="sentence">{now.sentence}</p></div>}
    </div>}
    {!result && puzzle.sentence && <div className="review answer revise"><p style={{ fontWeight: 550 }}>Here&apos;s the answer. Build it to finish.</p><p className="sentence">{puzzle.sentence}</p></div>}</div>
    <Problem>{error}</Problem>
    {busy ? <Waiting>{asking ? "Your tutor is checking your order" : "Checking"}</Waiting> : <div className="row">
      <button type="button" className="btn primary" disabled={!line.length} onClick={() => check()}>Check</button>
      {line.length > 0 && <button type="button" className="link" onClick={() => { setLine([]); setAt(0); setResult(undefined); }}>Clear</button>}
      {result && !result.why && !result.short && <button type="button" className="link" onClick={() => check(true)}>Mine is right too</button>}
    </div>}
  </div>;
}

const Decoys = ({ of }: { of: Decoy[] }) => <ul className="decoys">{of.map((d) => <li key={d.text}><strong>{d.text}:</strong> <Inline>{`${d.tempting} ${d.wrong}`}</Inline></li>)}</ul>;
