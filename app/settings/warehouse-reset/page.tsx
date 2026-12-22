"use client";

import { useEffect, useState } from "react";
import { Sidebar } from "@/components/sidebar";
import { WarehouseOperationalReset } from "@/components/warehouse-operational-reset";
import { createClient } from "@/lib/supabase/client";

export default function WarehouseResetPage(){
  const [allowed,setAllowed]=useState(false);
  const [checked,setChecked]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let live=true;
    void (async()=>{
      try{
        const db=createClient();
        const {data:{user},error:authError}=await db.auth.getUser();
        if(authError)throw authError;
        if(!user)throw new Error("Sesi login tidak ditemukan.");
        const {data,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
        if(profileError)throw profileError;
        if(!data?.is_active||data.role!=="SUPER_ADMIN")throw new Error("Menu hanya tersedia untuk SUPER_ADMIN aktif.");
        if(live)setAllowed(true);
      }catch(e){if(live)setError(e instanceof Error?e.message:"Verifikasi akses gagal.");}
      finally{if(live)setChecked(true);}
    })();
    return ()=>{live=false;};
  },[]);
  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-4xl space-y-5">{!checked?<div className="rounded-xl bg-white p-6 text-sm text-slate-500">Memverifikasi akses Super Admin...</div>:allowed?<WarehouseOperationalReset/>:<div className="rounded-xl border border-rose-200 bg-white p-5 text-rose-700">{error||"Akses ditolak."}</div>}</div></main></div>;
}
