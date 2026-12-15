"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FileText, Save, Info, Image as ImageIcon, Upload, ExternalLink, FileCheck2, CalendarDays, Search } from "lucide-react";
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
  const templateTextareaRef = useRef<HTMLTextAreaElement|null>(null);
  const [templateSaved,setTemplateSaved] = useState(false);
  const [showTemplatePreview,setShowTemplatePreview] = useState(false);
  const [activeTab,setActiveTab] = useState<"editor"|"archive">("editor");
  const [brandFile,setBrandFile] = useState<File|null>(null);
  const [letterheadFile,setLetterheadFile] = useState<File|null>(null);
  const [brandImageUrl,setBrandImageUrl] = useState("");
  const [letterheadImageUrl,setLetterheadImageUrl] = useState("");
  const [brandImagePath,setBrandImagePath] = useState("");
  const [letterheadImagePath,setLetterheadImagePath] = useState("");
  const [archiveRows,setArchiveRows] = useState<Array<{id:string;employeeName:string;npk:string;contractNumber:string;contractType:string;startDate:string;endDate:string|null;documentPath:string;createdAt:string}>>([]);
  const [archiveLoading,setArchiveLoading] = useState(false);
  const [archiveSearch,setArchiveSearch] = useState("");
  const [archiveError,setArchiveError] = useState("");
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
        const settingsObject=(data?.settings as Record<string,unknown>|null)||{};
        const savedBody = settingsObject.contractTemplateBody;
        if(alive && typeof settingsObject.contractBrandImagePath==="string") {
          setBrandImagePath(settingsObject.contractBrandImagePath);
          const {data:signed}=await db.storage.from("employee-contracts").createSignedUrl(settingsObject.contractBrandImagePath,60*60);
          if(signed?.signedUrl) setBrandImageUrl(signed.signedUrl);
        }
        if(alive && typeof settingsObject.contractLetterheadImagePath==="string") {
          setLetterheadImagePath(settingsObject.contractLetterheadImagePath);
          const {data:signed}=await db.storage.from("employee-contracts").createSignedUrl(settingsObject.contractLetterheadImagePath,60*60);
          if(signed?.signedUrl) setLetterheadImageUrl(signed.signedUrl);
        }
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
    kelurahan: "KELURAHAN/DESA",
    kecamatan: "KECAMATAN",
    kabupaten_kota: "KABUPATEN/KOTA",
    provinsi: "PROVINSI",
    jenis_kontrak: "PHL (PEKERJA HARIAN LEPAS)",
    jangka_waktu: "11 bulan",
    mulai_tanggal: "15 Desember 2026",
    berakhir_tanggal: "14 November 2027",
    project: "NAMA PROJECT"
  };

  function renderTemplate(source:string,data:Record<string,string>) {
    return source.replace(/{{\s*([a-z_]+)\s*}}/g,(_,key:string)=>data[key]??"["+key.toUpperCase()+"]");
  }

  function insertTemplateToken(token:string) {
    const element=templateTextareaRef.current;
    if(!element) {
      setTemplateBody(value=>value+(value&&!value.endsWith("\n")?"\n":"")+token);
      setMessage(token+" ditambahkan ke naskah.");
      return;
    }
    const start=element.selectionStart;
    const end=element.selectionEnd;
    const before=templateBody.slice(0,start);
    const after=templateBody.slice(end);
    const needsSpaceBefore=before.length>0&&!/[\s]$/.test(before);
    const needsSpaceAfter=after.length>0&&!/^\s/.test(after);
    const insertion=(needsSpaceBefore?" ":"")+token+(needsSpaceAfter?" ":"");
    const next=before+insertion+after;
    setTemplateBody(next);
    setTemplateSaved(false);
    setMessage(token+" disisipkan pada posisi kursor.");
    requestAnimationFrame(()=>{
      const cursor=start+insertion.length;
      element.focus();
      element.setSelectionRange(cursor,cursor);
    });
  }

  function renderTemplateHtml(source:string) {
    const raw=renderTemplate(source,sampleData);
    const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]||char));
    const imageTokens:Record<string,string>={
      logo_perusahaan: brandImageUrl ? '<img src="'+escapeHtml(brandImageUrl)+'" alt="Logo perusahaan" style="display:block;max-height:90px;max-width:180px;object-fit:contain;margin:8px auto" />' : '<span style="color:#94a3b8">[LOGO BELUM DIUNGGAH]</span>',
      kepala_surat: letterheadImageUrl ? '<img src="'+escapeHtml(letterheadImageUrl)+'" alt="Kepala surat" style="display:block;width:100%;max-height:150px;object-fit:contain;margin:0 auto 12px" />' : '<span style="color:#94a3b8">[KEPALA SURAT BELUM DIUNGGAH]</span>'
    };
    return raw.replace(/{{\s*(logo_perusahaan|kepala_surat)\s*}}/gi,(_,key:string)=>imageTokens[key.toLowerCase()]||"");
  }

  async function uploadBrandAsset(kind:"logo"|"letterhead") {
    const selected=kind==="logo"?brandFile:letterheadFile;
    if(!selected) throw new Error("Pilih gambar terlebih dahulu.");
    if(!["image/png","image/jpeg","image/webp"].includes(selected.type)) throw new Error("Gunakan format PNG, JPG, atau WEBP.");
    if(selected.size>5*1024*1024) throw new Error("Ukuran gambar maksimal 5 MB.");
    const db=createClient();
    const {data:{user},error:authError}=await db.auth.getUser();
    if(authError) throw authError;
    if(!user) throw new Error("Sesi login berakhir.");
    const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
    if(profileError) throw profileError;
    if(!profile?.is_active || profile.role!=="SUPER_ADMIN") throw new Error("Hanya Super Admin yang dapat mengubah logo dan kepala surat.");
    const ext=selected.name.split(".").pop()?.toLowerCase()||"png";
    const path="templates/"+(kind==="logo"?"logo-perusahaan":"kepala-surat")+"-"+Date.now()+"."+ext;
    const {error:uploadError}=await db.storage.from("employee-contracts").upload(path,selected,{upsert:false,contentType:selected.type});
    if(uploadError) throw uploadError;
    const {data:existing,error:readError}=await db.from("company_settings").select("settings").eq("id","default").maybeSingle();
    if(readError) throw readError;
    const key=kind==="logo"?"contractBrandImagePath":"contractLetterheadImagePath";
    const merged={...((existing?.settings||{}) as Record<string,unknown>),[key]:path};
    const {error:writeError}=await db.from("company_settings").upsert({id:"default",settings:merged,updated_by:user.id},{onConflict:"id"});
    if(writeError) throw writeError;
    const {data:signed,error:signedError}=await db.storage.from("employee-contracts").createSignedUrl(path,60*60*24*7);
    if(signedError) throw signedError;
    if(kind==="logo"){setBrandImageUrl(signed.signedUrl);setBrandImagePath(path);setBrandFile(null);}
    else {setLetterheadImageUrl(signed.signedUrl);setLetterheadImagePath(path);setLetterheadFile(null);}
    setMessage(kind==="logo"?"Logo perusahaan berhasil diunggah.":"Gambar kepala surat berhasil diunggah.");
  }

  async function loadArchive() {
    setArchiveLoading(true);setArchiveError("");
    try {
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError) throw authError;
      if(!user) throw new Error("Silakan masuk kembali.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError) throw profileError;
      if(!profile?.is_active || !["SUPER_ADMIN","HRD"].includes(profile.role)) throw new Error("Akses hanya untuk Super Admin atau HRD.");
      const {data,error:queryError}=await db.from("employee_contracts").select("id,contract_number,contract_type,start_date,end_date,document_path,created_at,employees(npk,full_name)").not("document_path","is",null).order("created_at",{ascending:false}).limit(1000);
      if(queryError) throw queryError;
      const rows=(data||[]).map((row:any)=>{
        const employee=Array.isArray(row.employees)?row.employees[0]:row.employees;
        return {id:row.id,employeeName:employee?.full_name||"Karyawan",npk:employee?.npk||"—",contractNumber:row.contract_number||"—",contractType:row.contract_type||"—",startDate:row.start_date,endDate:row.end_date,documentPath:row.document_path,createdAt:row.created_at};
      });
      setArchiveRows(rows);
    } catch(e) {setArchiveError(e instanceof Error?e.message:"Arsip dokumen gagal dimuat.");}
    finally {setArchiveLoading(false);}
  }

  async function openArchivedDocument(path:string) {
    try {
      const db=createClient();
      const {data,error}=await db.storage.from("employee-contracts").createSignedUrl(path,300);
      if(error) throw error;
      if(!data?.signedUrl) throw new Error("Tautan dokumen tidak tersedia.");
      window.open(data.signedUrl,"_blank","noopener,noreferrer");
    } catch(e) {setArchiveError(e instanceof Error?e.message:"Dokumen gagal dibuka.");}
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
    <div className="mb-5 flex gap-2 border-b border-slate-200">
      {role==="SUPER_ADMIN"&&<button onClick={()=>setActiveTab("editor")} className={"border-b-2 px-4 py-3 text-sm font-semibold "+(activeTab==="editor"?"border-emerald-600 text-emerald-700":"border-transparent text-slate-500")}>Editor & Aset Dokumen</button>}
      <button onClick={()=>{setActiveTab("archive");void loadArchive();}} className={"border-b-2 px-4 py-3 text-sm font-semibold "+(activeTab==="archive"?"border-emerald-600 text-emerald-700":"border-transparent text-slate-500")}>Dokumen Berhasil Dibuat</button>
    </div>
    {activeTab==="editor"&&role==="SUPER_ADMIN"&&<>
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start gap-3"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><ImageIcon size={20}/></span><div><h2 className="font-semibold text-slate-900">Logo & kepala surat</h2><p className="mt-1 text-xs leading-5 text-slate-500">Unggah logo perusahaan dan gambar kepala surat untuk digunakan pada dokumen kontrak. Format PNG, JPG, atau WEBP; maksimal 5 MB per gambar.</p></div></div>
      <div className="grid gap-5 md:grid-cols-2">
        <div><p className="text-sm font-semibold text-slate-800">Logo perusahaan</p>{brandImageUrl&&<img src={brandImageUrl} alt="Logo perusahaan" className="mt-2 h-24 max-w-full object-contain rounded-lg border border-slate-100 p-2"/>}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setBrandFile(e.target.files?.[0]||null)} className="mt-3 block w-full rounded-xl border border-slate-200 p-2 text-xs"/>{brandFile&&<p className="mt-1 text-xs text-slate-500">{brandFile.name}</p>}<button onClick={()=>void uploadBrandAsset("logo").catch(e=>setError(e instanceof Error?e.message:"Logo gagal diunggah."))} disabled={!brandFile||saving||role!=="SUPER_ADMIN"} className="mt-2 inline-flex h-9 items-center gap-2 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white disabled:opacity-40"><Upload size={14}/> Unggah logo</button></div>
        <div><p className="text-sm font-semibold text-slate-800">Kepala surat</p>{letterheadImageUrl&&<img src={letterheadImageUrl} alt="Kepala surat perusahaan" className="mt-2 h-24 w-full object-contain rounded-lg border border-slate-100 p-2"/>}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setLetterheadFile(e.target.files?.[0]||null)} className="mt-3 block w-full rounded-xl border border-slate-200 p-2 text-xs"/>{letterheadFile&&<p className="mt-1 text-xs text-slate-500">{letterheadFile.name}</p>}<button onClick={()=>void uploadBrandAsset("letterhead").catch(e=>setError(e instanceof Error?e.message:"Kepala surat gagal diunggah."))} disabled={!letterheadFile||saving||role!=="SUPER_ADMIN"} className="mt-2 inline-flex h-9 items-center gap-2 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white disabled:opacity-40"><Upload size={14}/> Unggah kepala surat</button></div>
      </div>
      {role!=="SUPER_ADMIN"&&!loading&&<p className="mt-3 text-xs text-amber-700">HRD dapat melihat aset, tetapi hanya Super Admin yang dapat mengunggah atau menggantinya.</p>}
    </section>
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start gap-3"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><FileText size={20}/></span><div><h2 className="font-semibold text-slate-900">Editor template kontrak kerja</h2><p className="mt-1 text-xs leading-5 text-slate-500">Buat dan ubah naskah kontrak langsung di sistem. Sisipkan placeholder agar data karyawan dan masa kontrak dapat diisi otomatis saat dokumen dibuat.</p></div></div>
      <div className="mb-3 flex flex-wrap gap-2">
        {["{{nomor_kontrak}}","{{nama_karyawan}}","{{tempat_lahir}}","{{tanggal_lahir}}","{{nik}}","{{alamat}}","{{kelurahan}}","{{kecamatan}}","{{kabupaten_kota}}","{{provinsi}}","{{jenis_kontrak}}","{{jangka_waktu}}","{{mulai_tanggal}}","{{berakhir_tanggal}}","{{project}}"].map(token=><button key={token} type="button" onClick={()=>insertTemplateToken(token)} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-700 hover:bg-emerald-50">{token}</button>)}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3">
        <span className="mr-1 text-xs font-semibold text-emerald-900">Sisipkan gambar:</span>
        <button type="button" onClick={()=>insertTemplateToken("{{logo_perusahaan}}")} className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-mono text-emerald-800">{"+ {{logo_perusahaan}}"}</button>
        <button type="button" onClick={()=>insertTemplateToken("{{kepala_surat}}")} className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-mono text-emerald-800">{"+ {{kepala_surat}}"}</button>
        <span className="text-xs text-slate-500">Klik untuk menempatkan gambar pada naskah.</span>
      </div>
      <label className={label}>Naskah template<textarea ref={templateTextareaRef} value={templateBody} onChange={e=>{setTemplateBody(e.target.value);setTemplateSaved(false);}} rows={22} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-4 font-mono text-sm leading-6 text-slate-800 outline-none focus:border-emerald-500" placeholder="Tempel atau tulis naskah kontrak di sini. Letakkan kursor pada lokasi yang diinginkan, lalu klik placeholder di atas."/></label>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button onClick={()=>void saveTemplateBody()} disabled={saving||loading||role!=="SUPER_ADMIN"} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40"><Save size={15}/> Simpan naskah</button>
        <button onClick={()=>setShowTemplatePreview(v=>!v)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm text-slate-700"><FileText size={15}/>{showTemplatePreview?"Tutup pratinjau":"Pratinjau"}</button>
        {templateSaved&&<span className="text-xs text-emerald-700">Naskah tersimpan</span>}
      </div>
      {showTemplatePreview&&<div className="mt-5 rounded-xl border border-slate-200 bg-slate-100 p-3 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-slate-800">Pratinjau dokumen kontrak</p><p className="text-xs text-slate-500">Tampilan ilustrasi ukuran A4. Data karyawan contoh; periksa kembali sebelum digunakan.</p></div><span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600">A4 · Potret</span></div>
        <div className="mx-auto min-h-[1123px] w-full max-w-[794px] bg-white px-9 py-10 shadow-lg sm:px-[72px] sm:py-[64px]">
          {letterheadImageUrl&&<img src={letterheadImageUrl} alt="Kepala surat" className="mb-5 max-h-[125px] w-full object-contain"/>}
          <div className="mb-5 flex items-center justify-center">
            {brandImageUrl?<img src={brandImageUrl} alt="Logo perusahaan" className="max-h-[85px] max-w-[180px] object-contain"/>:<span className="text-xs text-slate-400">Logo perusahaan</span>}
          </div>
          <div className="mb-5 border-b-2 border-slate-800 pb-3 text-center">
            <p className="text-base font-bold uppercase tracking-wide text-slate-900">PT ABDI PUTRA PRATAMA</p>
            <p className="mt-1 text-[10px] text-slate-500">DOKUMEN PERJANJIAN KERJA</p>
          </div>
          <div className="contract-preview-content whitespace-pre-wrap break-words text-[11px] leading-[1.75] text-slate-900" dangerouslySetInnerHTML={{__html:renderTemplateHtml(templateBody)}}/>
          <div className="mt-12 grid grid-cols-2 gap-10 text-center text-[11px] text-slate-800">
            <div><p>Pihak Pertama</p><div className="h-20"/><p className="border-t border-slate-400 pt-2 font-semibold">PT Abdi Putra Pratama</p></div>
            <div><p>Pihak Kedua</p><div className="h-20"/><p className="border-t border-slate-400 pt-2 font-semibold">{sampleData.nama_karyawan}</p></div>
          </div>
        </div>
      </div>}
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
    <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-xs leading-5 text-blue-900"><Info size={15} className="mb-1"/> Catatan: editor ini menyimpan naskah dan menampilkan pratinjau A4 dengan data contoh. Integrasi pengisian otomatis dan pembuatan PDF dari naskah ini pada transaksi Kontrak Kerja merupakan tahap berikutnya.</div>
    </>}
    {activeTab==="archive"&&<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold text-slate-900">Arsip dokumen kontrak</h2><p className="mt-1 text-xs text-slate-500">Dokumen kontrak yang sudah tersimpan di sistem, bukan sekadar data kontrak tanpa file.</p></div><button onClick={()=>void loadArchive()} className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs text-slate-700"><Search size={14}/> Muat ulang</button></div>
      <input value={archiveSearch} onChange={e=>setArchiveSearch(e.target.value)} placeholder="Cari nama karyawan, NPK, atau nomor kontrak..." className={field+" mb-4"}/>
      {archiveError&&<p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{archiveError}</p>}
      {archiveLoading?<p className="p-8 text-center text-sm text-slate-500">Memuat arsip dokumen...</p>:<div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-3">Karyawan</th><th className="px-3 py-3">Nomor kontrak</th><th className="px-3 py-3">Jenis</th><th className="px-3 py-3">Masa berlaku</th><th className="px-3 py-3">Dibuat</th><th className="px-3 py-3 text-right">Dokumen</th></tr></thead><tbody className="divide-y divide-slate-100">{archiveRows.filter(row=>[row.employeeName,row.npk,row.contractNumber].join(" ").toLowerCase().includes(archiveSearch.toLowerCase())).map(row=><tr key={row.id}><td className="px-3 py-3"><p className="font-medium text-slate-800">{row.employeeName}</p><p className="text-xs text-slate-500">{row.npk}</p></td><td className="px-3 py-3 text-slate-700">{row.contractNumber}</td><td className="px-3 py-3 text-slate-600">{row.contractType}</td><td className="px-3 py-3 text-xs text-slate-600">{row.startDate} — {row.endDate||"Tidak ditentukan"}</td><td className="px-3 py-3 text-xs text-slate-600">{new Date(row.createdAt).toLocaleDateString("id-ID")}</td><td className="px-3 py-3 text-right"><button onClick={()=>void openArchivedDocument(row.documentPath)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"><ExternalLink size={13}/> Buka PDF</button></td></tr>)}</tbody></table>{archiveRows.length===0&&<p className="p-8 text-center text-sm text-slate-500">Belum ada dokumen kontrak yang tersimpan.</p>}</div>}
    </section>}
  </div></main></div>;
}
