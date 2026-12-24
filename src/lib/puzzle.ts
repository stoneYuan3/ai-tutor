/** Word-block puzzles: the shapes, the checks that need no AI, and the marking. */
export type Kind = "term" | "verb" | "connector";
export type Decoy = { text: string; kind: Kind; tempting: string; wrong: string };
export type Drafted = { question: string; start: string; sentence: string; blocks: { text: string; kind: Kind }[]; decoys: Decoy[]; also: string[][]; explain: string };
/** `blocks` are shuffled, decoys included. `accepted` holds every right order, the intended one first. */
export type Puzzle = { question: string; start: string; sentence: string; blocks: string[]; accepted: string[][]; decoys: Decoy[]; explain: string };
/** A puzzle that couldn't be made yet, with what was wrong with it. */
export type Failed = { failed: number; problems: string[] };
export type Play = { tries: number; solved?: boolean };
/** What the page gets. The answer is only in it once it's solved, or after enough tries. */
export type OpenPuzzle = Pick<Puzzle, "question" | "start" | "blocks" | "explain"> & { tries: number; solved: boolean; sentence?: string; decoys?: Decoy[] };

export const TRIES = 3, MAX_ATTEMPTS = 2;
export const isPuzzle = (p?: Puzzle | Failed): p is Puzzle => !!p && !("failed" in p);
export const openPuzzle = (p: Puzzle, play?: Play): OpenPuzzle => ({
  question: p.question, start: p.start, blocks: p.blocks, explain: p.explain, tries: play?.tries ?? 0, solved: !!play?.solved,
  ...(play?.solved || (play?.tries ?? 0) >= TRIES ? { sentence: p.sentence } : {}), ...(play?.solved ? { decoys: p.decoys } : {}),
});

const words = (text: string) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}\s'./_#:@+-]/gu, " ").replace(/[.:](?=\s|$)/g, " ").split(/\s+/).filter(Boolean);
export const plain = (blocks: string[]) => words(blocks.join(" ")).join(" ");
const tidy = (text: string) => text.trim().replace(/\s+/g, " ").replace(/^[,;:]+\s*|[,;:]+$|(?<=\w)\.$/g, "");
/** Only names keep their capitals. A capital at the start would show which block comes first. */
const lower = (text: string, kind: Kind) => (kind !== "term" && /^[A-Z][a-z']*(\s|$)/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

const SMALL = new Set("a an the and or but so then than that which who whose when while where because if as of to in on at for from with without by into onto over under it its they their this these those is are was were be been has have does do not instead per each every".split(" "));
const EDGES = (text: string) => { const w = words(text); return [w[0], w.at(-1)!]; };

/** Whether `order` only uses blocks from the pile, and no more often than they're there. */
export function drawnFrom(order: string[], pile: string[]) {
  const left = [...pile];
  return order.every((b) => { const at = left.indexOf(b); if (at >= 0) left.splice(at, 1); return at >= 0; });
}

/** Cleans up what the model sent and lists everything that breaks the rules. */
export function lint(raw: Drafted): { puzzle: Drafted; problems: string[] } {
  const puzzle: Drafted = {
    ...raw, start: raw.start.trim(),
    blocks: raw.blocks.map((b) => ({ ...b, text: lower(tidy(b.text), b.kind) })).filter((b) => b.text),
    decoys: raw.decoys.map((d) => ({ ...d, text: lower(tidy(d.text), d.kind) })).filter((d) => d.text),
  };
  const { blocks, decoys } = puzzle, problems: string[] = [];
  const of = (kind: Kind) => blocks.filter((b) => b.kind === kind);
  const terms = new Set(of("term").map((b) => b.text.toLowerCase()));
  if (plain([puzzle.start, ...blocks.map((b) => b.text)]) !== plain([puzzle.sentence])) problems.push(`The start and the blocks in order must spell the sentence exactly. They spell "${[puzzle.start, ...blocks.map((b) => b.text)].join(" ").trim()}".`);
  const total = blocks.length + decoys.length;
  if (total < 8 || total > 15) problems.push(`There are ${total} blocks, decoys included. Use 10 to 14.`);
  if (terms.size < 3) problems.push("Use at least 3 different technical terms, each in its own block.");
  if (!of("verb").length) problems.push("At least one verb must be a block of its own.");
  for (const b of [...of("term"), ...decoys.filter((d) => d.kind === "term")]) if (EDGES(b.text).some((w) => SMALL.has(w))) problems.push(`The term block "${b.text}" contains a connector word. Move it to a connector block.`);
  for (const b of of("verb")) if (words(b.text).some((w) => ["a", "an", "the", "and", "but", "so", "which", "that"].includes(w))) problems.push(`The verb block "${b.text}" contains a connector word.`);
  for (const b of [...of("verb"), ...of("connector")]) {
    const inside = [...terms].find((t) => ` ${words(b.text).join(" ")} `.includes(` ${words(t).join(" ")} `));
    if (inside) problems.push(`The block "${b.text}" contains the term "${inside}", which needs a block of its own.`);
  }
  for (const b of of("connector")) if (words(b.text).length > 4) problems.push(`The connector "${b.text}" is too long. It may hide a term or a verb.`);
  if (decoys.length > 2) problems.push("Use at most 2 decoys.");
  for (const d of decoys) {
    if (blocks.some((b) => plain([b.text]) === plain([d.text]))) problems.push(`The decoy "${d.text}" is also in the sentence.`);
    if (d.kind === "connector") problems.push(`The decoy "${d.text}" is a connector. A decoy must be a term or a verb.`);
    else if (!of(d.kind).length) problems.push(`The decoy "${d.text}" doesn't compete with any ${d.kind}.`);
    if (!d.tempting.trim() || !d.wrong.trim()) problems.push(`Say why the decoy "${d.text}" is tempting and why it is wrong.`);
  }
  if (!puzzle.explain.trim()) problems.push("The follow-up question is missing.");
  return { puzzle, problems };
}

/** Turns a checked draft into a puzzle. `more` are other right orders that turned up while checking it. */
export function finishPuzzle(d: Drafted, more: string[][] = []): Puzzle {
  const answer = d.blocks.map((b) => b.text), pile = [...answer, ...d.decoys.map((x) => x.text)];
  const accepted = [answer];
  for (const order of [...d.also, ...more]) if (drawnFrom(order, answer) && order.length === answer.length && !accepted.some((a) => plain(a) === plain(order))) accepted.push(order);
  let blocks = pile;
  for (let i = 0; i < 20 && (i === 0 || plain(blocks.slice(0, 2)) === plain(answer.slice(0, 2))); i++) blocks = shuffle(pile);
  return { question: d.question, start: d.start, sentence: d.sentence, blocks, accepted, decoys: d.decoys, explain: d.explain };
}
function shuffle<T>(items: T[]) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

export type Mark = { correct: boolean; right: number; short: boolean; decoys: Decoy[] };
/** Marks an order: how many blocks from the start are right, whether it's only unfinished, and which decoys were used. */
export function mark(p: Puzzle, order: string[]): Mark {
  if (p.accepted.some((a) => plain(a) === plain(order))) return { correct: true, right: order.length, short: false, decoys: [] };
  const right = Math.max(...p.accepted.map((a) => { let n = 0; while (n < order.length && order[n] === a[n]) n++; return n; }));
  return { correct: false, right, short: right === order.length, decoys: p.decoys.filter((d) => order.includes(d.text)) };
}
