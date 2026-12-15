"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, FileText, Save, Upload, Info } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";

type ContractSettings = {
  numberPrefix: string;
  numberSuffix: string;
  nextSequence: number;
  sequencePadding: number;
  includeMonthRoman: boolean;
  includeYear: boolean;
  documentNote: string;
};

const defaults: ContractSettings = {
  numberPrefix: "SPKHL/APP-HRD/IV",
  numberSuffix: "APP-HRD",
  nextSequence: 1,
  sequencePadding: 3,
  includeMonthRoman: true,
  includeYear: true,
  documentNote: "Template kontrak resmi PT Abdi Putra Pratama"
};

const field = "mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-500";
const label = "block text-xs font-medium text-slate-600";

function romanMonth(month:number) {
  return ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"][month-1] || "I";
}

export default function ContractDocumentSettingsPage() {
  const [role,setRole] = useState("");
  const [settings,setSettings] = useState<ContractSettings>(defaults);
  const [file,setFile] = useState<File|null>(null);
  const [currentFile,setCurrentFile] = useState("");
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const db = createClient();
        const {data:{user},error:authError} = await db.auth.getUser();
        if(authError) throw authError;
        if(!user) throw new Error("Silakan masuk kembali.");
        const {data:profile,error:profileError} = await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
        if(profileError) throw profileError;
        if(!profile?.is_active || !["SUPER_ADMIN","HRD"].includes(profile.role)) throw new Error("Akses hanya untuk Super Admin atau HRD.");
        if(alive) setRole(profile.role);
        const {data,error:settingsError} = await db.from("company_settings").select("settings").eq("id","default").maybeSingle();
        if(settingsError) throw settingsError;
        const stored = (data?.settings as Record<string,unknown>|null)?.contractDocument as Partial<ContractSettings>|undefined;
        const path = (data?.settings as Record<string,unknown>|null)?.contractTemplatePath;
        if(alive && stored) setSettings({...defaults,...stored});
        if(alive && typeof path==="string") setCurrentFile(path);
      } catch(e) {
        if(alive) setError(e instanceof Error?e.message:"Pengaturan dokumen gagal dimuat.");
      } finally {
        if(alive) setLoading(false);
      }
    })();
    return () => { alive=false; };
  }, []);

  const preview = [
    settings.numberPrefix.trim(),
    String(settings.nextSequence).padStart(Math.max(1,Math.min(6,settings.sequencePadding)), "0"),
    settings.includeMonthRoman ? romanMonth(new Date().getMonth()+1) : "",
    settings.includeYear ? String(new Date().getFullYear()) : "",
    settings.numberSuffix.trim()
  ].filter(Boolean).join("/");

  async function saveSettings() {
    setSaving(true);setError("");setMessage("");
    try {
      const db = createClient();
      const {data:{user},error:authError} = await db.auth.getUser();
      if(authError) throw authError;
      if(!user) throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError} = await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError) throw profileError;
      if(!profile?.is_active || profile.role!=="SUPER_ADMIN") throw new Error("Hanya Super Admin yang dapat mengubah pengaturan dokumen.");
      const {data:existing,error:readError} = await db.from("company_settings").select("settings").eq("id","default").maybeSingle();
      if(readError) throw readError;
      const merged = {...((existing?.settings||{}) as Record<string,unknown>),contractDocument:settings};
      const {error:writeError} = await db.from("company_settings").upsert({id:"default",settings:merged,updated_by:user.id},{onConflict:"id"});
      if(writeError) throw writeError;
      setMessage("Pengaturan penomoran kontrak berhasil disimpan.");
    } catch(e) {
      setError(e instanceof Error?e.message:"Pengaturan gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  async function uploadTemplate() {
    if(!file) return;
    if(file.type!=="application/pdf") {setError("Template kontrak harus berupa PDF.");return;}
    if(file.size>10*1024*1024) {setError("Ukuran template maksimal 10 MB.");return;}
    setSaving(true);setError("");setMessage("");
    try {
      const db = createClient();
      const {data:{user},error:authError} = await db.auth.getUser();
      if(authError) throw authError;
      if(!user) throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError} = await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError) throw profileError;
      if(!profile?.is_active || profile.role!=="SUPER_ADMIN") throw new Error("Hanya Super Admin yang dapat mengubah template kontrak.");
      const {data:employeeProfile,error:employeeProfileError} = await db.from("user_profiles").select("employee_id").eq("id",user.id).maybeSingle();
      if(employeeProfileError) throw employeeProfileError;
      const {data:employees,error:employeesError} = await db.from("employees").select("id").limit(1);
      if(employeesError) throw employeesError;
      // Bucket policy requires the first folder to be a valid employee UUID.
      const employeeFolder = employeeProfile?.employee_id || employees?.[0]?.id;
      if(!employeeFolder) throw new Error("Tidak ditemukan folder karyawan untuk menyimpan template.");
      const path = `${employeeFolder}/template-kontrak-kerja.pdf`;
      const {error:uploadError} = await db.storage.from("employee-contracts").upload(path,file,{upsert:true,contentType:"application/pdf"});
      if(uploadError) throw uploadError;
      const {data:existing,error:readError} = await db.from("company_settings").select("settings").eq("id","default").maybeSingle();
      if(readError) throw readError;
      const merged = {...((existing?.settings||{}) as Record<string,unknown>),contractTemplatePath:path};
      const {error:writeError} = await db.from("company_settings").upsert({id:"default",settings:merged,updated_by:user.id},{onConflict:"id"});
      if(writeError) throw writeError;
      setCurrentFile(path);setFile(null);setMessage("Template kontrak berhasil diunggah.");
    } catch(e) {
      setError(e instanceof Error?e.message:"Template kontrak gagal diunggah.");
    } finally {
      setSaving(false);
    }
  }

  async function openTemplate() {
    if(!currentFile) return;
    try {
      const db = createClient();
      const {data,error} = await db.storage.from("employee-contracts").createSignedUrl(currentFile,300);
      if(error) throw error;
      if(!data?.signedUrl) throw new Error("Tautan dokumen tidak tersedia.");
      window.open(data.signedUrl,"_blank","noopener,noreferrer");
    } catch(e) {
      setError(e instanceof Error?e.message:"Template tidak dapat dibuka.");
    }
  }

  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-7 sm:px-6 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-5xl">
    <Link href="/settings" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500"><ArrowLeft size={16}/> Kembali ke Pengaturan</Link>
    <div className="mb-6"><p className="text-[10px] font-semibold tracking-[.18em] text-emerald-700">DOCUMENT CONTROL</p><h1 className="mt-1 text-2xl font-semibold text-slate-900">Berkas & Nomor Dokumen</h1><p className="mt-2 text-sm text-slate-500">Pengaturan berkas acuan dan format penomoran kontrak kerja.</p></div>
    {error&&<div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
    {message&&<div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start gap-3"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><FileText size={20}/></span><div><h2 className="font-semibold text-slate-900">Template kontrak kerja</h2><p className="mt-1 text-xs leading-5 text-slate-500">Simpan PDF template resmi yang menjadi acuan HRD. Berkas disimpan privat di Supabase Storage.</p></div></div>
      <label className={label}>Unggah template resmi (PDF, maksimal 10 MB)<input type="file" accept="application/pdf,.pdf" onChange={e=>setFile(e.target.files?.[0]||null)} className="mt-1.5 block w-full rounded-xl border border-slate-200 p-2 text-xs text-slate-600"/></label>
      {file&&<p className="mt-2 text-xs text-emerald-700">{file.name}</p>}
      <div className="mt-4 flex flex-wrap gap-2"><button onClick={()=>void uploadTemplate()} disabled={!file||saving} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40"><Upload size={15}/> Unggah template</button><button onClick={()=>void openTemplate()} disabled={!currentFile} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm text-slate-700 disabled:opacity-40"><FileText size={15}/> Buka template tersimpan</button>{currentFile&&<span className="self-center text-xs text-slate-500">Template sudah tersimpan</span>}</div>
    </section>
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-slate-900">Format nomor kontrak</h2><p className="mt-1 text-xs leading-5 text-slate-500">Atur awalan, urutan, bulan Romawi, tahun, dan akhiran nomor dokumen. Perubahan berlaku untuk nomor baru setelah diterapkan.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className={label}>Prefix / awalan<input value={settings.numberPrefix} onChange={e=>setSettings({...settings,numberPrefix:e.target.value})} className={field}/></label>
        <label className={label}>Suffix / akhiran<input value={settings.numberSuffix} onChange={e=>setSettings({...settings,numberSuffix:e.target.value})} className={field}/></label>
        <label className={label}>Nomor urut berikutnya<input type="number" min="1" value={settings.nextSequence} onChange={e=>setSettings({...settings,nextSequence:Math.max(1,Number(e.target.value)||1)})} className={field}/></label>
        <label className={label}>Jumlah digit nomor urut<input type="number" min="1" max="6" value={settings.sequencePadding} onChange={e=>setSettings({...settings,sequencePadding:Math.max(1,Math.min(6,Number(e.target.value)||3))})} className={field}/></label>
      </div>
      <div className="mt-4 flex flex-wrap gap-5 text-sm text-slate-700"><label className="inline-flex items-center gap-2"><input type="checkbox" checked={settings.includeMonthRoman} onChange={e=>setSettings({...settings,includeMonthRoman:e.target.checked})}/> Sertakan bulan Romawi</label><label className="inline-flex items-center gap-2"><input type="checkbox" checked={settings.includeYear} onChange={e=>setSettings({...settings,includeYear:e.target.checked})}/> Sertakan tahun</label></div>
      <div className="mt-4 rounded-xl bg-slate-50 p-4"><p className="text-xs font-medium text-slate-500">Pratinjau nomor berikutnya</p><p className="mt-1 font-mono text-base font-semibold text-slate-900">{loading?"Memuat...":preview}</p></div>
      <button onClick={()=>void saveSettings()} disabled={saving||loading||role!=="SUPER_ADMIN"} className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40"><Save size={15}/> Simpan pengaturan</button>
      {role!=="SUPER_ADMIN"&&!loading&&<p className="mt-2 text-xs text-amber-700">HRD dapat melihat pengaturan, tetapi hanya Super Admin yang dapat mengubahnya.</p>}
    </section>
    <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-xs leading-5 text-blue-900"><Info size={15} className="mb-1"/> Catatan: pengaturan ini menyimpan template dan pola nomor sebagai referensi konfigurasi. Nomor kontrak pada riwayat yang sudah ada tidak diubah. Fitur generator nomor otomatis pada transaksi kontrak perlu diaktifkan sebagai tahap integrasi berikutnya agar nomor urut tidak ganda.</div>
  </div></main></div>;
}
