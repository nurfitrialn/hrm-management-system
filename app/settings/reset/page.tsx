"use client";

import { useEffect,useState } from "react";
import Link from "next/link";
import { ArrowLeft,RotateCcw,ShieldCheck,AlertTriangle,CheckCircle2,Lock } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";

const CONFIRMATION="RESET SELURUH TRANSAKSI HRM PT APP";

type Preview={
  success?:boolean;
  read_only?:boolean;
  delete_inventory?:{table_name:string;rows:number;action:string}[];
  delete_total?:number;
  preserve_inventory?:Record<string,number>;
  blockers?:string[];
  can_execute?:boolean;
  notes?:string[];
};

export default function ResetSettingsPage(){
  const [allowed,setAllowed]=useState(false);
  const [loading,setLoading]=useState(true);
  const [phrase,setPhrase]=useState("");
  const [preview,setPreview]=useState<Preview|null>(null);
  const [result,setResult]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");

  useEffect(()=>{
    let live=true;
    (async()=>{
      try{
        const db=createClient();
        const {data:{user}}=await db.auth.getUser();
        if(!user)throw new Error("Sesi login tidak ditemukan.");
        const {data,error}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
        if(error)throw error;
        if(!data?.is_active||data.role!=="SUPER_ADMIN")throw new Error("Menu ini hanya tersedia untuk SUPER_ADMIN aktif.");
        if(live)setAllowed(true);
      }catch(e){
        if(live)setError(e instanceof Error?e.message:"Verifikasi akses gagal.");
      }finally{if(live)setLoading(false);}
    })();
    return()=>{live=false};
  },[]);

  async function makePreview(){
    if(!allowed)return;
    setBusy(true);setError("");setNotice("");setResult("");setPreview(null);
    try{
      const {data,error}=await createClient().rpc("preview_hrm_full_transaction_reset");
      if(error)throw error;
      setPreview(data as Preview);
      setNotice("Preview selesai. Belum ada data yang dihapus.");
    }catch(e){setError(e instanceof Error?e.message:"Preview gagal.");}
    finally{setBusy(false);}
  }

  async function runReset(){
    if(!allowed||phrase!==CONFIRMATION||!preview?.can_execute)return;
    const approved=window.confirm("PERINGATAN: Semua transaksi HRM pada daftar preview akan dihapus permanen. Data karyawan, kontrak, konfigurasi, dan master sistem dipertahankan. Lanjutkan?");
    if(!approved)return;
    setBusy(true);setError("");setNotice("");setResult("");
    try{
      const {data,error}=await createClient().rpc("execute_hrm_full_transaction_reset",{p_confirmation:CONFIRMATION});
      if(error)throw error;
      setResult(JSON.stringify(data,null,2));
      setNotice("Reset transaksi HRM berhasil dijalankan.");
      setPhrase("");
      await makePreview();
    }catch(e){
      const err=e as {message?:string;details?:string;hint?:string;code?:string};
      const parts=[err?.message,err?.details,err?.hint,err?.code?("Kode: "+err.code):undefined].filter(Boolean);
      setError(parts.length?parts.join(" | "):"Reset gagal. Tidak ada perubahan parsial karena proses database bersifat transaksional.");
    }finally{setBusy(false);}
  }

  const fmt=(value:number|undefined)=>Number(value||0).toLocaleString("id-ID");

  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-7 sm:px-6 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-5xl">
    <Link href="/settings" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-700"><ArrowLeft size={16}/> Kembali ke Pengaturan</Link>
    <div className="mb-6 flex items-center gap-3"><span className="rounded-2xl bg-rose-50 p-3 text-rose-700"><RotateCcw size={22}/></span><div><p className="text-[10px] font-semibold tracking-[0.18em] text-rose-700">SUPER ADMINISTRATION</p><h1 className="text-2xl font-semibold text-slate-900">Reset Seluruh Transaksi HRM</h1><p className="mt-1 text-xs text-slate-500">Reset transaksi operasional secara menyeluruh tanpa menghapus master data dan konfigurasi.</p></div></div>

    <section className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4"><div className="flex gap-3"><ShieldCheck className="mt-0.5 shrink-0 text-emerald-700" size={20}/><div><p className="text-sm font-semibold text-emerald-900">Data yang dipertahankan</p><p className="mt-1 text-xs leading-5 text-emerald-900">Master data karyawan dan NPK, seluruh kontrak kerja beserta dokumennya, akun/profil login, departemen, jabatan, organisasi, identitas perusahaan, shift, pengaturan jadwal, kebijakan payroll/BPJS, definisi komponen gaji, integrasi dan konfigurasi sistem.</p></div></div></section>

    <section className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4"><div className="flex gap-3"><AlertTriangle className="mt-0.5 shrink-0 text-rose-700" size={20}/><div><p className="text-sm font-semibold text-rose-900">Data transaksi yang menjadi target reset</p><p className="mt-1 text-xs leading-5 text-rose-900">Jadwal dan riwayat batch, absensi/verifikasi, fingerprint mentah dan import, dispensasi keterlambatan, cuti/izin/sakit, lembur, payroll draft dan detail proses, kompensasi/tunjangan individual, serta transaksi operasional terkait yang tercantum pada inventaris preview.</p><p className="mt-2 text-xs font-semibold text-rose-900">Payroll final atau bukti pembayaran akan memblokir reset. Data tersebut tidak akan dipaksa terhapus.</p></div></div></section>

    {loading?<div className="rounded-xl border bg-white p-6 text-sm text-slate-500">Memverifikasi hak akses Super Admin...</div>:!allowed?<div className="rounded-xl border border-rose-200 bg-white p-5 text-sm text-rose-700">{error||"Akses ditolak."}</div>:<>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2"><Lock className="text-slate-600" size={19}/><h2 className="font-semibold text-slate-900">1. Preview inventaris data</h2></div>
        <p className="text-xs leading-5 text-slate-500">Sistem menghitung jumlah baris pada setiap tabel transaksi yang secara eksplisit masuk daftar reset serta jumlah data master yang dipertahankan. Preview bersifat read-only.</p>
        <button onClick={()=>void makePreview()} disabled={busy} className="mt-4 rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-semibold text-rose-800 disabled:opacity-40">{busy?"Memproses...":"Preview seluruh data"}</button>

        {preview&&<>
          <div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-xl bg-rose-50 p-4"><p className="text-xs font-medium text-rose-800">Total baris transaksi ditargetkan</p><p className="mt-1 text-2xl font-bold tabular-nums text-rose-900">{fmt(preview.delete_total)}</p></div><div className="rounded-xl bg-emerald-50 p-4"><p className="text-xs font-medium text-emerald-800">Kategori master yang dipertahankan</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-900">{Object.keys(preview.preserve_inventory||{}).length}</p></div></div>
          <h3 className="mb-2 mt-5 text-sm font-semibold text-slate-800">Rincian tabel transaksi</h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[420px] text-left text-xs"><thead className="bg-slate-50 text-slate-600"><tr><th className="px-3 py-2">Nama tabel</th><th className="px-3 py-2 text-right">Jumlah data</th><th className="px-3 py-2">Tindakan</th></tr></thead><tbody>{(preview.delete_inventory||[]).map(row=><tr key={row.table_name} className="border-t border-slate-100"><td className="px-3 py-2 font-mono">{row.table_name}</td><td className="px-3 py-2 text-right tabular-nums">{fmt(row.rows)}</td><td className="px-3 py-2 text-rose-700">{row.action}</td></tr>)}</tbody></table></div>
          <h3 className="mb-2 mt-5 text-sm font-semibold text-slate-800">Master data yang dipertahankan</h3>
          <div className="grid gap-2 sm:grid-cols-2">{Object.entries(preview.preserve_inventory||{}).map(([key,value])=><div key={key} className="flex justify-between gap-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs"><span className="font-mono text-emerald-900">{key}</span><b className="tabular-nums text-emerald-900">{fmt(value)}</b></div>)}</div>
          {!!preview.blockers?.length&&<div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4"><p className="text-sm font-semibold text-amber-900">Reset diblokir — perlu rekonsiliasi</p><ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900">{preview.blockers.map((item,index)=><li key={index}>{item}</li>)}</ul></div>}
          {!!preview.notes?.length&&<ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-slate-500">{preview.notes.map((item,index)=><li key={index}>{item}</li>)}</ul>}
        </>}
      </section>

      <section className="mt-4 rounded-2xl border border-rose-200 bg-white p-5 shadow-sm"><div className="mb-3 flex items-center gap-2"><AlertTriangle className="text-rose-700" size={19}/><h2 className="font-semibold text-slate-900">2. Konfirmasi reset permanen</h2></div>
        <p className="text-xs leading-5 text-slate-600">Tombol hanya aktif setelah preview berhasil, tidak memiliki blocker, dan frasa konfirmasi dimasukkan dengan benar.</p>
        <p className="mt-3 font-mono text-sm font-bold text-rose-800">{CONFIRMATION}</p>
        <input value={phrase} onChange={e=>setPhrase(e.target.value)} placeholder="Ketik frasa konfirmasi persis" className="mt-3 h-11 w-full rounded-xl border border-rose-200 bg-white px-3 text-sm outline-none focus:border-rose-500"/>
        <button onClick={()=>void runReset()} disabled={busy||phrase!==CONFIRMATION||!preview?.can_execute} className="mt-3 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{busy?"Memproses...":"Jalankan Reset Seluruh Transaksi"}</button>
      </section>
    </>}

    {error&&<p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</p>}
    {notice&&<p role="status" className="mt-4 flex gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800"><CheckCircle2 size={15}/>{notice}</p>}
    {result&&<pre className="mt-4 max-h-72 overflow-auto rounded-xl bg-slate-950 p-4 text-xs text-emerald-200">{result}</pre>}
  </div></main></div>;
}
