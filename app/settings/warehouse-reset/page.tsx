"use client";
import { useState } from "react";
import { Sidebar } from "@/components/sidebar";
import { WarehouseOperationalReset } from "@/components/warehouse-operational-reset";

export default function WarehouseResetPage(){
  const [allowed,setAllowed]=useState(false);
  const [checked,setChecked]=useState(false);
  const [error,setError]=useState("");
  async function verify(){
    try{
      const {createClient}=await import("@/lib/supabase/client");
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login tidak ditemukan.");
      const {data,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!data?.is_active||data.role!=="SUPER_ADMIN")throw new Error("Menu hanya tersedia untuk SUPER_ADMIN aktif.");
      setAllowed(true);
    }catch(e){setError(e instanceof Error?e.message:"Verifikasi akses gagal.");}
    finally{setChecked(true);}
  }
  if(!checked)return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-8 lg:pl-[304px]"><div className="mx-auto max-w-4xl rounded-xl bg-white p-6"><h1 className="text-xl font-semibold">Reset Warehouse</h1><button onClick={()=>void verify()} className="mt-4 rounded-lg bg-emerald-700 px-4 py-2 text-white">Verifikasi Akses Super Admin</button></div></main></div>;
  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-4xl space-y-5">{allowed?<WarehouseOperationalReset/>:<div className="rounded-xl border border-rose-200 bg-white p-5 text-rose-700">{error}</div>}</div></main></div>;
}
