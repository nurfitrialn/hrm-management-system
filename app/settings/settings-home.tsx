"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Settings2, SlidersHorizontal, ArrowRight, RotateCcw } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";

export default function SettingsHome() {
  const [role,setRole] = useState("");
  const [loading,setLoading] = useState(true);
  useEffect(()=>{let live=true;(async()=>{try{const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)return;const {data}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(live&&data?.is_active)setRole(data.role||"");}finally{if(live)setLoading(false);}})();return()=>{live=false}},[]);
  const cards=[
    {title:"Preferensi Sistem",desc:"Atur bahasa, tampilan aplikasi, format tanggal, zona waktu, dan preferensi workspace.",icon:SlidersHorizontal,href:"/settings/preferences",label:"Kelola preferensi"},
    {title:"Reset Operasional Warehouse",desc:"Audit dan preview reset jadwal operasional, fingerprint, absensi, dan lembur Warehouse periode November–Desember 2026.",icon:RotateCcw,href:"/settings/warehouse-reset",label:"Audit & preview reset",adminOnly:true},
  ];
  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-7 sm:px-6 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-5xl">
    <div className="mb-7"><p className="text-[10px] font-semibold tracking-[0.18em] text-emerald-700">ADMINISTRATION</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Pengaturan</h1><p className="mt-2 text-sm text-slate-500">Pusat pengaturan umum HR Management System.</p></div>
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-start gap-3"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><Settings2 size={22}/></span><div><h2 className="font-semibold text-slate-900">Pengaturan workspace</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">Kelola preferensi aplikasi dan keamanan melalui satu tempat. Data operasional perusahaan tetap dikelola pada menu masing-masing.</p></div></div></section>
    <div className="grid gap-3 md:grid-cols-2">{cards.filter(card=>!card.adminOnly||(!loading&&role==="SUPER_ADMIN")).map(card=>{const Icon=card.icon;return <Link href={card.href} key={card.title} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"><div className="flex items-start gap-3"><span className="rounded-xl bg-slate-50 p-3 text-slate-600 group-hover:bg-emerald-50 group-hover:text-emerald-700"><Icon size={20}/></span><div className="min-w-0 flex-1"><h3 className="font-semibold text-slate-900">{card.title}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{card.desc}</p><span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-emerald-700">{card.label}<ArrowRight size={14}/></span></div></div></Link>})}
      {!loading&&role==="SUPER_ADMIN"&&<Link href="/settings/reset" className="group flex items-start gap-3 rounded-2xl border border-rose-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-rose-300 hover:shadow-md"><span className="rounded-xl bg-rose-50 p-3 text-rose-700"><RotateCcw size={20}/></span><span className="min-w-0 flex-1"><b className="block text-sm text-slate-900">Reset Data</b><span className="mt-1 block text-xs leading-5 text-slate-500">Kelola reset kelompok data operasional. Khusus Super Admin.</span><span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-rose-700">Buka Reset Data<ArrowRight size={14}/></span></span></Link>}
    </div>
  </div></main></div>;
}
