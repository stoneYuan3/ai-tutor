// A stand-in for an AI provider, for developing without a key. It speaks the OpenAI format with canned answers.
// Run it, then in Settings choose "Other" with the address http://localhost:4010/v1 and the model "mock".
import { createServer } from "node:http";
import { chatgpt } from "./mock-chatgpt.mjs";
import { supabase } from "./mock-supabase.mjs";

const days = ["Sketch the API before any code", "Create the project and its first route", "Store notes in a database", "Validate what comes in", "Handle errors in one place", "Catch up and tidy", "Write tests that matter", "Add search", "Protect it with a login", "Ship it and write the README"];
const milestones = (n) => Array.from({ length: n }, (_, i) => ({ title: days[i % days.length], objective: "By the end you have something running that you can show and explain." }));
const block = (kind, data) => `\n\n\`\`\`${kind}\n${JSON.stringify(data)}\n\`\`\``;
const day = (phone) => ({
  intro: "A good API is decided on paper first. Today you make those decisions, then turn one of them into code.",
  tasks: [
    { kind: "read", device: "any", title: "Read how HTTP methods carry meaning", minutes: 20, brief: "Skim for the idea of **safe** and **idempotent** methods. You'll use both words in the design task.", resources: [{ title: "HTTP request methods", url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Methods", section: "The introduction, then GET, POST, PUT and DELETE", why: "The rest of today depends on choosing the right one." }, { title: "A page that is gone", url: "https://does-not-exist.invalid/page" }], look_for: ["Which methods can be repeated safely?", "What does a browser assume about GET?"], questions: ["A user double-clicks Save. Which method protects them, and why?", "What does idempotent mean for a retry?"] },
    { kind: "read", device: "any", title: "Learn how to name resources", minutes: 10, brief: "A short lesson written for you.", lesson_topic: "Naming resources in a REST API", questions: ["Why is `/getNotes` a weak name?"] },
    { kind: phone ? "practice" : "build", device: phone ? "any" : "laptop", title: "Design the notes API in `API.md`", minutes: 30, brief: "Create `API.md` and describe five endpoints: list, read, create, update and delete.\n\nFor each one, decide:\n\n- the method and path\n- what goes in and what comes out\n- what happens when it fails", criteria: ["Five endpoints, each with a method and a path", "Every endpoint names at least one failure and its status code"], questions: ["Why might a missing note return 404 and not 500?"] },
  ],
});
const word = (text, kind) => ({ text, kind });
const pieces = (marked) => marked.split("|").map((b) => (b[0] === "[" ? word(b.slice(1, -1), "term") : b[0] === "{" ? word(b.slice(1, -1), "verb") : word(b, "connector")));
const sentences = [
  { question: "A request times out and the client sends it again. Which method makes that safe, and why?", start: "", sentence: "PUT replaces the whole resource, so repeating the request leaves the server in the same state.", blocks: pieces("[PUT]|{replaces}|the whole|[resource]|so|{repeating}|the|[request]|{leaves}|the|[server]|in the same|[state]"), decoys: [{ text: "POST", kind: "term", tempting: "It's the usual method for saving.", wrong: "But repeating it can create duplicates." }], explain: "How could you make creating a note safe to retry?" },
  { question: "HTTP is stateless. How does a server know who sent each request?", start: "The", sentence: "The client sends the token with every request, and the server verifies it.", blocks: pieces("[client]|{sends}|the|[token]|with every|[request]|and the|[server]|{verifies}|it"), decoys: [{ text: "remembers", kind: "verb", tempting: "Logins feel remembered.", wrong: "But stateless means the server doesn't." }], explain: "What could someone do with a stolen token?" },
];
const review = (good) => ({
  verdict: good ? "pass" : "revise", summary: good ? "The design is clear and consistent, and every failure is accounted for." : "The happy path is clear, but nothing says what happens when a note doesn't exist.",
  strengths: ["Paths use plural nouns throughout."], improvements: [{ title: "Name the failure for a missing note", detail: "`GET /notes/:id` needs an answer for an id that isn't there. Which status code tells the client that the *address* is wrong, rather than the request?" }],
  next_step: "Add a failure line under each endpoint.", skills: [{ name: "REST API design", level: 4, evidence: "Designed five consistent endpoints" }],
});
const lesson = "## Name things, not actions\n\nThe method already says what happens. The path only needs to say **what** it happens to.\n\n```ts\n// The verb is in the method, so the path stays a noun.\napp.get(\"/notes\", listNotes);\napp.post(\"/notes\", createNote);\n```\n\nThink of a React component: you'd call it `NoteList`, not `RenderNoteList`. Rendering is implied.\n\n## When to break the rule\n\nSome actions don't fit a noun, such as sending an email. A path like `/notes/:id/share` is fine. Reach for it last, not first.\n\n" + "Good names also survive change. If storage moves from a file to a database, `/notes` is still correct, and no client has to be updated.\n\n".repeat(6);

let broken = 0, hellos = 0;
async function answer(messages, model) {
  const text = messages.map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text).join(""))).join("\n");
  await new Promise((r) => setTimeout(r, Number(process.env.MOCK_DELAY ?? 900)));
  let reply = "Before I answer: what have you tried so far?\n\nA small hint: look at what happens when the same request arrives **twice**.";
  const last = messages.at(-1).content;
  if (last.startsWith("FROM THE APP") && last.includes("RESULTS FOR")) return "The current version is [9.1](https://example.com/prisma-9). It came out this month.";
  if (last.startsWith("FROM THE APP")) return `I read it. ${last.includes("package.json") ? "It has a package.json" : "Nothing useful"}${last.includes("Couldn't") ? ", but something couldn't be read" : ""}. ${last.includes("FILES\n") ? block("github", { repo: "stoneYuan3/ai-tutor", read: ["package.json", "no/such-file.ts"] }) : "That's **all** I needed."}`;
  if (/newest information/i.test(last)) return "I'll check the current versions and recommendations for the tools in your two plans, then propose updates.\n<web> [{\"search\": \"Node.js latest LTS version December 2026\"}, {\"search\": \"Prisma latest version 2026 ORM\"}, {\"search\": \"OWASP API Security Top 10 2026 latest\"}] </web>";
  if (/look up/i.test(last)) return text.includes("then a `web` block") ? `Let me check.${block("web", [{ search: "prisma latest version" }])}` : text.includes("built-in search tool") ? "It's 9.1, going by my own search." : "I can't search the web here.";
  if (/my repo/i.test(last)) return `Let me look.${block("github", { repo: "stoneYuan3/ai-tutor" })}\n\nI made this sentence up without reading anything.`;
  if (text.includes("<skill name=\"tutoring\">")) {
    const ids = [...text.matchAll(/PLAN id (\w+): (.+?) \(/g)], minutes = Number(last.match(/(\d+) minutes/)?.[1] ?? 60);
    const named = (ids.find((m) => last.includes(m[2])) ?? ids[0])?.[1];
    if (/^add it/i.test(last)) return `Adding it now.${block("action", { do: "save", on: /start/.test(last) })}`;
    if (/^switch (on|off)/i.test(last)) return `Switching it.${block("action", { do: last.split(" ")[1].toLowerCase(), plan: named })}`;
    if (/^rename/i.test(last)) return `Renaming it and shortening the days.${block("action", [{ do: "edit", plan: named, title: last.split(" to ")[1], minutes: 25, days: ["Sat", "Sun"] }, { do: "off", plan: "nosuchplan" }])}`;
    if (/^undo/i.test(last)) return `Putting it back.${block("action", { do: "undo", plan: named })}`;
    if (/^delete/i.test(last)) return `Press the button below to delete it.${block("action", { do: "delete", plan: named })}`;
    if (/^just add/i.test(last)) return `Here it is, already in your list.${block("plan", { title: "Read about queues", minutes: 30, days: ["Mon"], milestones: milestones(2) })}${block("action", { do: "save" })}`;
    if (/easier|harder/i.test(last)) { const id = (ids.find((m) => last.includes(m[2])) ?? ids[0])[1]; reply = `I'd slow it down and stop at three more days. Does that look right?${block("change", { plan: id, minutes: 45, milestones: milestones(3).map((m) => ({ ...m, title: `Gently: ${m.title}` })) })}`; }
    else if (/garble/i.test(last)) reply = "Here's a plan.\n\n```plan\n{\"goal\": \n```";
    else if (/didn't come through|learn|topic|minutes|turn this/i.test(last)) {
      const reading = /theory/i.test(last);
      reply = `You'd ${reading ? "understand how databases think" : "build a small **notes API** and finish with something you can deploy"}. I've assumed weekdays.\n\nWhat would you change, or shall we go with it?${block("plan", { title: reading ? "Understand databases" : "Build a small notes API", summary: reading ? "You'll be able to explain indexes, joins and transactions." : "You'll design, build and deploy a REST API with a real database, tests and a login.", why: "It adds one working piece each day.", goal: last.slice(0, 300), focus: reading ? "learning" : "practical", minutes, days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].slice(0, /every day/.test(last) ? 7 : 5), milestones: milestones(reading ? 4 : 10), learned: "Builds interfaces for a living" })}`;
    }
    else if (/what do you know/i.test(last)) reply = `Documents: ${[...text.matchAll(/<document name="(.+?)">\n(.{0,40})/g)].map((m) => `${m[1]} says ${m[2]}`).join("; ") || "none"}. Plans: ${ids.map((m) => m[2]).join(", ") || "none"}.`;
    else if (/long/i.test(last)) reply = "One more word. ".repeat(600);
    else if (/hello/i.test(last)) reply = `Hello! This is reply number ${++hellos}.`;
    return reply;
  }
  if (text.includes("single word: ready")) reply = "ready";
  else if (text.includes("Prepare the to-do list")) reply = JSON.stringify(day(text.includes("only has a phone")));
  else if (text.includes("Write the puzzles, one for each")) reply = JSON.stringify({ puzzles: [...text.split("one for each of these questions.")[1].matchAll(/^Question (\d):/gm)].map(([, i]) => ({ index: Number(i), ...sentences[i % 2] })) });
  else if (text.includes("Solve these puzzles.")) reply = JSON.stringify({ puzzles: [...text.matchAll(/^Puzzle (\d): (.+)$/gm)].map(([, i, q]) => ({ index: Number(i), sentences: [sentences.find((x) => x.question === q).blocks.map((b) => b.text)], problem: "" })) });
  else if (text.includes("their order, and they say it is right too")) reply = JSON.stringify({ correct: false, why: "That says the request verifies the server, which isn't true." });
  else if (text.includes("Review this one answer")) { const good = /404|idempotent/.test(text.split("<<<SUBMISSION")[1]); reply = JSON.stringify({ verdict: good ? "pass" : "revise", comment: good ? "You explain why the status code matters to the client." : "You describe what happens, but not why it matters.", improve: good ? "" : "What would a client do differently with a 404 than with a 500?", skills: [] }); }
  else if (text.includes("Review this the way")) reply = JSON.stringify(review(/404|idempotent/.test(text.split("<<<SUBMISSION")[1])));
  else if (text.includes("Write the lesson")) reply = lesson;
  if (reply.startsWith("{")) reply = model === "mock-invalid-json" || broken++ % 3 === 0 && !text.includes("can't be used") ? "Sure! Here it is: {\"title\": " : "Here you go:\n```json\n" + reply + "\n```";
  return reply;
}

createServer(async (request, response) => {
  if (request.url === "/v1/models") return response.end(JSON.stringify({ data: [{ id: "mock" }, { id: "mock-invalid-json" }] }));
  let raw = "";
  for await (const chunk of request) raw += chunk;
  if (request.url === "/tavily/search" || request.url === "/deepseek/search") await new Promise((r) => setTimeout(r, 1500));
  if (request.url === "/tavily/search" || request.url === "/deepseek/search") return response.setHeader("Content-Type", "application/json").end(JSON.stringify({ results: [{ title: "Prisma 9.1", url: "https://example.com/prisma-9", content: "Version 9.1 is out.", summary: "Version 9.1 is out." }] }));
  if (await supabase(request, response, raw)) return;
  if (await chatgpt(request, response, raw, answer)) return;
  const { messages, stream, model } = JSON.parse(raw);
  const reply = await answer(messages, model);
  if (!stream) return response.setHeader("Content-Type", "application/json").end(JSON.stringify({ id: "1", object: "chat.completion", created: 1, model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: reply } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
  response.setHeader("Content-Type", "text/event-stream");
  const event = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  for (const word of reply.match(/\S+\s*/g)) { event({ content: word }); await new Promise((r) => setTimeout(r, 8)); }
  event({}, "stop");
  response.end("data: [DONE]\n\n");
}).listen(4010, "127.0.0.1", () => console.log("Mock AI on http://localhost:4010/v1"));
