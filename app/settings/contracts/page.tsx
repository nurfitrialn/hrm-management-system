"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, FileText, Save, Info } from "lucide-react";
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
  const [templateBody,setTemplateBody] = useState("");
  const [templateSaved,setTemplateSaved] = useState(false);
  const [showTemplatePreview,setShowTemplatePreview] = useState(false);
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
        const savedBody = (data?.settings as Record<string,unknown>|null)?.contractTemplateBody;
        if(alive && stored) setSettings({...defaults,...stored});
        if(alive && typeof savedBody==="string") { setTemplateBody(savedBody); setTemplateSaved(true); }
      } catch(e) {
        if(alive) setError(e instanceof Error?e.message:"Pengaturan dokumen gagal dimuat.");
      } finally {
        if(alive) setLoading(false);
      }
    })();
    return () => { alive=false; };
  }, []);

  const sampleData:Record<string,string> = {
    nomor_kontrak: "SPKHL/APP-HRD/IV/001/XII/2026/APP-HRD",
    nama_karyawan: "NAMA KARYAWAN",
    tempat_lahir: "TEMPAT LAHIR",
    tanggal_lahir: "TANGGAL LAHIR",
    nik: "NIK KARYAWAN",
    alamat: "ALAMAT LENGKAP",
    jenis_kontrak: "PHL (PEKERJA HARIAN LEPAS)",
    jangka_waktu: "11 bulan",
    mulai_tanggal: "15 Desember 2026",
    berakhir_tanggal: "14 November 2027",
    project: "NAMA PROJECT"
  };

  function renderTemplate(source:string,data:Record<string,string>) {
    return source.replace(/{{\\s*([a-z_]+)\\s*}}/g,(_,key:string)=>data[key]??"["+key.toUpperCase()+"]");
  }

  async function saveTemplateBody() {
    setSaving(true);setError("");setMessage("");
    try {
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError) throw authError;
      if(!user) throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError) throw profileError;
      if(!profile?.is_active || profile.role!=="SUPER_ADMIN") throw new Error("Hanya Super Admin yang dapat mengubah template kontrak.");
      if(!templateBody.trim()) throw new Error("Naskah template kontrak belum diisi.");
      const {data:existing,error:readError}=await db.from("company_settings").select("settings").eq("id","default").maybeSingle();
      if(readError) throw readError;
      const merged={...((existing?.settings||{}) as Record<string,unknown>),contractTemplateBody:templateBody};
      const {error:writeError}=await db.from("company_settings").upsert({id:"default",settings:merged,updated_by:user.id},{onConflict:"id"});
      if(writeError) throw writeError;
      setTemplateSaved(true);
      setMessage("Naskah template kontrak berhasil disimpan.");
    } catch(e) {
      setError(e instanceof Error?e.message:"Naskah template gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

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


  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-7 sm:px-6 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-5xl">
    <Link href="/settings" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500"><ArrowLeft size={16}/> Kembali ke Pengaturan</Link>
    <div className="mb-6"><p className="text-[10px] font-semibold tracking-[.18em] text-emerald-700">DOCUMENT CONTROL</p><h1 className="mt-1 text-2xl font-semibold text-slate-900">Berkas & Nomor Dokumen</h1><p className="mt-2 text-sm text-slate-500">Pengaturan berkas acuan dan format penomoran kontrak kerja.</p></div>
    {error&&<div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
    {message&&<div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start gap-3"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><FileText size={20}/></span><div><h2 className="font-semibold text-slate-900">Editor template kontrak kerja</h2><p className="mt-1 text-xs leading-5 text-slate-500">Buat dan ubah naskah kontrak langsung di sistem. Sisipkan placeholder agar data karyawan dan masa kontrak dapat diisi otomatis saat dokumen dibuat.</p></div></div>
      <div className="mb-3 flex flex-wrap gap-2">
        {["{{nomor_kontrak}}","{{nama_karyawan}}","{{tempat_lahir}}","{{tanggal_lahir}}","{{nik}}","{{alamat}}","{{jenis_kontrak}}","{{jangka_waktu}}","{{mulai_tanggal}}","{{berakhir_tanggal}}","{{project}}"].map(token=><button key={token} type="button" onClick={()=>setTemplateBody(v=>v+(v && !v.endsWith("\n")?"\n":"")+token)} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-700 hover:bg-emerald-50">{token}</button>)}
      </div>
      <label className={label}>Naskah template<textarea value={templateBody} onChange={e=>setTemplateBody(e.target.value)} rows={22} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-4 font-mono text-sm leading-6 text-slate-800 outline-none focus:border-emerald-500" placeholder="Tuliskan isi perjanjian kerja di sini..."/></label>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button onClick={()=>void saveTemplateBody()} disabled={saving||loading||role!=="SUPER_ADMIN"} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40"><Save size={15}/> Simpan naskah</button>
        <button onClick={()=>setShowTemplatePreview(v=>!v)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm text-slate-700"><FileText size={15}/>{showTemplatePreview?"Tutup pratinjau":"Pratinjau"}</button>
        {templateSaved&&<span className="text-xs text-emerald-700">Naskah tersimpan</span>}
      </div>
      {showTemplatePreview&&<div className="mt-4 rounded-xl border border-slate-200 bg-white p-5"><p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Contoh pratinjau (data ilustrasi)</p><div className="whitespace-pre-wrap text-sm leading-7 text-slate-800">{renderTemplate(templateBody,sampleData)}</div></div>}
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
    <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-xs leading-5 text-blue-900"><Info size={15} className="mb-1"/> Catatan: naskah template dan pola nomor disimpan sebagai konfigurasi. Placeholder akan dihubungkan ke data karyawan dan kontrak ketika generator dokumen pada transaksi Kontrak Kerja diintegrasikan. Nomor pada riwayat lama tidak diubah.</div>
  </div></main></div>;
}
