import { readJsonList } from "./github-request";

/** How the tutor asks the app to search, when its model can't do it alone: a fenced "web" block, like the "github" one. */
export type WebRequest = { search: string } | { open: string };
export type Source = { title: string; url: string };

const webUrl = (value: unknown) => { try { const url = new URL(String(value)); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? String(value).trim().slice(0, 2000) : undefined; } catch { return undefined; } };

export function readWebRequests(body: string): WebRequest[] | undefined {
  const requests = readJsonList(body)?.map((data: any): WebRequest | undefined => {
    if (typeof data?.search === "string" && data.search.trim()) return { search: data.search.trim().slice(0, 400) };
    const open = webUrl(data?.open);
    return open ? { open } : undefined;
  });
  return requests?.length && requests.length <= 5 && requests.every((r) => r) ? (requests as WebRequest[]) : undefined;
}
/** One thing the tutor looked up, for showing to the person. */
export type Lookup = { kind: "search" | "page" | "github"; text: string };
export const describeWebRequest = (r: WebRequest): Lookup => ("search" in r ? { kind: "search", text: r.search } : { kind: "page", text: r.open });

/** The pages a model's own search used. The app adds these to the end of a reply. */
export function readSources(body: string): Source[] {
  const list = readJsonList(body) ?? [];
  return list.flatMap((s: any) => { const url = webUrl(s?.url); return url ? [{ url, title: String(s.title || new URL(url).hostname).slice(0, 160) }] : []; });
}
const SOURCES = /\n*```sources\n[\s\S]*?(\n```|$)/g;
/** For showing earlier replies to a model, so it doesn't start writing these lists itself. */
export const withoutSources = (text: string) => text.replace(SOURCES, "");
