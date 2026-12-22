import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlanForm } from "@/components/plan-form";
import { getActivePlan, getSettings } from "@/lib/data";
export const metadata: Metadata = { title: "Create a plan" };
export default async function New() {
  const settings = await getSettings();
  if (!settings.active_provider) redirect("/settings");
  return <div className="page"><PlanForm about={settings.about} minutes={settings.minutes_per_day} weekdays={settings.weekdays} replacing={(await getActivePlan())?.plan.title} /></div>;
}
