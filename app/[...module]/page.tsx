import { notFound } from "next/navigation";
import { hrmModules } from "@/lib/hrm/navigation";
import { ModulePageClient } from "@/components/module-page-client";

export const dynamicParams = false;

export function generateStaticParams() {
  return hrmModules.map((item) => ({ module: item.href.slice(1).split("/") }));
}

export default async function ModulePage({ params }: { params: Promise<{ module: string[] }> }) {
  const { module } = await params;
  const path = "/" + module.join("/");
  const entry = hrmModules.find((item) => item.href === path);
  if (!entry) notFound();
  return <ModulePageClient title={entry.title} description={entry.description}/>;
}
