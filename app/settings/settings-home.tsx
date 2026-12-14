"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Settings2, Bell, ShieldCheck, SlidersHorizontal, Building2, UserCircle2, ArrowRight, Clock3 } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";

export default function SettingsHome() {
  const [role,setRole] = useState("");
  const [loading,setLoading] = useState(true);
  useEffect(()=>{let live=true;(async()=>{try{const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)return;const {data}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(live&&data?.is_active)setRole(data.role||"");}finally{if(live)setLoading(false);}})();return()=>{live=false}},[]);
  const cards=[
    {title:"Preferensi sistem",desc:"Pengaturan tampilan, format tanggal, zona waktu, dan preferensi workspace.",icon:SlidersHorizontal,href:"/settings/preferences",label:"Kelola preferensi"},
    {title:"Notifikasi",desc:"Pengaturan pemberitahuan dan informasi aktivitas sistem.",icon:Bell,href:"/settings/notifications",label:"Atur notifikasi"},
    {title:"Keamanan akun",desc:"Pengelolaan sesi, profil, serta akses akun HRM.",icon:ShieldCheck,href:"/profile",label:"Kelola akun"},
    {title:"Identitas perusahaan",desc:"Nama perusahaan, alamat plant, kontak, dan informasi legalitas.",icon:Building2,href:"/company",label:"Buka identitas"},
  ];
  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-7 sm:px-6 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-5xl">
    <div className="mb-7"><p className="text-[10px] font-semibold tracking-[0.18em] text-emerald-700">ADMINISTRATION</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Pengaturan</h1><p className="mt-2 text-sm text-slate-500">Pusat pengaturan umum HR Management System.</p></div>
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-start gap-3"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><Settings2 size={22}/></span><div><h2 className="font-semibold text-slate-900">Pengaturan workspace</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">Kelola preferensi aplikasi dan keamanan melalui satu tempat. Data operasional perusahaan tetap dikelola pada menu masing-masing.</p></div></div></section>
    <div className="grid gap-3 md:grid-cols-2">{cards.map(card=>{const Icon=card.icon;return <Link href={card.href} key={card.title} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"><div className="flex items-start gap-3"><span className="rounded-xl bg-slate-50 p-3 text-slate-600 group-hover:bg-emerald-50 group-hover:text-emerald-700"><Icon size={20}/></span><div className="min-w-0 flex-1"><h3 className="font-semibold text-slate-900">{card.title}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{card.desc}</p><span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-emerald-700">{card.label}<ArrowRight size={14}/></span></div></div></Link>})}</div>
    {!loading&&role==="SUPER_ADMIN"&&<section className="mt-6 rounded-2xl border border-rose-200 bg-white p-5"><div className="flex items-center gap-3"><span className="rounded-xl bg-rose-50 p-3 text-rose-700"><Clock3 size={20}/></span><div className="flex-1"><h2 className="font-semibold text-slate-900">Administrasi lanjutan</h2><p className="mt-1 text-xs text-slate-500">Fitur khusus Super Admin untuk pengelolaan operasional sistem.</p></div><Link href="/settings/reset" className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white">Menu reset data</Link></div></section>}
  </div></main></div>;
}
