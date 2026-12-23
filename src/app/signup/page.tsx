import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountForm } from "@/components/account";
import { accountsOn } from "@/lib/context";
export const metadata: Metadata = { title: "Create an account" };
export default async function Page({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  if (!accountsOn()) redirect("/");
  return <AccountForm mode="signup" note={m} invite={!!process.env.SIGNUP_CODE} />;
}
