"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

async function fail(response: Response): Promise<never> {
  if (response.status === 401 && !/^\/(login|signup|forgot|reset)/.test(location.pathname)) location.href = "/login";
  const data = await response.json().catch(() => null);
  throw Object.assign(new Error(data?.error ?? "The app didn't respond properly. Try again."), { status: response.status });
}
async function request(method: string, url: string, body?: unknown, signal?: AbortSignal, keepalive = false) {
  try {
    return await fetch(url, { method, signal, keepalive, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) { if (signal?.aborted) throw e; throw new Error("Can't reach the app. Check that it is still running and that you're online."); }
}
export async function send<T = any>(method: string, url: string, body?: unknown, { keepalive = false } = {}): Promise<T> {
  const response = await request(method, url, body, undefined, keepalive);
  return response.ok ? response.json() : fail(response);
}
export async function stream(url: string, body: unknown, onText: (text: string) => void, onStart?: (response: Response) => void, signal?: AbortSignal) {
  const response = await request("POST", url, body, signal);
  if (!response.ok) return fail(response);
  onStart?.(response);
  const reader = response.body!.getReader(), decoder = new TextDecoder();
  let text = "";
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) onText((text += decoder.decode(part.value, { stream: true })));
  } catch (e) { if (signal?.aborted) throw e; throw new Error("The reply was cut off. Try again."); }
  return text;
}

/** Runs one action at a time, tracking whether it is busy and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const run = useCallback(async (work: () => Promise<unknown>, refresh = true) => {
    setBusy(true); setError("");
    try { await work(); if (refresh) router.refresh(); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }, [router]);
  return { busy, error, run, router };
}
