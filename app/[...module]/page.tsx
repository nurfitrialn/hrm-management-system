import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { hrmModules } from "@/lib/hrm/navigation";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ module: string[] }> };

export default async function ModulePage({ params }: Props) {
  const { module } = await params;
  const path = "/" + module.join("/");
  const entry = hrmModules.find((item) => item.href === path);
  if (!entry) notFound();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) notFound();

  const { data: profile } = await supabase.from("user_profiles")
    .select("full_name, role").eq("id", user.id).maybeSingle();

  return <div className="min-h-screen bg-slate-50">
    <Sidebar userName={profile?.full_name || user.email?.split("@")[0] || "Pengguna HRM"} userRole={profile?.role || "USER"}/>
    <main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10">
      <ModulePlaceholder title={entry.title} description={entry.description}/>
    </main>
  </div>;
}
