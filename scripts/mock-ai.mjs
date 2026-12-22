// A stand-in for an AI provider, for developing without a key. It speaks the OpenAI format with canned answers.
// Run it, then in Settings choose "Other" with the address http://localhost:4010/v1 and the model "mock".
import { createServer } from "node:http";
import { chatgpt } from "./mock-chatgpt.mjs";

const days = ["Sketch the API before any code", "Create the project and its first route", "Store notes in a database", "Validate what comes in", "Handle errors in one place", "Catch up and tidy", "Write tests that matter", "Add search", "Protect it with a login", "Ship it and write the README"];
const plan = (n) => ({
  title: "Build a small notes API", summary: "You'll design, build and deploy a REST API with a real database, tests and a login.", why: "Every day adds one working piece to the same project.",
  days: Array.from({ length: n }, (_, i) => ({ title: days[i % days.length], objective: "By the end you have something running that you can show and explain." })),
});
const day = (phone) => ({
  intro: "A good API is decided on paper first. Today you make those decisions, then turn one of them into code.",
  tasks: [
    { kind: "read", device: "any", title: "Read how HTTP methods carry meaning", minutes: 20, brief: "Skim for the idea of **safe** and **idempotent** methods. You'll use both words in the design task.", resources: [{ title: "HTTP request methods", url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Methods", section: "The introduction, then GET, POST, PUT and DELETE", why: "The rest of today depends on choosing the right one." }, { title: "A page that is gone", url: "https://does-not-exist.invalid/page" }], look_for: ["Which methods can be repeated safely?", "What does a browser assume about GET?"], questions: ["A user double-clicks Save. Which method protects them, and why?"] },
    { kind: "read", device: "any", title: "Learn how to name resources", minutes: 10, brief: "A short lesson written for you.", lesson_topic: "Naming resources in a REST API", questions: ["Why is `/getNotes` a weak name?"] },
    { kind: phone ? "practice" : "build", device: phone ? "any" : "laptop", title: "Design the notes API in a single file", minutes: 30, brief: "Create `API.md` and describe five endpoints: list, read, create, update and delete.\n\nFor each one, decide:\n\n- the method and path\n- what goes in and what comes out\n- what happens when it fails", criteria: ["Five endpoints, each with a method and a path", "Every endpoint names at least one failure and its status code"], questions: [] },
  ],
});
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
  const count = text.match(/exactly (\d+) study days|Rewrite the (\d+) days/);
  const last = messages.at(-1).content;
  if (text.includes("<skill name=\"tutoring\">")) {
    if (/easier|harder/i.test(last)) reply = 'I can lighten the days you haven\'t started.\n\n```change\n{"note": "Make the remaining days easier, with smaller steps"}\n```';
    else if (/garble/i.test(last)) reply = "Here's a plan.\n\n```plan\n{\"goal\": \n```";
    else if (/learn|topic|minutes/i.test(last)) reply = `Good choice. You'd build a small **notes API** and finish with something you can deploy.\n\nI've assumed weekdays. Tell me if that's wrong.\n\n\`\`\`plan\n${JSON.stringify({ goal: "Learn back-end basics by building and deploying a notes API", period_days: 14, minutes: Number(last.match(/(\d+) minutes/)?.[1] ?? 60), days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].slice(0, /every day/.test(last) ? 7 : 5), learned: "Builds interfaces for a living" })}\n\`\`\``;
    else if (/long/i.test(last)) reply = "One more word. ".repeat(600);
    else if (/hello/i.test(last)) reply = `Hello! This is reply number ${++hellos}.`;
    return reply;
  }
  if (text.includes("single word: ready")) reply = "ready";
  else if (count) reply = JSON.stringify(plan(Number(count[1] ?? count[2])));
  else if (text.includes("Prepare the to-do list")) reply = JSON.stringify(day(text.includes("only has a phone")));
  else if (text.includes("Review this the way")) reply = JSON.stringify(review(/404|idempotent/.test(text.split("<<<SUBMISSION")[1])));
  else if (text.includes("Write the lesson")) reply = lesson;
  if (reply.startsWith("{")) reply = model === "mock-invalid-json" || broken++ % 3 === 0 && !text.includes("can't be used") ? "Sure! Here it is: {\"title\": " : "Here you go:\n```json\n" + reply + "\n```";
  return reply;
}

createServer(async (request, response) => {
  if (request.url === "/v1/models") return response.end(JSON.stringify({ data: [{ id: "mock" }, { id: "mock-invalid-json" }] }));
  let raw = "";
  for await (const chunk of request) raw += chunk;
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
