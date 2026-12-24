/**
 * The database, as a list of steps. Each step runs once, in order, when the app starts.
 * Never edit a step that has been released: add a new one.
 *
 * Every table with a user_id is protected by the database itself. The app switches to the
 * restricted role "tutor_app" for each query, and the policies below only let that role
 * touch rows of the person set in app.user_id. Forgetting a "where" clause can't leak data.
 */
const LOCAL_USER = "00000000-0000-0000-0000-000000000000";

const baseline = `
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
`;

const OWNED = ["settings", "connections", "plans", "days", "tasks", "messages", "skills", "push_subscriptions", "chatgpt", "chats", "chat_messages"];
const protect = (table: string) => `
alter table ${table} enable row level security;
create policy own_rows on ${table} to tutor_app using (user_id = app_user()) with check (user_id = app_user());
grant select, insert, update, delete on ${table} to tutor_app;
create index if not exists ${table}_user on ${table} (user_id);`;

const accountsAndPlans = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'tutor_app') then create role tutor_app nologin; end if;
end $$;
grant tutor_app to current_user;
grant usage on schema public to tutor_app;
create function app_user() returns uuid language sql stable set search_path = '' as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create table accounts (
  id uuid primary key,
  email text not null default '',
  epoch int not null default 1,
  created_at timestamptz not null default now()
);
create table app_state (key text primary key, value jsonb not null);
create table attempts (key text not null, at timestamptz not null default now());
create index attempts_key on attempts (key, at);
-- Row level security with no policy: only the app itself can read these.
alter table accounts enable row level security;
alter table app_state enable row level security;
alter table attempts enable row level security;
insert into accounts (id) values ('${LOCAL_USER}');
insert into app_state (key, value) select 'vapid', vapid from settings where vapid is not null;

-- Everything saved before accounts existed belongs to the local user for now.
${OWNED.map((t) => `
alter table ${t} add column user_id uuid references accounts(id) on delete cascade;
update ${t} set user_id = '${LOCAL_USER}';
alter table ${t} alter column user_id set not null, alter column user_id set default app_user();`).join("")}
alter table settings drop constraint settings_pkey, drop column id, drop column vapid, add primary key (user_id);
alter table chatgpt drop constraint chatgpt_pkey, drop column id, add primary key (user_id), add column state_hash text unique;
alter table connections drop constraint connections_pkey, add primary key (user_id, provider);
drop index skills_name;
create unique index skills_name on skills (user_id, lower(name));

-- Several plans can be on at once. A plan that is off has no dates.
drop index one_active_plan;
alter table plans add column active boolean not null default false;
alter table plans add column focus text not null default 'balanced';
update plans set active = (status = 'active');
update plans set status = 'open' where status <> 'completed';
alter table plans alter column status set default 'open';
alter table days alter column date drop not null;
update days set date = null where completed_on is null and plan_id in (select id from plans where not active);

create table documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app_user() references accounts(id) on delete cascade,
  chat_id uuid references chats(id) on delete set null,
  name text not null,
  content text not null,
  everywhere boolean not null default false,
  created_at timestamptz not null default now()
);
create table plan_documents (
  user_id uuid not null default app_user() references accounts(id) on delete cascade,
  plan_id uuid not null references plans(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  primary key (plan_id, document_id)
);
alter table chat_messages add column attachments jsonb not null default '[]';
${[...OWNED, "documents", "plan_documents"].map(protect).join("\n")}
`;

// "About you" used to be one text field. It becomes an ordinary item that can be opened, edited and removed.
const aboutAsContext = `
alter table documents add column notes boolean not null default false;
create unique index documents_notes on documents (user_id) where notes;
insert into documents (user_id, name, content, everywhere) select user_id, 'About me', about, true from settings where btrim(about) <> '';
alter table settings drop column about;
`;

const names = `alter table settings add column name text not null default '';`;

// What the tutor did to their plans in a message, and how it went.
const outcomes = `alter table chat_messages add column outcomes jsonb not null default '[]';`;

// How a plan was before each change, so the change can be undone.
const planVersions = `
create table plan_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app_user() references accounts(id) on delete cascade,
  plan_id uuid not null references plans(id) on delete cascade,
  number bigint generated always as identity,
  before jsonb not null,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index plan_versions_plan on plan_versions (plan_id, number);
${protect("plan_versions")}
`;

const webSearch = `alter table settings add column web_search boolean not null default true, add column search_backup text not null default 'off', add column search_key text;`;

// Feedback on each question of a task, by its position.
const answerChecks = `alter table tasks add column checks jsonb not null default '{}';`;

// Readings: a puzzle for each question, how it went, and stars. Two for a solved puzzle, three for an explanation that passed.
// Answers that passed before there were stars were explanations, so they get all three.
const puzzlesAndStars = `
alter table tasks add column puzzles jsonb not null default '{}', add column puzzles_claimed timestamptz, add column plays jsonb not null default '{}', add column stars jsonb not null default '{}';
update tasks set stars = coalesce((select jsonb_object_agg((n - 1)::text, 3) from generate_series(1, jsonb_array_length(questions)) n
  where feedback->>'verdict' = 'pass' or checks->((n - 1)::text)->>'verdict' = 'pass'), '{}') where kind = 'read';
`;

export const MIGRATIONS = [baseline, accountsAndPlans, aboutAsContext, names, outcomes, planVersions, webSearch, answerChecks, puzzlesAndStars];
export { LOCAL_USER };
