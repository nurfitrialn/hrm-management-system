"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Upload, FileSpreadsheet, Download, CheckCircle2, AlertCircle, History, Save, UserRoundCheck } from "lucide-react";

type Employee = { id:string; npk:string; full_name:string; department_id:string|null; departments?:{name:string}|null };
type RawRow = { sourceLine:number; department:string; name:string; location:string; jam:string; keterangan:string; scanAt:string|null; };
type RowStatus = "MATCHED"|"REVIEW"|"UNMATCHED";
type MatchRow = RawRow & { employeeId:string|null; npk:string|null; employeeName:string|null; status:RowStatus; reason:string; duplicate:boolean };
type ImportHistory = { id:string; file_name:string; imported_at:string; total_rows:number; accepted_rows:number; rejected_rows:number; status:string };
type Correction = { id:string; import_id:string; source_line:number; source_name:string; source_department:string; matched_employee_id:string|null; matched_npk:string|null; status:string; correction_note:string|null; corrected_at:string };

const MAX_SIZE=10*1024*1024;
const norm=(s:string)=>s.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("id-ID").replace(/[^a-z0-9]+/g," ").trim();
const exactName=(s:string)=>norm(s);
const escapeCsv=(s:string)=>'"'+s.replace(/"/g,'""')+'"';
function csvRows(text:string){
  const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/).filter(x=>x.trim());
  if(lines.length<2)throw new Error("File belum memiliki baris data.");
  const first=lines[0], delim=(first.match(/;/g)||[]).length>(first.match(/,/g)||[]).length?";":",";
  const parse=(line:string)=>{const out:string[]=[];let value="",quoted=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(c===delim&&!quoted){out.push(value.trim());value="";}else value+=c;}out.push(value.trim());return out;};
  const headers=parse(lines[0]).map(x=>norm(x).replace(/\s/g,""));
  const aliases=[["departemen","department","dept"],["nama","name","namakaryawan"],["lokasi","location","plant"],["jam","waktu","time","datetime","tanggaljam"],["keterangan","description","remark","status"]];
  const indexes=aliases.map(a=>headers.findIndex(h=>a.includes(h)));
  if(indexes.some(i=>i<0))throw new Error("Header wajib: Departemen, Nama, Lokasi, Jam, Keterangan. Silakan gunakan template Excel.");
  return lines.slice(1).map((line,i)=>{const cells=parse(line);return {sourceLine:i+2,department:cells[indexes[0]]||"",name:cells[indexes[1]]||"",location:cells[indexes[2]]||"",jam:cells[indexes[3]]||"",keterangan:cells[indexes[4]]||""};});
}
function parseJam(jam:string,workDate:string):string|null{
  const s=jam.trim(); if(!s)return null;
  const d=new Date(s);
  if(!Number.isNaN(d.getTime())&&(/[0-9]{4}/.test(s)||/[T ]/.test(s)))return d.toISOString();
  const m=s.match(/^(\d{1,2})[:.]([0-5]\d)(?:[:.]([0-5]\d))?$/);
  if(!m||!workDate)return null;
  const [year,month,day]=workDate.split("-").map(Number);
  const local=new Date(year,month-1,day,+m[1],+m[2],+(m[3]||0),0);
  return Number.isNaN(local.getTime())?null:local.toISOString();
}
function excelSerialToIso(value:number):string|null{
  if(!Number.isFinite(value))return null;
  const d=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);
  const fraction=value-Math.floor(value);const seconds=Math.round(fraction*86400);
  d.setUTCHours(0,0,0,0);d.setUTCSeconds(seconds);
  return d.toISOString();
}
function templateXlsx(){
  // Download a genuine SpreadsheetML workbook that Excel opens as an .xls-compatible workbook.
  const rows=[["Departemen","Nama","Lokasi","Jam","Keterangan"],["FINISHING","Contoh Nama A","Plant 1","2026-12-10 08:00:00","Masuk"]];
  const xml='<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Fingerprint"><Table>'+rows.map(r=>"<Row>"+r.map(v=>'<Cell><Data ss:Type="String">'+String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+"</Data></Cell>").join("")+"</Row>").join("")+"</Table></Worksheet></Workbook>";
  const blob=new Blob([xml],{type:"application/vnd.ms-excel"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="template-import-fingerprint.xls";a.click();URL.revokeObjectURL(url);
}
async function digest(file:File){const b=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("");}
function errMsg(e:unknown){return e&&typeof e==="object"&&"message" in e?String((e as {message:unknown}).message):"Terjadi kesalahan.";}

export function FingerprintImport(){
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [preview,setPreview]=useState<MatchRow[]>([]);
 const [history,setHistory]=useState<ImportHistory[]>([]);
 const [corrections,setCorrections]=useState<Correction[]>([]);
 const [file,setFile]=useState<File|null>(null);
 const [busy,setBusy]=useState(false); const [loading,setLoading]=useState(true);
 const [error,setError]=useState(""); const [notice,setNotice]=useState("");
 const [filter,setFilter]=useState<"ALL"|"MATCHED"|"REVIEW"|"UNMATCHED">("ALL");
 const [selectedHistory,setSelectedHistory]=useState<string>("");
 const [manual,setManual]=useState<Record<number,string>>({});
 const [notes,setNotes]=useState<Record<number,string>>({});
 const [tab,setTab]=useState<"IMPORT"|"HISTORY"|"CORRECTIONS">("IMPORT");
 const [workDate,setWorkDate]=useState("");\n const [workDate,setWorkDate]=useState("");

 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Silakan login sebagai Super Admin atau HRD.");
   const {data:profile,error:pErr}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pErr)throw pErr;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Menu ini hanya untuk Super Admin dan HRD.");
   const [e,h,c]=await Promise.all([
    db.from("employees").select("id,npk,full_name,department_id,departments(name)").eq("employment_status","ACTIVE").order("full_name"),
    db.from("attendance_imports").select("id,file_name,imported_at,total_rows,accepted_rows,rejected_rows,status").order("imported_at",{ascending:false}).limit(50),
    db.from("attendance_import_corrections").select("*").order("corrected_at",{ascending:false}).limit(200)
   ]);
   if(e.error)throw e.error;if(h.error)throw h.error;
   setEmployees((e.data||[]) as unknown as Employee[]);setHistory((h.data||[]) as ImportHistory[]);
   if(c.error){setCorrections([]);setNotice("Tabel riwayat koreksi belum tersedia. Terapkan migration 012 di Supabase SQL Editor.");}else setCorrections((c.data||[]) as Correction[]);
  }catch(e){setError(errMsg(e));}finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);

 function matchRows(rows:ReturnType<typeof csvRows>){
  const seen=new Set<string>();
  return rows.map(r=>{
   const timestamp=parseJam(r.jam,workDate);
   const fullCandidates=employees.filter(e=>exactName(e.full_name)===exactName(r.name));
   const candidates=fullCandidates.length?fullCandidates:employees.filter(e=>norm(e.full_name).startsWith(norm(r.name)+" "));
   const deptCandidates=candidates.filter(e=>norm(e.departments?.name||"")===norm(r.department));
   let person:Employee|undefined;let status:RowStatus="UNMATCHED";let reason="Nama tidak ditemukan di Master Data Karyawan.";
   if(!timestamp)reason=/^\d{1,2}[:.][0-5]\d/.test(r.jam.trim())&&!workDate?"Jam hanya berisi waktu. Tentukan tanggal kerja sebelum import.":"Format kolom Jam tidak valid; gunakan tanggal dan jam lengkap atau HH:MM dengan tanggal kerja.";
   else if(fullCandidates.length===1&&deptCandidates.length===1){person=deptCandidates[0];status="MATCHED";reason="Nama lengkap dan departemen cocok.";}
   else if(fullCandidates.length===1){status="REVIEW";reason="Nama lengkap ditemukan, tetapi departemen perlu diperiksa.";}
   else if(fullCandidates.length>1){status="REVIEW";reason="Nama lengkap digunakan lebih dari satu karyawan. Pilih manual.";}
   else if(deptCandidates.length===1){status="REVIEW";reason="Nama file hanya cocok sebagian. Konfirmasi karyawan secara manual.";}
   else if(candidates.length>1){status="REVIEW";reason="Nama mirip digunakan beberapa karyawan. Pilih secara manual.";}
   const key=(person?.npk||"")+ "|" +(timestamp||"");
   const duplicate=!!person&&seen.has(key);
   if(person&&key)seen.add(key);
   if(duplicate){status="REVIEW";reason="Duplikat pada file yang sedang diunggah.";}
   return {...r,signature:r.department+"|"+r.name+"|"+r.location+"|"+r.jam+"|"+r.keterangan,scanAt:timestamp,employeeId:person?.id||null,npk:person?.npk||null,employeeName:person?.full_name||null,status,reason,duplicate};
  });
 }
 async function onFile(f:File|null){
  setFile(f);setPreview([]);setManual({});setNotes({});setError("");setNotice("");if(!f)return;
  if(f.size>MAX_SIZE){setError("Ukuran maksimum file 10 MB.");return;}
  if(!/\.(xlsx|xls|csv)$/i.test(f.name)){setError("Format yang didukung: Excel .xlsx, .xls, atau CSV.");return;}
  setBusy(true);
  try{
   let rows:ReturnType<typeof csvRows>;
   if(/\.csv$/i.test(f.name))rows=csvRows(await f.text());
   else{
    const XLSX=await import("xlsx");
    const data=new Uint8Array(await f.arrayBuffer());const workbook=XLSX.read(data,{type:"array",cellDates:true});
    const sheet=workbook.Sheets[workbook.SheetNames[0]];if(!sheet)throw new Error("Workbook tidak memiliki worksheet.");
    const raw=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:"",raw:false});
    if(!raw.length)throw new Error("Worksheet tidak berisi baris data.");
    const keys=Object.keys(raw[0]);const normalized=keys.map(k=>norm(k).replace(/\s/g,""));
    const groups=[["departemen","department","dept"],["nama","name","namakaryawan"],["lokasi","location","plant"],["jam","waktu","time","datetime","tanggaljam"],["keterangan","description","remark","status"]];
    const indexes=groups.map(a=>normalized.findIndex(k=>a.includes(k)));
    if(indexes.some(i=>i<0))throw new Error("Header wajib: Departemen, Nama, Lokasi, Jam, Keterangan.");
    rows=raw.map((r,i)=>({sourceLine:i+2,department:String(r[keys[indexes[0]]]??""),name:String(r[keys[indexes[1]]]??""),location:String(r[keys[indexes[2]]]??""),jam:String(r[keys[indexes[3]]]??""),keterangan:String(r[keys[indexes[4]]]??"")}));
   }
   setPreview(matchRows(rows));
  }catch(e){setError(errMsg(e));}finally{setBusy(false);}
 }
 function setManualMatch(line:number,id:string){
  const emp=employees.find(e=>e.id===id);setManual(x=>({...x,[line]:id}));
  setPreview(old=>old.map(r=>r.sourceLine===line?{...r,employeeId:emp?.id||null,npk:emp?.npk||null,employeeName:emp?.full_name||null,status:emp?"MATCHED":"UNMATCHED",reason:emp?"Dipilih manual oleh HRD.":"Belum dicocokkan."}:r));
 }
 const ready=preview.filter(r=>r.status==="MATCHED"&&r.employeeId&&r.scanAt&&!r.duplicate);
 const filtered=useMemo(()=>preview.filter(r=>filter==="ALL"||r.status===filter),[preview,filter]);
 async function save(){
  if(!file||!ready.length)return;setBusy(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
   const hash=await digest(file);const {data:existing,error:dupeErr}=await db.from("attendance_imports").select("id").eq("file_hash",hash).maybeSingle();if(dupeErr)throw dupeErr;if(existing)throw new Error("File ini sudah pernah diimpor. Sistem mencegah import file yang sama.");
   const rejected=preview.length-ready.length;
   const {data:imp,error:impErr}=await db.from("attendance_imports").insert({file_name:file.name,file_hash:hash,source_device:"SOLUTION",imported_by:user.id,total_rows:preview.length,accepted_rows:ready.length,rejected_rows:rejected,status:"VALIDATED"}).select("id").single();if(impErr)throw impErr;
   const payload=ready.map(r=>({import_id:imp.id,npk:r.npk!,scan_at:r.scanAt!,device_user_id:r.location||null,raw_payload:{departemen:r.department,nama:r.name,lokasi:r.location,jam:r.jam,keterangan:r.keterangan,source_line:r.sourceLine,matched_employee_id:r.employeeId}}));
   const {error:rawErr}=await db.from("attendance_raw_logs").upsert(payload,{onConflict:"import_id,npk,scan_at",ignoreDuplicates:true});if(rawErr){await db.from("attendance_imports").update({status:"FAILED"}).eq("id",imp.id);throw rawErr;}
   const correctionPayload=preview.map(r=>({import_id:imp.id,source_line:r.sourceLine,source_name:r.name,source_department:r.department,matched_employee_id:r.employeeId,matched_npk:r.npk,status:r.status,correction_note:notes[r.sourceLine]||r.reason,corrected_by:user.id}));
   const {error:cErr}=await db.from("attendance_import_corrections").insert(correctionPayload);if(cErr)throw cErr;
   const {error:uErr}=await db.from("attendance_imports").update({status:"PROCESSED"}).eq("id",imp.id);if(uErr)throw uErr;
   setNotice("Import selesai. "+ready.length+" log tersimpan; "+rejected+" baris ditahan untuk perbaikan. Riwayat pencocokan disimpan.");setFile(null);setPreview([]);await load();
  }catch(e){setError(errMsg(e));}finally{setBusy(false);}
 }
 async function loadCorrections(id:string){
  setSelectedHistory(id);try{const db=createClient();const {data,error:e}=await db.from("attendance_import_corrections").select("*").eq("import_id",id).order("source_line");if(e)throw e;setCorrections((data||[]) as Correction[]);}catch(e){setError(errMsg(e));}
 }
 return <div className="space-y-6">
  <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Import Fingerprint</h1><p className="mt-2 max-w-3xl text-sm text-slate-500">Unggah file mesin Solution, cocokkan nama dan departemen ke Master Data Karyawan, lalu simpan log yang sudah tervalidasi.</p></div><button onClick={templateXlsx} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"><Download size={16}/> Unduh Template Excel</button></header>
  <div className="grid gap-3 sm:grid-cols-3"><Stat title="Riwayat Import" value={history.length}/><Stat title="Baris Cocok" value={preview.filter(r=>r.status==="MATCHED").length}/><Stat title="Perlu Pemeriksaan / Belum Cocok" value={preview.filter(r=>r.status!=="MATCHED").length}/></div>
  <div className="flex flex-wrap gap-2 border-b border-slate-200"><Tab active={tab==="IMPORT"} onClick={()=>setTab("IMPORT")}>Import & Pencocokan</Tab><Tab active={tab==="HISTORY"} onClick={()=>setTab("HISTORY")}>Riwayat Import</Tab><Tab active={tab==="CORRECTIONS"} onClick={()=>setTab("CORRECTIONS")}>Riwayat Koreksi</Tab></div>
  {tab==="IMPORT"&&<>
   <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">1. Pilih File Fingerprint</h2><p className="mt-1 text-xs text-slate-500">Format .xlsx, .xls, atau .csv · Maksimum 10 MB. Kolom wajib: Departemen, Nama, Lokasi, Jam, Keterangan.</p><label className="mt-4 block max-w-xs text-xs font-medium text-slate-600">Tanggal kerja (wajib apabila kolom Jam hanya berisi HH:MM)<input type="date" value={workDate} onChange={e=>{setWorkDate(e.target.value);setPreview([]);}} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"/></label><label className="mt-4 block max-w-xs text-xs font-medium text-slate-600">Tanggal kerja (wajib apabila kolom Jam hanya berisi HH:MM)<input type="date" value={workDate} onChange={e=>{setWorkDate(e.target.value);setPreview([]);}} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"/></label><label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-emerald-500"><Upload size={25} className="text-emerald-700"/><span className="mt-2 text-sm font-semibold text-slate-800">{file?file.name:"Pilih file dari perangkat"}</span><span className="mt-1 text-xs text-slate-500">Excel / CSV · Maksimum 10 MB</span><input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e=>void onFile(e.target.files?.[0]||null)}/></label>{busy&&<p className="mt-3 text-sm text-slate-500">Memproses dan mencocokkan data...</p>}</section>
   {preview.length>0&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">2. Pemeriksaan & Pencocokan</h2><p className="mt-1 text-xs text-slate-500">{ready.length} siap disimpan · {preview.length-ready.length} ditahan untuk pemeriksaan</p></div><div className="flex flex-wrap gap-2"><select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Status</option><option value="MATCHED">Cocok</option><option value="REVIEW">Perlu Diperiksa</option><option value="UNMATCHED">Belum Cocok</option></select><button onClick={()=>void save()} disabled={!ready.length||busy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{busy?"Menyimpan...":"Simpan "+ready.length+" Baris Cocok"}</button></div></div><div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-3">Baris</th><th className="px-3 py-3">Departemen</th><th className="px-3 py-3">Nama dari File</th><th className="px-3 py-3">Lokasi</th><th className="px-3 py-3">Jam</th><th className="px-3 py-3">Hasil Pencocokan</th><th className="px-3 py-3">Status / Koreksi</th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.slice(0,1000).map(r=><tr key={r.sourceLine}><td className="px-3 py-3">{r.sourceLine}</td><td className="px-3 py-3">{r.department}</td><td className="px-3 py-3 font-medium">{r.name}</td><td className="px-3 py-3">{r.location}</td><td className="px-3 py-3">{r.jam}</td><td className="px-3 py-3"><select value={manual[r.sourceLine]??r.employeeId??""} onChange={e=>setManualMatch(r.sourceLine,e.target.value)} className="h-9 max-w-[270px] rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="">Pilih karyawan jika perlu koreksi</option>{employees.map(e=><option key={e.id} value={e.id}>{e.full_name} · {e.npk} · {e.departments?.name||"Tanpa departemen"}</option>)}</select><p className="mt-1 text-[11px] text-slate-500">{r.employeeName||"Belum dipetakan"} {r.npk?"· "+r.npk:""}</p></td><td className="px-3 py-3"><span className={r.status==="MATCHED"?"font-medium text-emerald-700":r.status==="REVIEW"?"font-medium text-amber-700":"font-medium text-rose-700"}>{r.status==="MATCHED"?"Cocok":r.status==="REVIEW"?"Perlu Diperiksa":"Belum Cocok"}</span><p className="mt-1 max-w-[260px] text-[11px] text-slate-500">{r.reason}</p><input value={notes[r.sourceLine]??""} onChange={e=>setNotes(x=>({...x,[r.sourceLine]:e.target.value}))} placeholder="Catatan koreksi (opsional)" className="mt-1 h-8 w-full rounded-lg border border-slate-200 px-2 text-xs"/></td></tr>)}</tbody></table>{filtered.length>1000&&<p className="p-3 text-xs text-slate-500">Tampilan dibatasi 1.000 baris.</p>}</div><p className="border-t border-slate-100 p-3 text-xs text-slate-500">Baris yang belum cocok atau perlu diperiksa tidak disimpan ke log scan. Pilih karyawan yang benar untuk menyelesaikan pencocokan manual.</p></section>}
  </>}
  {tab==="HISTORY"&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4 font-semibold">Riwayat Import</div><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Nama File</th><th className="p-3">Waktu</th><th className="p-3">Total</th><th className="p-3">Diterima</th><th className="p-3">Ditahan</th><th className="p-3">Status</th><th className="p-3">Detail</th></tr></thead><tbody className="divide-y divide-slate-100">{history.map(h=><tr key={h.id}><td className="p-3">{h.file_name}</td><td className="p-3">{new Date(h.imported_at).toLocaleString("id-ID")}</td><td className="p-3">{h.total_rows}</td><td className="p-3 text-emerald-700">{h.accepted_rows}</td><td className="p-3 text-amber-700">{h.rejected_rows}</td><td className="p-3">{h.status}</td><td className="p-3"><button onClick={()=>void loadCorrections(h.id)} className="text-emerald-700 underline">Lihat koreksi</button></td></tr>)}</tbody></table>{!history.length&&<p className="p-6 text-center text-sm text-slate-500">Belum ada riwayat import.</p>}</div></section>}
  {tab==="CORRECTIONS"&&<section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4 font-semibold">Riwayat Hasil Pencocokan & Koreksi</div><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Baris</th><th className="p-3">Nama Asli</th><th className="p-3">Departemen</th><th className="p-3">NPK Hasil</th><th className="p-3">Status</th><th className="p-3">Catatan</th><th className="p-3">Waktu Koreksi</th></tr></thead><tbody className="divide-y divide-slate-100">{corrections.map(c=><tr key={c.id}><td className="p-3">{c.source_line}</td><td className="p-3">{c.source_name}</td><td className="p-3">{c.source_department}</td><td className="p-3">{c.matched_npk||"—"}</td><td className="p-3">{c.status}</td><td className="p-3">{c.correction_note||"—"}</td><td className="p-3">{c.corrected_at?new Date(c.corrected_at).toLocaleString("id-ID"):"—"}</td></tr>)}</tbody></table>{!corrections.length&&<p className="p-6 text-center text-sm text-slate-500">Belum ada riwayat koreksi.</p>}</section>}
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}</div>}
  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900"><strong>Catatan:</strong> Log scan yang sudah dicocokkan disimpan ke Supabase. Pembentukan otomatis Absensi Harian dari rangkaian scan masuk/pulang masih merupakan proses terpisah dan belum dilakukan oleh menu ini.</div>
 </div>;
}
function Stat({title,value}:{title:string;value:number}){return <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{title}</p><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></div>}
function Tab({active,onClick,children}:{active:boolean;onClick:()=>void;children:React.ReactNode}){return <button onClick={onClick} className={"border-b-2 px-3 py-2 text-sm font-medium "+(active?"border-emerald-700 text-emerald-800":"border-transparent text-slate-500")}>{children}</button>}
