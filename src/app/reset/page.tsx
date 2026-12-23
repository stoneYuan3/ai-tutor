import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountForm } from "@/components/account";
import { accountsOn } from "@/lib/context";
export const metadata: Metadata = { title: "Choose a new password" };
export default async function Page({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  if (!accountsOn()) redirect("/");
  return <AccountForm mode="reset" note={m} invite={!!process.env.SIGNUP_CODE} />;
}
