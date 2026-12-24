"use client";
import { useState } from "react";
import type { Decoy, OpenPuzzle } from "@/lib/puzzle";
import { Inline, Problem, Waiting } from "./bits";
import { send, useAction } from "./client";

type Result = { correct: boolean; right: number; short: boolean; decoys: Decoy[]; why?: string; answer: boolean; puzzle: OpenPuzzle };

/** Word blocks that are tapped into a sentence. Taking one out leaves a gap, and the next one goes there. */
export function PuzzleBoard({ id, index, puzzle }: { id: string; index: number; puzzle: OpenPuzzle }) {
  const [line, setLine] = useState<number[]>([]); // positions in the pile, so identical blocks stay apart
  const [at, setAt] = useState(0);
  const [result, setResult] = useState<Result>();
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const now = result?.puzzle ?? puzzle;

  if (puzzle.solved || result?.correct) return <div className="review answer pass" role="status">
    <p className="sentence">{now.sentence}</p>
    {result?.why && <p>{result.why}</p>}
    {!!now.decoys?.length && <Decoys of={now.decoys} />}
  </div>;

  const put = (block: number) => { setLine([...line.slice(0, at), block, ...line.slice(at)]); setAt(at + 1); setResult(undefined); };
  const take = (place: number) => { setLine(line.filter((_, i) => i !== place)); setAt(place); setResult(undefined); };
  const check = (appeal = false) => run(async () => { setAsking(appeal); setResult(await send<Result>("POST", `/api/tasks/${id}/play`, { question: index, order: line.map((b) => puzzle.blocks[b]), appeal })); });
  const said = !result ? "" : result.why ? result.why : result.short ? "Right so far, but there's more to add."
    : result.right ? `The first ${result.right === 1 ? "block is" : `${result.right} blocks are`} right. Look again at the next one.` : "Look again at the first block.";

  return <div className="stack puzzle">
    <p className="soft small">Put the blocks in order. You may not need all of them.</p>
    <div className="line" aria-label="Your sentence" role="group">
      {puzzle.start && <span className="given">{puzzle.start}</span>}
      {line.map((b, i) => <span key={b} className="slot">{at === i && at < line.length && <i className="caret" aria-hidden />}
        <button type="button" className={`block${result && i < result.right ? " right" : result && !result.why && i === result.right ? " wrong" : ""}`} aria-label={`Take out ${puzzle.blocks[b]}`} disabled={busy} onClick={() => take(i)}>{puzzle.blocks[b]}</button></span>)}
      {!line.length && !puzzle.start && <span className="soft small">Tap a block to start</span>}
    </div>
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
