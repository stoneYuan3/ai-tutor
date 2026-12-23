import { readRequests } from "./github-request";
import { readWebRequests } from "./web-request";

/**
 * Models don't always write a block the way they were asked to: some use <web> tags, put it all on one line, or leave
 * the wrapping out. This finds what they meant, so a request is carried out instead of shown to the person as text.
 */
export type Request = { kind: "web" | "github"; body: string };

const WRAPPED = /(?:```[ \t]*(web|github)\b|<(web|github)>)\s*(?=[[{]|$)/i;
const CLOSER = /```|<\/\s*(?:web|github)\s*>/i;
/** A request with some other wrapping, or none. Only taken seriously when it ends a short message. */
const LOOSE = /(?:```\w*\s*|<[^\s<>]{1,40}>\s*)*(?:\[\s*)?\{\s*"(?:search|open|repos?)"\s*:/;
/** The end of a text that could still turn into one of these. */
const PARTIAL = /(?:`{1,3}[ \t]*\w*\s*|<[^\s<>]{0,40}>?\s*)?(?:\[\s*)?(?:\{\s*(?:"\w{0,6}"?\s*)?)?$/;
const SHORT = 600;

/** Where the JSON that starts at `from` ends, or -1 if it isn't complete. */
function jsonEnd(text: string, from: number) {
  let depth = 0, quoted = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === "\\") i++; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === "[" || c === "{") depth++;
    else if ((c === "]" || c === "}") && --depth === 0) return i + 1;
  }
  return -1;
}

/** Looks for a request in what a model has written so far. Everything before `safe` can be shown. */
export function findRequest(text: string, finished: boolean): { safe: number; request?: Request } {
  const wrapped = text.match(WRAPPED);
  if (wrapped) {
    const start = wrapped.index!, from = start + wrapped[0].length;
    const close = text.slice(from).match(CLOSER);
    const kind = (wrapped[1] ?? wrapped[2]).toLowerCase() as Request["kind"];
    if (from < text.length && (close || finished)) return { safe: start, request: { kind, body: text.slice(from, close ? from + close.index! : undefined).trim() } };
    return { safe: finished ? text.length : start };
  }
  const loose = text.match(LOOSE);
  if (loose && loose.index! < SHORT) {
    const start = loose.index!, from = start + loose[0].search(/[[{]/);
    const end = jsonEnd(text, from);
    const rest = end < 0 ? "" : text.slice(end).replace(/```|<\/?[^\s<>]{1,40}>/g, "").trim();
    if (!finished) return { safe: rest ? text.length - text.match(PARTIAL)![0].length : start };
    const body = text.slice(from, end < 0 ? undefined : end);
    if (end > 0 && !rest) for (const [kind, read] of [["web", readWebRequests], ["github", readRequests]] as const) if (read(body)) return { safe: start, request: { kind, body } };
  }
  return { safe: finished ? text.length : text.length - text.match(PARTIAL)![0].length };
}

/** Rewrites blocks written as tags, or on one line, in the form the rest of the app reads. */
export function tidyBlocks(text: string) {
  return text
    .replace(/<(plan|change|action|github|web)>\s*(?=[[{])([\s\S]*?)(?:\s*<\/\s*\1\s*>|\s*```|$)/gi, (all, kind, body) => `\n\n\`\`\`${kind.toLowerCase()}\n${body.trim()}${/(>|```)$/.test(all) ? "\n```\n\n" : ""}`)
    .replace(/```(plan|change|action|github|web)[ \t]+(?=[[{])/g, "```$1\n")
    .replace(/(```(?:plan|change|action|github|web)\n[^\n]*[\]}])[ \t]*```/g, "$1\n```");
}
