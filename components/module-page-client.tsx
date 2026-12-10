"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { createClient } from "@/lib/supabase/client";

type Props = { title: string; description: string };

export function ModulePageClient({ title, description }: Props) {
  const router = useRouter();
  const [user, setUser] = useState<{ name: string; role: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function checkAccess() {
      const supabase = createClient();
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) { router.replace("/login"); return; }
      const { data: profile } = await supabase.from("user_profiles")
        .select("full_name, role, is_active").eq("id", authUser.id).maybeSingle();
      if (!profile || !profile.is_active) {
        await supabase.auth.signOut();
        router.replace("/login?error=profile_not_provisioned");
        return;
      }
      if (active) {
        setUser({ name: profile.full_name || authUser.email?.split("@")[0] || "Pengguna HRM", role: profile.role });
        setLoading(false);
      }
    }
    checkAccess();
    return () => { active = false; };
  }, [router]);

  if (loading || !user) return <main className="grid min-h-screen place-items-center bg-slate-50 text-sm text-slate-500">Memeriksa akses modul...</main>;

  return <div className="min-h-screen bg-slate-50"><Sidebar userName={user.name} userRole={user.role}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><ModulePlaceholder title={title} description={description}/></main></div>;
}
