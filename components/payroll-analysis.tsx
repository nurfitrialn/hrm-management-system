"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Sidebar } from "@/components/sidebar";
import { AlertCircle, RefreshCw, Download, Search, Wallet, Users, CalendarDays, CheckCircle2, Clock3 } from "lucide-react";

type Period={id:string;period_code:string;period_label:string;start_date:string;end_date:string;payment_date:string;status:string};
type Run={id:string;payroll_period_id:string;run_number:number;status:string;processed_at:string|null;approved_at:string|null};
type Detail={id:string;payroll_run_id:string;employee_id:string;pay_type_snapshot:string;daily_rate_snapshot:number|null;monthly_salary_snapshot:number|null;payable_days:number;approved_paid_leave_days:number;sick_paid_days:number;overtime_amount:number;total_earnings:number;total_deductions:number;net_pay:number;employee?:{npk:string;full_name:string;departments?:{name:string}|null;positions?:{name:string}|null}|null};
type LineItem={id:string;payroll_detail_id:string;description:string;item_type:string;amount:number};
type OvertimeSummary={employee_id:string;work_date:string;approved_minutes:number|null;status:string};
const statusLabel:Record<string,string>={OPEN:"Terbuka",PROCESSING:"Diproses",REVIEWED:"Ditinjau",APPROVED:"Disetujui",PAID:"Dibayar",CLOSED:"Ditutup",DRAFT:"Draft",CALCULATED:"Dihitung"};
const dateLabel=(v:string)=>new Date(v+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"});
const money=(v:number)=>Number(v||0).toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0});
export function PayrollAnalysis(){
 const [periods,setPeriods]=useState<Period[]>([]);
 const [runs,setRuns]=useState<Run[]>([]);
 const [details,setDetails]=useState<Detail[]>([]);
 const [lineItems,setLineItems]=useState<LineItem[]>([]);
  const [overtimeRows,setOvertimeRows]=useState<OvertimeSummary[]>([]);
 const [selectedPeriod,setSelectedPeriod]=useState("ALL");
 const [search,setSearch]=useState("");
 const [department,setDepartment]=useState("ALL");
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [selectedDetail,setSelectedDetail]=useState<Detail|null>(null);
 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;
   if(!user){window.location.replace("/hrm-management-system/login/");return;}
   const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pError)throw pError;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses laporan payroll hanya untuk Super Admin dan HRD.");
   const [p,r,ot]=await Promise.all([
    db.from("payroll_periods").select("id,period_code,period_label,start_date,end_date,payment_date,status").order("start_date",{ascending:false}).limit(200),
    db.from("payroll_runs").select("id,payroll_period_id,run_number,status,processed_at,approved_at").order("run_number",{ascending:false}).limit(500),
    db.from("overtime_records").select("employee_id,work_date,approved_minutes,status").in("status",["APPROVED","PAID"]).order("work_date",{ascending:false}).limit(30000)
   ]);
   if(p.error)throw new Error("Tidak dapat membaca payroll_periods: "+p.error.message);if(r.error)throw new Error("Tidak dapat membaca payroll_runs: "+r.error.message);if(ot.error)throw new Error("Tidak dapat membaca data lembur: "+ot.error.message);
   const periodRows=(p.data||[]) as Period[],runRows=(r.data||[]) as Run[];
   setPeriods(periodRows);setRuns(runRows);setOvertimeRows((ot.data||[]) as OvertimeSummary[]);
   const runIds=runRows.map(x=>x.id);
   if(runIds.length){
    const [d,li]=await Promise.all([
     db.from("payroll_details").select("id,payroll_run_id,employee_id,pay_type_snapshot,daily_rate_snapshot,monthly_salary_snapshot,payable_days,approved_paid_leave_days,sick_paid_days,overtime_amount,total_earnings,total_deductions,net_pay,employee:employees(npk,full_name,departments(name),positions(name))").in("payroll_run_id",runIds).limit(20000),
     db.from("payroll_line_items").select("id,payroll_detail_id,description,item_type,amount").limit(50000)
    ]);
    if(d.error)throw new Error("Tidak dapat membaca payroll_details: "+d.error.message);if(li.error)throw new Error("Tidak dapat membaca payroll_line_items: "+li.error.message);
    setDetails((d.data||[]) as unknown as Detail[]);setLineItems((li.data||[]) as LineItem[]);
   }else{setDetails([]);setLineItems([]);}
   if(selectedPeriod!=="ALL"&&!periodRows.some(x=>x.id===selectedPeriod))setSelectedPeriod("ALL");
  }catch(e){setError(e instanceof Error?e.message:"Laporan payroll gagal dimuat.");setPeriods([]);setRuns([]);setDetails([]);setLineItems([]);setOvertimeRows([]);}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 const departments=useMemo(()=>Array.from(new Set(details.map(d=>d.employee?.departments?.name).filter(Boolean) as string[])).sort(),[details]);
 const periodRuns=useMemo(()=>runs.filter(r=>selectedPeriod==="ALL"||r.payroll_period_id===selectedPeriod),[runs,selectedPeriod]);
 const runIds=new Set(periodRuns.map(r=>r.id));
 const filtered=useMemo(()=>details.filter(d=>{
  const e=d.employee;const q=search.trim().toLowerCase();
  return runIds.has(d.payroll_run_id)&&(department==="ALL"||e?.departments?.name===department)&&(!q||[e?.npk||"",e?.full_name||"",e?.departments?.name||"",e?.positions?.name||""].some(v=>v.toLowerCase().includes(q)));
 }),[details,periodRuns,department,search]);
 const totalEarnings=filtered.reduce((s,d)=>s+Number(d.total_earnings||0),0);
 const totalDeductions=filtered.reduce((s,d)=>s+Number(d.total_deductions||0),0);
 const totalNet=filtered.reduce((s,d)=>s+Number(d.net_pay||0),0);
 const totalOvertime=filtered.reduce((s,d)=>s+Number(d.overtime_amount||0),0);
 const periodRows=periods.filter(p=>selectedPeriod==="ALL"||p.id===selectedPeriod);
 const approvedOvertimeMinutes=overtimeRows.filter(o=>filtered.some(d=>d.employee_id===o.employee_id)&&periodRows.some(p=>o.work_date>=p.start_date&&o.work_date<=p.end_date)).reduce((sum,o)=>sum+Number(o.approved_minutes||0),0);
 const noCalculated=filtered.length===0;
 function exportCsv(){
  const head=["Kode Periode","Tanggal Mulai","Tanggal Akhir","Tanggal Pembayaran","Status Periode","NPK","Nama","Departemen","Jabatan","Jenis Gaji","Hari Dibayar","Cuti Dibayar","Sakit Dibayar","Nominal Lembur","Total Penghasilan","Total Potongan","Gaji Bersih","Status Run","Durasi Lembur Disetujui (menit)"];
  const runMap=new Map(runs.map(r=>[r.id,r]));
  const periodMap=new Map(periods.map(p=>[p.id,p]));
  const body=filtered.map(d=>{const run=runMap.get(d.payroll_run_id)!;const p=periodMap.get(run.payroll_period_id);return [p?.period_code||"",p?.start_date||"",p?.end_date||"",p?.payment_date||"",statusLabel[p?.status||""]||p?.status||"",d.employee?.npk||"",d.employee?.full_name||"",d.employee?.departments?.name||"",d.employee?.positions?.name||"",d.pay_type_snapshot,d.payable_days,d.approved_paid_leave_days,d.sick_paid_days,d.overtime_amount,d.total_earnings,d.total_deductions,d.net_pay,statusLabel[run.status]||run.status,overtimeRows.filter(o=>o.employee_id===d.employee_id&&!!p&&o.work_date>=p.start_date&&o.work_date<=p.end_date).reduce((sum,o)=>sum+Number(o.approved_minutes||0),0)];});
  const csv="\uFEFF"+[head,...body].map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="laporan-payroll.csv";a.click();URL.revokeObjectURL(url);
 }
 const selectedLines=selectedDetail?lineItems.filter(x=>x.payroll_detail_id===selectedDetail.id):[];
 return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="HRM User" userRole="HRM" authenticated={true}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px] space-y-6">
  <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">ANALYTICS · COMPENSATION</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Laporan Payroll</h1><p className="mt-2 text-sm text-slate-500">Rekap penghasilan, potongan, gaji bersih, lembur, dan status penggajian per periode 29–28.</p></div><div className="flex gap-2"><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm"><RefreshCw size={15}/> Muat Ulang</button><button onClick={exportCsv} disabled={!filtered.length} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-3 text-sm font-semibold text-white disabled:opacity-40"><Download size={15}/> Ekspor CSV</button></div></header>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-medium text-slate-600">Periode<select value={selectedPeriod} onChange={e=>setSelectedPeriod(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Periode</option>{periods.map(p=><option key={p.id} value={p.id}>{p.period_code} · {dateLabel(p.start_date)} – {dateLabel(p.end_date)}</option>)}</select></label><label className="text-xs font-medium text-slate-600">Departemen<select value={department} onChange={e=>setDepartment(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Departemen</option>{departments.map(d=><option key={d}>{d}</option>)}</select></label><label className="text-xs font-medium text-slate-600">Cari karyawan<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="NPK atau nama" className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label></div></section>
  <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[{label:"Total Penghasilan",value:money(totalEarnings),icon:<Wallet size={17}/>},{label:"Total Potongan",value:money(totalDeductions),icon:<CalendarDays size={17}/>},{label:"Total Gaji Bersih",value:money(totalNet),icon:<CheckCircle2 size={17}/>},{label:"Nominal Lembur Payroll",value:money(totalOvertime),icon:<Users size={17}/>},{label:"Durasi Lembur Disetujui",value:approvedOvertimeMinutes+" menit",icon:<Clock3 size={17}/>}].map(s=><div key={s.label} className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-xs text-slate-500">{s.icon}{s.label}</div><p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{loading?"—":s.value}</p></div>)}</section>
  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col justify-between gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Status Periode Payroll</h2><p className="mt-1 text-xs text-slate-500">{periodRows.length} periode · {periodRuns.length} payroll run.</p></div></div><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Kode</th><th className="p-3">Rentang Periode</th><th className="p-3">Pembayaran</th><th className="p-3">Status Periode</th><th className="p-3">Payroll Run</th><th className="p-3">Status Run</th></tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={6} className="p-8 text-center text-slate-500">Memuat laporan…</td></tr>:periodRows.length===0?<tr><td colSpan={6} className="p-8 text-center text-slate-500">Belum ada periode penggajian.</td></tr>:periodRows.map(p=>{const pr=runs.filter(r=>r.payroll_period_id===p.id);return <tr key={p.id}><td className="p-3 font-medium">{p.period_code}</td><td className="p-3">{dateLabel(p.start_date)} – {dateLabel(p.end_date)}</td><td className="p-3">{dateLabel(p.payment_date)}</td><td className="p-3">{statusLabel[p.status]||p.status}</td><td className="p-3">{pr.length}</td><td className="p-3">{pr.length?pr.map(r=>statusLabel[r.status]||r.status).join(", "):"Belum dihitung"}</td></tr>})}</tbody></table></div></section>
  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Rincian Payroll Karyawan</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length.toLocaleString("id-ID")} rincian payroll hasil kalkulasi yang tersimpan.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[1200px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr>{["Kode Periode","NPK","Nama Karyawan","Departemen","Jenis Gaji","Hari Dibayar","Nominal Lembur","Durasi Disetujui","Penghasilan","Potongan","Gaji Bersih","Status Run","Detail"].map(v=><th key={v} className="px-3 py-3">{v}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={12} className="p-10 text-center text-slate-500">Memuat rincian…</td></tr>:filtered.length===0?<tr><td colSpan={12} className="p-10 text-center text-slate-500">Belum ada hasil kalkulasi payroll tersimpan pada filter ini. Periode yang baru dibuat belum otomatis menghasilkan nilai gaji.</td></tr>:filtered.slice(0,2000).map(d=>{const run=runs.find(r=>r.id===d.payroll_run_id);const p=periods.find(x=>x.id===run?.payroll_period_id);return <tr key={d.id}><td className="p-3">{p?.period_code||"—"}</td><td className="p-3 font-medium">{d.employee?.npk||"—"}</td><td className="p-3">{d.employee?.full_name||"—"}</td><td className="p-3">{d.employee?.departments?.name||"—"}</td><td className="p-3">{d.pay_type_snapshot==="DAILY"?"Harian":"Bulanan"}</td><td className="p-3">{Number(d.payable_days).toLocaleString("id-ID")}</td><td className="p-3">{money(Number(d.overtime_amount))}</td><td className="p-3">{(()=>{const run=runs.find(x=>x.id===d.payroll_run_id);const p=periods.find(x=>x.id===run?.payroll_period_id);const mins=overtimeRows.filter(o=>o.employee_id===d.employee_id&&!!p&&o.work_date>=p.start_date&&o.work_date<=p.end_date).reduce((sum,o)=>sum+Number(o.approved_minutes||0),0);return mins>0?mins+" menit":"—";})()}</td><td className="p-3">{money(Number(d.total_earnings))}</td><td className="p-3">{money(Number(d.total_deductions))}</td><td className="p-3 font-semibold">{money(Number(d.net_pay))}</td><td className="p-3">{statusLabel[run?.status||""]||run?.status||"—"}</td><td className="p-3"><button onClick={()=>setSelectedDetail(d)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs">Lihat</button></td></tr>})}</tbody></table></div></section>
  {selectedDetail&&<div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4"><div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start justify-between"><div><h2 className="text-lg font-semibold">Detail Payroll</h2><p className="mt-1 text-sm text-slate-500">{selectedDetail.employee?.npk} · {selectedDetail.employee?.full_name}</p></div><button onClick={()=>setSelectedDetail(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm">Tutup</button></div><div className="mt-4 grid grid-cols-2 gap-3 text-sm">{[["Hari dibayar",String(selectedDetail.payable_days)],["Cuti dibayar",String(selectedDetail.approved_paid_leave_days)],["Sakit dibayar",String(selectedDetail.sick_paid_days)],["Nominal lembur",money(selectedDetail.overtime_amount)],["Total penghasilan",money(selectedDetail.total_earnings)],["Total potongan",money(selectedDetail.total_deductions)],["Gaji bersih",money(selectedDetail.net_pay)]].map(([k,v])=><div key={k} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 font-semibold">{v}</p></div>)}</div><h3 className="mt-5 font-semibold">Komponen Penghasilan & Potongan</h3>{selectedLines.length?<div className="mt-2 divide-y divide-slate-100">{selectedLines.map(li=><div key={li.id} className="flex justify-between gap-3 py-2 text-sm"><span>{li.description} · {li.item_type==="EARNING"?"Penghasilan":"Potongan"}</span><strong>{money(Number(li.amount))}</strong></div>)}</div>:<p className="mt-2 text-sm text-slate-500">Tidak ada rincian komponen tersimpan.</p>}</div></div>}
  <p className="text-xs leading-5 text-slate-500">Sumber laporan: payroll_runs, payroll_details, payroll_line_items, dan payroll_periods. Laporan hanya menampilkan hasil kalkulasi yang sudah tersimpan. Nilai gaji tidak dihitung ulang oleh halaman laporan.</p>
 </div></main></div>;
}
