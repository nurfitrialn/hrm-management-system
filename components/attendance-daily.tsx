"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CalendarDays, RefreshCw, Search, Download, CheckCircle2, Clock3, AlertCircle, Save, X } from "lucide-react";

type AttendanceStatus = "PENDING"|"PRESENT"|"LATE"|"ABSENT"|"SICK"|"LEAVE"|"PERMISSION"|"MISSING_IN"|"MISSING_OUT"|"HOLIDAY";
type Verification = "UNVERIFIED"|"VERIFIED"|"LOCKED";
type Attendance = {
  id:string; employee_id:string; work_schedule_id:string; attendance_date:string;
  check_in:string|null; check_out:string|null; late_minutes:number; effective_work_minutes:number;
  status:AttendanceStatus; verification_status:Verification; notes:string|null;
};
type Employee = {id:string;npk:string;full_name:string;department_id:string|null;position_id:string|null};
type Lookup = {id:string;name:string};
type Draft = {status:AttendanceStatus;notes:string;check_in:string;check_out:string};
const statusLabels:Record<AttendanceStatus,string>={PENDING:"Menunggu",PRESENT:"Hadir",LATE:"Terlambat",ABSENT:"Tidak Hadir",SICK:"Sakit",LEAVE:"Cuti",PERMISSION:"Izin",MISSING_IN:"Tidak Scan Masuk",MISSING_OUT:"Tidak Scan Pulang",HOLIDAY:"Libur"};
const verificationLabels:Record<Verification,string>={UNVERIFIED:"Belum Diverifikasi",VERIFIED:"Terverifikasi",LOCKED:"Dikunci"};
const statuses=Object.keys(statusLabels) as AttendanceStatus[];
function localDate(){const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);}
function messageOf(e:unknown){return e&&typeof e==="object"&&"message" in e?String((e as {message:unknown}).message):"Terjadi kesalahan saat memproses absensi.";}
function toLocalInput(value:string|null){if(!value)return "";const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
function toIso(value:string){return value?new Date(value).toISOString():null;}
function minutesLabel(value:number){const h=Math.floor(value/60);const m=value%60;return h? h+"j "+m+"m":m+"m";}

export function AttendanceDaily(){
  const [rows,setRows]=useState<Attendance[]>([]);
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [departments,setDepartments]=useState<Lookup[]>([]);
  const [positions,setPositions]=useState<Lookup[]>([]);
  const [date,setDate]=useState(localDate());
  const [search,setSearch]=useState("");
  const [statusFilter,setStatusFilter]=useState("ALL");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [selected,setSelected]=useState<Attendance|null>(null);
  const [draft,setDraft]=useState<Draft>({status:"PENDING",notes:"",check_in:"",check_out:""});

  async function load(){
    setLoading(true);setError("");setNotice("");
    try{
      const supabase=createClient();
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Silakan login menggunakan akun Super Admin atau HRD.");
      const {data:profile,error:profileError}=await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak. Absensi Harian hanya untuk Super Admin dan HRD.");
      const [attendanceResult,employeeResult,deptResult,posResult]=await Promise.all([
        supabase.from("attendance_records").select("id,employee_id,work_schedule_id,attendance_date,check_in,check_out,late_minutes,effective_work_minutes,status,verification_status,notes").eq("attendance_date",date).order("created_at"),
        supabase.from("employees").select("id,npk,full_name,department_id,position_id").order("full_name"),
        supabase.from("departments").select("id,name"),
        supabase.from("positions").select("id,name")
      ]);
      if(attendanceResult.error)throw attendanceResult.error;
      if(employeeResult.error)throw employeeResult.error;
      if(deptResult.error)throw deptResult.error;
      if(posResult.error)throw posResult.error;
      setRows((attendanceResult.data||[]) as Attendance[]);
      setEmployees((employeeResult.data||[]) as Employee[]);
      setDepartments(deptResult.data||[]);
      setPositions(posResult.data||[]);
    }catch(e){setError(messageOf(e));setRows([]);}
    finally{setLoading(false);}
  }
  useEffect(()=>{void load();},[date]);

  const employeeMap=useMemo(()=>new Map(employees.map(e=>[e.id,e])),[employees]);
  const deptMap=useMemo(()=>new Map(departments.map(d=>[d.id,d.name])),[departments]);
  const posMap=useMemo(()=>new Map(positions.map(p=>[p.id,p.name])),[positions]);
  const filtered=useMemo(()=>rows.filter(r=>{
    const e=employeeMap.get(r.employee_id);const q=search.trim().toLowerCase();
    const matches=!q||[e?.npk||"",e?.full_name||"",deptMap.get(e?.department_id||"")||"",posMap.get(e?.position_id||"")||""].some(v=>v.toLowerCase().includes(q));
    return matches&&(statusFilter==="ALL"||r.status===statusFilter);
  }),[rows,employeeMap,deptMap,posMap,search,statusFilter]);
  const count=(s:AttendanceStatus)=>rows.filter(r=>r.status===s).length;
  const verified=rows.filter(r=>r.verification_status==="VERIFIED"||r.verification_status==="LOCKED").length;

  function openEdit(row:Attendance){
    setSelected(row);setDraft({status:row.status,notes:row.notes||"",check_in:toLocalInput(row.check_in),check_out:toLocalInput(row.check_out)});setError("");setNotice("");
  }
  async function save(){
    if(!selected)return;
    if(draft.check_in&&draft.check_out&&new Date(draft.check_out)<=new Date(draft.check_in)){setError("Jam pulang harus setelah jam masuk.");return;}
    setSaving(true);setError("");
    try{
      const supabase=createClient();
      const payload={status:draft.status,notes:draft.notes.trim()||null,check_in:toIso(draft.check_in),check_out:toIso(draft.check_out),updated_at:new Date().toISOString()};
      const {error:updateError}=await supabase.from("attendance_records").update(payload).eq("id",selected.id);
      if(updateError)throw updateError;
      setSelected(null);setNotice("Data absensi berhasil diperbarui.");await load();
    }catch(e){setError(messageOf(e));}
    finally{setSaving(false);}
  }
  async function verify(row:Attendance){
    if(row.verification_status==="LOCKED")return;
    const next:Verification=row.verification_status==="VERIFIED"?"UNVERIFIED":"VERIFIED";
    try{
      const supabase=createClient();const {data:{user}}=await supabase.auth.getUser();
      const {error:updateError}=await supabase.from("attendance_records").update({verification_status:next,verified_by:next==="VERIFIED"?user?.id:null,verified_at:next==="VERIFIED"?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq("id",row.id);
      if(updateError)throw updateError;
      setNotice(next==="VERIFIED"?"Absensi berhasil diverifikasi.":"Verifikasi dibatalkan.");await load();
    }catch(e){setError(messageOf(e));}
  }
  function exportCsv(){
    const header=["Tanggal","NPK","Nama","Departemen","Jabatan","Jam Masuk","Jam Pulang","Terlambat (menit)","Jam Efektif (menit)","Status","Verifikasi","Catatan"];
    const lines=filtered.map(r=>{const e=employeeMap.get(r.employee_id);return [r.attendance_date,e?.npk||"",e?.full_name||"",deptMap.get(e?.department_id||"")||"",posMap.get(e?.position_id||"")||"",r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"",r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"",r.late_minutes,r.effective_work_minutes,statusLabels[r.status],verificationLabels[r.verification_status],r.notes||""].map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",");});
    const blob=new Blob(["\uFEFF"+[header.join(","),...lines].join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="absensi-harian-"+date+".csv";a.click();URL.revokeObjectURL(url);
  }
  const field="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600";
  const label="block text-xs font-medium text-slate-600";
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[0.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Absensi Harian</h1><p className="mt-2 text-sm text-slate-500">Pantau kehadiran, jam kerja, dan verifikasi absensi karyawan.</p></div><div className="flex flex-wrap gap-2"><button onClick={exportCsv} disabled={!filtered.length} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 disabled:opacity-40"><Download size={15}/> Ekspor CSV</button><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></div></header>
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end"><label className={label}>Tanggal absensi<input type="date" value={date} onChange={e=>setDate(e.target.value)} className={field}/></label><div className="flex-1 text-xs text-slate-500"><CalendarDays size={15} className="mb-1 inline"/> Data ditampilkan berdasarkan tanggal kerja yang dipilih.</div></section>
    <section className="grid gap-3 grid-cols-2 xl:grid-cols-4">
      <Stat label="Total Rekaman" value={rows.length} detail="Absensi tercatat" icon={<CalendarDays size={17}/>}/>
      <Stat label="Hadir" value={count("PRESENT")+count("LATE")} detail="Termasuk terlambat" icon={<CheckCircle2 size={17}/>}/>
      <Stat label="Tidak Hadir" value={count("ABSENT")} detail="Status tidak hadir" icon={<AlertCircle size={17}/>}/>
      <Stat label="Terverifikasi" value={verified} detail={rows.length?Math.round(verified/rows.length*100)+"% dari rekaman":"Belum ada rekaman"} icon={<CheckCircle2 size={17}/>}/>
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-col gap-3 lg:flex-row"><div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari NPK, nama, departemen, atau jabatan..." className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-600"/></div><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} className="h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="ALL">Semua Status</option>{statuses.map(s=><option key={s} value={s}>{statusLabels[s]}</option>)}</select></div></section>
    {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
    {notice&&!selected&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Rekap Absensi</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length} dari {rows.length} rekaman untuk {new Date(date+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"long",year:"numeric"})}.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[1200px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">NPK</th><th className="px-4 py-3">Nama Karyawan</th><th className="px-4 py-3">Departemen</th><th className="px-4 py-3">Jabatan</th><th className="px-4 py-3">Jam Masuk</th><th className="px-4 py-3">Jam Pulang</th><th className="px-4 py-3">Terlambat</th><th className="px-4 py-3">Jam Efektif</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Verifikasi</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={10} className="px-4 py-12 text-center text-slate-500">Memuat absensi...</td></tr>:filtered.length===0?<tr><td colSpan={10} className="px-4 py-12 text-center text-slate-500">Belum ada rekaman absensi pada tanggal ini. Data akan muncul setelah jadwal dan proses import fingerprint tersedia.</td></tr>:filtered.map(r=>{const e=employeeMap.get(r.employee_id);return <tr key={r.id} className="hover:bg-slate-50"><td className="px-4 py-3 font-medium text-slate-700">{e?.npk||"—"}</td><td className="px-4 py-3 font-semibold text-slate-800">{e?.full_name||"Karyawan tidak ditemukan"}</td><td className="px-4 py-3">{deptMap.get(e?.department_id||"")||"—"}</td><td className="px-4 py-3">{posMap.get(e?.position_id||"")||"—"}</td><td className="px-4 py-3 tabular-nums">{r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-4 py-3 tabular-nums">{r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-4 py-3">{minutesLabel(r.late_minutes)}</td><td className="px-4 py-3">{minutesLabel(r.effective_work_minutes)}</td><td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{statusLabels[r.status]}</span></td><td className="px-4 py-3"><span className={r.verification_status==="VERIFIED"?"text-emerald-700":r.verification_status==="LOCKED"?"text-slate-500":"text-amber-700"}>{verificationLabels[r.verification_status]}</span></td><td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button onClick={()=>void verify(r)} disabled={r.verification_status==="LOCKED"} title={r.verification_status==="VERIFIED"?"Batalkan verifikasi":"Verifikasi"} className="rounded-lg border border-slate-200 p-2 text-emerald-700 disabled:opacity-40"><CheckCircle2 size={15}/></button><button onClick={()=>openEdit(r)} title="Edit absensi" className="rounded-lg border border-slate-200 p-2 text-slate-600"><Save size={15}/></button></div></td></tr>})}</tbody></table></div></section>
    {selected&&<div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/50 p-3"><div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold">Koreksi Absensi</h2><p className="mt-1 text-xs text-slate-500">{employeeMap.get(selected.employee_id)?.full_name||"Karyawan"} · {selected.attendance_date}</p></div><button onClick={()=>setSelected(null)} className="rounded-lg p-2 text-slate-400"><X size={18}/></button></div>{error&&<p className="mt-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}<div className="mt-4 grid gap-3 sm:grid-cols-2"><label className={label}>Status<select value={draft.status} onChange={e=>setDraft(v=>({...v,status:e.target.value as AttendanceStatus}))} className={field}>{statuses.map(s=><option key={s} value={s}>{statusLabels[s]}</option>)}</select></label><label className={label}>Jam Masuk<input type="datetime-local" value={draft.check_in} onChange={e=>setDraft(v=>({...v,check_in:e.target.value}))} className={field}/></label><label className={label}>Jam Pulang<input type="datetime-local" value={draft.check_out} onChange={e=>setDraft(v=>({...v,check_out:e.target.value}))} className={field}/></label><label className={label+" sm:col-span-2"}>Catatan<textarea value={draft.notes} onChange={e=>setDraft(v=>({...v,notes:e.target.value}))} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-emerald-600"/></label></div><div className="mt-5 flex justify-end gap-2"><button onClick={()=>setSelected(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Batal</button><button onClick={()=>void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-[#176044] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":"Simpan Perubahan"}</button></div></div></div>}
  </div>;
}
function Stat({label,value,detail,icon}:{label:string;value:number;detail:string;icon:React.ReactNode}){return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between text-sm text-slate-500"><span>{label}</span><span className="text-emerald-700">{icon}</span></div><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-400">{detail}</p></div>}
