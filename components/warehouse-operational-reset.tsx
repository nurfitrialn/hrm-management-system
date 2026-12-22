"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Preview = { department:string; date_from:string; date_to:string; read_only:boolean; can_execute:boolean; blocking_reasons:string[]; counts:Record<string,unknown>; exclusions:string[]; payroll_note:string };

export function WarehouseOperationalReset(){
  const [preview,setPreview]=useState<Preview|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [confirmation,setConfirmation]=useState("");
  async function roleCheck(){
    const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();
    if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
    const {data:profile,error}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
    if(error)throw error;if(!profile?.is_active||profile.role!=="SUPER_ADMIN")throw new Error("Hanya SUPER_ADMIN yang dapat mengelola reset Warehouse.");
    return db;
  }
  async function loadPreview(){
    setBusy(true);setError("");setNotice("");setPreview(null);
    try{const db=await roleCheck();const {data,error}=await db.rpc("preview_warehouse_operational_reset");if(error)throw error;setPreview(data as Preview);}
    catch(e){setError(e instanceof Error?e.message:"Gagal memuat preview.");}finally{setBusy(false);}
  }
  async function execute(){
    if(confirmation!=="RESET WAREHOUSE NOV-DES 2026"){setError("Ketik frasa konfirmasi dengan tepat.");return;}
    if(!window.confirm("Eksekusi reset operasional Warehouse 1 November–31 Desember 2026 berdasarkan preview yang sudah diperiksa? Payroll tidak dihapus."))return;
    setBusy(true);setError("");setNotice("");
    try{const db=await roleCheck();const {data,error}=await db.rpc("execute_warehouse_operational_reset",{p_confirm_scope:"RESET-WAREHOUSE-2026-11-01-2026-12-31"});if(error)throw error;
      setNotice("Reset selesai. Hasil: "+JSON.stringify((data as any)?.deleted||{}));setConfirmation("");await loadPreview();
    }catch(e){setError(e instanceof Error?e.message:"Reset gagal.");}finally{setBusy(false);}
  }
  return <section className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
    <div><p className="text-xs font-semibold tracking-wider text-amber-700">SUPER ADMIN</p><h2 className="mt-1 text-lg font-semibold">Reset Mekanisme HRM Warehouse – Nov–Des 2026</h2>
      <p className="mt-1 text-sm text-slate-500">Target data operasional Warehouse pada 1 November–31 Desember 2026, termasuk jadwal kerja dan OFF dari batch yang sepenuhnya berada dalam scope. Payroll dan master data dipertahankan.</p></div>
    <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>void loadPreview()} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">{busy?"Memproses...":"Audit / Preview Data"}</button></div>
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    {preview&&<div className="space-y-3">{preview.blocking_reasons?.length>0&&<div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><b>Reset belum dapat dijalankan.</b><ul className="mt-1 list-disc pl-5">{preview.blocking_reasons.map((reason,index)=><li key={index}>{reason}</li>)}</ul></div>}{preview.can_execute&&<p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Preview lolos pemeriksaan scope dan payroll. Reset tetap memerlukan konfirmasi eksplisit.</p>}<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {Object.entries(preview.counts||{}).map(([key,value])=><div key={key} className="rounded-lg border border-slate-200 p-3"><p className="text-xs text-slate-500">{key.replaceAll("_"," ")}</p><p className="mt-1 text-lg font-semibold">{typeof value==="object"?JSON.stringify(value):String(value)}</p></div>)}
    </div><div className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900"><b>Pengecualian:</b><ul className="list-disc pl-5">{(preview.exclusions||[]).map((item,index)=><li key={index}>{item}</li>)}</ul><p className="mt-2">{preview.payroll_note}</p></div>
    <label className="block text-sm font-medium">Ketik RESET WAREHOUSE NOV-DES 2026 untuk membuka eksekusi<input value={confirmation} onChange={e=>setConfirmation(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
    <button type="button" disabled={busy||!preview.can_execute||confirmation!=="RESET WAREHOUSE NOV-DES 2026"} onClick={()=>void execute()} className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Eksekusi Reset Warehouse</button></div>}
  </section>;
}
