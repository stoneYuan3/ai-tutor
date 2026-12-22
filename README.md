# Tutor

A senior engineer that plans your learning, one small milestone a day.

You say how long you have and, if you like, what interests you. Tutor drafts a plan, prepares each day's tasks when the day comes, points you to good reading, reviews what you submit, and remembers which skills it has seen in your work.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

Open <http://localhost:3000>, connect an AI model, and create a plan. There is no database to set up: a small Postgres runs inside the app and keeps everything in `./data`. Back up or delete that folder to keep or reset your progress. Run only one copy of the app at a time.

## AI models

Choose any of these in Settings, and switch whenever you want. Your plan and progress stay the same.

- **ChatGPT plan**: sign in with your ChatGPT account and use your subscription, with no API key. It shares your plan's usage limits. Sign in on the laptop that runs the app. A hosted copy using the same `DATABASE_URL` and `APP_SECRET` can then use that sign-in too.
- **OpenRouter, Anthropic, OpenAI, Google**: paste an API key. Usage is billed by the provider, separately from any chat subscription.
- **Ollama**: free, on your own computer. Small models often struggle to write a whole plan. If answers get cut off, raise Ollama's context length to at least 16k.
- **Other**: any service with an OpenAI-compatible API.

Keys are encrypted before they are stored.

## On your phone

**Same Wi-Fi, for reading and tasks.** Create `.env.local` with a password, then start the shared version:

```sh
echo "APP_PASSWORD=something-long-and-private" > .env.local
npm run lan
```

It prints the address to open on your phone. Stop `npm run dev` first. This connection isn't encrypted, so only use it on a network you trust.

**Anywhere, with morning notifications.** Browsers only allow notifications on secure (https) sites, so the app has to be hosted. On Vercel:

1. Create a [Supabase](https://supabase.com) project. Under **Connect**, copy the **Transaction pooler** address and put your database password in it. That is your `DATABASE_URL`. The app creates its own tables.
2. Import this repository into Vercel and set `DATABASE_URL`, `APP_PASSWORD`, `APP_SECRET` and `CRON_SECRET` (see `.env.example`).
3. Open the site on your phone, add it to the Home Screen, then turn on notifications in Settings.

To use the same data on your laptop, put the same `DATABASE_URL` and `APP_SECRET` in `.env.local`. Progress already in `./data` isn't copied across.

Supabase pauses free projects after a week with little activity. If that happens, restore the project from its dashboard.

The reminder time is set in `vercel.json`, in UTC. The default, `0 15 * * *`, is 15:00 UTC, so change the hour to match your morning. On Vercel's free plan it can arrive up to an hour late.

Notifications also work on your laptop without hosting, as long as the app is running.

## How it works

- **Plans** are outlines. Each day's tasks are written when you reach that day, so they can respond to your latest feedback.
- **Missed days** slide forward. Nothing becomes overdue.
- **Links** suggested by the model are opened by the app first. Missing pages are marked, and if nothing readable is left, the tutor writes a short lesson instead.
- **Reviews** compare your work with the task's "done when" list. Submit a GitHub link, pasted code or written answers.
- **Skills** only rise for work that passed a review, one step a day at most.

| Where | What |
|---|---|
| `src/lib/tutor.ts` | Prompts and the learning loop |
| `src/lib/ai.ts` | Talking to any provider |
| `src/lib/chatgpt.ts` | Sign in with ChatGPT |
| `src/lib/db.ts` | Tables, and the switch between built-in and hosted Postgres |
| `src/lib/schedule.ts` | Study dates |
| `src/app/api` | The API |
| `src/components` | The interface |

## Develop

```sh
npm run typecheck
npm test
npm run mock-ai   # a pretend AI provider, so you can click around without a key
```

With the mock running, choose **Other** in Settings, use the address `http://localhost:4010/v1` and the model `mock`. It can also stand in for ChatGPT sign-in; `scripts/mock-chatgpt.mjs` says how.
