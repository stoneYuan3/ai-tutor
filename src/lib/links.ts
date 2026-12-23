import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { accountsOn } from "./context";
import { UserError } from "./errors";

export type LinkStatus = "ok" | "unverified" | "dead";

export function isPrivateAddress(ip: string) {
  const v4 = ip.replace(/^::ffff:/i, "");
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
  }
  return !/^[23]/.test(ip); // only globally routable IPv6 starts with 2 or 3
}

/** Models sometimes invent links, so every suggested page is opened before it reaches the plan. */
export async function checkLink(url: string, resolve: typeof lookup = lookup, get: typeof fetch = fetch): Promise<LinkStatus> {
  try {
    for (let hop = 0; hop < 5; hop++) {
      const target = new URL(url);
      if (!/^https?:$/.test(target.protocol) || target.port) return "dead";
      const addresses = await resolve(target.hostname.replace(/^\[|\]$/g, ""), { all: true });
      if (addresses.some((a) => isPrivateAddress(a.address))) return "dead";

      const response = await get(target, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; ai-tutor link check)", Accept: "text/html,*/*" } });
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        url = new URL(location, target).href;
        continue;
      }
      if (response.status === 404 || response.status === 410) return "dead";
      if (!response.ok) return "unverified";
      const title = (await firstPart(response)).match(/<title[^>]*>([^<]*)/i)?.[1] ?? "";
      return /\b404\b|page not found|not found$/i.test(title.trim()) ? "dead" : "ok";
    }
    return "unverified";
  } catch (error) {
    const code = (error as any)?.code;
    if (code === "ERR_INVALID_URL") return "dead";
    // An unknown address is only proof of a bad link if other addresses can be found.
    if (code === "ENOTFOUND") return resolve("example.com", { all: true }).then(() => "dead" as const, () => "unverified" as const);
    return "unverified";
  }
}

async function firstPart(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  while (text.length < 30_000 && !/<\/title>/i.test(text)) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => {});
  return text;
}

/**
 * For addresses people type in themselves, such as an Ollama server. When the app is shared with others,
 * these must be public, or someone could use the app to reach into the network it runs on.
 */
export const guardedFetch: typeof fetch = async (input, init) => {
  const shared = accountsOn() && (process.env.NODE_ENV === "production" || !!process.env.VERCEL) && process.env.ALLOW_LOCAL_MODELS !== "1";
  if (shared) {
    const url = new URL(input instanceof Request ? input.url : input);
    const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => []);
    if (url.protocol !== "https:" || !addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new UserError("This address can't be used here. It has to be a public https address.");
  }
  return fetch(input, { ...init, redirect: shared ? "error" : init?.redirect });
};
