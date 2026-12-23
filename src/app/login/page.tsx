import type { Metadata } from "next";
import { AccountForm } from "@/components/account";
import { PasswordLogin } from "@/components/password-login";
import { accountsOn } from "@/lib/context";
export const metadata: Metadata = { title: "Sign in" };
export default async function Login({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  return accountsOn() ? <AccountForm mode="login" note={m} /> : <PasswordLogin />;
}
