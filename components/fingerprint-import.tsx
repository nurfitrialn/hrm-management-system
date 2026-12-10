"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Upload, FileSpreadsheet, RefreshCw, CheckCircle2, AlertCircle, Search, Download, Clock3 } from "lucide-react";

type ParsedRow={npk:string;scanAt:string;deviceUserId:string;sourceLine:number;raw:Record<string,string>};
type PreviewRow=ParsedRow & {employeeName:string|null;error:string};
type ImportRecord={id:string;file_name:string;imported_at:string;total_rows:number;accepted_rows:number;rejected_rows:number;status:string};
const MAX_FILE_BYTES=10*1024*1024;
const pad=(n:number)=>String(n).padStart(2,"0");
function toIsoDateTime(dateText:string,timeText:string){
  const date=dateText.trim().replace(/[/.]/g,"-");
  const time=timeText.trim();
  const dm=date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)||date.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if(!dm)return null;
  let year:number,month:number,day:number;
  if(dm[1].length===4){year=+dm[1];month=+dm[2];day=+dm[3];}
  else {day=+dm[1];month=+dm[2];year=+dm[3];}
  const tm=time.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if(!tm)return null;
  const hour=+tm[1],minute=+tm[2],second=+(tm[3]||0);
  if(month<1||month>12||day<1||day>31||hour>23||minute>59||second>59)return null;
  const local=new Date(year,month-1,day,hour,minute,second);
  if(local.getFullYear()!==year||local.getMonth()!==month-1||local.getDate()!==day)return null;
  return local.toISOString();
}
function splitCsvLine(line:string,delimiter:string){const cells:string[]=[];let cell="",quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(ch===delimiter&&!quoted){cells.push(cell.trim());cell="";}else cell+=ch;}cells.push(cell.trim());return cells;}
function parseFileText(text:string){
  const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/).filter(x=>x.trim());
  if(lines.length<2)throw new Error("File belum memiliki baris data.");
  const delimiter=(lines[0].match(/;/g)||[]).length>(lines[0].match(/,/g)||[]).length?";":",";
  const headers=splitCsvLine(lines[0],delimiter).map(x=>x.trim().toLowerCase().replace(/[ _-]+/g,""));
  const pick=(candidates:string[])=>headers.findIndex(h=>candidates.includes(h));
  const npkIdx=pick(["npk","userid","userno","enrollno","employeeid","pin"]);
  const dateIdx=pick(["date","tanggal","scandate","attendancedate"]);
  const timeIdx=pick(["time","jam","scantime","attendancetime"]);
  const datetimeIdx=pick(["datetime","scandatetime","timestamp","waktuabsen"]);
  const userIdx=pick(["deviceuserid","machineuserid","userid"]);
  if(npkIdx<0|| (datetimeIdx<0&&(dateIdx<0||timeIdx<0)))throw new Error("Kolom tidak dikenali. File harus memuat NPK/User ID dan Date+Time atau DateTime. Periksa template.");
  const rows:ParsedRow[]=[];
  for(let i=1;i<lines.length;i++){
    const cells=splitCsvLine(lines[i],delimiter);
    const npk=(cells[npkIdx]||"").trim().toUpperCase();
    let scanAt:string|null=null;
    if(datetimeIdx>=0){
      const raw=(cells[datetimeIdx]||"").trim();
      const m=raw.match(/^(.*?)[ T](\d{1,2}:\d{2}(?::\d{2})?)$/);
      if(m)scanAt=toIsoDateTime(m[1],m[2]);
    }else scanAt=toIsoDateTime(cells[dateIdx]||"",cells[timeIdx]||"");
    const raw:Record<string,string>={};headers.forEach((h,j)=>raw[h||String(j)]=cells[j]||"");
    rows.push({npk,scanAt:scanAt||"",deviceUserId:userIdx>=0?(cells[userIdx]||""):"",sourceLine:i+1,raw});
  }
  return rows;
}
function csvTemplate(){
  const blob=new Blob(["NPK,Date,Time,DeviceUserID\r\nAPP001,2026-12-01,08:00:00,1\r\n"],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="template-import-fingerprint.csv";a.click();URL.revokeObjectURL(url);
}
function msg(e:unknown){return e&&typeof e==="object"&&"message" in e?String((e as {message:unknown}).message):"Terjadi kesalahan saat import.";}

export function FingerprintImport(){
  const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState<PreviewRow[]>([]);
  const [imports,setImports]=useState<ImportRecord[]>([]);
  const [loading,setLoading]=useState(true);
  const [parsing,setParsing]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [filter,setFilter]=useState<"ALL"|"VALID"|"INVALID">("ALL");

  async function loadHistory(){
    setLoading(true);
    try{
      const supabase=createClient();
      const {data:{user}}=await supabase.auth.getUser();
      if(!user)throw new Error("Silakan login sebagai Super Admin atau HRD.");
      const {data:profile,error:pe}=await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(pe)throw pe;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses Import Fingerprint hanya untuk Super Admin dan HRD.");
      const {data,error:e}=await supabase.from("attendance_imports").select("id,file_name,imported_at,total_rows,accepted_rows,rejected_rows,status").order("imported_at",{ascending:false}).limit(20);
      if(e)throw e;setImports((data||[]) as ImportRecord[]);
    }catch(e){setError(msg(e));}finally{setLoading(false);}
  }
  useEffect(()=>{void loadHistory();},[]);

  async function handleFile(selected:File|null){
    setFile(selected);setPreview([]);setError("");setNotice("");
    if(!selected)return;
    if(selected.size>MAX_FILE_BYTES){setError("Ukuran file maksimal 10 MB.");return;}
    if(!/\.(csv|txt)$/i.test(selected.name)){setError("Untuk tahap ini unggah file CSV atau TXT hasil ekspor mesin Solution. File Excel (.xls/.xlsx) belum didukung.");return;}
    setParsing(true);
    try{
      const text=await selected.text();
      const parsed=parseFileText(text);
      const supabase=createClient();
      const {data:emps,error:e}=await supabase.from("employees").select("npk,full_name");
      if(e)throw e;
      const map=new Map((emps||[]).map((x:{npk:string;full_name:string})=>[x.npk.trim().toUpperCase(),x.full_name]));
      const seen=new Set<string>();
      const rows=parsed.map(r=>{
        let reason="";
        if(!r.npk)reason="NPK kosong";
        else if(!map.has(r.npk))reason="NPK tidak ditemukan di Data Karyawan";
        else if(!r.scanAt)reason="Tanggal/jam tidak valid";
        const key=r.npk+"|"+r.scanAt;
        if(!reason&&seen.has(key))reason="Duplikat di dalam file";
        if(!reason)seen.add(key);
        return {...r,employeeName:map.get(r.npk)||null,error:reason};
      });
      setPreview(rows);
      setNotice("Pratinjau selesai. Periksa baris valid dan tidak valid sebelum menyimpan.");
    }catch(e){setError(msg(e));}
    finally{setParsing(false);}
  }
  const valid=preview.filter(r=>!r.error);
  const invalid=preview.filter(r=>r.error);
  const shown=useMemo(()=>preview.filter(r=>filter==="ALL"||(filter==="VALID"?!r.error:!!r.error)),[preview,filter]);

  async function importData(){
    if(!file||!valid.length)return;
    setSaving(true);setError("");setNotice("");
    try{
      const supabase=createClient();
      const {data:{user}}=await supabase.auth.getUser();
      if(!user)throw new Error("Sesi login berakhir. Silakan login ulang.");
      const {data:previous,error:prevError}=await supabase.from("attendance_imports").select("file_hash").eq("file_hash",await hashFile(file)).maybeSingle();
      if(prevError)throw prevError;
      if(previous)throw new Error("File ini sudah pernah diimpor. Pilih file lain agar data tidak terduplikasi.");
      const hash=await hashFile(file);
      const {data:imp,error:impError}=await supabase.from("attendance_imports").insert({
        file_name:file.name,file_hash:hash,source_device:"SOLUTION",imported_by:user.id,
        total_rows:preview.length,accepted_rows:valid.length,rejected_rows:invalid.length,status:"VALIDATED"
      }).select("id").single();
      if(impError)throw impError;
      const payload=valid.map(r=>({import_id:imp.id,npk:r.npk,scan_at:r.scanAt,device_user_id:r.deviceUserId||null,raw_payload:r.raw}));
      const {error:rawError}=await supabase.from("attendance_raw_logs").insert(payload);
      if(rawError){
        await supabase.from("attendance_imports").update({status:"FAILED"}).eq("id",imp.id);
        throw rawError;
      }
      const {error:updateError}=await supabase.from("attendance_imports").update({status:"PROCESSED"}).eq("id",imp.id);
      if(updateError)throw updateError;
      setNotice(`Import berhasil. ${valid.length} baris diterima dan ${invalid.length} baris ditolak dari file.`);
      setFile(null);setPreview([]);await loadHistory();
    }catch(e){setError(msg(e));}
    finally{setSaving(false);}
  }
  async function hashFile(f:File){
    const bytes=await f.arrayBuffer();const digest=await crypto.subtle.digest("SHA-256",bytes);
    return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");
  }
  const fmt=(v:string)=>new Date(v).toLocaleString("id-ID",{dateStyle:"short",timeStyle:"medium"});
  const cls="mt-1.5 h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600";
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[0.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Import Fingerprint</h1><p className="mt-2 max-w-2xl text-sm text-slate-500">Unggah hasil ekspor mesin Solution, validasi NPK dan waktu scan, lalu simpan log mentah ke Supabase.</p></div><button onClick={csvTemplate} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"><Download size={15}/> Unduh Template CSV</button></header>
    <section className="grid gap-3 sm:grid-cols-3"><Stat title="Riwayat Import" value={imports.length}/><Stat title="Baris Valid" value={valid.length}/><Stat title="Baris Perlu Perbaikan" value={invalid.length}/></section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">1. Pilih File Fingerprint</h2><p className="mt-1 text-xs text-slate-500">Format awal: CSV/TXT, maksimal 10 MB. Pastikan ada kolom NPK atau User ID serta Date + Time (atau DateTime).</p><label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-emerald-500"><Upload size={25} className="text-emerald-700"/><span className="mt-2 text-sm font-semibold text-slate-800">{file?file.name:"Pilih file dari perangkat"}</span><span className="mt-1 text-xs text-slate-500">CSV / TXT · Maksimum 10 MB</span><input type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={e=>void handleFile(e.target.files?.[0]||null)}/></label>
      {parsing&&<p className="mt-3 text-sm text-slate-500">Membaca file dan mencocokkan NPK...</p>}
      {file&&<p className="mt-3 text-xs text-slate-500">Ukuran {(file.size/1024).toFixed(1)} KB · {preview.length} baris data terdeteksi.</p>}
    </section>
    {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
    {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}</div>}
    {preview.length>0&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">2. Pratinjau & Validasi</h2><p className="mt-1 text-xs text-slate-500">{valid.length} valid · {invalid.length} perlu perbaikan</p></div><div className="flex flex-wrap gap-2"><select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} className={cls}><option value="ALL">Semua Baris</option><option value="VALID">Valid</option><option value="INVALID">Tidak Valid</option></select><button onClick={()=>void importData()} disabled={!valid.length||saving} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving?"Menyimpan...":"Import "+valid.length+" Baris"}</button></div></div><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">Baris</th><th className="px-4 py-3">NPK</th><th className="px-4 py-3">Nama Karyawan</th><th className="px-4 py-3">Waktu Scan</th><th className="px-4 py-3">User Mesin</th><th className="px-4 py-3">Validasi</th></tr></thead><tbody className="divide-y divide-slate-100">{shown.slice(0,500).map((r,i)=><tr key={r.sourceLine}><td className="px-4 py-3">{r.sourceLine}</td><td className="px-4 py-3 font-medium">{r.npk||"—"}</td><td className="px-4 py-3">{r.employeeName||"Tidak ditemukan"}</td><td className="px-4 py-3 tabular-nums">{r.scanAt?fmt(r.scanAt):"—"}</td><td className="px-4 py-3">{r.deviceUserId||"—"}</td><td className="px-4 py-3">{r.error?<span className="text-rose-700">{r.error}</span>:<span className="text-emerald-700">Valid</span>}</td></tr>)}</tbody></table>{shown.length>500&&<p className="p-3 text-xs text-slate-500">Pratinjau dibatasi 500 baris. Seluruh baris valid tetap akan diproses saat import.</p>}</div></section>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4"><h2 className="font-semibold text-slate-900">3. Riwayat Import</h2></div><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">Nama File</th><th className="px-4 py-3">Waktu Import</th><th className="px-4 py-3">Total</th><th className="px-4 py-3">Diterima</th><th className="px-4 py-3">Ditolak</th><th className="px-4 py-3">Status</th></tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Memuat riwayat...</td></tr>:imports.length===0?<tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Belum ada riwayat import.</td></tr>:imports.map(r=><tr key={r.id}><td className="px-4 py-3">{r.file_name}</td><td className="px-4 py-3">{fmt(r.imported_at)}</td><td className="px-4 py-3">{r.total_rows}</td><td className="px-4 py-3 text-emerald-700">{r.accepted_rows}</td><td className="px-4 py-3 text-rose-700">{r.rejected_rows}</td><td className="px-4 py-3">{r.status}</td></tr>)}</tbody></table></div></section>
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900"><strong>Catatan:</strong> Fitur ini menyimpan log scan mentah ke Supabase dan belum otomatis membentuk rekap Absensi Harian. Pemetaan scan menjadi jam masuk/pulang mengikuti shift akan menjadi tahap proses berikutnya. Untuk memastikan format file mesin Solution terbaca sempurna, gunakan template terlebih dahulu atau kirim contoh file ekspor yang sudah disamarkan data pribadinya.</div>
  </div>;
}
function Stat({title,value}:{title:string;value:number}){return <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{title}</p><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></div>}
