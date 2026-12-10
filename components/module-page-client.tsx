"use client";

import { Sidebar } from "@/components/sidebar";
import { ModulePlaceholder } from "@/components/module-placeholder";

type Props = { title: string; description: string };

export function ModulePageClient({ title, description }: Props) {
  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar userName="Akses umum" userRole="HRM Workspace" authenticated={false}/>
      <main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10">
        <ModulePlaceholder title={title} description={description}/>
      </main>
    </div>
  );
}
