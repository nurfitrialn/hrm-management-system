"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Sidebar } from "@/components/sidebar";
import { RefreshCw, Download, Users, Building2, BriefcaseBusiness, CalendarDays, Clock3, UserCheck, AlertCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Employee={id:string;npk:string;full_name:string;employment_status:string;employment_type:string|null;join_date:string;end_date:string|null;department_id:string|null;position_id:string|null;departments?:{name:string}|null;positions?:{name:string;employee_group?:string}|null};
type Leave={id:string;employee_id:string;start_date:string;end_date:string;requested_days:number;status:string;is_paid:boolean;leave_type?:{name:string;code:string}|null};
type Overtime={id:string;employee_id:string;work_date:string;approved_minutes:number;status:string};
type Attendance={id:string;employee_id:string;attendance_date:string;status:string;late_minutes:number;effective_work_minutes:number;verification_status:string};
type PayrollPeriod={id:string;period_code:string;start_date:string;end_date:string;status:string};
type PayrollRun={id:string;payroll_period_id:string;status:string};
type PayrollDetail={id:string;payroll_run_id:string;employee_id:string;total_earnings:number;total_deductions:number;net_pay:number};

const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
const monthStart=()=>today().slice(0,8)+"01";
const money=(n:number)=>Number(n||0).toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0});
const statusText:Record<string,string>={SUBMITTED:"Menunggu",APPROVED:"Disetujui",REJECTED:"Ditolak",CANCELLED:"Dibatalkan",PAID:"Dibayar",DRAFT:"Draft",CALCULATED:"Dihitung",REVIEWED:"Ditinjau",CLOSED:"Ditutup",OPEN:"Terbuka",PROCESSING:"Diproses"};

export function HRReport(){
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [leaves,setLeaves]=useState<Leave[]>([]);
 const [overtimes,setOvertimes]=useState<Overtime[]>([]);
 const [attendance,setAttendance]=useState<Attendance[]>([]);
 const [periods,setPeriods]=useState<PayrollPeriod[]>([]);
 const [runs,setRuns]=useState<PayrollRun[]>([]);
 const [payroll,setPayroll]=useState<PayrollDetail[]>([]);
 const [from,setFrom]=useState(monthStart());
 const [to,setTo]=useState(today());
 const [department,setDepartment]=useState("ALL");
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [loadedAt,setLoadedAt]=useState("");

 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;
   if(!user){window.location.replace("/hrm-management-system/login/");return;}
   const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pError)throw pError;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Laporan HR hanya dapat diakses Super Admin dan HRD.");
   if(to<from)throw new Error("Tanggal akhir tidak boleh lebih awal dari tanggal awal.");
   const [e,l,o,a,p,r]=await Promise.all([
    db.from("employees").select("id,npk,full_name,employment_status,employment_type,join_date,end_date,department_id,position_id,departments(name),positions(name,employee_group)").order("full_name").limit(10000),
    db.from("leave_requests").select("id,employee_id,start_date,end_date,requested_days,status,is_paid,leave_type:leave_types(name,code)").gte("start_date",from).lte("start_date",to).order("start_date",{ascending:false}).limit(10000),
    db.from("overtime_records").select("id,employee_id,work_date,approved_minutes,status").gte("work_date",from).lte("work_date",to).order("work_date",{ascending:false}).limit(10000),
    db.from("attendance_records").select("id,employee_id,attendance_date,status,late_minutes,effective_work_minutes,verification_status").gte("attendance_date",from).lte("attendance_date",to).limit(20000),
    db.from("payroll_periods").select("id,period_code,start_date,end_date,status").order("start_date",{ascending:false}).limit(200),
    db.from("payroll_runs").select("id,payroll_period_id,status").order("created_at",{ascending:false}).limit(500)
   ]);
   if(e.error)throw new Error("Data karyawan: "+e.error.message);
   if(l.error)throw new Error("Data cuti/izin: "+l.error.message);
   if(o.error)throw new Error("Data lembur: "+o.error.message);
   if(a.error)throw new Error("Data absensi: "+a.error.message);
   if(p.error)throw new Error("Periode payroll: "+p.error.message);
   if(r.error)throw new Error("Payroll run: "+r.error.message);
   const runRows=(r.data||[]) as PayrollRun[];
   let detailRows:PayrollDetail[]=[];
   if(runRows.length){
    const {data:d,error:de}=await db.from("payroll_details").select("id,payroll_run_id,employee_id,total_earnings,total_deductions,net_pay").in("payroll_run_id",runRows.map(x=>x.id)).limit(20000);
    if(de)throw new Error("Detail payroll: "+de.message);
    detailRows=(d||[]) as PayrollDetail[];
   }
   setEmployees((e.data||[]) as unknown as Employee[]);
   setLeaves((l.data||[]) as unknown as Leave[]);
   setOvertimes((o.data||[]) as Overtime[]);
   setAttendance((a.data||[]) as Attendance[]);
   setPeriods((p.data||[]) as PayrollPeriod[]);
   setRuns(runRows);setPayroll(detailRows);setLoadedAt(new Date().toLocaleString("id-ID"));
  }catch(err){setError(err instanceof Error?err.message:"Laporan HR gagal dimuat.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[from,to]);

 const departments=useMemo(()=>Array.from(new Set(employees.map(e=>e.departments?.name).filter(Boolean) as string[])).sort(),[employees]);
 const staff=useMemo(()=>employees.filter(e=>department==="ALL"||e.departments?.name===department),[employees,department]);
 const staffIds=new Set(staff.map(e=>e.id));
 const active=staff.filter(e=>e.employment_status==="ACTIVE").length;
 const inactive=staff.length-active;
 const attendanceRows=attendance.filter(a=>staffIds.has(a.employee_id));
 const leaveRows=leaves.filter(l=>staffIds.has(l.employee_id));
 const overtimeRows=overtimes.filter(o=>staffIds.has(o.employee_id));
 const payrollRows=payroll.filter(d=>staffIds.has(d.employee_id));
 const approvedOT=overtimeRows.filter(o=>["APPROVED","PAID"].includes(o.status));
 const totalOT=approvedOT.reduce((sum,o)=>sum+Number(o.approved_minutes||0),0);
 const totalNet=payrollRows.reduce((sum,p)=>sum+Number(p.net_pay||0),0);
 const totalGross=payrollRows.reduce((sum,p)=>sum+Number(p.total_earnings||0),0);
 const totalDeductions=payrollRows.reduce((sum,p)=>sum+Number(p.total_deductions||0),0);
 const pendingLeave=leaveRows.filter(l=>l.status==="SUBMITTED").length;
 const approvedLeave=leaveRows.filter(l=>l.status==="APPROVED").length;
 const pendingOT=overtimeRows.filter(o=>o.status==="SUBMITTED").length;
 const verified=attendanceRows.filter(a=>a.verification_status==="VERIFIED"||a.verification_status==="LOCKED").length;
 const present=attendanceRows.filter(a=>["PRESENT","LATE"].includes(a.status)).length;
 const late=attendanceRows.filter(a=>a.status==="LATE"||a.late_minutes>0).length;
 const departmentChart=useMemo(()=>departments.map(name=>({name,aktif:employees.filter(e=>e.departments?.name===name&&e.employment_status==="ACTIVE").length,nonaktif:employees.filter(e=>e.departments?.name===name&&e.employment_status!=="ACTIVE").length})).filter(x=>department==="ALL"||x.name===department),[departments,employees,department]);
 const positionChart=useMemo(()=>{const map=new Map<string,number>();staff.filter(e=>e.employment_status==="ACTIVE").forEach(e=>{const name=e.positions?.name||"Belum ditentukan";map.set(name,(map.get(name)||0)+1);});return Array.from(map.entries()).map(([name,jumlah])=>({name,jumlah})).sort((a,b)=>b.jumlah-a.jumlah).slice(0,10);},[staff]);
 function exportCsv(){
  const head=["NPK","Nama Karyawan","Departemen","Jabatan","Kelompok Jabatan","Status Karyawan","Jenis Penggajian","Tanggal Masuk","Tanggal Keluar"];
  const rows=staff.map(e=>[e.npk,e.full_name,e.departments?.name||"",e.positions?.name||"",e.positions?.employee_group||"",e.employment_status,e.employment_type||"",e.join_date,e.end_date||""]);
  const csv="\uFEFF"+[head,...rows].map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="laporan-data-karyawan-"+from+"-"+to+".csv";a.click();URL.revokeObjectURL(url);
 }
 const stat=(label:string,value:string|number,icon:React.ReactNode,sub:string)=>({label,value,icon,sub});
 const cards=[
  stat("Total Karyawan",staff.length,<Users size={18}/>,"Semua status kepegawaian"),
  stat("Karyawan Aktif",active,<UserCheck size={18}/>,"Status ACTIVE"),
  stat("Tidak Aktif",inactive,<Users size={18}/>,"Nonaktif, resign, atau kontrak berakhir"),
  stat("Departemen",new Set(staff.map(e=>e.department_id).filter(Boolean)).size,<Building2 size={18}/>,"Departemen yang terisi"),
  stat("Menunggu Cuti/Izin",pendingLeave,<CalendarDays size={18}/>,"Pengajuan belum diputuskan"),
  stat("Menunggu Lembur",pendingOT,<Clock3 size={18}/>,"Pengajuan belum diputuskan")
 ];
 const periodRuns=runs.filter(r=>periods.some(p=>p.id===r.payroll_period_id));
 return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="HRM User" userRole="HRM" authenticated={true}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px] space-y-6">
  <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">ANALYTICS · HUMAN RESOURCES</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Laporan HR</h1><p className="mt-2 text-sm text-slate-500">Ringkasan data karyawan, organisasi, absensi, cuti/izin, lembur, dan payroll.</p></div><div className="flex gap-2"><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm"><RefreshCw size={15}/> Muat Ulang</button><button onClick={exportCsv} disabled={!staff.length} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-3 text-sm font-semibold text-white disabled:opacity-40"><Download size={15}/> Ekspor Data Karyawan</button></div></header>
  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-medium text-slate-600">Dari tanggal<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label><label className="text-xs font-medium text-slate-600">Sampai tanggal<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label><label className="text-xs font-medium text-slate-600">Departemen<select value={department} onChange={e=>setDepartment(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Departemen</option>{departments.map(d=><option key={d}>{d}</option>)}</select></label></div><p className="mt-3 text-xs text-slate-500">Data operasional difilter berdasarkan rentang tanggal. Status karyawan dihitung dari Master Data saat laporan dimuat.</p></section>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  <section className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">{cards.map(c=><div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-xs text-slate-500">{c.icon}{c.label}</div><p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">{loading?"—":c.value}</p><p className="mt-1 text-[11px] text-slate-500">{c.sub}</p></div>)}</section>
  <section className="grid gap-4 xl:grid-cols-2"><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">Komposisi Karyawan per Departemen</h2><p className="mt-1 text-xs text-slate-500">Jumlah karyawan aktif dan tidak aktif berdasarkan Master Data.</p><div className="mt-4 h-72">{departmentChart.length?<ResponsiveContainer width="100%" height="100%"><BarChart data={departmentChart}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name" angle={-20} textAnchor="end" height={70} interval={0}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="aktif" name="Aktif"/><Bar dataKey="nonaktif" name="Tidak Aktif"/></BarChart></ResponsiveContainer>:<div className="grid h-full place-items-center text-sm text-slate-400">Belum ada data departemen.</div>}</div></div><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">10 Jabatan dengan Karyawan Aktif Terbanyak</h2><p className="mt-1 text-xs text-slate-500">Berdasarkan posisi pada Master Data Karyawan.</p><div className="mt-4 h-72">{positionChart.length?<ResponsiveContainer width="100%" height="100%"><BarChart data={positionChart} layout="vertical"><CartesianGrid strokeDasharray="3 3"/><XAxis type="number" allowDecimals={false}/><YAxis type="category" dataKey="name" width={130}/><Tooltip/><Bar dataKey="jumlah" name="Karyawan Aktif"/></BarChart></ResponsiveContainer>:<div className="grid h-full place-items-center text-sm text-slate-400">Belum ada data jabatan.</div>}</div></div></section>
  <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Rekaman Absensi</p><p className="mt-2 text-2xl font-semibold">{loading?"—":attendanceRows.length}</p><p className="mt-1 text-xs text-slate-500">{present} hadir/terlambat · {verified} terverifikasi · {late} terlambat</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Cuti/Izin</p><p className="mt-2 text-2xl font-semibold">{loading?"—":leaveRows.length}</p><p className="mt-1 text-xs text-slate-500">{approvedLeave} disetujui · {pendingLeave} menunggu</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Lembur Disetujui</p><p className="mt-2 text-2xl font-semibold">{loading?"—":Math.floor(totalOT/60)+"j "+String(totalOT%60).padStart(2,"0")+"m"}</p><p className="mt-1 text-xs text-slate-500">{approvedOT.length} catatan disetujui/dibayar · {pendingOT} menunggu</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Payroll Tersimpan</p><p className="mt-2 text-xl font-semibold">{loading?"—":money(totalNet)}</p><p className="mt-1 text-xs text-slate-500">Bruto {money(totalGross)} · Potongan {money(totalDeductions)}</p></div></section>
  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-5"><h2 className="font-semibold text-slate-900">Status Periode Payroll</h2><p className="mt-1 text-xs text-slate-500">{periods.length} periode · {periodRuns.length} payroll run tersimpan. Nilai berasal dari hasil kalkulasi yang sudah tersimpan.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Periode</th><th className="p-3">Tanggal Mulai</th><th className="p-3">Tanggal Akhir</th><th className="p-3">Status</th><th className="p-3">Jumlah Run</th></tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={5} className="p-8 text-center text-slate-500">Memuat laporan...</td></tr>:periods.length===0?<tr><td colSpan={5} className="p-8 text-center text-slate-500">Belum ada periode payroll.</td></tr>:periods.map(p=><tr key={p.id}><td className="p-3 font-medium">{p.period_code}</td><td className="p-3">{p.start_date}</td><td className="p-3">{p.end_date}</td><td className="p-3">{statusText[p.status]||p.status}</td><td className="p-3">{runs.filter(r=>r.payroll_period_id===p.id).length}</td></tr>)}</tbody></table></div></section>
  <p className="text-xs leading-5 text-slate-500">Catatan: Laporan ini merupakan ringkasan data operasional yang telah tersimpan. Laporan tidak mengubah absensi, cuti, lembur, maupun hasil payroll. Data payroll hanya menampilkan hasil kalkulasi yang sudah tersimpan dan tidak menghitung ulang gaji.</p>
 </div></main></div>;
}
