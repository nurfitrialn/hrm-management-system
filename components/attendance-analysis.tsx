"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Sidebar } from "@/components/sidebar";
import { CalendarDays, RefreshCw, Download, Search, Users, Clock3, AlertCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type AttendanceRow = {
 id:string; employee_id:string; attendance_date:string; status:string; check_in:string|null; check_out:string|null;
 late_minutes:number; effective_work_minutes:number; verification_status:string; notes:string|null;
 employee?:{npk:string;full_name:string;department_id:string|null;position_id:string|null;departments?:{name:string}|null;positions?:{name:string}|null}|null;
};
type ScheduleOffRow={id:string;employee_id:string;work_date:string;notes:string|null;employees?:{npk:string;full_name:string;department_id:string|null;position_id:string|null;departments?:{name:string}|null;positions?:{name:string}|null}|null};
type SicknessRow={id:string;employee_id:string;sick_date:string;sick_category:"SKD"|"WORK_ACCIDENT";days:number;payment_status:string;is_approved:boolean;diagnosis_note:string|null;incident_note:string|null;employees?:{npk:string;full_name:string;department_id:string|null;position_id:string|null;departments?:{name:string}|null;positions?:{name:string}|null}|null};
type UnifiedRow=AttendanceRow&{record_type:"ATTENDANCE"|"DAY_OFF"|"SICKNESS"};
const labelStatus:Record<string,string>={PENDING:"Menunggu Verifikasi",PRESENT:"Hadir",LATE:"Terlambat",ABSENT:"Tidak Hadir",SICK:"Sakit (SKD)",WORK_ACCIDENT:"Kecelakaan Kerja",DAY_OFF:"OFF / DAY OFF",LEAVE:"Cuti",PERMISSION:"Izin",MISSING_IN:"Tidak Scan Masuk",MISSING_OUT:"Tidak Scan Pulang",HOLIDAY:"Libur"};
const dateInput=(d:Date)=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
const monthStart=()=>{const d=new Date();return dateInput(new Date(d.getFullYear(),d.getMonth(),1));};
const today=()=>dateInput(new Date());
const minutes=(n:number)=>Math.floor(n/60)+"j "+String(n%60).padStart(2,"0")+"m";
export function AttendanceAnalysis(){
 const [rows,setRows]=useState<UnifiedRow[]>([]);
 const [departments,setDepartments]=useState<string[]>([]);
 const [positions,setPositions]=useState<string[]>([]);
 const [from,setFrom]=useState(monthStart());
 const [to,setTo]=useState(today());
 const [department,setDepartment]=useState("ALL");
 const [position,setPosition]=useState("ALL");
 const [search,setSearch]=useState("");
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [authenticated,setAuthenticated]=useState(false);
 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;
   if(!user){window.location.replace("/hrm-management-system/login/");return;}
   const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pError)throw pError;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role)){throw new Error("Akses laporan absensi hanya untuk Super Admin dan HRD.");}
   setAuthenticated(true);
   const [attendanceResult,offResult,sicknessResult]=await Promise.all([
    db.from("attendance_records")
     .select("id,employee_id,attendance_date,status,check_in,check_out,late_minutes,effective_work_minutes,verification_status,notes,employee:employees(npk,full_name,department_id,position_id,departments(name),positions(name))")
     .gte("attendance_date",from).lte("attendance_date",to).order("attendance_date",{ascending:false}).limit(10000),
    db.from("work_schedules")
     .select("id,employee_id,work_date,notes,employees:employees(npk,full_name,department_id,position_id,departments(name),positions(name))")
     .eq("schedule_status","DAY_OFF").gte("work_date",from).lte("work_date",to).limit(10000),
    db.from("sickness_records")
     .select("id,employee_id,sick_date,sick_category,days,payment_status,is_approved,diagnosis_note,incident_note,employees:employees(npk,full_name,department_id,position_id,departments(name),positions(name))")
     .gte("sick_date",from).lte("sick_date",to).eq("is_approved",true).limit(10000)
   ]);
   if(attendanceResult.error)throw attendanceResult.error;
   if(offResult.error)throw new Error("Jadwal OFF gagal dibaca: "+offResult.error.message);
   if(sicknessResult.error)throw new Error("Data sakit gagal dibaca: "+sicknessResult.error.message);
   const attendanceRows=(attendanceResult.data||[]).map((r:any)=>({...r,record_type:"ATTENDANCE" as const}));
   const offRows=(offResult.data||[]).map((r:any)=>({
    id:"OFF-"+r.id,employee_id:r.employee_id,attendance_date:r.work_date,status:"DAY_OFF",
    check_in:null,check_out:null,late_minutes:0,effective_work_minutes:0,
    verification_status:"TERJADWAL",notes:r.notes,employee:r.employees,record_type:"DAY_OFF" as const
   }));
   const sickRows=(sicknessResult.data||[]).map((r:any)=>({
    id:"SICK-"+r.id,employee_id:r.employee_id,attendance_date:r.sick_date,
    status:r.sick_category==="WORK_ACCIDENT"?"WORK_ACCIDENT":"SICK",
    check_in:null,check_out:null,late_minutes:0,effective_work_minutes:0,
    verification_status:r.is_approved?"DISETUJUI":"MENUNGGU",
    notes:r.sick_category==="WORK_ACCIDENT"?(r.incident_note||r.diagnosis_note):(r.diagnosis_note),
    employee:r.employees,record_type:"SICKNESS" as const
   }));
   // Do not double-count a day when an attendance record already has the same date/status.
   const attendanceKeys=new Set(attendanceRows.map((r:any)=>r.employee_id+"|"+r.attendance_date+"|"+r.status));
   const unified=[...attendanceRows,...offRows.filter((r:any)=>!attendanceKeys.has(r.employee_id+"|"+r.attendance_date+"|DAY_OFF")),...sickRows.filter((r:any)=>!attendanceKeys.has(r.employee_id+"|"+r.attendance_date+"|"+r.status))] as UnifiedRow[];
   setRows(unified.sort((a,b)=>b.attendance_date.localeCompare(a.attendance_date)));
  }catch(e){setError(e instanceof Error?e.message:"Laporan absensi gagal dimuat.");setRows([]);}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[from,to]);
 const departmentOptions=useMemo(()=>Array.from(new Set(rows.map(r=>r.employee?.departments?.name).filter(Boolean) as string[])).sort(),[rows]);
 const positionOptions=useMemo(()=>Array.from(new Set(rows.map(r=>r.employee?.positions?.name).filter(Boolean) as string[])).sort(),[rows]);
 const filtered=useMemo(()=>rows.filter(r=>{
  const e=r.employee;const q=search.trim().toLowerCase();
  return (department==="ALL"||e?.departments?.name===department)&&(position==="ALL"||e?.positions?.name===position)&&(!q||[e?.npk||"",e?.full_name||"",e?.departments?.name||"",e?.positions?.name||""].some(v=>v.toLowerCase().includes(q)));
 }),[rows,department,position,search]);
 const employeeIds=new Set(filtered.map(r=>r.employee_id));
 const count=(...statuses:string[])=>filtered.filter(r=>statuses.includes(r.status)).length;
 const summary=[
  {label:"Total Rekaman",value:filtered.length,icon:<CalendarDays size={17}/>},
  {label:"Karyawan Tercatat",value:employeeIds.size,icon:<Users size={17}/>},
  {label:"Hadir",value:count("PRESENT","LATE"),icon:<Clock3 size={17}/>},
  {label:"Terlambat",value:count("LATE"),icon:<Clock3 size={17}/>},
  {label:"Tidak Hadir",value:count("ABSENT"),icon:<AlertCircle size={17}/>},
  {label:"OFF / DAY OFF",value:count("DAY_OFF"),icon:<CalendarDays size={17}/>},
  {label:"Sakit",value:count("SICK"),icon:<AlertCircle size={17}/>},
  {label:"Kecelakaan Kerja",value:count("WORK_ACCIDENT"),icon:<AlertCircle size={17}/>},
  {label:"Menunggu Verifikasi",value:count("PENDING","MISSING_IN","MISSING_OUT"),icon:<AlertCircle size={17}/>},
 ];
 const chart=useMemo(()=>{
  const groups=new Map<string,{month:string;hadir:number;terlambat:number;tidakHadir:number;cutiSakitIzin:number}>();
  for(const r of filtered){const month=r.attendance_date.slice(0,7);const g=groups.get(month)||{month,hadir:0,terlambat:0,tidakHadir:0,cutiSakitIzin:0};
   if(r.status==="PRESENT")g.hadir++;else if(r.status==="LATE")g.terlambat++;else if(r.status==="ABSENT")g.tidakHadir++;else if(["SICK","WORK_ACCIDENT","LEAVE","PERMISSION"].includes(r.status))g.cutiSakitIzin++;groups.set(month,g);}
  return Array.from(groups.values()).sort((a,b)=>a.month.localeCompare(b.month)).map(g=>({...g,month:new Date(g.month+"-01T00:00:00").toLocaleDateString("id-ID",{month:"short",year:"2-digit"})}));
 },[filtered]);
 function exportCsv(){
  const head=["Tanggal","NPK","Nama","Departemen","Jabatan","Jam Masuk","Jam Pulang","Terlambat (menit)","Jam Efektif (menit)","Status","Verifikasi","Catatan","Sumber"];
  const body=filtered.map(r=>{const e=r.employee;return [r.attendance_date,e?.npk||"",e?.full_name||"",e?.departments?.name||"",e?.positions?.name||"",r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID"):"",r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID"):"",r.late_minutes,r.effective_work_minutes,labelStatus[r.status]||r.status,r.verification_status,r.notes||"",r.record_type];});
  const csv="\uFEFF"+[head,...body].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="laporan-absensi-"+from+"-"+to+".csv";a.click();URL.revokeObjectURL(url);
 }
 return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="HRM User" userRole="HRM" authenticated={true}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px] space-y-6">
 <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">ANALYTICS · TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Laporan Absensi</h1><p className="mt-2 text-sm text-slate-500">Rekap kehadiran, keterlambatan, jam efektif, dan status verifikasi karyawan.</p></div><div className="flex gap-2"><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm"><RefreshCw size={15}/> Muat Ulang</button><button onClick={exportCsv} disabled={!filtered.length} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-3 text-sm font-semibold text-white disabled:opacity-40"><Download size={15}/> Ekspor CSV</button></div></header>
 <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
 <label className="text-xs font-medium text-slate-600">Dari tanggal<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label>
 <label className="text-xs font-medium text-slate-600">Sampai tanggal<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label>
 <label className="text-xs font-medium text-slate-600">Departemen<select value={department} onChange={e=>setDepartment(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Departemen</option>{departmentOptions.map(v=><option key={v}>{v}</option>)}</select></label>
 <label className="text-xs font-medium text-slate-600">Jabatan<select value={position} onChange={e=>setPosition(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Jabatan</option>{positionOptions.map(v=><option key={v}>{v}</option>)}</select></label>
 <label className="text-xs font-medium text-slate-600">Cari karyawan<div className="relative mt-1.5"><Search size={15} className="absolute left-3 top-3 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="NPK atau nama" className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm"/></div></label>
 </div></section>
 {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
 <section className="grid gap-3 grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">{summary.map(s=><div key={s.label} className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-xs text-slate-500">{s.icon}{s.label}</div><p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">{loading?"—":s.value.toLocaleString("id-ID")}</p></div>)}</section>
 <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">Tren Absensi Bulanan</h2><p className="mt-1 text-xs text-slate-500">Jumlah rekaman per status pada rentang tanggal terpilih.</p><div className="mt-4 h-72">{chart.length?<ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="month"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="hadir" name="Hadir"/><Bar dataKey="terlambat" name="Terlambat"/><Bar dataKey="tidakHadir" name="Tidak Hadir"/><Bar dataKey="cutiSakitIzin" name="Cuti/Sakit/Izin"/></BarChart></ResponsiveContainer>:<div className="grid h-full place-items-center text-sm text-slate-400">Belum ada data untuk rentang tanggal ini.</div>}</div></section>
 <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Rincian Absensi</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length.toLocaleString("id-ID")} rekaman dari absensi, jadwal OFF, dan catatan sakit yang disetujui.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[1250px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr>{["Tanggal","NPK","Nama Karyawan","Departemen","Jabatan","Jam Masuk","Jam Pulang","Terlambat","Jam Efektif","Status","Verifikasi"].map(v=><th key={v} className="px-3 py-3">{v}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={12} className="p-10 text-center text-slate-500">Memuat laporan...</td></tr>:filtered.length===0?<tr><td colSpan={11} className="p-10 text-center text-slate-500">Belum ada data absensi, jadwal OFF, atau catatan sakit yang disetujui pada rentang ini.</td></tr>:filtered.slice(0,1000).map(r=><tr key={r.id}><td className="whitespace-nowrap px-3 py-3">{new Date(r.attendance_date+"T00:00:00").toLocaleDateString("id-ID")}</td><td className="px-3 py-3 font-medium">{r.employee?.npk||"—"}</td><td className="px-3 py-3">{r.employee?.full_name||"—"}</td><td className="px-3 py-3">{r.employee?.departments?.name||"—"}</td><td className="px-3 py-3">{r.employee?.positions?.name||"—"}</td><td className="px-3 py-3">{r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-3 py-3">{r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-3 py-3">{r.late_minutes} mnt</td><td className="px-3 py-3">{minutes(r.effective_work_minutes)}</td><td className="px-3 py-3">{labelStatus[r.status]||r.status}</td><td className="px-3 py-3">{r.verification_status}</td><td className="px-3 py-3">{r.record_type==="DAY_OFF"?"Jadwal OFF":r.record_type==="SICKNESS"?"Catatan sakit":"Absensi"}</td></tr>)}</tbody></table></div>{filtered.length>1000&&<p className="border-t border-slate-100 p-3 text-xs text-slate-500">Tampilan tabel dibatasi 1.000 baris; ekspor CSV menyertakan semua hasil filter.</p>}</section>
 <p className="text-xs leading-5 text-slate-500">Catatan: laporan menggabungkan attendance_records, jadwal DAY_OFF pada work_schedules, dan sickness_records yang disetujui. Data sakit yang sudah tercermin pada absensi dengan status yang sama tidak ditampilkan dua kali. Kode harian Excel tidak otomatis diubah menjadi catatan sumber.</p>
 </div></main></div>;
}
