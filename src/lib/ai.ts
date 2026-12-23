import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, streamText, type LanguageModel } from "ai";
import { z } from "zod";
import { planModels, planReply } from "./chatgpt";
import { decrypt } from "./crypto";
import { query } from "./db";
import { UserError } from "./errors";
import { guardedFetch } from "./links";
import { ownAddress, provider, type ProviderId } from "./providers";

export type Message = { role: "user" | "assistant"; content: string };
export type Connection = { provider: ProviderId; baseUrl: string; model: string; apiKey?: string };

const fromRow = (row: any): Connection => ({ provider: row.provider, baseUrl: row.base_url, model: row.model, apiKey: row.api_key ? decrypt(row.api_key) : undefined });
export const savedConnections = async () => (await query(`select * from connections order by updated_at desc`)).map(fromRow);

export async function activeConnection(): Promise<Connection> {
  const [row] = await query(`select c.* from settings s join connections c on c.provider = s.active_provider`);
  if (!row) throw new UserError("Connect an AI model in Settings first.");
  return fromRow(row);
}

function languageModel(c: Connection): LanguageModel {
  const baseURL = c.baseUrl || provider(c.provider)!.baseUrl;
  switch (c.provider) {
    case "anthropic": return createAnthropic({ apiKey: c.apiKey, baseURL })(c.model);
    case "openai": return createOpenAI({ apiKey: c.apiKey, baseURL })(c.model);
    case "google": return createGoogleGenerativeAI({ apiKey: c.apiKey, baseURL })(c.model);
    default: return createOpenAICompatible({ name: c.provider, apiKey: c.apiKey, baseURL, ...(ownAddress(c.provider) ? { fetch: guardedFetch } : {}) })(c.model);
  }
}

const options = (c: Connection, seconds = 280) => ({
  model: languageModel(c),
  abortSignal: AbortSignal.timeout(seconds * 1000),
  // These two reserve or cap output by default, so ask for a sensible amount.
  ...(c.provider === "anthropic" || c.provider === "openrouter" ? { maxOutputTokens: 16000 } : {}),
});

/** One complete answer. ChatGPT plans can only stream, so that reply is collected first. */
async function ask(c: Connection, system: string, messages: Message[], seconds: number, maxRetries: number) {
  if (c.provider !== "chatgpt") return (await generateText({ ...options(c, seconds), maxRetries, instructions: system, messages })).text;
  let text = "";
  for await (const part of planReply(c.model, system, messages, AbortSignal.timeout(seconds * 1000))) text += part;
  return text;
}

export async function testConnection(c: Connection) {
  await ask(c, "You are checking that a connection works.", [{ role: "user", content: "Reply with the single word: ready" }], 60, 0);
}

/** Finds the JSON object in a reply, even if the model wrapped it in prose or a code fence. */
export function extractJson(text: string): unknown {
  const body = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The reply had no JSON object in it.");
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Asks for JSON in plain text and checks it against a schema, giving the model one chance to fix mistakes.
 * Providers' own "structured output" features differ a lot; this works with all of them.
 */
export async function askJson<S extends z.ZodType>(schema: S, system: string, prompt: string): Promise<z.infer<S>> {
  const connection = await activeConnection();
  const messages: Message[] = [{
    role: "user",
    content: `${prompt}\n\nReply with one JSON object and nothing else. It must match this JSON Schema:\n${JSON.stringify(z.toJSONSchema(schema, { io: "input" }))}`,
  }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await ask(connection, system, messages, process.env.VERCEL ? 140 : 290, 1);
    try {
      return schema.parse(extractJson(text));
    } catch (error) {
      const problem = error instanceof z.ZodError ? z.prettifyError(error) : (error as Error).message;
      console.warn(`[ai] ${connection.model} sent an unusable reply (attempt ${attempt + 1}): ${problem.slice(0, 500)}`);
      messages.push({ role: "assistant", content: text || "(empty)" }, { role: "user", content: `That can't be used:\n${problem.slice(0, 2000)}\n\nSend the full corrected JSON object and nothing else.` });
    }
  }
  throw new UserError(`${connection.model} didn't return a usable answer. Try again, or pick a stronger model in Settings.`, 502);
}

/** Streams plain text to the browser and saves it once it is complete. With a `disconnected` signal, closing the page or pressing Stop ends the reply early and saves what there is. */
export async function streamReply(system: string, messages: Message[], save: (text: string, complete: boolean) => Promise<unknown>, disconnected?: AbortSignal) {
  const stop = new AbortController();
  disconnected?.addEventListener("abort", () => stop.abort());
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(280_000)]);
  const connection = await activeConnection();
  let failure: unknown;
  const parts: AsyncIterable<string> = connection.provider === "chatgpt"
    ? planReply(connection.model, system, messages, signal)
    : streamText({ ...options(connection), abortSignal: signal, instructions: system, messages, onError: ({ error }) => { failure = error; } }).textStream;
  const reader = parts[Symbol.asyncIterator]();

  // Wait for the first words, so a rejected key or model still becomes a normal error response.
  let first = await reader.next();
  while (!first.done && !first.value) first = await reader.next();
  if (stop.signal.aborted) throw new UserError("Stopped.", 499);
  if (first.done) throw failure ?? new UserError("The model sent an empty reply. Try again.", 502);

  let text = first.value;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (part: string) => { if (open) try { controller.enqueue(encoder.encode(part)); } catch { open = false; } };
      send(text);
      try {
        for (let next = await reader.next(); !next.done; next = await reader.next()) {
          text += next.value;
          send(next.value);
        }
        if (failure && !stop.signal.aborted) throw failure;
        await save(text, !signal.aborted);
        if (open) controller.close();
      } catch (error) {
        if (stop.signal.aborted) return void (await save(text, false).catch((e) => console.error("[chat] not saved", e)));
        console.error("[ai] stream failed", error);
        if (open) controller.error(error);
      }
    },
    cancel() { if (disconnected) stop.abort(); },
  });
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}

/** The models a provider currently offers, straight from its API. */
export async function listModels(c: Omit<Connection, "model">): Promise<string[]> {
  if (c.provider === "chatgpt") return planModels();
  const base = (c.baseUrl || provider(c.provider)!.baseUrl).replace(/\/$/, "");
  const headers: Record<string, string> =
    c.provider === "anthropic" ? { "x-api-key": c.apiKey ?? "", "anthropic-version": "2023-06-01" }
    : c.provider === "google" ? { "x-goog-api-key": c.apiKey ?? "" }
    : c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {};
  const suffix = c.provider === "anthropic" ? "?limit=1000" : c.provider === "google" ? "?pageSize=1000" : "";
  let response: Response;
  try {
    response = await (ownAddress(c.provider) ? guardedFetch : fetch)(`${base}/models${suffix}`, { headers, signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(c.provider === "ollama" ? "Couldn't reach Ollama. Check that it is running." : `Couldn't reach ${base}.`, 502);
  }
  if (response.status === 401 || response.status === 403) throw new UserError("The provider rejected this API key.", 502);
  if (!response.ok) throw new UserError(`The provider couldn't list its models (error ${response.status}). You can still type a model name.`, 502);
  const data: any = await response.json();
  const names: string[] = c.provider === "google"
    ? (data.models ?? []).filter((m: any) => m.supportedGenerationMethods?.includes("generateContent")).map((m: any) => m.name.replace("models/", ""))
    : (data.data ?? []).map((m: any) => m.id);
  return c.provider === "anthropic" ? names : names.sort();
}
