"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, UserCircle2, Mail, ShieldCheck } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";

type Profile = { full_name: string | null; role: string; is_active: boolean };

export default function ProfilePage() {
  const [profile,setProfile]=useState<Profile|null>(null);
  const [email,setEmail]=useState("");
  const [status,setStatus]=useState("Memuat profil akun...");
  useEffect(()=>{
    let mounted=true;
    async function load(){
      try{
        const supabase=createClient();
        const {data:{user},error}=await supabase.auth.getUser();
        if(error) throw error;
        if(!user){if(mounted)setStatus("Anda belum masuk. Silakan masuk untuk melihat profil akun.");return;}
        const {data}=await supabase.from("user_profiles").select("full_name,role,is_active").eq("id",user.id).maybeSingle();
        if(mounted){setEmail(user.email||"");if(data){setProfile(data as Profile);setStatus("");}else setStatus("Profil HRM belum dibuat oleh administrator.");}
      }catch(err){if(mounted)setStatus(err instanceof Error?err.message:"Profil belum dapat dimuat.");}
    }
    load();return()=>{mounted=false;};
  },[]);
  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName={profile?.full_name||"Profil Pengguna"} userRole={profile?.role||"Pengunjung"} authenticated={!!profile}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-4xl"><Link href="/" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-700"><ArrowLeft size={16}/> Kembali ke dashboard</Link><div className="mb-7 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><UserCircle2 size={25}/></span><div><p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">ACCOUNT</p><h1 className="text-3xl font-semibold tracking-tight text-slate-900">Profil Pengguna</h1><p className="mt-1 text-sm text-slate-500">Informasi akun yang digunakan untuk mengakses HRM.</p></div></div>{status?<section className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">{status}{!profile&&<div className="mt-4"><Link href="/login" className="inline-flex rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white">Masuk ke HRM</Link></div>}</section>:<section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex items-center gap-4 border-b border-slate-100 pb-5"><span className="grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-emerald-700"><UserCircle2 size={30}/></span><div><h2 className="text-lg font-semibold text-slate-900">{profile?.full_name||"Pengguna HRM"}</h2><p className="text-sm text-slate-500">{profile?.role}</p></div></div><div className="mt-5 grid gap-4 sm:grid-cols-2"><div className="rounded-xl bg-slate-50 p-4"><div className="flex items-center gap-2 text-xs text-slate-500"><Mail size={15}/> Email akun</div><p className="mt-2 break-all text-sm font-medium text-slate-800">{email}</p></div><div className="rounded-xl bg-slate-50 p-4"><div className="flex items-center gap-2 text-xs text-slate-500"><ShieldCheck size={15}/> Status akun</div><p className="mt-2 text-sm font-medium text-slate-800">{profile?.is_active?"Aktif":"Tidak aktif"}</p></div></div></section>}</div></main></div>;
}
