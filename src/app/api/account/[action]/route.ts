import { cookies } from "next/headers";
import { z } from "zod";
import { changePassword, deleteAccount, forgot, resetPassword, signIn, signOutEverywhere, signUp } from "@/lib/accounts";
import { accountsOn, sessionUser } from "@/lib/context";
import { publicRoute, UserError } from "@/lib/errors";

const body = z.object({ email: z.email("Enter a valid email address.").max(254), password: z.string().max(200), current: z.string().max(200), invite: z.string().max(200), everywhere: z.boolean() }).partial();
const need = (value: string | undefined, message: string) => { if (!value) throw new UserError(message); return value; };

export const POST = publicRoute<{ params: Promise<{ action: string }> }>(async (request, { params }) => {
  const { action } = await params;
  if (!accountsOn() && action !== "logout") throw new UserError("Accounts aren't turned on.", 404);
  const parsed = body.safeParse(await request.json());
  if (!parsed.success) throw new UserError(parsed.error.issues[0].path[0] === "email" ? "Enter a valid email address." : "Something in the form is missing or too long.");
  const { email, password, current, invite = "", everywhere } = parsed.data;
  switch (action) {
    case "signup": return signUp(request, need(email, "Enter your email."), need(password, "Choose a password."), invite);
    case "login": return signIn(request, need(email, "Enter your email."), need(password, "Enter your password."));
    case "forgot": return forgot(request, need(email, "Enter your email."));
    case "reset": return resetPassword(request, need(password, "Choose a password."));
    case "logout": {
      const user = await sessionUser();
      if (everywhere && user && accountsOn()) await signOutEverywhere(user);
      (await cookies()).delete("session");
      return;
    }
    case "password": {
      const user = await sessionUser();
      if (!user) throw new UserError("Sign in again to continue.", 401);
      return changePassword(request, user, need(current, "Enter your current password."), need(password, "Choose a new password."));
    }
    case "delete": {
      const user = await sessionUser();
      if (!user) throw new UserError("Sign in again to continue.", 401);
      await deleteAccount(user, need(password, "Enter your password."));
      return;
    }
    default: throw new UserError("That page doesn't exist.", 404);
  }
});
