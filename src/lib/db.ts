import { mkdirSync } from "node:fs";
import path from "node:path";
import { currentUser } from "./context";
import { MIGRATIONS } from "./migrations";

/**
 * One small interface over two databases:
 *  - PGlite (Postgres running inside Node, stored in ./data) by default
 *  - a real Postgres server when DATABASE_URL is set
 */
export type Query = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
/** `user` limits the transaction to that person's rows. Without it, the app acts as the owner of all tables. */
type Transaction = <T>(fn: (q: Query) => Promise<T>, user?: string) => Promise<T>;

// Set for this transaction only, so a shared connection never carries one person's access over to the next.
const actAs = (user: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(user)) throw new Error("Invalid user id");
  return `set local role tutor_app; set local app.user_id = '${user}'`;
};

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

async function migrate(q: Query, run: (sql: string) => Promise<unknown>) {
  await run("create table if not exists schema_version (version int primary key); alter table schema_version enable row level security;");
  const [{ version }] = await q<{ version: number }>("select coalesce(max(version), 0)::int as version from schema_version");
  for (let i = version; i < MIGRATIONS.length; i++) {
    await run(MIGRATIONS[i]);
    await q("insert into schema_version values ($1)", [i + 1]);
  }
}

async function open(): Promise<Transaction> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ ...connectionOptions(url), max: 8 });
    pool.on("error", (error) => console.warn("[db] idle connection lost:", error.message));
    const tx: Transaction = async (fn, user) => {
      const client = await pool.connect();
      let broken: Error | undefined;
      try {
        await client.query(user ? `begin; ${actAs(user)}` : "begin");
        const out = await fn(async (sql, params) => (await client.query(sql, params as any[])).rows);
        await client.query("commit");
        return out;
      } catch (error) {
        await client.query("rollback").catch((e) => { broken = e; });
        throw error;
      } finally {
        client.release(broken);
      }
    };
    // The lock stops two cold starts from changing the tables at the same time.
    await tx(async (q) => {
      await q("select pg_advisory_xact_lock(727001)");
      await migrate(q, (sql) => q(sql));
    });
    return tx;
  }

  if (process.env.VERCEL) throw new Error("Set DATABASE_URL to a hosted Postgres database. The built-in one needs a disk that persists.");

  const { PGlite } = await import("@electric-sql/pglite");
  const dir = path.join(dataDir(), "db");
  mkdirSync(dir, { recursive: true });
  const lite = await PGlite.create(dir);
  const tx: Transaction = (fn, user) => lite.transaction(async (t) => {
    if (user) await t.exec(actAs(user));
    return fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any[]);
  }) as Promise<any>;
  await lite.transaction((t) => migrate(async (sql, params) => (await t.query(sql, params as any[])).rows as any[], (sql) => t.exec(sql)));
  return tx;
}

export function dataDir() {
  return process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");
}

// Kept on globalThis so hot reloads and the reminder timer share one connection.
const store = globalThis as unknown as { __db?: Promise<Transaction> };
const database = () => (store.__db ??= open().catch((error) => {
  store.__db = undefined;
  throw error;
}));

/** Several statements that succeed or fail together, limited to the signed-in person's rows. */
export const tx = async <T>(fn: (q: Query) => Promise<T>) => {
  const user = await currentUser();
  return (await database())(fn, user);
};
/** One statement, limited to the signed-in person's rows. */
export const query: Query = (sql, params) => tx((q) => q(sql, params));

/** Full access, for the few things that aren't about one person: accounts, sign-in and the reminder schedule. */
export const system = {
  tx: async <T>(fn: (q: Query) => Promise<T>) => (await database())(fn),
  query: (async (sql, params) => (await database())((q) => q(sql, params))) as Query,
};
