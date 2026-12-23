import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { LOCAL_USER } from "./migrations";

/** With Supabase connected, everyone signs in with their own account. Without it, the app has one local user. */
export const accountsOn = () => !!process.env.SUPABASE_URL;

const store = globalThis as unknown as { __user?: AsyncLocalStorage<string> };
const user = (store.__user ??= new AsyncLocalStorage<string>());

/** Runs something on behalf of one person. Everything it reads or writes is limited to their data. */
export const runAs = <T>(id: string, work: () => T) => user.run(id, work);

/** Who the current request belongs to, or undefined if nobody is signed in. */
export const sessionUser = cache(async (): Promise<string | undefined> => {
  if (!accountsOn()) return LOCAL_USER;
  const [{ cookies }, { readSession }, { system }] = await Promise.all([import("next/headers"), import("./crypto"), import("./db")]);
  const session = readSession((await cookies()).get("session")?.value);
  if (!session) return undefined;
  const [account] = await system.query(`select id from accounts where id::text = $1 and epoch = $2`, [session.user, session.epoch]);
  return account?.id;
});

/** API routes set the user up front. Pages find it here, and go to the sign-in page if there is none. */
export async function currentUser(): Promise<string> {
  const id = user.getStore() ?? (await sessionUser());
  if (id) return id;
  const { redirect } = await import("next/navigation");
  return redirect("/login");
}
