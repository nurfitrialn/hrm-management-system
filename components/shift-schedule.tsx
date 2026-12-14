"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Clock3, RefreshCw, Save, AlertCircle, CheckCircle2, CalendarDays } from "lucide-react";

type Rule = { employee_group:"OPERATOR"|"LEADER"|"MANAGEMENT"; workdays_per_week:number; effective_minutes_per_day:number; saturday_effective_minutes:number; break_minutes:number };
type Shift = { id:string; shift_code:string; shift_name:string; start_time:string; end_time:string; break_minutes:number; is_overnight:boolean; is_active:boolean };
const initial:Rule[]=[
 {employee_group:"OPERATOR",workdays_per_week:6,effective_minutes_per_day:430,saturday_effective_minutes:300,break_minutes:50},
 {employee_group:"LEADER",workdays_per_week:6,effective_minutes_per_day:430,saturday_effective_minutes:300,break_minutes:50},
 {employee_group:"MANAGEMENT",workdays_per_week:5,effective_minutes_per_day:490,saturday_effective_minutes:0,break_minutes:50}
];
const label:Record<Rule["employee_group"],string>={OPERATOR:"Operator",LEADER:"Leader",MANAGEMENT:"Manajemen"};
const hm=(n:number)=>Math.floor(n/60)+" jam "+n%60+" menit";
const short=(v:string)=>v.slice(0,5);
const errorText=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String((e as {message:unknown}).message):"Terjadi kesalahan.";

export function ShiftSchedule(){
 const [rules,setRules]=useState<Rule[]>(initial);
 const [shifts,setShifts]=useState<Shift[]>([]);
 const [positionRules,setPositionRules]=useState<Array<{id:string;name:string;employee_group:string;workdays_per_week:number;effective_minutes_per_day:number;saturday_effective_minutes:number;break_minutes:number;default_employment_type:string}>>([]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();
   const {data:{user},error:auth}=await db.auth.getUser();if(auth)throw auth;if(!user)throw new Error("Silakan login sebagai Super Admin atau HRD.");
   const {data:profile,error:p}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(p)throw p;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses modul ini hanya untuk Super Admin dan HRD.");
   const [rr,ss,pp]=await Promise.all([
    db.from("work_rule_settings").select("employee_group,workdays_per_week,effective_minutes_per_day,saturday_effective_minutes,break_minutes"),
    db.from("shifts").select("id,shift_code,shift_name,start_time,end_time,break_minutes,is_overnight,is_active").order("shift_code"),
    db.from("positions").select("id,name,employee_group,workdays_per_week,effective_minutes_per_day,saturday_effective_minutes,break_minutes,default_employment_type").order("name")
   ]);
   if(rr.error)throw rr.error;if(ss.error)throw ss.error;if(pp.error)throw pp.error;
   const actual=(rr.data||[]) as Rule[];
   setRules(initial.map(x=>actual.find(y=>y.employee_group===x.employee_group)||x));
   setShifts((ss.data||[]) as Shift[]);
   setPositionRules((pp.data||[]) as Array<{id:string;name:string;employee_group:string;workdays_per_week:number;effective_minutes_per_day:number;saturday_effective_minutes:number;break_minutes:number;default_employment_type:string}>);
  }catch(e){setError(errorText(e));}finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 function update(group:Rule["employee_group"],key:"workdays_per_week"|"effective_minutes_per_day"|"saturday_effective_minutes"|"break_minutes",value:number){
  setRules(old=>old.map(r=>r.employee_group===group?{...r,[key]:value}:r));
 }
 async function save(){
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user}}=await db.auth.getUser();
   if(!user)throw new Error("Sesi login berakhir. Silakan login kembali.");
   const {error:e}=await db.from("work_rule_settings").upsert(rules.map(r=>({...r,updated_at:new Date().toISOString(),updated_by:user.id})),{onConflict:"employee_group"});
   if(e)throw e;setNotice("Aturan hari kerja dan jam efektif berhasil disimpan.");
  }catch(e){setError(errorText(e));}finally{setSaving(false);}
 }
 const field="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800";
 return <div className="space-y-6">
  <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[0.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Aturan Kerja & Shift</h1><p className="mt-2 text-sm text-slate-500">Atur standar kerja per kelompok dan parameter identifikasi shift dari fingerprint.</p></div><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></header>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}</div>}
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><CalendarDays className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Standar Hari Kerja & Jam Efektif</h2><p className="text-xs text-slate-500">Jam efektif di luar waktu istirahat.</p></div></div>
   <div className="mt-4 grid gap-3 md:grid-cols-3">{rules.map(r=><article key={r.employee_group} className="rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-900">{label[r.employee_group]}</h3><label className="mt-3 block text-xs text-slate-600">Hari kerja per minggu<input type="number" min="1" max="7" value={r.workdays_per_week} onChange={e=>update(r.employee_group,"workdays_per_week",Number(e.target.value))} className={field}/></label><label className="mt-3 block text-xs text-slate-600">Jam efektif per hari (menit)<input type="number" min="1" max="1440" value={r.effective_minutes_per_day} onChange={e=>update(r.employee_group,"effective_minutes_per_day",Number(e.target.value))} className={field}/></label><p className="mt-2 text-sm font-medium text-emerald-800">Senin–Jumat: {hm(r.effective_minutes_per_day)} per hari</p><label className="mt-3 block text-xs text-slate-600">Jam efektif hari Sabtu (menit)<input type="number" min="0" max="1440" value={r.saturday_effective_minutes} onChange={e=>update(r.employee_group,"saturday_effective_minutes",Number(e.target.value))} className={field}/></label><p className="mt-2 text-xs text-slate-500">Sabtu: {r.saturday_effective_minutes?hm(r.saturday_effective_minutes):"Tidak dijadwalkan"}</p><label className="mt-3 block text-xs text-slate-600">Istirahat (menit)<input type="number" min="0" max="600" value={r.break_minutes} onChange={e=>update(r.employee_group,"break_minutes",Number(e.target.value))} className={field}/></label><p className="mt-2 text-xs text-slate-500">Total efektif mingguan: {hm((r.workdays_per_week===6?5*r.effective_minutes_per_day+r.saturday_effective_minutes:5*r.effective_minutes_per_day))}</p></article>)}</div>
   <div className="mt-4 flex justify-end"><button onClick={()=>void save()} disabled={saving||loading} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":"Simpan Aturan Kerja"}</button></div>
  </section>
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><CalendarDays className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Aturan Kerja per Jabatan</h2><p className="text-xs text-slate-500">Aturan jabatan menjadi override di atas standar kelompok karyawan.</p></div></div>
   <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Jabatan</th><th className="p-3">Kelompok</th><th className="p-3">Hari / minggu</th><th className="p-3">Menit efektif</th><th className="p-3">Sabtu</th><th className="p-3">Istirahat</th><th className="p-3">Default gaji</th></tr></thead><tbody>{positionRules.map((p)=><tr key={p.id} className="border-t border-slate-100"><td className="p-3 font-medium">{p.name}</td><td className="p-3">{p.employee_group}</td><td className="p-3">{p.workdays_per_week}</td><td className="p-3">{p.effective_minutes_per_day}</td><td className="p-3">{p.saturday_effective_minutes}</td><td className="p-3">{p.break_minutes}</td><td className="p-3">{p.default_employment_type}</td></tr>)}</tbody></table></div>
  </section>
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><Clock3 className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Pengaturan Shift Fingerprint</h2><p className="text-xs text-slate-500">Tanpa jadwal individu; shift dibaca dari rangkaian scan dan ditinjau HRD bila ambigu.</p></div></div>
   <div className="mt-4 grid gap-3 md:grid-cols-2">{shifts.map(s=><article key={s.id} className="rounded-xl border border-slate-200 p-4"><div className="flex items-center justify-between"><h3 className="font-semibold">{s.shift_code} · {s.shift_name}</h3><span className="text-xs text-slate-500">{s.is_active?"Aktif":"Nonaktif"}</span></div><p className="mt-2 text-sm text-slate-700">{short(s.start_time)} – {short(s.end_time)}{s.is_overnight?" (melewati tengah malam)":""}</p><p className="mt-1 text-xs text-slate-500">Istirahat {s.break_minutes} menit</p></article>)}</div>
   <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Shift 2 boleh fingerprint paling awal pukul 14.00. Sistem belum boleh menetapkan shift otomatis secara final sampai format penanda masuk/pulang pada kolom Keterangan file Solution dipastikan. Data yang ambigu harus masuk pemeriksaan HRD.</div>
  </section>
 </div>;
}
