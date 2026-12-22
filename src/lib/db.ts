import { mkdirSync } from "node:fs";
import path from "node:path";

/**
 * One small interface over two databases:
 *  - PGlite (Postgres running inside Node, stored in ./data) by default
 *  - a real Postgres server when DATABASE_URL is set
 */
export type Query = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
type Database = { query: Query; tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T> };

const SCHEMA = `
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  about text not null default '',
  language text not null default 'English',
  timezone text not null default '',
  minutes_per_day int not null default 60,
  weekdays jsonb not null default '[1,2,3,4,5]',
  reminder_time text not null default '08:00',
  reminder_on boolean not null default false,
  last_reminder text not null default '',
  active_provider text,
  github_token text,
  vapid jsonb
);
alter table settings add column if not exists instructions text not null default '';
insert into settings (id) values (1) on conflict do nothing;

create table if not exists connections (
  provider text primary key,
  base_url text not null default '',
  model text not null,
  api_key text,
  updated_at timestamptz not null default now()
);

create table if not exists plans (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  summary text not null,
  why text not null default '',
  interest text not null default '',
  minutes_per_day int not null,
  weekdays jsonb not null,
  status text not null default 'active',
  created_at timestamptz not null default now()
);
create unique index if not exists one_active_plan on plans (status) where status = 'active';

create table if not exists days (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references plans(id) on delete cascade,
  position int not null,
  date text not null,
  title text not null,
  objective text not null,
  intro text not null default '',
  prep_started_at timestamptz,
  completed_on text
);
create index if not exists days_plan on days (plan_id, position);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  day_id uuid not null references days(id) on delete cascade,
  position int not null,
  kind text not null,
  device text not null,
  title text not null,
  minutes int not null,
  brief text not null,
  lesson_topic text,
  lesson text,
  resources jsonb not null default '[]',
  look_for jsonb not null default '[]',
  criteria jsonb not null default '[]',
  questions jsonb not null default '[]',
  draft jsonb not null default '{}',
  feedback jsonb,
  reviewed boolean not null default false,
  scroll real not null default 0,
  done_at timestamptz
);
create index if not exists tasks_day on tasks (day_id, position);

create table if not exists messages (
  id bigint generated always as identity primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  role text not null,
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_task on messages (task_id, id);

create table if not exists skills (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  level int not null,
  evidence jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
create unique index if not exists skills_name on skills (lower(name));

create table if not exists push_subscriptions (
  endpoint text primary key,
  data jsonb not null
);

create table if not exists chats (
  id uuid primary key,
  title text not null,
  updated_at timestamptz not null default now()
);
create table if not exists chat_messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references chats(id) on delete cascade,
  role text not null,
  content text not null,
  result jsonb,
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_chat on chat_messages (chat_id, id);

create table if not exists chatgpt (
  id int primary key default 1 check (id = 1),
  host_id text,
  client_id text,
  sub text,
  email text,
  tokens text,
  expires_at timestamptz,
  pending text
);
insert into chatgpt (id) values (1) on conflict do nothing;

-- Supabase publishes tables in this schema through its web API. With row level security on and no
-- policies, that API can read nothing. The app connects as the tables' owner, so it isn't affected.
${["settings", "connections", "plans", "days", "tasks", "messages", "skills", "push_subscriptions", "chatgpt", "chats", "chat_messages"].map((t) => `alter table ${t} enable row level security;`).join("\n")}
`;

/** Encrypts every connection to a remote database. */
export function connectionOptions(value: string) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const supabase = /\.supabase\.(co|com)$/.test(url.hostname);
  const ca = process.env.DATABASE_CA?.replace(/\\n/g, "\n");
  for (const name of ["sslmode", "uselibpqcompat"]) url.searchParams.delete(name); // these would override the ssl option below
  return {
    connectionString: url.href,
    // Supabase signs its certificates itself, so they can only be verified with DATABASE_CA.
    ssl: local ? false : { ca, rejectUnauthorized: !supabase || !!ca },
  };
}

async function open(): Promise<Database> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ ...connectionOptions(url), max: 5 });
    const tx: Database["tx"] = async (fn) => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const out = await fn(async (sql, params) => (await client.query(sql, params as any[])).rows);
        await client.query("commit");
        return out;
      } catch (error) {
        await client.query("rollback").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    };
    // The lock stops two cold starts from creating the tables at the same time.
    await tx(async (q) => {
      await q("select pg_advisory_xact_lock(727001)");
      await q(SCHEMA);
    });
    return { query: async (sql, params) => (await pool.query(sql, params as any[])).rows, tx };
  }

  if (process.env.VERCEL) throw new Error("Set DATABASE_URL to a hosted Postgres database. The built-in one needs a disk that persists.");

  const { PGlite } = await import("@electric-sql/pglite");
  const dir = path.join(dataDir(), "db");
  mkdirSync(dir, { recursive: true });
  const lite = await PGlite.create(dir);
  await lite.exec(SCHEMA);
  return {
    query: async (sql, params) => (await lite.query(sql, params as any[])).rows as any[],
    tx: (fn) => lite.transaction((t) => fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any[])) as Promise<any>,
  };
}

export function dataDir() {
  return process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");
}

// Kept on globalThis so hot reloads and the reminder timer share one connection.
const store = globalThis as unknown as { __db?: Promise<Database> };
function db() {
  return (store.__db ??= open().catch((error) => {
    store.__db = undefined;
    throw error;
  }));
}

export const query: Query = async (sql, params) => (await db()).query(sql, params);
export const tx = async <T>(fn: (q: Query) => Promise<T>) => (await db()).tx(fn);
