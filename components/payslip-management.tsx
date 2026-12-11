"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { AlertCircle, RefreshCw, Search, Printer, FileText, CheckCircle2, Eye } from "lucide-react";

type Detail={
 id:string;payroll_run_id:string;employee_id:string;pay_type_snapshot:string;daily_rate_snapshot:number|null;monthly_salary_snapshot:number|null;
 payable_days:number;approved_paid_leave_days:number;sick_paid_days:number;overtime_amount:number;total_earnings:number;total_deductions:number;net_pay:number;
 employee?:{npk:string;full_name:string;department_id:string|null;position_id:string|null;departments?:{name:string}|null;positions?:{name:string}|null}|null;
 payroll_run?:{status:string;payroll_period_id:string;payroll_periods?:{period_code:string;period_label:string;start_date:string;end_date:string;payment_date:string;status:string}|null}|null;
};
type Payslip={id:string;payroll_detail_id:string;storage_path:string|null;generated_at:string|null;published_at:string|null};
type LineItem={id:string;payroll_detail_id:string;description:string;item_type:string;amount:number};
const money=(v:number)=>Number(v||0).toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0});
const dateLabel=(v?:string|null)=>v?new Date(v+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"long",year:"numeric"}):"—";
const statusText:Record<string,string>={DRAFT:"Draft",CALCULATED:"Dihitung",REVIEWED:"Ditinjau",APPROVED:"Disetujui",PAID:"Dibayar",CLOSED:"Ditutup"};

export function PayslipManagement(){
 const [details,setDetails]=useState<Detail[]>([]);
 const [payslips,setPayslips]=useState<Payslip[]>([]);
 const [items,setItems]=useState<LineItem[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState("");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [query,setQuery]=useState("");
 const [period,setPeriod]=useState("ALL");
 const [status,setStatus]=useState("ALL");
 const [selected,setSelected]=useState<Detail|null>(null);
 const [isStaff,setIsStaff]=useState(false);
 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user){window.location.replace("/hrm-management-system/login/");return;}
   const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active,employee_id,full_name").eq("id",user.id).maybeSingle();if(profileError)throw profileError;
   if(!profile?.is_active)throw new Error("Akun tidak aktif.");
   const staff=["SUPER_ADMIN","HRD"].includes(profile.role);setIsStaff(staff);
   let q=db.from("payroll_details").select("id,payroll_run_id,employee_id,pay_type_snapshot,daily_rate_snapshot,monthly_salary_snapshot,payable_days,approved_paid_leave_days,sick_paid_days,overtime_amount,total_earnings,total_deductions,net_pay,employee:employees(npk,full_name,department_id,position_id,departments(name),positions(name)),payroll_run:payroll_runs(status,payroll_period_id,payroll_periods(period_code,period_label,start_date,end_date,payment_date,status))").order("created_at",{ascending:false}).limit(5000);
   if(!staff){if(!profile.employee_id)throw new Error("Akun belum terhubung dengan data karyawan.");q=q.eq("employee_id",profile.employee_id);}
   const [d,s,li]=await Promise.all([
    q,
    db.from("payslips").select("id,payroll_detail_id,storage_path,generated_at,published_at").limit(5000),
    db.from("payroll_line_items").select("id,payroll_detail_id,description,item_type,amount").limit(20000)
   ]);
   if(d.error)throw new Error("Gagal membaca rincian payroll: "+d.error.message);
   if(s.error)throw new Error("Gagal membaca status slip gaji: "+s.error.message);
   if(li.error)throw new Error("Gagal membaca komponen slip gaji: "+li.error.message);
   const visibleDetails=(d.data||[]) as unknown as Detail[];
   const slipRows=(s.data||[]) as Payslip[];
   const allowed=staff?visibleDetails:visibleDetails.filter(x=>slipRows.some(s=>s.payroll_detail_id===x.id&&!!s.published_at));
   setDetails(allowed);setPayslips(slipRows);setItems((li.data||[]) as LineItem[]);
  }catch(e){setError(e instanceof Error?e.message:"Slip gaji gagal dimuat.");setDetails([]);setPayslips([]);setItems([]);}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 const periods=useMemo(()=>{const map=new Map<string,string>();details.forEach(d=>{const p=d.payroll_run?.payroll_periods;if(p?.period_code)map.set(p.period_code,p.period_label||p.period_code);});return Array.from(map,([code,label])=>({code,label}));},[details]);
 const filtered=useMemo(()=>details.filter(d=>{
  const p=d.payroll_run?.payroll_periods;const q=query.trim().toLowerCase();
  const slip=payslips.find(x=>x.payroll_detail_id===d.id);
  return (period==="ALL"||p?.period_code===period)&&(status==="ALL"||(status==="PUBLISHED"?!!slip?.published_at:!slip?.published_at))&&(!q||[d.employee?.npk||"",d.employee?.full_name||"",p?.period_code||""].some(x=>x.toLowerCase().includes(q)));
 }),[details,payslips,period,status,query]);
 const available=details.filter(d=>["APPROVED","PAID","CLOSED"].includes(d.payroll_run?.status||"")).length;
 async function publish(d:Detail){
  const runStatus=d.payroll_run?.status;
  if(!["APPROVED","PAID","CLOSED"].includes(runStatus||"")){setError("Slip hanya dapat dipublikasikan setelah payroll disetujui atau dibayar.");return;}
  if(!window.confirm("Publikasikan slip gaji "+d.employee?.full_name+" untuk "+(d.payroll_run?.payroll_periods?.period_code||"periode ini")+"?"))return;
  setBusy(d.id);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
   const {data:existing,error:findError}=await db.from("payslips").select("id").eq("payroll_detail_id",d.id).maybeSingle();if(findError)throw findError;
   const now=new Date().toISOString();
   const result=existing?await db.from("payslips").update({published_at:now,generated_at:now}).eq("id",existing.id):await db.from("payslips").insert({payroll_detail_id:d.id,published_at:now,generated_at:now});
   if(result.error)throw result.error;
   setNotice("Slip gaji berhasil dipublikasikan.");await load();
  }catch(e){setError(e instanceof Error?e.message:"Slip gagal dipublikasikan.");}finally{setBusy("");}
 }
 async function unpublish(d:Detail){
  const slip=payslips.find(x=>x.payroll_detail_id===d.id);if(!slip)return;
  if(!window.confirm("Tarik publikasi slip gaji "+d.employee?.full_name+"? Karyawan tidak dapat melihat slip ini sampai dipublikasikan kembali."))return;
  setBusy(d.id);setError("");setNotice("");
  try{const db=createClient();const {error:e}=await db.from("payslips").update({published_at:null}).eq("id",slip.id);if(e)throw e;setNotice("Publikasi slip berhasil ditarik.");await load();}
  catch(e){setError(e instanceof Error?e.message:"Publikasi gagal ditarik.");}finally{setBusy("");}
 }
 function printSlip(d:Detail){
  const p=d.payroll_run?.payroll_periods;const emp=d.employee;
  const lines=items.filter(x=>x.payroll_detail_id===d.id);
  const esc=(v:string)=>v.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]||c));
  const rows=lines.map(x=>'<tr><td>'+esc(x.description)+' ('+(x.item_type==="EARNING"?"Penghasilan":"Potongan")+')</td><td class="amt">'+money(Number(x.amount))+'</td></tr>').join("");
  const w=window.open("","_blank","width=900,height=700");if(!w){setError("Popup diblokir browser. Izinkan pop-up untuk mencetak slip.");return;}
  w.document.write('<!doctype html><html><head><title>Slip Gaji '+esc(emp?.npk||"")+'</title><style>body{font:14px Arial,sans-serif;color:#172033;padding:32px}h1{font-size:22px;margin:0 0 4px}.muted{color:#667085}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:22px 0}.card{border:1px solid #d8dee8;padding:10px;border-radius:8px}table{width:100%;border-collapse:collapse;margin-top:18px}td,th{padding:11px;border-bottom:1px solid #e5e7eb;text-align:left}.amt{text-align:right;white-space:nowrap}.total{font-weight:bold;font-size:16px}@media print{button{display:none}}</style></head><body><h1>SLIP GAJI</h1><div class="muted">'+esc(p?.period_label||"Periode penggajian")+'</div><div class="meta"><div class="card"><b>NPK</b><br>'+esc(emp?.npk||"—")+'</div><div class="card"><b>Nama Karyawan</b><br>'+esc(emp?.full_name||"—")+'</div><div class="card"><b>Departemen</b><br>'+esc(emp?.departments?.name||"—")+'</div><div class="card"><b>Jabatan</b><br>'+esc(emp?.positions?.name||"—")+'</div><div class="card"><b>Periode</b><br>'+dateLabel(p?.start_date)+' – '+dateLabel(p?.end_date)+'</div><div class="card"><b>Tanggal Pembayaran</b><br>'+dateLabel(p?.payment_date)+'</div></div><table><thead><tr><th>Komponen</th><th class="amt">Nominal</th></tr></thead><tbody><tr><td>Gaji Pokok ('+(d.pay_type_snapshot==="DAILY"?"Harian":"Bulanan")+')</td><td class="amt">'+money(Number(d.pay_type_snapshot==="DAILY"?d.daily_rate_snapshot:d.monthly_salary_snapshot))+'</td></tr><tr><td>Hari dibayar</td><td class="amt">'+Number(d.payable_days).toLocaleString("id-ID")+'</td></tr>'+rows+'<tr><td>Nominal lembur</td><td class="amt">'+money(Number(d.overtime_amount))+'</td></tr><tr><td>Total Penghasilan</td><td class="amt">'+money(Number(d.total_earnings))+'</td></tr><tr><td>Total Potongan</td><td class="amt">('+money(Number(d.total_deductions))+')</td></tr><tr class="total"><td>GAJI BERSIH</td><td class="amt">'+money(Number(d.net_pay))+'</td></tr></tbody></table><p class="muted">Dokumen ini dibuat dari data payroll tersimpan.</p><button onclick="window.print()">Cetak / Simpan PDF</button></body></html>');
  w.document.close();w.focus();
 }
 return <div className="space-y-6">
  <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">COMPENSATION</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">{isStaff?"Manajemen Slip Gaji":"Slip Gaji Saya"}</h1><p className="mt-2 text-sm text-slate-500">Dokumen rincian penghasilan dan potongan berdasarkan hasil payroll yang tersimpan.</p></div><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm"><RefreshCw size={15}/> Muat Ulang</button></header>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}</div>}
  <section className="grid grid-cols-2 gap-3 lg:grid-cols-3"><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Hasil Payroll Tersimpan</p><p className="mt-2 text-2xl font-semibold">{loading?"—":details.length}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Siap Publikasi</p><p className="mt-2 text-2xl font-semibold">{loading?"—":available}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Slip Dipublikasikan</p><p className="mt-2 text-2xl font-semibold">{loading?"—":details.filter(d=>payslips.some(s=>s.payroll_detail_id===d.id&&s.published_at)).length}</p></div></section>
  {!isStaff&&<div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">Anda hanya dapat melihat slip gaji milik sendiri yang sudah dipublikasikan oleh HRD.</div>}
  <section className="rounded-2xl border border-slate-200 bg-white p-4"><div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-medium text-slate-600">Periode<select value={period} onChange={e=>setPeriod(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Periode</option>{periods.map(p=><option key={p.code} value={p.code}>{p.label}</option>)}</select></label><label className="text-xs font-medium text-slate-600">Status<select value={status} onChange={e=>setStatus(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Status</option><option value="PUBLISHED">Dipublikasikan</option><option value="UNPUBLISHED">Belum Dipublikasikan</option></select></label><label className="text-xs font-medium text-slate-600">Cari karyawan<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="NPK atau nama" className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label></div></section>
  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">Daftar Slip Gaji</h2><p className="mt-1 text-xs text-slate-500">{filtered.length} data pada filter aktif.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr>{["Periode","NPK","Nama Karyawan","Departemen","Gaji Bersih","Status Payroll","Publikasi","Aksi"].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={8} className="p-10 text-center text-slate-500">Memuat slip…</td></tr>:filtered.length===0?<tr><td colSpan={8} className="p-10 text-center text-slate-500">Belum ada hasil payroll tersimpan. Slip gaji akan muncul setelah payroll dihitung dan disimpan.</td></tr>:filtered.map(d=>{const slip=payslips.find(s=>s.payroll_detail_id===d.id);const p=d.payroll_run?.payroll_periods;const ready=["APPROVED","PAID","CLOSED"].includes(d.payroll_run?.status||"");return <tr key={d.id}><td className="p-3">{p?.period_code||"—"}<p className="text-xs text-slate-400">{dateLabel(p?.start_date)} – {dateLabel(p?.end_date)}</p></td><td className="p-3">{d.employee?.npk||"—"}</td><td className="p-3 font-medium">{d.employee?.full_name||"—"}</td><td className="p-3">{d.employee?.departments?.name||"—"}</td><td className="p-3 font-semibold">{money(Number(d.net_pay))}</td><td className="p-3">{statusText[d.payroll_run?.status||""]||d.payroll_run?.status||"—"}</td><td className="p-3">{slip?.published_at?"Dipublikasikan":"Belum dipublikasikan"}</td><td className="p-3"><div className="flex gap-1"><button onClick={()=>setSelected(d)} className="rounded-lg border border-slate-200 p-2" title="Lihat detail"><Eye size={14}/></button>{isStaff&&(!slip?.published_at?<button onClick={()=>void publish(d)} disabled={!!busy||!ready} className="rounded-lg border border-emerald-200 px-3 py-1.5 text-xs text-emerald-700 disabled:opacity-30">{busy===d.id?"…":"Publikasikan"}</button>:<button onClick={()=>void unpublish(d)} disabled={!!busy} className="rounded-lg border border-amber-200 px-3 py-1.5 text-xs text-amber-700">Tarik</button>)}<button onClick={()=>printSlip(d)} disabled={!isStaff&&!slip?.published_at} className="rounded-lg border border-slate-200 p-2 disabled:opacity-30" title="Cetak / Simpan PDF"><Printer size={14}/></button></div></td></tr>})}</tbody></table></div></section>
  {selected&&<div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4"><div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start justify-between"><div><h2 className="text-lg font-semibold">Rincian Slip Gaji</h2><p className="mt-1 text-sm text-slate-500">{selected.employee?.npk} · {selected.employee?.full_name}</p></div><button onClick={()=>setSelected(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm">Tutup</button></div><div className="mt-4 grid grid-cols-2 gap-3 text-sm">{([["Periode",selected.payroll_run?.payroll_periods?.period_code||"—"],["Tanggal Pembayaran",dateLabel(selected.payroll_run?.payroll_periods?.payment_date)],["Jenis Gaji",selected.pay_type_snapshot==="DAILY"?"Harian":"Bulanan"],["Hari Dibayar",String(selected.payable_days)],["Penghasilan",money(selected.total_earnings)],["Potongan",money(selected.total_deductions)],["Gaji Bersih",money(selected.net_pay)]] as [string,string][]).map(([k,v])=><div key={k} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 font-semibold">{v}</p></div>)}</div><h3 className="mt-5 font-semibold">Komponen Payroll</h3><div className="mt-2 divide-y divide-slate-100">{items.filter(x=>x.payroll_detail_id===selected.id).map(li=><div key={li.id} className="flex justify-between gap-3 py-2 text-sm"><span>{li.description} · {li.item_type==="EARNING"?"Penghasilan":"Potongan"}</span><strong>{money(Number(li.amount))}</strong></div>)}</div><div className="mt-4 flex justify-end"><button onClick={()=>printSlip(selected)} className="inline-flex items-center gap-2 rounded-xl bg-[#176044] px-4 py-2 text-sm font-semibold text-white"><Printer size={15}/> Cetak / Simpan PDF</button></div></div></div>}
  <p className="text-xs text-slate-500">Slip memuat informasi gaji yang bersifat rahasia. Hasil dokumen berasal dari snapshot payroll yang tersimpan dan tidak dihitung ulang pada halaman ini.</p>
 </div>;
}
