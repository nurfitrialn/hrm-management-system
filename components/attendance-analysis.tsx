"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Sidebar } from "@/components/sidebar";
import { CalendarDays, RefreshCw, Download, Search, Users, Clock3, AlertCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import * as XLSX from "xlsx";

type AttendanceRow = {
 id:string; employee_id:string; attendance_date:string; status:string; check_in:string|null; check_out:string|null;
 late_minutes:number; effective_work_minutes:number; verification_status:string; notes:string|null;
 employee?:{npk:string;full_name:string;department_id:string|null;position_id:string|null;departments?:{name:string}|null;positions?:{name:string}|null}|null;
};
type ScheduleOffRow={id:string;employee_id:string;work_date:string;notes:string|null;employees?:{npk:string;full_name:string;department_id:string|null;position_id:string|null;departments?:{name:string}|null;positions?:{name:string}|null}|null};
type SicknessRow={id:string;employee_id:string;sick_date:string;sick_category:"SKD"|"SICK_UNPAID"|"WORK_ACCIDENT";days:number;payment_status:string;is_approved:boolean;diagnosis_note:string|null;incident_note:string|null;employees?:{npk:string;full_name:string;department_id:string|null;position_id:string|null;departments?:{name:string}|null;positions?:{name:string}|null}|null};
type UnifiedRow=AttendanceRow&{record_type:"ATTENDANCE"|"DAY_OFF"|"SICKNESS"|"OVERTIME"|"LEAVE"};
const labelStatus:Record<string,string>={PENDING:"Menunggu Verifikasi",PRESENT:"Hadir",LATE:"Terlambat",ABSENT:"Tidak Hadir",SICK:"Sakit Tanpa SKD",WORK_ACCIDENT:"Kecelakaan Kerja",SICK_UNPAID:"Sakit Tanpa SKD",DAY_OFF:"OFF / DAY OFF",LEAVE:"Cuti",PERMISSION:"Izin",MISSING_IN:"Tidak Scan Masuk",MISSING_OUT:"Tidak Scan Pulang",HOLIDAY:"Libur"};
const dateInput=(d:Date)=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
const monthStart=()=>{const d=new Date();return dateInput(new Date(d.getFullYear(),d.getMonth(),1));};
const today=()=>dateInput(new Date());
const minutes=(n:number)=>Math.floor(n/60)+"j "+String(n%60).padStart(2,"0")+"m";
export function AttendanceAnalysis(){
 const [rows,setRows]=useState<UnifiedRow[]>([]);
 const [reportTab,setReportTab]=useState<"detail"|"calendar"|"overall">("detail");
 const [employees,setEmployees]=useState<Array<{id:string;npk:string;full_name:string;join_date:string;department_id:string|null;position_id:string|null;employment_status:string;pay_type?:string|null;departments?:{name:string}|null;positions?:{name:string}|null}>>([]);
 const [schedules,setSchedules]=useState<Array<{id:string;employee_id:string;work_date:string;schedule_status:string;shift_id:string|null;notes:string|null;shifts?:{shift_code:string;start_time:string;end_time:string}|null}>>([]);
 const [leaves,setLeaves]=useState<Array<{id:string;employee_id:string;start_date:string;end_date:string;status:string;is_paid:boolean;leave_type?:{name:string;code:string}|null}>>([]);
 const [overtimeRows,setOvertimeRows]=useState<Array<{id:string;employee_id:string;work_date:string;status:string;approved_minutes:number}>>([]);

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
   const [attendanceResult,offResult,sicknessResult,employeeResult,scheduleResult,leaveResult,overtimeResult,compensationResult]=await Promise.all([
    db.from("attendance_records")
     .select("id,employee_id,attendance_date,status,check_in,check_out,late_minutes,effective_work_minutes,verification_status,notes,employee:employees(npk,full_name,department_id,position_id,departments(name),positions(name))")
     .gte("attendance_date",from).lte("attendance_date",to).order("attendance_date",{ascending:false}).limit(10000),
    db.from("work_schedules")
     .select("id,employee_id,work_date,notes,employees:employees(npk,full_name,department_id,position_id,departments(name),positions(name))")
     .eq("schedule_status","DAY_OFF").gte("work_date",from).lte("work_date",to).limit(10000),
    db.from("sickness_records")
     .select("id,employee_id,sick_date,sick_category,days,payment_status,is_approved,diagnosis_note,incident_note,employees:employees(npk,full_name,department_id,position_id,departments(name),positions(name))")
     .gte("sick_date",from).lte("sick_date",to).eq("is_approved",true).limit(10000),
    db.from("employees").select("id,npk,full_name,join_date,department_id,position_id,employment_status,departments(name),positions(name)").eq("employment_status","ACTIVE").order("full_name").limit(10000),
    db.from("work_schedules").select("id,employee_id,work_date,schedule_status,shift_id,notes,shifts:shifts(shift_code,start_time,end_time)").gte("work_date",from).lte("work_date",to).limit(20000),
    db.from("leave_requests").select("id,employee_id,start_date,end_date,status,is_paid,leave_type:leave_types(name,code)").lte("start_date",to).gte("end_date",from).in("status",["APPROVED"]).limit(10000),
    db.from("overtime_records").select("id,employee_id,work_date,start_at,end_at,status,approved_minutes").gte("work_date",from).lte("work_date",to).in("status",["APPROVED","PAID"]).limit(10000),
    db.from("employee_compensation").select("employee_id,pay_type,effective_from,effective_to").lte("effective_from",to).or("effective_to.is.null,effective_to.gte."+from).order("effective_from",{ascending:false}).limit(20000)
   ]);
   if(attendanceResult.error)throw attendanceResult.error;
   if(offResult.error)throw new Error("Jadwal OFF gagal dibaca: "+offResult.error.message);
   if(sicknessResult.error)throw new Error("Data sakit gagal dibaca: "+sicknessResult.error.message);
   if(employeeResult.error)throw new Error("Data karyawan gagal dibaca: "+employeeResult.error.message);
   if(scheduleResult.error)throw new Error("Jadwal kerja gagal dibaca: "+scheduleResult.error.message);
   if(leaveResult.error)throw new Error("Data cuti/izin gagal dibaca: "+leaveResult.error.message);
   if(overtimeResult.error)throw new Error("Data lembur gagal dibaca: "+overtimeResult.error.message);
   if(compensationResult.error)throw new Error("Jenis penggajian gagal dibaca: "+compensationResult.error.message);
   const latestPayType=new Map<string,string>();
   for(const comp of (compensationResult.data||[]) as any[])if(!latestPayType.has(comp.employee_id))latestPayType.set(comp.employee_id,String(comp.pay_type||""));
   setEmployees(((employeeResult.data||[]) as any[]).map(emp=>({...emp,pay_type:latestPayType.get(emp.id)||null})));
   setSchedules(((scheduleResult.data||[]) as any[]).map(x=>({...x,shifts:Array.isArray(x.shifts)?x.shifts[0]||null:x.shifts||null})));
   setLeaves(((leaveResult.data||[]) as any[]).map(x=>({...x,leave_type:Array.isArray(x.leave_type)?x.leave_type[0]||null:x.leave_type||null})));
   setOvertimeRows((overtimeResult.data||[]) as any[]);

   const attendanceRows=(attendanceResult.data||[]).map((r:any)=>({...r,record_type:"ATTENDANCE" as const}));
   const offRows=(offResult.data||[]).map((r:any)=>({
    id:"OFF-"+r.id,employee_id:r.employee_id,attendance_date:r.work_date,status:"DAY_OFF",
    check_in:null,check_out:null,late_minutes:0,effective_work_minutes:0,
    verification_status:"TERJADWAL",notes:r.notes,employee:r.employees,record_type:"DAY_OFF" as const
   }));
   const sickRows=(sicknessResult.data||[]).map((r:any)=>({
    id:"SICK-"+r.id,employee_id:r.employee_id,attendance_date:r.sick_date,
    status:r.sick_category==="WORK_ACCIDENT"?"WORK_ACCIDENT":r.sick_category==="SICK_UNPAID"?"SICK_UNPAID":"SICK",
    sick_category:r.sick_category,
    check_in:null,check_out:null,late_minutes:0,effective_work_minutes:0,
    verification_status:r.is_approved?"DISETUJUI":"MENUNGGU",
    notes:r.sick_category==="WORK_ACCIDENT"?(r.incident_note||r.diagnosis_note):(r.diagnosis_note),
    employee:r.employees,record_type:"SICKNESS" as const
   }));
   // Do not double-count a day when an attendance record already has the same date/status.
   const attendanceKeys=new Set(attendanceRows.map((r:any)=>r.employee_id+"|"+r.attendance_date));
   // Approved sickness records are the authoritative source for sickness category.
   // Remove same-day manual sickness attendance placeholders to avoid category masking and double counting.
   const unified=[...attendanceRows.filter((r:any)=>!sickRows.some((s:any)=>s.employee_id===r.employee_id&&s.attendance_date===r.attendance_date)),...offRows.filter((r:any)=>!attendanceKeys.has(r.employee_id+"|"+r.work_date)),...sickRows.filter((s:any)=>!attendanceRows.some((a:any)=>a.employee_id===s.employee_id&&a.attendance_date===s.attendance_date&&["PRESENT","LATE","PENDING","MISSING_IN","MISSING_OUT"].includes(a.status)&&["VERIFIED","LOCKED"].includes(a.verification_status)))] as UnifiedRow[];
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
  {label:"Terlambat",value:filtered.filter(r=>r.record_type==="ATTENDANCE"&&r.late_minutes>0).length,icon:<Clock3 size={17}/>},
  {label:"Tidak Hadir",value:count("ABSENT"),icon:<AlertCircle size={17}/>},
  {label:"OFF / DAY OFF",value:count("DAY_OFF"),icon:<CalendarDays size={17}/>},
  {label:"Cuti / Izin",value:count("LEAVE","PERMISSION"),icon:<CalendarDays size={17}/>},
  {label:"Sakit",value:count("SICK"),icon:<AlertCircle size={17}/>},
  {label:"Kecelakaan Kerja",value:count("WORK_ACCIDENT"),icon:<AlertCircle size={17}/>},
  {label:"Menunggu Verifikasi",value:count("PENDING","MISSING_IN","MISSING_OUT"),icon:<AlertCircle size={17}/>},
 ];
 const chart=useMemo(()=>{
  const groups=new Map<string,{month:string;kehadiran:number;off:number;cuti:number;sakit:number}>();
  for(const r of filtered){
   const month=r.attendance_date.slice(0,7);
   const g=groups.get(month)||{month,kehadiran:0,off:0,cuti:0,sakit:0};
   // Kehadiran combines present and late records; pending records count only when both scans exist.
   if(["PRESENT","LATE"].includes(r.status)||(r.status==="PENDING"&&Boolean(r.check_in)&&Boolean(r.check_out)))g.kehadiran++;
   else if(r.status==="DAY_OFF")g.off++;
   else if(["LEAVE","PERMISSION"].includes(r.status))g.cuti++;
   else if(["SICK","WORK_ACCIDENT"].includes(r.status))g.sakit++;
   groups.set(month,g);
  }
  return Array.from(groups.values()).sort((a,b)=>a.month.localeCompare(b.month)).map(g=>({...g,month:new Date(g.month+"-01T00:00:00").toLocaleDateString("id-ID",{month:"short",year:"2-digit"})}));
 },[filtered]);
 function exportCsv(){
  const head=["Tanggal","NPK","Nama","Departemen","Jabatan","Jam Masuk","Jam Pulang","Terlambat (menit)","Jam Efektif (menit)","Status","Verifikasi","Catatan","Sumber"];
  const body=filtered.map(r=>{const e=r.employee;return [r.attendance_date,e?.npk||"",e?.full_name||"",e?.departments?.name||"",e?.positions?.name||"",r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID"):"",r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID"):"",r.late_minutes,r.effective_work_minutes,labelStatus[r.status]||r.status,r.verification_status,r.notes||"",r.record_type];});
  const ws=XLSX.utils.aoa_to_sheet([head,...body]);
  ws["!cols"]=[{wch:14},{wch:14},{wch:26},{wch:22},{wch:22},{wch:14},{wch:14},{wch:18},{wch:20},{wch:24},{wch:20},{wch:36},{wch:16}];
  ws["!autofilter"]={ref:ws["!ref"]||"A1:M1"};
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Rincian Absensi");
  XLSX.writeFile(wb,"laporan-absensi-"+from+"-"+to+".xlsx");
 }
 return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="HRM User" userRole="HRM" authenticated={true}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px] space-y-6">
 <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">ANALYTICS · TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Laporan Absensi</h1><p className="mt-2 text-sm text-slate-500">Rekap kehadiran, keterlambatan, jam efektif, dan status verifikasi karyawan.</p></div><div className="flex gap-2"><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm"><RefreshCw size={15}/> Muat Ulang</button><button onClick={exportCsv} disabled={!filtered.length} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-3 text-sm font-semibold text-white disabled:opacity-40"><Download size={15}/> Ekspor Excel (.xlsx)</button></div></header>
 <nav className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
  <button type="button" onClick={()=>setReportTab("detail")} className={reportTab==="detail"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-sm":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900"}>1. Rincian Absensi</button>
  <button type="button" onClick={()=>setReportTab("calendar")} className={reportTab==="calendar"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-sm":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900"}>2. Rekap Kalender Bulanan</button>
  <button type="button" onClick={()=>setReportTab("overall")} className={reportTab==="overall"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-sm":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900"}>3. Laporan Absensi Keseluruhan</button>
 </nav>
 <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
 <label className="text-xs font-medium text-slate-600">Dari tanggal<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label>
 <label className="text-xs font-medium text-slate-600">Sampai tanggal<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label>
 <label className="text-xs font-medium text-slate-600">Departemen<select value={department} onChange={e=>setDepartment(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Departemen</option>{departmentOptions.map(v=><option key={v}>{v}</option>)}</select></label>
 <label className="text-xs font-medium text-slate-600">Jabatan<select value={position} onChange={e=>setPosition(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Jabatan</option>{positionOptions.map(v=><option key={v}>{v}</option>)}</select></label>
 <label className="text-xs font-medium text-slate-600">Cari karyawan<div className="relative mt-1.5"><Search size={15} className="absolute left-3 top-3 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="NPK atau nama" className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm"/></div></label>
 </div></section>
 {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
 <section className="grid gap-3 grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">{summary.map(s=><div key={s.label} className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-xs text-slate-500">{s.icon}{s.label}</div><p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">{loading?"—":s.value.toLocaleString("id-ID")}</p></div>)}</section>
 <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">Tren Absensi Bulanan</h2><p className="mt-1 text-xs text-slate-500">Rekap per bulan berdasarkan empat kategori: kehadiran, OFF, cuti, dan sakit.</p><div className="mt-4 h-72">{chart.length?<ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="month"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="kehadiran" name="Kehadiran" fill="#0f9f6e"/><Bar dataKey="off" name="OFF" fill="#94a3b8"/><Bar dataKey="cuti" name="Cuti" fill="#eab308"/><Bar dataKey="sakit" name="Sakit" fill="#0ea5e9"/></BarChart></ResponsiveContainer>:<div className="grid h-full place-items-center text-sm text-slate-400">Belum ada data untuk rentang tanggal ini.</div>}</div></section>
 {reportTab==="detail"&&<>
 <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Rincian Absensi & Lembur</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length.toLocaleString("id-ID")} rekaman absensi, jadwal OFF, catatan sakit yang disetujui, serta durasi lembur approved/paid.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[1250px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr>{["Tanggal","NPK","Nama Karyawan","Departemen","Jabatan","Jam Masuk","Jam Pulang","Terlambat","Jam Efektif","Status","Verifikasi","Lembur Disetujui"].map(v=><th key={v} className="px-3 py-3">{v}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={12} className="p-10 text-center text-slate-500">Memuat laporan...</td></tr>:filtered.length===0?<tr><td colSpan={11} className="p-10 text-center text-slate-500">Belum ada data absensi, jadwal OFF, atau catatan sakit yang disetujui pada rentang ini.</td></tr>:filtered.slice(0,1000).map(r=><tr key={r.id}><td className="whitespace-nowrap px-3 py-3">{new Date(r.attendance_date+"T00:00:00").toLocaleDateString("id-ID")}</td><td className="px-3 py-3 font-medium">{r.employee?.npk||"—"}</td><td className="px-3 py-3">{r.employee?.full_name||"—"}</td><td className="px-3 py-3">{r.employee?.departments?.name||"—"}</td><td className="px-3 py-3">{r.employee?.positions?.name||"—"}</td><td className="px-3 py-3">{r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-3 py-3">{r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-3 py-3">{r.late_minutes} mnt</td><td className="px-3 py-3">{minutes(r.effective_work_minutes)}</td><td className="px-3 py-3">{labelStatus[r.status]||r.status}</td><td className="px-3 py-3">{r.verification_status}</td><td className="px-3 py-3">{r.record_type==="DAY_OFF"?"Jadwal OFF":r.record_type==="SICKNESS"?"Catatan sakit":"Absensi"}</td><td className="px-3 py-3">{(()=>{const related=overtimeRows.filter(ot=>ot.employee_id===r.employee_id&&ot.work_date===r.attendance_date&&["APPROVED","PAID"].includes(ot.status));const total=related.reduce((sum,ot)=>sum+Number(ot.approved_minutes||0),0);return total>0?total+" menit":"—";})()}</td></tr>)}</tbody></table></div>{filtered.length>1000&&<p className="border-t border-slate-100 p-3 text-xs text-slate-500">Tampilan tabel dibatasi 1.000 baris; ekspor CSV menyertakan semua hasil filter.</p>}</section>
 </>}
 {(reportTab==="calendar"||reportTab==="overall")&&(()=>{
  const days:string[]=[];const d=new Date(from+"T00:00:00");const end=new Date(to+"T00:00:00");
  while(d<=end&&days.length<93){days.push([d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"));d.setDate(d.getDate()+1);}
  const staff=employees.filter(e=>(department==="ALL"||e.departments?.name===department)&&(position==="ALL"||e.positions?.name===position)&&(!search.trim()||[e.npk,e.full_name,e.departments?.name||"",e.positions?.name||""].some(v=>v.toLowerCase().includes(search.trim().toLowerCase()))));
  const key=(employeeId:string,date:string)=>employeeId+"|"+date;
  const attendanceMap=new Map(rows.filter(r=>r.record_type==="ATTENDANCE").map(r=>[key(r.employee_id,r.attendance_date),r]));
  // Duplicate employee/date rows can exist after legacy imports or historical revisions.
  // Never let an arbitrary query-return order replace a saved DAY_OFF/HOLIDAY with SCHEDULED.
  const schedulePriority:Record<string,number>={SCHEDULED:1,DAY_OFF:2,HOLIDAY:3};
  const scheduleMap=new Map<string,(typeof schedules)[number]>();
  for(const schedule of schedules){
   const scheduleKey=key(schedule.employee_id,schedule.work_date);
   const current=scheduleMap.get(scheduleKey);
   const nextPriority=schedulePriority[String(schedule.schedule_status||"").toUpperCase()]||0;
   const currentPriority=current?(schedulePriority[String(current.schedule_status||"").toUpperCase()]||0):-1;
   if(!current||nextPriority>=currentPriority)scheduleMap.set(scheduleKey,schedule);
  }
  const offCodes=new Map<string,string>();
  const sicknessMap=new Map<string,string>();
  for(const r of rows.filter(x=>x.record_type==="SICKNESS")){
   const category=(r as any).sick_category;
   const code=category==="WORK_ACCIDENT"?"SAKIT-KK":category==="SICK_UNPAID"?"SAKIT-TANPA-SKD":category==="SKD"?"SKD":null;
   if(code)sicknessMap.set(key(r.employee_id,r.attendance_date),code);
  }
  const overtimeMap=new Map<string,number>();
  for(const ot of overtimeRows)overtimeMap.set(key(ot.employee_id,ot.work_date),(overtimeMap.get(key(ot.employee_id,ot.work_date))||0)+Number(ot.approved_minutes||0));
  const overtimeMinutesByEmployee=new Map<string,number>();
  for(const ot of overtimeRows)overtimeMinutesByEmployee.set(ot.employee_id,(overtimeMinutesByEmployee.get(ot.employee_id)||0)+Number(ot.approved_minutes||0));
  const formatOvertime=(total:number)=>{
   if(total<=0)return "";
   return String(Math.floor(total/60));
  };
  const leaveMap=new Map<string,string>();
  for(const leave of leaves){
   const start=leave.start_date<from?from:leave.start_date;const finish=leave.end_date>to?to:leave.end_date;
   const day=new Date(start+"T00:00:00");const last=new Date(finish+"T00:00:00");
   while(day<=last){const dateKey=[day.getFullYear(),String(day.getMonth()+1).padStart(2,"0"),String(day.getDate()).padStart(2,"0")].join("-");const typeCode=String(leave.leave_type?.code||"").toUpperCase();const typeName=String(leave.leave_type?.name||"").toLowerCase();const annual=typeCode==="ANNUAL"||typeCode==="CUTI-THN"||typeName.includes("tahunan");leaveMap.set(key(leave.employee_id,dateKey),annual?"CUTI-THN":"CUTI-SP");day.setDate(day.getDate()+1);}
  }
  const codeFor=(emp:any,date:string)=>{
   const k=key(emp.id,date);const a=attendanceMap.get(k);const sch=scheduleMap.get(k);
   // Sunday is always displayed as LIBUR in this report; source schedules remain unchanged.
   if(new Date(date+"T00:00:00").getDay()===0)return "LIBUR";
   // Saved work schedule is authoritative for the calendar day type.
   // DAY_OFF/HOLIDAY must not be masked by attendance, sickness, or leave records.
   if(sch?.schedule_status==="DAY_OFF")return "OFF";
   if(sch?.schedule_status==="HOLIDAY")return "LIBUR";
   // Approved sick and leave documents take precedence over ordinary attendance placeholders.
   if(sicknessMap.has(k))return sicknessMap.get(k)!;
   if(leaveMap.has(k))return leaveMap.get(k)!;
   if(a){
    const isVerified=a.verification_status==="VERIFIED"||a.verification_status==="LOCKED";
    const hasFingerprintTime=Boolean(a.check_in||a.check_out);
    // HRD may verify an incomplete scan after confirming/correcting attendance.
    // Once verified, do not keep showing the old MISSING_IN/MISSING_OUT placeholder.
    if(isVerified&&hasFingerprintTime&&["PENDING","PRESENT","LATE","MISSING_IN","MISSING_OUT"].includes(a.status))return "HADIR";
    const m:Record<string,string>={
     PRESENT:"HADIR",LATE:"HADIR",PENDING:a.check_in&&a.check_out?"HADIR":a.check_in?"TIDAK SCAN PULANG":"TIDAK SCAN MASUK",
     ABSENT:"ALFA",SICK:"SAKIT-TANPA-SKD",WORK_ACCIDENT:"SAKIT-KK",SICK_UNPAID:"SAKIT-TANPA-SKD",LEAVE:"CUTI-SP",PERMISSION:"IZIN",
     MISSING_IN:"TIDAK SCAN MASUK",MISSING_OUT:"TIDAK SCAN PULANG",HOLIDAY:"LIBUR"
    };
    const resolved=m[a.status]||a.status;
    if(resolved==="HADIR"&&!isVerified)return "PERLU VERIFIKASI";
    return resolved;
   }
   if(overtimeMap.has(k))return "LEMBUR";
   if(sch?.schedule_status==="SCHEDULED")return "·";
   return "—";
  };
  const download=()=>{
   const summaryHeaders=["LEMBUR","OFF","CUTI SP (C1)","CUTI THN","SKD","SAKIT","SAKIT-KK","IZIN","ALFA","TK HADIR","HADIR"];
   const header=["No","Nama","Join Date","NPK","Keterangan",...summaryHeaders,...days.map(x=>x)];
   const body=staff.map((emp,i)=>{
    const codesForEmployee=days.map(date=>codeFor(emp,date));
    const totals=[formatOvertime(overtimeMinutesByEmployee.get(emp.id)||0)||"—",codesForEmployee.filter(x=>x==="OFF").length,codesForEmployee.filter(x=>x==="CUTI-SP").length,codesForEmployee.filter(x=>x==="CUTI-THN").length,codesForEmployee.filter(x=>x==="SKD").length,codesForEmployee.filter(x=>x==="SAKIT-TANPA-SKD").length,codesForEmployee.filter(x=>x==="SAKIT-KK").length,codesForEmployee.filter(x=>x==="IZIN").length,codesForEmployee.filter(x=>x==="ALFA").length,codesForEmployee.filter(x=>["TIDAK SCAN MASUK","TIDAK SCAN PULANG","PERLU VERIFIKASI"].includes(x)).length,codesForEmployee.filter(x=>x==="HADIR").length];
    return [i+1,emp.full_name,emp.join_date?new Date(emp.join_date+"T00:00:00").toLocaleDateString("id-ID"):"—",emp.npk,[emp.departments?.name,emp.positions?.name].filter(Boolean).join(" / ")||"—",...totals,...codesForEmployee];
   });
   const ws=XLSX.utils.aoa_to_sheet([header,...body]);
   ws["!cols"]=[{wch:6},{wch:28},{wch:14},{wch:14},{wch:32},...summaryHeaders.map(()=>({wch:12})),...days.map(()=>({wch:6}))];
   ws["!autofilter"]={ref:ws["!ref"]||"A1"};
   ws["!freeze"]={xSplit:16,ySplit:1,topLeftCell:"Q2",activePane:"bottomRight",state:"frozen"};
   const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,reportTab==="overall"?"Absensi Keseluruhan":"Rekap Kalender");
   XLSX.writeFile(wb,(reportTab==="overall"?"laporan-absensi-keseluruhan-":"rekap-kalender-absensi-")+from+"-"+to+".xlsx");
  };
  const months=Array.from(new Set(days.map(x=>x.slice(0,7))));
  const monthLabel=(m:string)=>new Date(m+"-01T00:00:00").toLocaleDateString("id-ID",{month:"long",year:"numeric"});
  const codes=[["H","Hadir terverifikasi"],["PERLU VERIFIKASI","Hadir menunggu verifikasi HRD"],["SKD","Sakit dengan SKD (dibayar sesuai ketentuan)"],["S","Sakit tanpa SKD (tidak dibayar)"],["SAKIT-KK","Sakit akibat kecelakaan kerja"],["CT","Cuti tahunan"],["CS","Cuti spesial / selain tahunan"],["I","Izin"],["A","Alfa"],["LEMBUR","Angka = durasi lembur disetujui/dibayar dalam jam"],["OFF","Hari OFF sesuai jadwal Senin-Sabtu"],["LIBUR","Hari Minggu / hari libur"],["TIDAK SCAN MASUK","Scan pulang saja"],["TIDAK SCAN PULANG","Scan masuk saja"],["·","Terjadwal, belum ada absensi"],["—","Belum ada jadwal"]];
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
   <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">{reportTab==="overall"?"Laporan Absensi Keseluruhan":"Rekap Kalender Absensi Bulanan"}</h2><p className="mt-1 text-xs text-slate-500">{staff.length} karyawan · {days.length} hari · {monthLabel(from.slice(0,7))}{months.length>1?" sampai "+monthLabel(to.slice(0,7)):""}</p></div><button onClick={download} className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white"><Download size={14}/> Ekspor Excel (.xlsx)</button></div>
   <div className="border-b border-slate-100 px-4 py-3"><div className="flex flex-wrap gap-2 text-[11px]">{codes.map(([code,label])=><span key={code} className="rounded-md border border-slate-200 px-2 py-1"><b>{code}</b> {label}</span>)}</div></div>
   <div className="overflow-auto"><table className="w-full min-w-max border-collapse text-[11px]"><thead className="sticky top-0 z-20 bg-slate-50"><tr><th rowSpan={3} className="sticky left-0 z-30 border border-slate-200 bg-slate-50 px-2 py-2">No</th><th rowSpan={3} className="sticky left-8 z-30 min-w-[170px] border border-slate-200 bg-slate-50 px-2 py-2 text-left">Nama</th><th rowSpan={3} className="border border-slate-200 px-2 py-2">Join Date</th><th rowSpan={3} className="border border-slate-200 px-2 py-2">NPK</th><th rowSpan={3} className="min-w-[150px] border border-slate-200 px-2 py-2">Keterangan</th>{[["LEMBUR","bg-rose-700"],["OFF","bg-rose-600"],["CUTI SP (C1)","bg-amber-500"],["CUTI THN","bg-yellow-500"],["SKD","bg-emerald-600"],["SAKIT","bg-cyan-600"],["SAKIT-KK","bg-violet-600"],["IZIN","bg-blue-600"],["ALFA","bg-fuchsia-600"],["TK HADIR","bg-red-600"],["HADIR","bg-slate-700"]].map(([label,color])=><th key={label} rowSpan={3} className={"border border-slate-200 px-1 py-2 text-white [writing-mode:vertical-rl] rotate-180 "+color}>{label}</th>)}{months.map(m=><th key={m} colSpan={days.filter(x=>x.startsWith(m)).length} className="border border-slate-200 bg-slate-100 px-2 py-2 text-center">{monthLabel(m)}</th>)}</tr><tr>{days.map(date=>{const day=new Date(date+"T00:00:00").getDay();const weekend=day===0||day===6;return <th key={date+"-weekday"} className={"border border-slate-200 px-1 py-1 text-center "+(weekend?"bg-red-600 text-white":"bg-slate-50 text-slate-600")}>{["M","S","S","R","K","J","S"][day]}</th>;})}</tr><tr>{days.map(date=>{const day=new Date(date+"T00:00:00").getDay();const weekend=day===0||day===6;return <th key={date} className={"min-w-[30px] border border-slate-200 px-1 py-1 text-center "+(weekend?"bg-red-100 text-red-700":"")}>{new Date(date+"T00:00:00").getDate()}</th>;})}</tr></thead><tbody>{staff.map((emp,i)=><tr key={emp.id} className="hover:bg-slate-50"><td className="sticky left-0 z-10 border border-slate-200 bg-white px-2 py-2 text-center">{i+1}</td><td className="sticky left-8 z-10 border border-slate-200 bg-white px-2 py-2 font-medium">{emp.full_name}</td><td className="border border-slate-200 px-2 py-2 whitespace-nowrap">{emp.join_date?new Date(emp.join_date+"T00:00:00").toLocaleDateString("id-ID"):"—"}</td><td className="border border-slate-200 px-2 py-2">{emp.npk}</td><td className="border border-slate-200 px-2 py-2">{[emp.departments?.name,emp.positions?.name].filter(Boolean).join(" / ")||"—"}</td>{(()=>{const codesForEmployee=days.map(date=>codeFor(emp,date));const totals=[formatOvertime(overtimeMinutesByEmployee.get(emp.id)||0)||"—",codesForEmployee.filter(x=>x==="OFF").length,codesForEmployee.filter(x=>x==="CUTI-SP").length,codesForEmployee.filter(x=>x==="CUTI-THN").length,codesForEmployee.filter(x=>x==="SKD").length,codesForEmployee.filter(x=>x==="SAKIT-TANPA-SKD").length,codesForEmployee.filter(x=>x==="SAKIT-KK").length,codesForEmployee.filter(x=>x==="IZIN").length,codesForEmployee.filter(x=>x==="ALFA").length,codesForEmployee.filter(x=>["TIDAK SCAN MASUK","TIDAK SCAN PULANG","PERLU VERIFIKASI"].includes(x)).length,codesForEmployee.filter(x=>x==="HADIR").length];return totals.map((n,index)=><td key={"total-"+index} className="border border-slate-200 px-1 py-2 text-center font-semibold">{n||"—"}</td>);})()}{days.map(date=>{const baseCode=codeFor(emp,date);const overtimeMinutes=overtimeMap.get(key(emp.id,date))||0;const overtimeHours=Math.floor(overtimeMinutes/60);const code=overtimeMinutes>0&&overtimeHours>0?String(overtimeHours):baseCode;const displayMap:Record<string,string>={"HADIR":"H","CUTI-THN":"CT","CUTI-SP":"CS","IZIN":"I","SAKIT-TANPA-SKD":"S","ALFA":"A"};const shown=displayMap[code]||code;const labelMap:Record<string,string>={"HADIR":"Hadir","CUTI-THN":"Cuti Tahunan","CUTI-SP":"Cuti Spesial","IZIN":"Izin","SKD":"Sakit dibayarkan (SKD)","SAKIT-TANPA-SKD":"Sakit tanpa SKD","SAKIT-KK":"Sakit Kecelakaan Kerja","ALFA":"Alfa","OFF":"Hari OFF sesuai jadwal","LIBUR":"Hari Minggu / hari libur","PERLU VERIFIKASI":"Hadir menunggu verifikasi HRD"};const fullLabel=overtimeMinutes>0&&overtimeHours>0?(new Date(date+"T00:00:00").getDay()===0?"Hari Minggu / libur · ":"")+"Lembur disetujui/dibayar "+overtimeMinutes+" menit ("+overtimeHours+" jam)":labelMap[baseCode]||baseCode;const bg=overtimeMinutes>0?"bg-orange-100":shown==="H"?"bg-emerald-100":code==="PERLU VERIFIKASI"?"bg-amber-100":shown==="A"?"bg-rose-100":code==="OFF"?"bg-slate-100":shown==="SKD"?"bg-emerald-100":shown==="SAKIT-KK"?"bg-violet-100":shown==="S"?"bg-cyan-100":code==="TIDAK SCAN MASUK"||code==="TIDAK SCAN PULANG"?"bg-orange-100":shown==="CS"||shown==="CT"||shown==="I"?"bg-pink-100":code==="LIBUR"?"bg-indigo-100":code==="LEMBUR"?"bg-orange-100":"";return <td key={date} title={emp.full_name+" · "+date+" · "+fullLabel} aria-label={emp.full_name+" "+date+": "+fullLabel} className={"border border-slate-200 px-1 py-2 text-center font-semibold "+bg}>{shown}</td>})}</tr>)}</tbody></table></div>
   <p className="border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500">Legenda: H = hadir terverifikasi; CT = cuti tahunan; CS = cuti spesial (semua cuti selain tahunan); I = izin; S = sakit tanpa SKD; SKD = sakit dengan surat keterangan dokter; A = alfa; angka = durasi lembur disetujui/dibayar dalam jam; OFF = jadwal OFF Senin-Sabtu; LIBUR = setiap hari Minggu dan hari libur. PERLU VERIFIKASI = absensi menunggu pengesahan HRD. Tanda · berarti jadwal kerja tersedia tetapi belum ada absensi. Tanda — berarti jadwal belum ditemukan.</p>
  </section>;
 })()}
 <p className="text-xs leading-5 text-slate-500">Catatan: laporan menggabungkan attendance_records, jadwal DAY_OFF, sickness_records, leave_requests, dan overtime_records. Lembur pada tabel rincian hanya menghitung durasi berstatus APPROVED/PAID dan tidak menambah waktu pulang terlambat yang belum disetujui.</p>
 </div></main></div>;
}
