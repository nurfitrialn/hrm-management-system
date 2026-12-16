"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, FilePlus2, FileText,
  Heading1, Heading2, Italic, List, ListOrdered, Loader2, PanelTop,
  Printer, RefreshCw, Save, Search, Strikethrough, Underline, X, Table2,
  Download, ExternalLink, Trash2, ChevronLeft, ChevronRight, Type, Upload,
} from "lucide-react";

type DocumentRow = {
  id: string; title: string; category: string; fileName: string; filePath: string;
  mimeType: string; fileSize: number; updatedAt: string; createdAt: string;
};
type ContractRow = {
  id: string; employeeName: string; npk: string; contractNumber: string;
  contractType: string; startDate: string; endDate: string | null;
  documentPath: string; createdAt: string;
};
type SavedDocument = { id: string; title: string; category: string; file_path: string; file_name: string; mime_type: string; file_size: number; updated_at: string; created_at: string };
const BUCKET = "hr-documents";
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const inputClass = "mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100";
const buttonClass = "inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function prettySize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}
function dateLabel(value: string) {
  return new Date(value).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}
function safeFileName(name: string) {
  return name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(-100) || "dokumen";
}
function newDocumentHtml(title: string) {
  return `<h1 style="text-align:center">${title || "JUDUL DOKUMEN"}</h1><p style="text-align:center">PT ABDI PUTRA PRATAMA</p><p><br></p><p>Tuliskan isi dokumen di sini...</p><p><br></p><p>Demikian dokumen ini dibuat untuk dipergunakan sebagaimana mestinya.</p><p><br></p><p style="text-align:right">Bekasi, ${new Date().toLocaleDateString("id-ID",{day:"numeric",month:"long",year:"numeric"})}</p><p><br></p><p style="text-align:right">PT Abdi Putra Pratama</p>`;
}
function ToolButton({ title, onClick, children, active = false }: { title: string; onClick: () => void; children: React.ReactNode; active?: boolean }) {
  return <button type="button" title={title} aria-label={title} onClick={onClick} className={`grid h-9 w-9 place-items-center rounded-lg border text-slate-600 transition hover:bg-slate-100 ${active ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-transparent"}`}>{children}</button>;
}

export default function DocumentsPage() {
  const [tab, setTab] = useState<"editor" | "archive" | "contracts">("editor");
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [contracts, setContracts] = useState<ContractRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("Dokumen Baru");
  const [category, setCategory] = useState("Umum");
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [headerText, setHeaderText] = useState("PT ABDI PUTRA PRATAMA");
  const [footerText, setFooterText] = useState("Dokumen internal perusahaan");
  const [showHeaderFooter, setShowHeaderFooter] = useState(true);
  const [pageNumber, setPageNumber] = useState(true);
  const [fontSize, setFontSize] = useState("12");
  const [wordCount, setWordCount] = useState(0);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function verifyAccess() {
    const db = createClient();
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError) throw authError;
    if (!user) throw new Error("Sesi login berakhir. Silakan masuk kembali.");
    const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.is_active || !["SUPER_ADMIN", "ADMIN", "HRD"].includes(profile.role)) throw new Error("Akses menu Berkas dan Dokumen hanya untuk Super Admin, Admin, atau HRD aktif.");
    return { db, user };
  }

  async function loadData() {
    setLoading(true); setError("");
    try {
      const { db } = await verifyAccess();
      const [docs, contractDocs] = await Promise.all([
        db.from("hr_documents").select("id,title,category,file_path,file_name,mime_type,file_size,updated_at,created_at").order("updated_at", { ascending: false }).limit(1000),
        db.from("employee_contracts").select("id,contract_number,contract_type,start_date,end_date,document_path,created_at,employees(npk,full_name)").not("document_path", "is", null).order("created_at", { ascending: false }).limit(1000),
      ]);
      if (docs.error) throw docs.error;
      if (contractDocs.error) throw contractDocs.error;
      setDocuments((docs.data || []).map((row: SavedDocument) => ({ id: row.id, title: row.title, category: row.category || "Umum", filePath: row.file_path, fileName: row.file_name, mimeType: row.mime_type, fileSize: row.file_size || 0, updatedAt: row.updated_at, createdAt: row.created_at })));
      setContracts((contractDocs.data || []).map((row: any) => {
        const employee = Array.isArray(row.employees) ? row.employees[0] : row.employees;
        return { id: row.id, employeeName: employee?.full_name || "Karyawan", npk: employee?.npk || "—", contractNumber: row.contract_number || "—", contractType: row.contract_type || "—", startDate: row.start_date, endDate: row.end_date, documentPath: row.document_path, createdAt: row.created_at };
      }));
    } catch (e) { setError(e instanceof Error ? e.message : "Berkas gagal dimuat."); }
    finally { setLoading(false); }
  }

  useEffect(() => { void loadData(); }, []);
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const updateCount = () => setWordCount((editor.innerText.trim().match(/\S+/g) || []).length);
    editor.addEventListener("input", updateCount);
    updateCount();
    return () => editor.removeEventListener("input", updateCount);
  }, [tab]);

  function startNew() {
    setDocumentId(null); setTitle("Dokumen Baru"); setCategory("Umum");
    if (editorRef.current) editorRef.current.innerHTML = newDocumentHtml("Dokumen Baru");
    setNotice("Dokumen baru siap diedit."); setError(""); setTab("editor");
  }
  function exec(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
  }
  function insertPageBreak() {
    editorRef.current?.focus();
    document.execCommand("insertHTML", false, '<div class="hrm-page-break" style="break-before:page;page-break-before:always;border-top:1px dashed #cbd5e1;margin:24px 0;padding-top:12px;color:#94a3b8;font-size:11px">PEMISAH HALAMAN</div><p><br></p>');
  }
  function insertTable() {
    const rawRows = window.prompt("Jumlah baris tabel (2–20):", "3");
    if (!rawRows) return;
    const rawCols = window.prompt("Jumlah kolom tabel (2–10):", "3");
    if (!rawCols) return;
    const rows = Math.min(20, Math.max(2, Number(rawRows) || 3));
    const cols = Math.min(10, Math.max(2, Number(rawCols) || 3));
    const html = `<table style="width:100%;border-collapse:collapse;margin:12px 0"><tbody>${Array.from({ length: rows }, (_, r) => `<tr>${Array.from({ length: cols }, () => `<td style="border:1px solid #64748b;padding:8px;min-width:70px">${r === 0 ? "<strong>Judul</strong>" : "&nbsp;"}</td>`).join("")}</tr>`).join("")}</tbody></table><p><br></p>`;
    editorRef.current?.focus(); document.execCommand("insertHTML", false, html);
  }
  function applyFontSize(value: string) {
    setFontSize(value); exec("fontSize", "7");
    editorRef.current?.querySelectorAll("font[size='7']").forEach(node => {
      const span = document.createElement("span"); span.setAttribute("style", `font-size:${value}px`); span.innerHTML = node.innerHTML; node.replaceWith(span);
    });
  }
  function exportWord() {
    const body = editorRef.current?.innerHTML || "";
    const content = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.5}table{border-collapse:collapse;width:100%}td,th{border:1px solid #333;padding:6px}h1,h2,h3{margin:12pt 0}.hrm-page-break{break-before:page;page-break-before:always}header,footer{color:#555}</style></head><body>${showHeaderFooter ? `<header style="text-align:center;border-bottom:1px solid #555;padding-bottom:8px;margin-bottom:20px">${headerText}</header>` : ""}${body}${showHeaderFooter ? `<footer style="text-align:center;border-top:1px solid #999;padding-top:8px;margin-top:28px">${footerText}</footer>` : ""}</body></html>`;
    const blob = new Blob(["\ufeff", content], { type: "application/msword" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = safeFileName(title) + ".doc"; a.click(); URL.revokeObjectURL(url);
  }
  function exportPrint() {
    const body = editorRef.current?.innerHTML || "";
    const pages = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>@page{size:A4;margin:22mm 20mm}body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.5;color:#111}table{border-collapse:collapse;width:100%}td,th{border:1px solid #333;padding:6px}.hrm-page-break{break-before:page;page-break-before:always}header,footer{font-size:9pt;color:#444}</style></head><body>${showHeaderFooter ? `<header style="text-align:center;border-bottom:1px solid #555;padding-bottom:8px;margin-bottom:20px">${headerText}</header>` : ""}${body}${showHeaderFooter ? `<footer style="text-align:center;border-top:1px solid #999;padding-top:8px;margin-top:28px">${footerText}${pageNumber ? " · Halaman <span class='page'></span>" : ""}</footer>` : ""}</body></html>`;
    const w = window.open("", "_blank", "noopener,noreferrer");
    if (!w) { setError("Popup diblokir browser. Izinkan popup untuk mencetak dokumen."); return; }
    w.document.open(); w.document.write(pages); w.document.close(); w.focus(); w.print();
  }

  async function saveDocument() {
    const html = editorRef.current?.innerHTML || "";
    if (!html.trim()) { setError("Isi dokumen masih kosong."); return; }
    if (!title.trim()) { setError("Judul dokumen wajib diisi."); return; }
    setBusy(true); setError(""); setNotice("");
    let uploadedPath: string | null = null;
    try {
      const { db, user } = await verifyAccess();
      const payload = new Blob([`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${html}</body></html>`], { type: "text/html;charset=utf-8" });
      const path = documentId ? undefined : `${user.id}/${crypto.randomUUID()}-${safeFileName(title)}.html`;
      let finalPath = path;
      if (documentId) {
        const current = documents.find(item => item.id === documentId);
        if (!current) throw new Error("Berkas yang akan diperbarui tidak ditemukan. Muat ulang daftar.");
        finalPath = `${user.id}/${crypto.randomUUID()}-${safeFileName(title)}.html`;
      }
      if (!finalPath) throw new Error("Lokasi berkas tidak dapat dibuat.");
      const { error: uploadError } = await db.storage.from(BUCKET).upload(finalPath, payload, { contentType: "text/html;charset=utf-8", upsert: false });
      if (uploadError) throw uploadError;
      uploadedPath = finalPath;
      const record = { title: title.trim(), category, file_path: finalPath, file_name: safeFileName(title) + ".html", mime_type: "text/html", file_size: payload.size, created_by: user.id, updated_at: new Date().toISOString() };
      const result = documentId
        ? await db.from("hr_documents").update(record).eq("id", documentId).select("id").single()
        : await db.from("hr_documents").insert(record).select("id").single();
      if (result.error) throw result.error;
      if (documentId) {
        const old = documents.find(item => item.id === documentId);
        if (old?.filePath) { const { error: removeError } = await db.storage.from(BUCKET).remove([old.filePath]); if (removeError) setNotice("Dokumen tersimpan; versi file sebelumnya belum dapat dibersihkan."); }
      }
      setDocumentId(result.data.id);
      setNotice("Dokumen berhasil disimpan ke arsip HRM.");
      await loadData();
    } catch (e) {
      if (uploadedPath) { try { await createClient().storage.from(BUCKET).remove([uploadedPath]); } catch { /* best-effort rollback */ } }
      setError(e instanceof Error ? e.message : "Dokumen gagal disimpan.");
    } finally { setBusy(false); }
  }

  async function openSavedDocument(row: DocumentRow) {
    setBusy(true); setError("");
    try {
      const { db } = await verifyAccess();
      const { data, error: urlError } = await db.storage.from(BUCKET).createSignedUrl(row.filePath, 300);
      if (urlError) throw urlError;
      if (!data?.signedUrl) throw new Error("Tautan dokumen tidak tersedia.");
      const response = await fetch(data.signedUrl);
      if (!response.ok) throw new Error("Isi dokumen gagal diunduh.");
      const html = await response.text();
      setDocumentId(row.id); setTitle(row.title); setCategory(row.category);
      setTab("editor");
      requestAnimationFrame(() => { if (editorRef.current) editorRef.current.innerHTML = html.replace(/^.*?<body[^>]*>/is, "").replace(/<\/body>.*$/is, ""); });
      setNotice("Dokumen dibuka dari arsip dan siap diedit.");
    } catch (e) { setError(e instanceof Error ? e.message : "Dokumen gagal dibuka."); }
    finally { setBusy(false); }
  }

  async function deleteSavedDocument(row: DocumentRow) {
    if (!window.confirm(`Hapus dokumen "${row.title}" dari arsip secara permanen?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { db } = await verifyAccess();
      const { error: removeError } = await db.storage.from(BUCKET).remove([row.filePath]);
      if (removeError) throw removeError;
      const { error: deleteError } = await db.from("hr_documents").delete().eq("id", row.id);
      if (deleteError) throw deleteError;
      setDocuments(items => items.filter(item => item.id !== row.id));
      if (documentId === row.id) startNew();
      setNotice("Dokumen berhasil dihapus.");
    } catch (e) { setError(e instanceof Error ? e.message : "Dokumen gagal dihapus."); }
    finally { setBusy(false); }
  }

  async function openContract(row: ContractRow) {
    setError("");
    try {
      const { db } = await verifyAccess();
      const { data, error: urlError } = await db.storage.from("employee-contracts").createSignedUrl(row.documentPath, 300);
      if (urlError) throw urlError;
      if (!data?.signedUrl) throw new Error("Tautan kontrak tidak tersedia.");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (e) { setError(e instanceof Error ? e.message : "Dokumen kontrak gagal dibuka."); }
  }

  const filteredDocs = useMemo(() => documents.filter(row => [row.title, row.category, row.fileName].join(" ").toLowerCase().includes(search.toLowerCase())), [documents, search]);
  const filteredContracts = useMemo(() => contracts.filter(row => [row.employeeName, row.npk, row.contractNumber].join(" ").toLowerCase().includes(search.toLowerCase())), [contracts, search]);

  return <div className="min-h-screen bg-[#f5f7fb]">
    <Sidebar />
    <main className="min-h-screen px-4 py-7 sm:px-6 lg:pl-[304px] lg:pr-10">
      <div className="mx-auto max-w-[1500px]">
        <header className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div><p className="text-[10px] font-semibold tracking-[.18em] text-emerald-700">DOCUMENT CONTROL · HR WORKSPACE</p><h1 className="mt-1 text-2xl font-semibold text-slate-900 sm:text-3xl">Berkas dan Dokumen</h1><p className="mt-2 text-sm text-slate-500">Buat, edit, simpan, dan arsipkan dokumen resmi perusahaan.</p></div>
          <div className="flex flex-wrap gap-2"><button className={buttonClass} onClick={() => void loadData()} disabled={loading || busy}><RefreshCw size={14}/> Muat ulang</button><button className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800" onClick={startNew}><FilePlus2 size={14}/> Dokumen baru</button></div>
        </header>
        {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
        {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
        <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-200">
          {([{key:"editor",label:"Editor Dokumen"},{key:"archive",label:"Arsip Dokumen"},{key:"contracts",label:"Dokumen Kontrak"}] as const).map(item => <button key={item.key} onClick={() => { setTab(item.key); if (item.key === "editor" && editorRef.current && !editorRef.current.innerHTML) editorRef.current.innerHTML = newDocumentHtml(title); }} className={`border-b-2 px-4 py-3 text-sm font-medium transition ${tab===item.key?"border-emerald-600 text-emerald-700":"border-transparent text-slate-500 hover:text-slate-800"}`}>{item.label}</button>)}
        </div>

        {tab === "editor" && <div className="space-y-4">
          <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[minmax(0,1fr)_180px]">
            <label className="text-xs font-medium text-slate-600">Judul dokumen<input className={inputClass} value={title} onChange={e => setTitle(e.target.value)} placeholder="Contoh: Surat Keterangan Kerja"/></label>
            <label className="text-xs font-medium text-slate-600">Kategori<select className={inputClass} value={category} onChange={e => setCategory(e.target.value)}><option>Umum</option><option>Surat</option><option>Keputusan</option><option>Kebijakan HR</option><option>Formulir</option><option>Berita Acara</option><option>Lainnya</option></select></label>
          </section>
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1">
                <ToolButton title="Tebal" onClick={() => exec("bold")}><Bold size={16}/></ToolButton>
                <ToolButton title="Miring" onClick={() => exec("italic")}><Italic size={16}/></ToolButton>
                <ToolButton title="Garis bawah" onClick={() => exec("underline")}><Underline size={16}/></ToolButton>
                <ToolButton title="Coret" onClick={() => exec("strikeThrough")}><Strikethrough size={16}/></ToolButton>
                <span className="mx-1 h-6 border-l border-slate-200"/>
                <ToolButton title="Rata kiri" onClick={() => exec("justifyLeft")}><AlignLeft size={16}/></ToolButton>
                <ToolButton title="Rata tengah" onClick={() => exec("justifyCenter")}><AlignCenter size={16}/></ToolButton>
                <ToolButton title="Rata kanan" onClick={() => exec("justifyRight")}><AlignRight size={16}/></ToolButton>
                <ToolButton title="Rata kiri-kanan" onClick={() => exec("justifyFull")}><AlignJustify size={16}/></ToolButton>
                <span className="mx-1 h-6 border-l border-slate-200"/>
                <ToolButton title="Judul 1" onClick={() => exec("formatBlock","h1")}><Heading1 size={17}/></ToolButton>
                <ToolButton title="Judul 2" onClick={() => exec("formatBlock","h2")}><Heading2 size={17}/></ToolButton>
                <ToolButton title="Daftar berpoin" onClick={() => exec("insertUnorderedList")}><List size={16}/></ToolButton>
                <ToolButton title="Daftar bernomor" onClick={() => exec("insertOrderedList")}><ListOrdered size={16}/></ToolButton>
                <ToolButton title="Sisipkan tabel" onClick={insertTable}><Table2 size={16}/></ToolButton>
                <ToolButton title="Pemisah halaman" onClick={insertPageBreak}><PanelTop size={16}/></ToolButton>
              </div>
              <div className="flex items-center gap-2">
                <select aria-label="Ukuran font" value={fontSize} onChange={e => applyFontSize(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="10">10 pt</option><option value="11">11 pt</option><option value="12">12 pt</option><option value="14">14 pt</option><option value="16">16 pt</option><option value="18">18 pt</option><option value="24">24 pt</option></select>
                <button onClick={() => setShowHeaderFooter(v => !v)} className={buttonClass}><Type size={14}/> Header/Footer</button>
              </div>
            </div>
            {showHeaderFooter && <div className="grid gap-3 border-b border-slate-100 bg-slate-50/70 p-3 sm:grid-cols-2"><label className="text-xs text-slate-600">Header<input className={inputClass} value={headerText} onChange={e => setHeaderText(e.target.value)}/></label><label className="text-xs text-slate-600">Footer<input className={inputClass} value={footerText} onChange={e => setFooterText(e.target.value)}/></label></div>}
            <div className="overflow-auto bg-slate-100 p-3 sm:p-6">
              <div className="mx-auto min-h-[1123px] w-full max-w-[794px] bg-white px-[66px] py-[68px] shadow-[0_3px_18px_rgba(15,23,42,.12)] sm:px-[76px]" style={{ boxSizing:"border-box" }}>
                {showHeaderFooter && <div className="mb-8 border-b border-slate-400 pb-3 text-center text-[11px] font-semibold tracking-wide text-slate-700">{headerText}</div>}
                <div ref={editorRef} contentEditable suppressContentEditableWarning role="textbox" aria-label="Isi dokumen A4" spellCheck className="hrm-document-editor min-h-[850px] text-justify text-[12pt] leading-[1.65] text-slate-900 outline-none" onInput={e => setWordCount((e.currentTarget.innerText.trim().match(/\S+/g)||[]).length)} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==="s") { e.preventDefault(); void saveDocument(); } }} />
                {showHeaderFooter && <div className="mt-8 flex justify-between border-t border-slate-300 pt-3 text-[10px] text-slate-500"><span>{footerText}</span><span>{pageNumber ? "Halaman otomatis saat ekspor/cetak" : ""}</span></div>}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3">
              <p className="text-xs text-slate-500">{wordCount} kata · Kertas A4 · {documentId ? "Mengedit dokumen tersimpan" : "Dokumen belum disimpan"}</p>
              <div className="flex flex-wrap gap-2"><button className={buttonClass} onClick={exportPrint}><Printer size={14}/> Cetak / PDF</button><button className={buttonClass} onClick={exportWord}><Download size={14}/> Ekspor Word</button><button className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50" disabled={busy} onClick={() => void saveDocument()}>{busy ? <Loader2 size={14} className="animate-spin"/> : <Save size={14}/>} Simpan dokumen</button></div>
            </div>
          </section>
          <p className="text-xs leading-5 text-slate-500">Catatan: editor mendukung pemformatan dasar, tabel, pemisah halaman, serta header/footer. Ekspor Word saat ini menggunakan format HTML kompatibel Word (.doc); ekspor DOCX asli dan pemisah section lanjutan disiapkan pada tahap berikutnya.</p>
        </div>}

        {tab === "archive" && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Arsip Dokumen HR</h2><p className="mt-1 text-xs text-slate-500">Dokumen yang dibuat dan disimpan dari editor.</p></div><label className="relative block"><Search size={15} className="absolute left-3 top-3 text-slate-400"/><input className={`${inputClass} w-full pl-9 sm:w-80`} value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari judul atau kategori..."/></label></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-3">Judul dokumen</th><th className="px-3 py-3">Kategori</th><th className="px-3 py-3">Ukuran</th><th className="px-3 py-3">Diperbarui</th><th className="px-3 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan={5} className="p-8 text-center text-slate-500">Memuat arsip...</td></tr> : filteredDocs.map(row => <tr key={row.id}><td className="px-3 py-3"><p className="font-medium text-slate-800">{row.title}</p><p className="text-xs text-slate-400">{row.fileName}</p></td><td className="px-3 py-3 text-slate-600">{row.category}</td><td className="px-3 py-3 text-xs text-slate-500">{prettySize(row.fileSize)}</td><td className="px-3 py-3 text-xs text-slate-500">{dateLabel(row.updatedAt)}</td><td className="px-3 py-3 text-right"><div className="inline-flex gap-2"><button className={buttonClass} onClick={() => void openSavedDocument(row)} disabled={busy}>Buka / Edit</button><button title="Hapus dokumen" className="grid h-9 w-9 place-items-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50" onClick={() => void deleteSavedDocument(row)} disabled={busy}><Trash2 size={14}/></button></div></td></tr>)}
            {!loading && filteredDocs.length===0 && <tr><td colSpan={5} className="p-8 text-center text-sm text-slate-500">Belum ada dokumen dalam arsip.</td></tr>}
          </tbody></table></div>
        </section>}

        {tab === "contracts" && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Arsip Dokumen Kontrak</h2><p className="mt-1 text-xs text-slate-500">Tetap terhubung dengan berkas kontrak pada modul Kontrak Kerja.</p></div><label className="relative block"><Search size={15} className="absolute left-3 top-3 text-slate-400"/><input className={`${inputClass} w-full pl-9 sm:w-80`} value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari karyawan / NPK / nomor kontrak..."/></label></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-3">Karyawan</th><th className="px-3 py-3">Nomor kontrak</th><th className="px-3 py-3">Jenis</th><th className="px-3 py-3">Masa berlaku</th><th className="px-3 py-3">Diunggah</th><th className="px-3 py-3 text-right">File</th></tr></thead><tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan={6} className="p-8 text-center text-slate-500">Memuat dokumen kontrak...</td></tr> : filteredContracts.map(row => <tr key={row.id}><td className="px-3 py-3"><p className="font-medium text-slate-800">{row.employeeName}</p><p className="text-xs text-slate-500">{row.npk}</p></td><td className="px-3 py-3 text-slate-700">{row.contractNumber}</td><td className="px-3 py-3 text-slate-600">{row.contractType}</td><td className="px-3 py-3 text-xs text-slate-600">{row.startDate} — {row.endDate || "Tidak ditentukan"}</td><td className="px-3 py-3 text-xs text-slate-500">{dateLabel(row.createdAt)}</td><td className="px-3 py-3 text-right"><button className={buttonClass} onClick={() => void openContract(row)}><ExternalLink size={13}/> Buka berkas</button></td></tr>)}
            {!loading && filteredContracts.length===0 && <tr><td colSpan={6} className="p-8 text-center text-sm text-slate-500">Belum ada dokumen kontrak sesuai pencarian.</td></tr>}
          </tbody></table></div>
        </section>}
      </div>
    </main>
    <style jsx global>{`
      .hrm-document-editor h1{font-size:20pt;font-weight:700;text-align:center;margin:18pt 0 10pt}
      .hrm-document-editor h2{font-size:16pt;font-weight:700;margin:14pt 0 8pt}
      .hrm-document-editor h3{font-size:14pt;font-weight:700;margin:12pt 0 6pt}
      .hrm-document-editor p{margin:0 0 8pt}
      .hrm-document-editor ul,.hrm-document-editor ol{padding-left:28px;margin:8pt 0}
      .hrm-document-editor ul{list-style:disc}.hrm-document-editor ol{list-style:decimal}
      .hrm-document-editor table{width:100%;border-collapse:collapse;margin:12pt 0}
      .hrm-document-editor td,.hrm-document-editor th{border:1px solid #475569;padding:7px;vertical-align:top;min-width:48px}
      .hrm-document-editor .hrm-page-break{break-before:page;page-break-before:always}
      @media print{.hrm-document-editor .hrm-page-break{break-before:page;page-break-before:always}}
    `}</style>
  </div>;
}
