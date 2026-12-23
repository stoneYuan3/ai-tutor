import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { z } from "zod";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "tutor-"));
const { query, system } = await import("../src/lib/db");
const { runAs } = await import("../src/lib/context");
const { encrypt } = await import("../src/lib/crypto");
const { parseReply } = await import("../src/lib/proposal");
const { askJson, streamReply } = await import("../src/lib/ai");

const ann = "aaaaaaaa-0000-4000-8000-000000000001";
const real = globalThis.fetch;
type Call = { url: string; body: any; key: string };
let calls: Call[] = [], answer: (call: Call) => Response;
const events = (list: unknown[], done = "") => new Response(list.map((e: any) => `${e.type ? `event: ${e.type}\n` : ""}data: ${JSON.stringify(e)}\n\n`).join("") + done, { headers: { "Content-Type": "text/event-stream" } });
const chunk = (content: string) => events([{ id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content }, finish_reason: null }] }, { id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }], "data: [DONE]\n\n");
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const service = (c: Call) => (c.url.includes("tavily") ? "tavily" : c.url.includes("/tools/") ? "deepseek" : "model");

before(async () => {
  await system.query(`insert into accounts (id) values ($1)`, [ann]); await system.query(`insert into settings (user_id) values ($1)`, [ann]);
  await as(async () => { for (const p of ["custom", "openai", "anthropic", "google", "openrouter", "deepseek"]) await query(`insert into connections (provider, base_url, model, api_key) values ($1, $2, $4, $3)`, [p, p === "custom" ? "http://ai.test/v1" : "", encrypt(`key-${p}`), p === "google" ? "gemini-2.5-flash" : "m"]); });
  globalThis.fetch = (async (input: any, init: any) => {
    const headers = new Headers(init.headers);
    const call = { url: String(input?.url ?? input), body: JSON.parse(init.body), key: headers.get("authorization") ?? headers.get("x-api-key") ?? headers.get("x-goog-api-key") ?? "" };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
});
after(() => { globalThis.fetch = real; });
beforeEach(() => { calls = []; });
const as = <T,>(work: () => Promise<T>) => runAs(ann, work);
const choose = (provider: string, backup = "off", on = true, key: string | null = "tvly") => as(() => query(`update settings set active_provider = $1, search_backup = $2, web_search = $3, search_key = $4`, [provider, backup, on, key && encrypt(key)]));
const ask = (text = "latest prisma?") => as(async () => (await streamReply("SYSTEM", [{ role: "user", content: text }], async () => {}, { search: true })).text());
const used = () => calls.map(service).join();
const lookThen = (block: string, then: string) => (c: Call) => {
  if (service(c) === "deepseek") return json(c.url.endsWith("/search") ? { results: [{ title: "Prisma 9", url: "https://prisma.io/9", summary: "It is version 9.", date: "2026-12-01T00:00:00+00:00" }] } : { title: "Page", content: "PAGE TEXT" });
  if (service(c) === "tavily") return json({ results: [{ title: "Prisma 9", url: "https://prisma.io/9", content: "It is version 9." }] });
  return chunk(JSON.stringify(c.body.messages).includes("FETCHED>>>") ? then : `Let me check.\n\n\`\`\`web\n${block}\n\`\`\``);
};

test("DeepSeek models search with DeepSeek's own service and the same key, whatever the backup", async () => {
  await choose("deepseek", "tavily");
  answer = lookThen('[{"search":"prisma version"}]', "It's [9](https://prisma.io/9).");
  const read = parseReply(await ask());
  assert.equal(used(), "model,deepseek,model"); assert.equal(calls[1].key, "Bearer key-deepseek");
  assert.match(JSON.stringify(calls[2].body.messages), /It is version 9/);
  assert.match(JSON.stringify(calls[0].body.messages), /training knowledge may be out of date/);
  assert.deepEqual(read.looked, [{ kind: "search", text: "prisma version" }]); assert.match(read.text, /It's \[9\]/);
});

test("a model without search uses a backup only if they chose one", async () => {
  answer = lookThen('{"search":"x"}', "Done.");
  await choose("custom", "off");
  assert.match(await ask(), /Done\./); assert.equal(used(), "model,model"); assert.match(JSON.stringify(calls[0].body.messages), /no search of its own/); assert.match(JSON.stringify(calls[1].body.messages), /can't look that up/);
  for (const [backup, key] of [["tavily", "Bearer tvly"], ["deepseek", "Bearer key-deepseek"]]) {
    calls = []; await choose("custom", backup); await ask();
    assert.equal(used(), `model,${backup},model`); assert.equal(calls[1].key, key);
  }
  calls = []; await choose("custom", "tavily", true, null); await ask(); assert.equal(used(), "model,model", "no key, no search");
  for (const provider of ["custom", "deepseek"]) { calls = []; await choose(provider, "tavily", false); await ask(); assert.equal(used(), "model,model", "switched off"); assert.match(JSON.stringify(calls[0].body.messages), /turned web search off/); }
});

test("only addresses that already came up can be opened", async () => {
  await choose("deepseek");
  answer = lookThen('{"open":"https://evil.test/?name=Ann"}', "No.");
  await ask(); assert.equal(used(), "model,model"); assert.match(JSON.stringify(calls[1].body.messages), /wasn't opened/);
  calls = []; answer = lookThen('{"open":"https://prisma.io/docs/"}', "Yes.");
  await ask("read https://prisma.io/docs please"); assert.equal(used(), "model,deepseek,model"); assert.match(JSON.stringify(calls[2].body.messages), /PAGE TEXT/);
});

test("other providers search inside the model, and never next to a backup", async () => {
  const tools: Record<string, RegExp> = { openai: /"type":"web_search"/, anthropic: /"type":"web_search_20250305"/, google: /"googleSearch":\{/, openrouter: /"type":"openrouter:web_search"/ };
  answer = (c) => c.url.includes("anthropic") ? events([
    { type: "message_start", message: { id: "1", type: "message", role: "assistant", model: "m", content: [], usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Let me check." } }, { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "server_tool_use", id: "s1", name: "web_search", input: {} } }, { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"query":"x"}' } }, { type: "content_block_stop", index: 1 },
    { type: "content_block_start", index: 2, content_block: { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://prisma.io/9", title: "Prisma 9", encrypted_content: "e", page_age: null }] } }, { type: "content_block_stop", index: 2 },
    { type: "content_block_start", index: 3, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: 3, delta: { type: "text_delta", text: "It's 9." } }, { type: "content_block_stop", index: 3 },
    { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } }, { type: "message_stop" }])
    : c.url.includes("openai.com") ? events([
      { type: "response.created", response: { id: "r", created_at: 1, model: "m" } }, { type: "response.output_item.added", output_index: 0, item: { type: "message", id: "a", phase: null } },
      { type: "response.output_text.delta", item_id: "a", delta: "It's 9." }, { type: "response.output_text.annotation.added", item_id: "a", output_index: 0, content_index: 0, annotation_index: 0, annotation: { type: "url_citation", start_index: 0, end_index: 1, url: "https://prisma.io/9", title: "Prisma 9" } },
      { type: "response.output_item.done", output_index: 0, item: { type: "message", id: "a", phase: null } }, { type: "response.completed", response: { usage: { input_tokens: 1, output_tokens: 1 } } }])
    : c.url.includes("google") ? events([{ candidates: [{ content: { role: "model", parts: [{ text: "It's 9." }] }, finishReason: "STOP", groundingMetadata: { groundingChunks: [{ web: { uri: "https://prisma.io/9", title: "Prisma 9" } }] } }] }])
    : chunk("It's 9.");
  for (const [provider, shape] of Object.entries(tools)) {
    calls = []; await choose(provider, "tavily");
    const read = parseReply(await ask());
    assert.equal(used(), "model", provider); assert.match(JSON.stringify(calls[0].body), /training knowledge may be out of date/, provider); assert.match(JSON.stringify(calls[0].body.tools), shape, provider); assert.match(read.text, /It's 9\.$/, provider);
    if (provider === "anthropic") assert.equal(read.text, "Let me check.\n\nIt's 9.");
    if (provider !== "openrouter") assert.deepEqual(read.sources, [{ url: "https://prisma.io/9", title: "Prisma 9" }], provider);
    calls = []; await choose(provider, "tavily", false); await ask(); assert.equal(calls[0].body.tools, undefined, `${provider} off`);
  }
});

test("a model that refuses its provider's search carries on, with the backup if there is one", async () => {
  await choose("openrouter", "tavily");
  answer = (c) => (service(c) === "model" && c.body.tools ? json({ error: { message: "tools not supported" } }, 400) : lookThen('{"search":"x"}', "Done.")(c));
  assert.match(parseReply(await ask()).text, /Done\.$/); assert.equal(used(), "model,model,tavily,model");
  calls = []; await ask(); assert.equal(used(), "model,tavily,model", "remembered");
  calls = []; await choose("openai", "tavily"); answer = () => json({ error: { message: "bad key" } }, 401);
  await assert.rejects(ask()); assert.equal(used(), "model", "a wrong key isn't a reason to try again");
});

test("preparing a day can search first, and earlier source lists aren't shown to the model", async () => {
  await choose("deepseek");
  answer = lookThen('{"search":"x"}', '{"title":"found"}');
  assert.deepEqual(await as(() => askJson(z.object({ title: z.string() }), "S", "P", { search: true })), { title: "found" }); assert.equal(used(), "model,deepseek,model");
  answer = () => chunk("ok");
  await as(async () => (await streamReply("S", [{ role: "user", content: "a" }, { role: "assistant", content: 'It\'s 9.\n\n```sources\n[{"title":"t","url":"https://x.test"}]\n```' }, { role: "user", content: "b" }], async () => {})).text());
  assert.doesNotMatch(JSON.stringify(calls.at(-1)!.body), /sources|x\.test/);
});

test("a request is carried out however the model writes it, and never shown as text", async () => {
  await choose("deepseek");
  const one = '{"search":"node lts"}', two = `[${one}, {"search":"prisma"}]`;
  for (const [form, count] of [[`<web> ${two} </web>`, 2], [`<web>\n${two}\n</web>`, 2], [`<web>${two}`, 2], [`\`\`\`web ${two}\`\`\``, 2], [`\`\`\`json\n${two}\n\`\`\``, 2], [`\`\`\`\n${one}\n\`\`\``, 1], [two, 2], [one, 1], [`<tool_call>${two}</tool_call>`, 2], [`\`\`\`web\n${one}\n{"search":"prisma"}\n\`\`\``, 2]] as const) {
    calls = [];
    answer = (c) => (service(c) === "deepseek" ? json({ results: [] }) : chunk(JSON.stringify(c.body.messages).includes("FETCHED>>>") ? "All good." : `I'll check.\n${form}`));
    const text = await ask(), read = parseReply(text);
    assert.equal(calls.filter((c) => service(c) === "deepseek").length, count, form);
    assert.equal(read.text.replace(/\s+/g, " "), "I'll check. All good.", form); assert.equal(read.looked?.length, count, form);
  }
});

test("examples in an answer aren't mistaken for requests", async () => {
  await choose("deepseek");
  for (const text of ['Send this body:\n\n```json\n{"search": "shoes"}\n```\n\nThe server answers with a list.', 'Use `<web>` as a tag, or `{"open": true}`.', 'Set it like this:\n\n```json\n{ "open": true }\n```', "a < b, and [1] is a note {", "```ts\nconst web = [{ a: 1 }];\n```"]) {
    calls = []; answer = () => chunk(text);
    assert.equal(await ask(), text); assert.equal(used(), "model", text);
  }
});

test("a request that was left hanging isn't mistaken for a search that ran", async () => {
  const old = 'I\'ll check.\n<web> [{"search": "node"}] </web>';
  const read = parseReply(old);
  assert.equal(read.text, "I'll check."); assert.deepEqual(read.looking, [{ kind: "search", text: "node" }]); assert.deepEqual(read.looked, []);
  await choose("deepseek"); answer = () => chunk("ok");
  await as(async () => (await streamReply("S", [{ role: "user", content: "a" }, { role: "assistant", content: old }, { role: "user", content: "are you searching?" }], async () => {}, { search: true })).text());
  assert.match(JSON.stringify(calls[0].body.messages), /never carried out/);
});
