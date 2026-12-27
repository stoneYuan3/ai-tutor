# Tutor

A chat app for any AI model, with a tutoring skill built in.

Chat about anything. When you want to learn something, say so in your own words. Tutor shows you an overview of a plan, changes it until you approve, then prepares each day's tasks, points you to good reading, reviews what you submit, and remembers which skills it has seen in your work.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

Open <http://localhost:3000>, connect an AI model, and start chatting. There is nothing else to set up: a small database runs inside the app and keeps everything in `./data`. Run only one copy of the app at a time.

## Plans

- **Several at once.** Each plan has its own time, study days and focus: mostly practical, balanced or mostly learning. New plans start switched off. Switching one on schedules its remaining days from today; switching it off keeps your progress.
- **Overview first.** The tutor lists every day before anything is saved. Reply to change it, press Approve, or just say "add it". Changes to a plan work the same way, and days you've started or asked your tutor about are never rewritten.
- **Managed in chat.** Tell the tutor to add a plan, switch it on or off, rename it or change its time, days or content, and it does it. Each message shows what was really done, and the latest change to a plan can be undone there until you've worked on its new days. Deleting takes one click from you, because it can't be undone.
- **Export and import.** A plan downloads as one Markdown file that people and other AI agents can read and continue. Files from Tutor load straight back in. A plan from anywhere else (Markdown, text or PDF) goes to the tutor, who turns it into an overview for you to approve.

## Context

Attach Markdown, text, code or PDF files to a chat, or paste text. Long pastes become attachments. An attachment is used in its chat and in plans made there. What goes in **About you**, on your Profile or the Context page, is used in every chat and plan: add files or notes, and open any item to edit it. Things the tutor learns when you approve a plan are kept there too, in one item you can correct. Files are read in your browser and only their text is saved, up to 100,000 characters each. Scanned PDFs have no text to read.

## AI models

Connect any of these in Settings, then switch between their models from the menu in the message box. Your plan and progress stay the same.

- **ChatGPT plan**: sign in with your ChatGPT account and use your subscription, with no API key. It shares your plan's usage limits. Sign in on the laptop that runs the app. A hosted copy using the same `DATABASE_URL` and `APP_SECRET` can then use that sign-in too.
- **OpenRouter, Anthropic, OpenAI, Google, DeepSeek**: paste an API key. Usage is billed by the provider, separately from any chat subscription.
- **Ollama**: free, on your own computer. Small models often struggle to write a whole plan. If answers get cut off, raise Ollama's context length to at least 16k.
- **Other**: any service with an OpenAI-compatible API.

Keys are encrypted before they are stored.

## Accounts

Without setup, the app has one user and no sign-in. To let other people use it, connect [Supabase](https://supabase.com):

1. Create a project. Copy `.env.example` to `.env.local` and fill in `DATABASE_URL`, `APP_SECRET`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The app creates its own tables.
2. Decide about emails under **Authentication** in Supabase. Its built-in email service only delivers to members of your Supabase organization, so either:
   - turn off **Confirm email**, and people can sign up without any email. Resetting a forgotten password won't work for them; or
   - connect your own email service (custom SMTP), and both confirmation and password reset work.
3. Under **URL Configuration**, set the Site URL to the app's address, and add `<address>/auth/confirm**` to the redirect URLs.
4. Set `SIGNUP_CODE` if only people you invite should be able to sign up.

The first person to create an account at `localhost`, on the computer that runs the app, takes over any plans already in that database. Data in `./data` isn't moved: export those plans and import them again.

Everyone connects their own AI model and pays for their own use. ChatGPT sign-in only works on the computer that runs the app.

**How data is kept apart.** Every query runs as a restricted database role that can only see rows of the signed-in person. The database enforces this, not only the app's code. Whoever runs the app can still open the database, so tell your users that.

## On your phone

**Same Wi-Fi.** `npm run lan` prints an address to open on your phone. It needs accounts, or a password: `APP_PASSWORD=something-long` in `.env.local`. Stop `npm run dev` first. This connection isn't encrypted, so only use it on a network you trust.

**Anywhere, with morning notifications.** Browsers only allow notifications on secure (https) sites, so the app has to be hosted. On Vercel, import this repository, add the same variables as in `.env.local` plus `CRON_SECRET`, and deploy. Then open the site on your phone, add it to the Home Screen, and turn on notifications in Settings.

The reminder time is set for everyone in `vercel.json`, in UTC. The default, `0 15 * * *`, is 15:00 UTC. On Vercel's free plan it can arrive up to an hour late. `regions` in the same file should be close to your database.

Supabase pauses free projects after a week with little activity. If that happens, restore the project from its dashboard.

Notifications also work on your laptop without hosting, as long as the app is running.

## Skills

How the chat teaches is written in plain language in `skills/tutoring/SKILL.md`. Edit it to change how it works, or add your own as `skills/<name>/SKILL.md`. Every skill is sent with each message, so keep them short. One marked `chat: false`, such as `puzzles`, is only used where the app needs it.

## How it works

- **Chat** is the home page. It answers like any other assistant until you want to learn something. Then it proposes a plan, or a change to one you have. Nothing is saved until you approve or tell it to.
- **Plans** are outlines. Each day's tasks are written when you reach that day, so they can respond to your latest feedback.
- **Missed days** slide forward. Nothing becomes overdue.
- **Links** suggested by the model are opened by the app first. Missing pages are marked, and if nothing readable is left, the tutor writes a short lesson instead.
- **GitHub** can be read from any chat and from the panel beside a task: ask for a review of a repository, file, commit or pull request, and the tutor opens what it needs. It only reads, and only when you ask. Add a token in Settings for private repositories. Lock files are skipped, and files that usually hold secrets, such as `.env`, are never opened.
- **Web search** uses your model's own search whenever it has one: ChatGPT plans, OpenAI, Anthropic, Google and OpenRouter search inside the model, and DeepSeek models use DeepSeek's search service with the same key. For models without one (Ollama and "Other"), you can choose DeepSeek or Tavily as a backup in Settings. The two are never used together. It also helps choose each day's reading, and can be turned off.
- **Questions** after a reading are word puzzles: tap the blocks into order to answer, and drag them to rearrange. A solved puzzle earns two of three stars, and explaining it in your own words earns the third. Explaining first earns all three. A reading is done once every question has two stars. Puzzles are written while you read, by the rules in `skills/puzzles/SKILL.md`. Each one has to pass a set of checks and be solved by the model from its blocks alone, or the question stays a typed one. What you type is saved as you go.
- **Hands-on tasks** review your code and your answers separately. The task is done once both have passed.
- **Reviews** compare your work with the task's "done when" list. Submit a GitHub link, pasted code or written answers. A repository or branch link is reviewed as it is now; a commit or pull request link, by what it changed.
- **Skills** only rise for work that passed a review, one step a day at most.

| Where | What |
|---|---|
| `src/lib/tutor.ts` | Prompts and the learning loop |
| `src/lib/chat.ts`, `src/lib/proposal.ts` | The home page chat and its plan offers |
| `src/lib/ai.ts` | Talking to any provider |
| `src/lib/chatgpt.ts` | Sign in with ChatGPT |
| `src/lib/db.ts`, `src/lib/migrations.ts` | The database, and the rules that keep people's data apart |
| `src/lib/accounts.ts`, `src/lib/context.ts` | Sign-in, and who a request belongs to |
| `src/lib/plan-file.ts` | Exported plans |
| `src/lib/documents.ts` | Files and text people share |
| `src/lib/schedule.ts` | Study dates |
| `src/app/api` | The API |
| `src/components` | The interface |

## Develop

```sh
npm run typecheck
npm test
npm run mock-ai   # a pretend AI provider and login service, so you can click around without keys
```

With the mock running, choose **Other** in Settings, use the address `http://localhost:4010/v1` and the model `mock`. It can also stand in for ChatGPT sign-in; `scripts/mock-chatgpt.mjs` says how, and `scripts/mock-supabase.mjs` does the same for accounts.
