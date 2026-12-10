"use client";

import { Sidebar } from "@/components/sidebar";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ModulePlaceholder } from "@/components/module-placeholder";

type Props = { title: string; description: string };

export function ModulePageClient({ title, description }: Props) {
  const [allowed,setAllowed] = useState(false);
  const [checking,setChecking] = useState(true);
  useEffect(() => {
    let active = true;
    async function verify() {
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) { window.location.replace("/hrm-management-system/login/"); return; }
        const { data: profile } = await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
        if (!profile?.is_active || !["SUPER_ADMIN","HRD"].includes(profile.role)) { await supabase.auth.signOut(); window.location.replace("/hrm-management-system/login/"); return; }
        if(active) setAllowed(true);
      } finally { if(active) setChecking(false); }
    }
    void verify();
    return () => { active = false; };
  }, []);
  if(checking || !allowed) return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><p className="text-sm text-slate-600">Memverifikasi akses HRM...</p></main>;
  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar userName="HRM User" userRole="HRM" authenticated={true}/>
      <main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10">
        <ModulePlaceholder title={title} description={description}/>
      </main>
    </div>
  );
}
