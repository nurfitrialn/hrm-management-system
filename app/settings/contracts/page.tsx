"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FileText, Save, Info, Image as ImageIcon, Upload, ExternalLink, FileCheck2, CalendarDays, Search, Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight, AlignJustify, List, ListOrdered, Indent, Outdent, Undo2, Redo2, Highlighter, Minus, Plus, Printer, Type, FileDown } from "lucide-react";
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
  const templateEditorRef = useRef<HTMLDivElement|null>(null);
  const templateSelectionRef = useRef<Range|null>(null);
  const [templateSaved,setTemplateSaved] = useState(false);
  const [showTemplatePreview,setShowTemplatePreview] = useState(false);
  const [editorFont,setEditorFont] = useState("Cambria");
  const [editorFontSize,setEditorFontSize] = useState("12");
  const [editorTextColor,setEditorTextColor] = useState("#1f2937");
  const [editorHighlight,setEditorHighlight] = useState("#fff2a8");
  const [pageMargin,setPageMargin] = useState("normal");
  const [pageOrientation,setPageOrientation] = useState<"portrait"|"landscape">("portrait");
  const [editorMode,setEditorMode] = useState<"edit"|"preview">("edit");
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
        if(alive && typeof savedBody==="string") {
          setTemplateBody(savedBody);
          setTemplateSaved(true);
        }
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

  function syncTemplateEditor() {
    const html=templateEditorRef.current?.innerHTML||"";
    setTemplateBody(html);
    setTemplateSaved(false);
  }

  // Keep the contentEditable DOM uncontrolled while the user is typing.
  // React must not re-apply dangerouslySetInnerHTML on editor rerenders.
  useEffect(() => {
    if(editorMode!=="edit") return;
    const editor=templateEditorRef.current;
    if(!editor || document.activeElement===editor) return;
    const nextHtml=templateBody||"<p>Mulai ketik naskah di sini, atau tempelkan naskah dari Microsoft Word.</p>";
    if(editor.innerHTML!==nextHtml) editor.innerHTML=nextHtml;
  }, [templateBody,editorMode]);

  function rememberEditorSelection() {
    const selection=window.getSelection();
    if(!selection||!selection.rangeCount)return;
    const range=selection.getRangeAt(0);
    if(templateEditorRef.current?.contains(range.commonAncestorContainer)) {
      templateSelectionRef.current=range.cloneRange();
    }
  }

  function focusTemplateEditor() {
    const editor=templateEditorRef.current;
    if(!editor)return;
    editor.focus();
    const selection=window.getSelection();
    if(templateSelectionRef.current) {
      selection?.removeAllRanges();
      selection?.addRange(templateSelectionRef.current);
    } else if(selection && !selection.rangeCount) {
      const range=document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      selection.addRange(range);
    }
  }

  function execEditor(command:string,value?:string) {
    focusTemplateEditor();
    document.execCommand(command,false,value);
    rememberEditorSelection();
  }

  function applyEditorFont(font:string) {
    setEditorFont(font);
    execEditor("fontName",font);
  }

  function applyEditorSize(size:string) {
    setEditorFontSize(size);
    focusTemplateEditor();
    document.execCommand("fontSize",false,"7");
    const editor=templateEditorRef.current;
    editor?.querySelectorAll('font[size="7"]').forEach(node=>{
      const span=document.createElement("span");
      span.style.fontSize=size+"pt";
      span.innerHTML=node.innerHTML;
      node.replaceWith(span);
    });
    rememberEditorSelection();
  }

  function insertTemplateToken(token:string) {
    focusTemplateEditor();
    const selection=window.getSelection();
    if(!selection)return;
    let range=selection.rangeCount?selection.getRangeAt(0):null;
    if(!range||!templateEditorRef.current?.contains(range.commonAncestorContainer)) {
      range=document.createRange();
      range.selectNodeContents(templateEditorRef.current!);
      range.collapse(false);
    }
    const before=range.startContainer.textContent?.slice(0,range.startOffset)||"";
    const after=range.endContainer.textContent?.slice(range.endOffset)||"";
    const needsSpaceBefore=!!before&&!/[\s]$/.test(before);
    const needsSpaceAfter=!!after&&!/^\s/.test(after);
    const fragment=document.createDocumentFragment();
    if(needsSpaceBefore)fragment.appendChild(document.createTextNode(" "));
    const marker=document.createTextNode(token);
    fragment.appendChild(marker);
    if(needsSpaceAfter)fragment.appendChild(document.createTextNode(" "));
    range.deleteContents();
    range.insertNode(fragment);
    range.setStartAfter(marker);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    rememberEditorSelection();
    setMessage(token+" disisipkan pada posisi kursor.");
  }

  function renderTemplateHtml(source:string) {
    const raw=renderTemplate(source,sampleData);
    const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]||char));
    const imageTokens:Record<string,string>={
      logo_perusahaan: brandImageUrl ? '<img src="'+escapeHtml(brandImageUrl)+'" alt="Logo perusahaan" style="display:block;max-height:76px;max-width:170px;object-fit:contain;margin:0 auto" />' : '<span style="color:#94a3b8">[LOGO BELUM DIUNGGAH]</span>',
      kepala_surat: letterheadImageUrl ? '<img src="'+escapeHtml(letterheadImageUrl)+'" alt="Kepala surat" style="display:block;width:100%;max-height:112px;object-fit:contain;margin:0 auto 8px" />' : '<span style="color:#94a3b8">[KEPALA SURAT BELUM DIUNGGAH]</span>'
    };
    return raw
      .replace(/{{\s*(logo_perusahaan|kepala_surat)\s*}}/gi,(_,key:string)=>imageTokens[key.toLowerCase()]||"")
      .replace(/<p>\s*<\/p>/gi,"")
      .replace(/<div>\s*<\/div>/gi,"")
      .replace(/<span>\s*<\/span>/gi,"");
  }

  function getContractPageCss() {
    const padding=pageMargin==="narrow"?"12mm":"22mm 25mm";
    const paperWidth=pageOrientation==="landscape"?"297mm":"210mm";
    const paperHeight=pageOrientation==="landscape"?"210mm":"297mm";
    return [
      "@page{size:A4 "+pageOrientation+";margin:0}",
      "*{box-sizing:border-box}",
      "html,body{margin:0;padding:0;background:#e5e7eb;color:#1f2937;font-family:Cambria,Georgia,serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}",
      ".contract-page{width:"+paperWidth+";min-height:"+paperHeight+";margin:12mm auto;padding:"+padding+";background:#fff;box-shadow:0 2px 12px rgba(15,23,42,.12);overflow:visible}",
      ".contract-content{font-family:Cambria,Georgia,serif;font-size:11pt;line-height:1.45;color:#111827;overflow-wrap:break-word;word-wrap:break-word}",
      ".contract-content p{margin:0 0 7pt!important;padding:0!important;line-height:1.45}",
      ".contract-content div{margin-top:0;margin-bottom:4pt;line-height:1.45}",
      ".contract-content span,.contract-content font{line-height:inherit}",
      ".contract-content h1{font-size:16pt;line-height:1.25;margin:12pt 0 8pt;font-weight:700}",
      ".contract-content h2{font-size:14pt;line-height:1.25;margin:10pt 0 7pt;font-weight:700}",
      ".contract-content h3{font-size:12pt;line-height:1.25;margin:9pt 0 6pt;font-weight:700}",
      ".contract-content ul,.contract-content ol{margin:4pt 0 8pt 22pt;padding-left:16pt}",
      ".contract-content li{margin:0 0 4pt;line-height:1.45}",
      ".contract-content table{width:100%;border-collapse:collapse;table-layout:fixed;margin:6pt 0 10pt}",
      ".contract-content td,.contract-content th{padding:3pt 5pt;vertical-align:top;line-height:1.35}",
      ".contract-content img{max-width:100%;height:auto}",
      ".contract-content br{line-height:1.45}",
      "@media print{html,body{background:#fff}.contract-page{margin:0;box-shadow:none;page-break-after:always;break-after:page}.contract-page:last-child{page-break-after:auto;break-after:auto}}"
    ].join("");
  }

  function printTemplatePreview() {
    const html=renderTemplateHtml(templateBody);
    const popup=window.open("","_blank");
    if(!popup) {setError("Jendela cetak diblokir browser. Izinkan pop-up untuk situs HRM.");return;}
    const letterhead=letterheadImageUrl?'<div class="document-letterhead"><img src="'+letterheadImageUrl+'" alt="Kepala surat" /></div>':"";
    const logo=brandImageUrl?'<div class="document-logo"><img src="'+brandImageUrl+'" alt="Logo perusahaan" /></div>':"";
    popup.document.open();
    popup.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Kontrak Kerja PT Abdi Putra Pratama</title><style>'+getContractPageCss()+'.document-letterhead img{display:block;width:100%;max-height:112px;object-fit:contain;margin:0 auto 8px}.document-logo img{display:block;max-height:76px;max-width:170px;object-fit:contain;margin:0 auto 10px}.document-company{text-align:center;margin:0 0 16pt;padding:0 0 9pt;border-bottom:1px solid #334155}.document-company strong{display:block;font-family:Arial,sans-serif;font-size:12pt;letter-spacing:.4pt}.document-company span{display:block;margin-top:3pt;font:8pt Arial,sans-serif;color:#475569}.contract-content{white-space:normal}</style></head><body><main class="contract-page">'+letterhead+logo+'<header class="document-company"><strong>PT ABDI PUTRA PRATAMA</strong><span>DOKUMEN PERJANJIAN KERJA</span></header><article class="contract-content">'+html+'</article></main><script>window.onload=()=>window.print()<\/script></body></html>');
    popup.document.close();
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
      const {data:existing,error:readError}=await db.from("company_settings").select("settings").eq("id","default").maybeSingle();
      if(readError) throw readError;
      const editorHtml=templateEditorRef.current?.innerHTML||templateBody;
      if(!editorHtml.replace(/<[^>]*>/g,"").replace(/&nbsp;/g," ").trim()) throw new Error("Naskah template kontrak belum diisi.");
      const merged={...((existing?.settings||{}) as Record<string,unknown>),contractTemplateBody:editorHtml};
      const {error:writeError}=await db.from("company_settings").upsert({id:"default",settings:merged,updated_by:user.id},{onConflict:"id"});
      if(writeError) throw writeError;
      setTemplateBody(editorHtml);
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
      <div className="mb-3 rounded-xl border border-slate-200 bg-[#f8f9fb] p-2">
        <div className="mb-2 flex flex-wrap items-center gap-1 border-b border-slate-200 pb-2">
          <span className="px-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">Sisipkan bidang otomatis</span>
          {["{{nomor_kontrak}}","{{nama_karyawan}}","{{tempat_lahir}}","{{tanggal_lahir}}","{{nik}}","{{alamat}}","{{kelurahan}}","{{kecamatan}}","{{kabupaten_kota}}","{{provinsi}}","{{jenis_kontrak}}","{{jangka_waktu}}","{{mulai_tanggal}}","{{berakhir_tanggal}}","{{project}}"].map(token=><button key={token} type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>insertTemplateToken(token)} className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[10px] text-slate-700 hover:border-emerald-300 hover:bg-emerald-50">{token}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("insertParagraph")} className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700">Paragraf baru</button>
          <button type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("insertHorizontalRule")} className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700">Garis</button>
          <button type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("insertUnorderedList")} className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700">Bullet</button>
          <button type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("insertOrderedList")} className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700">Penomoran</button>
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3">
        <span className="mr-1 text-xs font-semibold text-emerald-900">Sisipkan gambar:</span>
        <button type="button" onClick={()=>insertTemplateToken("{{logo_perusahaan}}")} className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-mono text-emerald-800">{"+ {{logo_perusahaan}}"}</button>
        <button type="button" onClick={()=>insertTemplateToken("{{kepala_surat}}")} className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-mono text-emerald-800">{"+ {{kepala_surat}}"}</button>
        <span className="text-xs text-slate-500">Klik untuk menempatkan gambar pada naskah.</span>
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
          <div className="flex items-center gap-2"><span className="rounded-md bg-blue-50 p-2 text-blue-700"><FileText size={17}/></span><div><p className="text-xs font-semibold text-slate-800">Dokumen tanpa judul</p><p className="text-[10px] text-slate-500">Disimpan sebagai template kontrak perusahaan</p></div></div>
          <div className="flex items-center gap-1"><button type="button" onClick={()=>execEditor("undo")} title="Urungkan" className="rounded-md border border-slate-200 p-2 hover:bg-slate-50"><Undo2 size={15}/></button><button type="button" onClick={()=>execEditor("redo")} title="Ulangi" className="rounded-md border border-slate-200 p-2 hover:bg-slate-50"><Redo2 size={15}/></button></div>
        </div>
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-[#f3f5f8] p-2">
          <div className="flex items-center gap-1 border-r border-slate-200 pr-2">
            <button type="button" title="Undo" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("undo")} className="rounded p-2 hover:bg-slate-200"><Undo2 size={16}/></button>
            <button type="button" title="Redo" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("redo")} className="rounded p-2 hover:bg-slate-200"><Redo2 size={16}/></button>
          </div>
          <select aria-label="Jenis huruf" value={editorFont} onChange={e=>applyEditorFont(e.target.value)} onMouseDown={rememberEditorSelection} className="h-9 max-w-[145px] rounded-md border border-slate-300 bg-white px-2 text-xs">
            {["Cambria","Arial","Calibri","Times New Roman","Georgia","Verdana","Tahoma"].map(font=><option key={font} value={font}>{font}</option>)}
          </select>
          <select aria-label="Ukuran huruf" value={editorFontSize} onChange={e=>applyEditorSize(e.target.value)} onMouseDown={rememberEditorSelection} className="h-9 w-[68px] rounded-md border border-slate-300 bg-white px-2 text-xs">
            {["8","9","10","11","12","14","16","18","20","22","24","26","28","32","36","48","72"].map(size=><option key={size} value={size}>{size}</option>)}
          </select>
          <div className="flex items-center gap-0.5 border-l border-slate-200 pl-1">
            <button type="button" title="Perkecil teks" onMouseDown={e=>e.preventDefault()} onClick={()=>applyEditorSize(String(Math.max(8,Number(editorFontSize)-1)))} className="rounded p-2 hover:bg-slate-200"><Minus size={15}/></button>
            <button type="button" title="Perbesar teks" onMouseDown={e=>e.preventDefault()} onClick={()=>applyEditorSize(String(Math.min(72,Number(editorFontSize)+1)))} className="rounded p-2 hover:bg-slate-200"><Plus size={15}/></button>
          </div>
          <span className="mx-1 h-6 border-l border-slate-200"/>
          <button type="button" title="Tebal" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("bold")} className="rounded p-2 hover:bg-slate-200"><Bold size={16}/></button>
          <button type="button" title="Miring" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("italic")} className="rounded p-2 hover:bg-slate-200"><Italic size={16}/></button>
          <button type="button" title="Garis bawah" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("underline")} className="rounded p-2 hover:bg-slate-200"><Underline size={16}/></button>
          <label title="Warna teks" className="flex h-9 cursor-pointer items-center gap-1 rounded px-2 text-xs hover:bg-slate-200"><Type size={15}/><input aria-label="Warna teks" type="color" value={editorTextColor} onChange={e=>{setEditorTextColor(e.target.value);execEditor("foreColor",e.target.value);}} className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"/></label>
          <label title="Warna sorotan" className="flex h-9 cursor-pointer items-center gap-1 rounded px-2 text-xs hover:bg-slate-200"><Highlighter size={15}/><input aria-label="Warna sorotan" type="color" value={editorHighlight} onChange={e=>{setEditorHighlight(e.target.value);focusTemplateEditor();document.execCommand("hiliteColor",false,e.target.value);rememberEditorSelection();}} className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"/></label>
          <span className="mx-1 h-6 border-l border-slate-200"/>
          <button type="button" title="Rata kiri" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("justifyLeft")} className="rounded p-2 hover:bg-slate-200"><AlignLeft size={16}/></button>
          <button type="button" title="Rata tengah" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("justifyCenter")} className="rounded p-2 hover:bg-slate-200"><AlignCenter size={16}/></button>
          <button type="button" title="Rata kanan" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("justifyRight")} className="rounded p-2 hover:bg-slate-200"><AlignRight size={16}/></button>
          <button type="button" title="Rata kiri-kanan" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("justifyFull")} className="rounded p-2 hover:bg-slate-200"><AlignJustify size={16}/></button>
          <span className="mx-1 h-6 border-l border-slate-200"/>
          <button type="button" title="Daftar bullet" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("insertUnorderedList")} className="rounded p-2 hover:bg-slate-200"><List size={16}/></button>
          <button type="button" title="Daftar bernomor" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("insertOrderedList")} className="rounded p-2 hover:bg-slate-200"><ListOrdered size={16}/></button>
          <button type="button" title="Tambah indentasi" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("indent")} className="rounded p-2 hover:bg-slate-200"><Indent size={16}/></button>
          <button type="button" title="Kurangi indentasi" onMouseDown={e=>e.preventDefault()} onClick={()=>execEditor("outdent")} className="rounded p-2 hover:bg-slate-200"><Outdent size={16}/></button>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-3 py-2">
          <label className="flex items-center gap-2 text-xs text-slate-600">Ukuran kertas<select value={pageOrientation} onChange={e=>setPageOrientation(e.target.value as "portrait"|"landscape")} className="h-8 rounded-md border border-slate-200 bg-white px-2"><option value="portrait">A4 Potret</option><option value="landscape">A4 Lanskap</option></select></label>
          <label className="flex items-center gap-2 text-xs text-slate-600">Margin<select value={pageMargin} onChange={e=>setPageMargin(e.target.value)} className="h-8 rounded-md border border-slate-200 bg-white px-2"><option value="normal">Normal</option><option value="narrow">Sempit</option></select></label>
          <label className="flex items-center gap-2 text-xs text-slate-600">Tampilan<select defaultValue="print" className="h-8 rounded-md border border-slate-200 bg-white px-2"><option value="print">Tata letak cetak</option></select></label>
          <div className="ml-auto flex items-center gap-2 text-xs text-slate-500"><span>{editorMode==="edit"?"Mode pengeditan":"Mode baca"}</span><button type="button" onClick={()=>setEditorMode(v=>v==="edit"?"preview":"edit")} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700">{editorMode==="edit"?"Baca dokumen":"Kembali mengedit"}</button></div>
        </div>
        <div className="max-h-[1000px] overflow-auto bg-[#e4e7ec] px-3 py-7 sm:px-8 sm:py-10">
          <div className="mb-3 flex items-center justify-center gap-2 text-[10px] text-slate-500"><span className="rounded-full bg-white px-3 py-1 shadow-sm">Halaman kerja</span><span>•</span><span>A4 {pageOrientation==="portrait"?"Potret":"Lanskap"}</span><span>•</span><span>100%</span></div>
          <div className={"contract-page mx-auto min-h-[1123px] w-full bg-white shadow-[0_4px_22px_rgba(15,23,42,.16)] ring-1 ring-slate-300 "+(pageOrientation==="portrait"?"max-w-[794px]":"max-w-[1123px]")} style={{padding:pageMargin==="narrow"?"45px":"80px 94px"}}>
            {letterheadImageUrl&&<div className="mb-3"><img src={letterheadImageUrl} alt="Kepala surat" className="mx-auto max-h-[112px] w-full object-contain"/></div>}
            {brandImageUrl&&<div className="mb-3 flex items-center justify-center"><img src={brandImageUrl} alt="Logo perusahaan" className="max-h-[76px] max-w-[170px] object-contain"/></div>}
            <div className="mb-6 border-b border-slate-700 pb-3 text-center"><p className="text-sm font-bold uppercase tracking-wide text-slate-900">PT ABDI PUTRA PRATAMA</p><p className="mt-1 text-[9px] text-slate-500">DOKUMEN PERJANJIAN KERJA</p></div>
            {editorMode==="edit"?
              <div ref={templateEditorRef} contentEditable suppressContentEditableWarning spellCheck onInput={()=>{setTemplateSaved(false);rememberEditorSelection();}} onKeyUp={rememberEditorSelection} onMouseUp={rememberEditorSelection} onBlur={()=>{rememberEditorSelection();syncTemplateEditor();}} onPaste={()=>{setTemplateSaved(false);}} className="contract-content contract-template-editor min-h-[900px] whitespace-normal break-words text-[11pt] leading-[1.45] text-slate-900 outline-none focus:ring-0 selection:bg-blue-100" style={{fontFamily:editorFont}}/>
              :
              <div className="contract-content whitespace-normal break-words text-[11pt] leading-[1.45] text-slate-900" style={{fontFamily:editorFont}} dangerouslySetInnerHTML={{__html:renderTemplateHtml(templateBody)}}/>
            }
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button onClick={()=>void saveTemplateBody()} disabled={saving||loading||role!=="SUPER_ADMIN"} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40"><Save size={15}/> Simpan naskah</button>
        <button onClick={()=>{setShowTemplatePreview(v=>!v);if(!showTemplatePreview)setEditorMode("preview");else setEditorMode("edit");}} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm text-slate-700"><FileText size={15}/>{showTemplatePreview?"Tutup pratinjau":"Pratinjau"}</button>
        <button onClick={printTemplatePreview} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm text-slate-700"><Printer size={15}/> Cetak / PDF</button>
        {templateSaved&&<span className="text-xs text-emerald-700">Naskah tersimpan</span>}
      </div>
      {showTemplatePreview&&<div className="mt-5 rounded-xl border border-slate-200 bg-slate-100 p-3 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-slate-800">Pratinjau dokumen kontrak</p><p className="text-xs text-slate-500">Tampilan ilustrasi ukuran A4. Data karyawan contoh; periksa kembali sebelum digunakan.</p></div><span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600">A4 · Potret</span></div>
        <div className="contract-page mx-auto min-h-[1123px] w-full max-w-[794px] bg-white px-9 py-10 shadow-lg sm:px-[72px] sm:py-[64px]">
          {letterheadImageUrl&&<img src={letterheadImageUrl} alt="Kepala surat" className="mb-3 mx-auto max-h-[112px] w-full object-contain"/>}
          {brandImageUrl&&<div className="mb-3 flex items-center justify-center"><img src={brandImageUrl} alt="Logo perusahaan" className="max-h-[76px] max-w-[170px] object-contain"/></div>}
          <div className="mb-6 border-b border-slate-700 pb-3 text-center">
            <p className="text-sm font-bold uppercase tracking-wide text-slate-900">PT ABDI PUTRA PRATAMA</p>
            <p className="mt-1 text-[9px] text-slate-500">DOKUMEN PERJANJIAN KERJA</p>
          </div>
          <div className="contract-content whitespace-normal break-words text-[11pt] leading-[1.45] text-slate-900" dangerouslySetInnerHTML={{__html:renderTemplateHtml(templateBody)}}/>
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
