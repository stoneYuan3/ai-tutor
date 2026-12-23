import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountForm } from "@/components/account";
import { accountsOn } from "@/lib/context";
export const metadata: Metadata = { title: "Reset your password" };
export default async function Page({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  if (!accountsOn()) redirect("/");
  return <AccountForm mode="forgot" note={m} invite={!!process.env.SIGNUP_CODE} />;
}
