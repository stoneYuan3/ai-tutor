import type { Metadata } from "next";
import { NameForm, PasswordForm, SessionTools } from "@/components/account";
import { ContextBox } from "@/components/context";
import { getProfile } from "@/lib/data";
import { listDocuments, TOTAL_LIMIT } from "@/lib/documents";
export const metadata: Metadata = { title: "Profile" };

export default async function Profile() {
  const { name, email, since, canSignOut } = await getProfile();
  const joined = since && new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(since));
  return <div className="page stack" style={{ gap: "4rem" }}><h1>Profile</h1>
    <NameForm name={name} email={email} since={joined} />
    <ContextBox items={(await listDocuments()).filter((d) => d.everywhere)} limit={TOTAL_LIMIT} title="About you" />
    {email && <PasswordForm />}
    {canSignOut && <SessionTools accounts={!!email} />}
  </div>;
}
