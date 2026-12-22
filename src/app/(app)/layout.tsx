import { connection } from "next/server";
import { Nav } from "@/components/nav";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await connection(); // everything here is personal and live, so nothing is prerendered
  return <div className="shell"><Nav /><main>{children}</main></div>;
}
