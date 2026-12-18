"use client";

import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import { Upload, FileSpreadsheet, Download, CheckCircle2, AlertCircle, History, Save, UserRoundCheck, Plus, Pencil, Ban, X, Trash2 } from "lucide-react";

type Employee = { id:string; npk:string; full_name:string; department_id:string|null; departments?:{name:string}|null };
type RawRow = { sourceLine:number; department:string; name:string; deviceId:string; jam:string; statusText:string; locationId:string; pin:string; workCode:string; verifyCode:string; cardNo:string; scanAt:string|null; direction:"IN"|"OUT"|"UNKNOWN"; };
type RowStatus = "MATCHED"|"REVIEW"|"UNMATCHED";
type MatchRow = RawRow & { employeeId:string|null; npk:string|null; employeeName:string|null; status:RowStatus; reason:string; duplicate:boolean };
type ImportHistory = { id:string; file_name:string; imported_at:string; total_rows:number; accepted_rows:number; rejected_rows:number; status:string };
type Correction = { id:string; import_id:string; source_line:number; source_name:string; source_department:string; matched_employee_id:string|null; matched_npk:string|null; status:string; correction_note:string|null; corrected_at:string };
type FingerprintRawLog = {import_id:string;npk:string;scan_at:string;device_user_id:string|null;raw_payload:Record<string,unknown>|null};
type MachineMapping = {id:string;source_device:string;device_user_id:string;employee_id:string;effective_from:string;effective_to:string|null;is_active:boolean;notes:string|null;employee?:{npk:string;full_name:string}|null};

const MAX_SIZE=10*1024*1024;
const norm=(s:string)=>s.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("id-ID").replace(/[^a-z0-9]+/g," ").trim();
const exactName=(s:string)=>norm(s);
const escapeCsv=(s:string)=>'"'+s.replace(/"/g,'""')+'"';
function csvRows(text:string){
  const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/).filter(x=>x.trim());
  if(lines.length<2)throw new Error("File belum memiliki baris data.");
  const first=lines[0], delim=(first.match(/;/g)||[]).length>(first.match(/,/g)||[]).length?";":",";
  const parse=(line:string)=>{const out:string[]=[];let value="",quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(ch===delim&&!quoted){out.push(value.trim());value="";}else value+=ch;}out.push(value.trim());return out;};
  const headers=parse(lines[0]).map(x=>norm(x).replace(/\s/g,""));
  const aliases=[
    ["departemen","department"],["nama","name","namakaryawan"],["noid","id","nomorid"],
    ["tglwaktu","tanggalwaktu","tanggaljam","jam","waktu"],["status","keterangan"],
    ["lokasiid","lokasi","location"],["bagian","section","nopin","pin"],["kodekerja","workcode"],
    ["kodeverifikasi","verificationcode","verifycode"],["nokartu","cardno","cardnumber"]
  ];
  const indexes=aliases.map(a=>headers.findIndex(h=>a.includes(h)));
  if(indexes.slice(0,5).some(i=>i<0))throw new Error("Header file tidak sesuai. Kolom wajib: Departemen, Nama, No.ID, Tgl/Waktu, Status. Gunakan template Solution.");
  const get=(cells:string[],i:number)=>i<0?"":(cells[i]||"").trim();
  return lines.slice(1).map((line,i)=>{
    const cells=parse(line);const statusText=get(cells,indexes[4]);const ns=norm(statusText);
    const direction:RawRow["direction"]=ns.includes("masuk")||ns==="cin"?"IN":ns.includes("keluar")||ns==="cout"?"OUT":"UNKNOWN";
    return {sourceLine:i+2,department:get(cells,indexes[0]),name:get(cells,indexes[1]),deviceId:get(cells,indexes[2]),jam:get(cells,indexes[3]),statusText,locationId:get(cells,indexes[5]),pin:get(cells,indexes[6]),workCode:get(cells,indexes[7]),verifyCode:get(cells,indexes[8]),cardNo:get(cells,indexes[9]),direction,scanAt:null};
  });
}
function parseJam(jam:string,workDate:string):string|null{
  const s=jam.trim(); if(!s)return null;
  const localDateTime=(y:number,mo:number,d:number,h:number,mi:number,se:number)=>{
    const value=new Date(y,mo-1,d,h,mi,se,0);
    if(value.getFullYear()!==y||value.getMonth()!==mo-1||value.getDate()!==d||value.getHours()!==h||value.getMinutes()!==mi||value.getSeconds()!==se)return null;
    return value.toISOString();
  };
  // Solution export: dd/mm/yyyy HH.MM.SS (also accept HH:MM:SS).
  const dateMatch=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\s+(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?$/);
  if(dateMatch)return localDateTime(+dateMatch[3],+dateMatch[2],+dateMatch[1],+dateMatch[4],+dateMatch[5],+(dateMatch[6]||0));
  const isoMatch=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?$/);
  if(isoMatch)return localDateTime(+isoMatch[1],+isoMatch[2],+isoMatch[3],+isoMatch[4],+isoMatch[5],+(isoMatch[6]||0));
  const timeMatch=s.match(/^(\d{1,2})[.:]([0-5]\d)(?:[.:]([0-5]\d))?$/);
  if(!timeMatch||!workDate)return null;
  const [year,month,day]=workDate.split("-").map(Number);
  return localDateTime(year,month,day,+timeMatch[1],+timeMatch[2],+(timeMatch[3]||0));
}
function excelSerialToIso(value:number):string|null{
  if(!Number.isFinite(value))return null;
  const d=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);
  const fraction=value-Math.floor(value);const seconds=Math.round(fraction*86400);
  d.setUTCHours(0,0,0,0);d.setUTCSeconds(seconds);
  return d.toISOString();
}
async function templateXlsx(){
  const XLSX=await import("xlsx");
  const headers=["Departemen","Nama","No.ID","Tgl/Waktu","Status","Lokasi ID","Bagian","Kode Kerja","Kode Verifikasi","No.Kartu"];
  const sample=["PPIC WAREHOUSE","Contoh Nama Karyawan","349","29/10/2026 08.00.05","C/Masuk","1","BAGIAN PRODUKSI","0","Sidik Jari",""];
  const ws=XLSX.utils.aoa_to_sheet([headers,sample]);
  ws["!cols"]=[
    {wch:24},{wch:30},{wch:12},{wch:23},{wch:16},
    {wch:14},{wch:22},{wch:14},{wch:20},{wch:18}
  ];
  ws["!freeze"]={xSplit:0,ySplit:1,topLeftCell:"A2",activePane:"bottomLeft",state:"frozen"};
  ws["!autofilter"]={ref:"A1:J2"};
  const guide=XLSX.utils.aoa_to_sheet([
    ["PETUNJUK TEMPLATE FINGERPRINT SOLUTION"],
    ["Gunakan susunan kolom pada sheet Template Fingerprint."],
    ["Departemen: nama departemen sesuai Master Data Karyawan."],
    ["Nama: nama karyawan sesuai Master Data Karyawan."],
    ["No.ID: nomor identitas yang tercatat pada mesin fingerprint."],
    ["Tgl/Waktu: tanggal dan waktu scan; contoh 29/10/2026 08.00.05."],
    ["Status: gunakan nilai dari mesin, misalnya C/Masuk atau C/Keluar."],
    ["Lokasi ID: kode lokasi pada mesin fingerprint."],
    ["Bagian: menggantikan kolom No.PIN pada template sebelumnya."],
    ["Kode Kerja, Kode Verifikasi, dan No.Kartu: isi sesuai nilai ekspor mesin."],
    ["Jangan mengubah nama kepala kolom agar sistem dapat membaca file."],
    ["File asli dari mesin Solution dengan susunan kolom yang sama juga dapat diimpor."]
  ]);
  guide["!cols"]=[{wch:110}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,"Template Fingerprint");
  XLSX.utils.book_append_sheet(wb,guide,"Petunjuk");
  XLSX.writeFile(wb,"template-fingerprint-solution.xlsx");
}

async function digest(file:File){const b=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("");}
function errMsg(e:unknown){return e&&typeof e==="object"&&"message" in e?String((e as {message:unknown}).message):"Terjadi kesalahan.";}

export function FingerprintImport(){
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [machineMappings,setMachineMappings]=useState<MachineMapping[]>([]);
 const [preview,setPreview]=useState<MatchRow[]>([]);
 const [history,setHistory]=useState<ImportHistory[]>([]);
 const [corrections,setCorrections]=useState<Correction[]>([]);
 const [fingerprintLogs,setFingerprintLogs]=useState<FingerprintRawLog[]>([]);
 const [file,setFile]=useState<File|null>(null);
 const [busy,setBusy]=useState(false); const [loading,setLoading]=useState(true);
 const [error,setError]=useState(""); const [notice,setNotice]=useState("");
 const [filter,setFilter]=useState<"ALL"|"MATCHED"|"REVIEW"|"UNMATCHED">("ALL");
 const [selectedHistory,setSelectedHistory]=useState<string>("");
 const [deletingHistoryId,setDeletingHistoryId]=useState<string|null>(null);
 const [manual,setManual]=useState<Record<number,string>>({});
 const [notes,setNotes]=useState<Record<number,string>>({});
 const [tab,setTab]=useState<"IMPORT"|"MAPPINGS"|"HISTORY"|"CORRECTIONS">("IMPORT");
 const [mappingId,setMappingId]=useState<string|null>(null);
 const [mappingDeviceId,setMappingDeviceId]=useState("");
 const [mappingEmployeeId,setMappingEmployeeId]=useState("");
 const [mappingStart,setMappingStart]=useState(new Date().toISOString().slice(0,10));
 const [mappingEnd,setMappingEnd]=useState("");
 const [mappingNotes,setMappingNotes]=useState("");
 const [mappingFile,setMappingFile]=useState<File|null>(null);
 const [mappingPreview,setMappingPreview]=useState<Array<{row:number;deviceId:string;npk:string;employeeId:string|null;employeeName:string|null;start:string;end:string|null;notes:string;status:"READY"|"ERROR";reason:string}>>([]);
 const [mappingImportSummary,setMappingImportSummary]=useState("");
 const [workDate,setWorkDate]=useState("");

 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Silakan login sebagai Super Admin atau HRD.");
   const {data:profile,error:pErr}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pErr)throw pErr;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Menu ini hanya untuk Super Admin dan HRD.");
   const [e,h,c,m,raw]=await Promise.all([
    db.from("employees").select("id,npk,full_name,department_id,departments(name)").eq("employment_status","ACTIVE").order("full_name"),
    db.from("attendance_imports").select("id,file_name,imported_at,total_rows,accepted_rows,rejected_rows,status").order("imported_at",{ascending:false}).limit(50),
    db.from("attendance_import_corrections").select("*").order("corrected_at",{ascending:false}).limit(200),
    db.from("fingerprint_employee_mappings").select("id,source_device,device_user_id,employee_id,effective_from,effective_to,is_active,notes,employee:employees(npk,full_name)").eq("source_device","SOLUTION").order("is_active",{ascending:false}).order("device_user_id"),
     db.from("attendance_raw_logs").select("import_id,npk,scan_at,device_user_id,raw_payload").order("scan_at",{ascending:false}).limit(5000)
   ]);
   if(e.error)throw e.error;if(h.error)throw h.error;
   if(m.error)throw new Error("Pemetaan ID mesin belum tersedia. Jalankan migration 028_fingerprint_employee_mappings.sql. Detail: "+m.error.message);
   setEmployees((e.data||[]) as unknown as Employee[]);setHistory((h.data||[]) as ImportHistory[]);
   const mappingRows=(m.data||[]) as Array<Omit<MachineMapping,"employee">&{employee?:MachineMapping["employee"]|NonNullable<MachineMapping["employee"]>[]|null}>;
    setMachineMappings(mappingRows.map(row=>({...row,employee:Array.isArray(row.employee)?row.employee[0]||null:row.employee||null})));
   if(c.error){setCorrections([]);setNotice("Tabel riwayat koreksi belum tersedia. Terapkan migration 012 di Supabase SQL Editor.");}else setCorrections((c.data||[]) as Correction[]);
    if(raw.error){setFingerprintLogs([]);}else setFingerprintLogs((raw.data||[]) as FingerprintRawLog[]);
  }catch(e){setError(errMsg(e));}finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);

 function matchRows(rows:ReturnType<typeof csvRows>){
  const seen=new Set<string>();
  return rows.map(r=>{
   const timestamp=parseJam(r.jam,workDate);
   const sourceName=exactName(r.name);
   // Pencocokan identitas hanya menggunakan nama pada file dan Master Data Karyawan.
   const candidates=sourceName?employees.filter(e=>exactName(e.full_name)===sourceName):[];
   let person:Employee|undefined;
   let status:RowStatus="UNMATCHED";
   let reason="Nama dari file tidak ditemukan pada Master Data Karyawan.";
   if(candidates.length===1){
    person=candidates[0];
    status="MATCHED";
    reason="Nama cocok dengan Master Data Karyawan (abaikan kapitalisasi dan spasi berlebih).";
   }else if(candidates.length>1){
    status="REVIEW";
    reason="Nama sama ditemukan pada lebih dari satu karyawan. HRD harus memilih karyawan yang benar.";
   }
   if(!timestamp){status="REVIEW";reason="Format Tgl/Waktu tidak valid.";}
   else if(r.direction==="UNKNOWN"){status="REVIEW";reason="Status scan tidak dikenali. Validasi kode Masuk/Keluar terlebih dahulu.";}
   const key=(person?.id||"")+"|"+(timestamp||"");
   const duplicate=!!person&&seen.has(key);
   if(person&&key)seen.add(key);
   if(duplicate){status="REVIEW";reason="Duplikat scan untuk karyawan dan waktu yang sama pada file ini.";}
   return {...r,signature:r.department+"|"+r.name+"|"+r.deviceId+"|"+r.jam+"|"+r.statusText,scanAt:timestamp,employeeId:person?.id||null,npk:person?.npk||null,employeeName:person?.full_name||null,status,reason,duplicate};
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
    const groups=[["departemen","department"],["nama","name","namakaryawan"],["noid","id","nomorid"],["tglwaktu","tanggalwaktu","tanggaljam","jam","waktu"],["status","keterangan"],["lokasiid","lokasi","location"],["bagian","section","nopin","pin"],["kodekerja","workcode"],["kodeverifikasi","verificationcode","verifycode"],["nokartu","cardno","cardnumber"]];
    const indexes=groups.map(a=>normalized.findIndex(k=>a.includes(k)));
    if(indexes.slice(0,5).some(i=>i<0))throw new Error("Header file tidak sesuai. Kolom wajib: Departemen, Nama, No.ID, Tgl/Waktu, Status.");
    rows=raw.map((r,i)=>{
      const get=(index:number)=>index<0?"":String(r[keys[index]]??"");
      const statusText=get(indexes[4]);const ns=norm(statusText);
      const direction:RawRow["direction"]=ns.includes("masuk")||ns==="cin"?"IN":ns.includes("keluar")||ns==="cout"?"OUT":"UNKNOWN";
      return {sourceLine:i+2,department:get(indexes[0]),name:get(indexes[1]),deviceId:get(indexes[2]),jam:get(indexes[3]),statusText,locationId:get(indexes[5]),pin:get(indexes[6]),workCode:get(indexes[7]),verifyCode:get(indexes[8]),cardNo:get(indexes[9]),direction,scanAt:null};
    });
   }
   setPreview(matchRows(rows));
  }catch(e){setError(errMsg(e));}finally{setBusy(false);}
 }
 function setManualMatch(line:number,id:string){
  const emp=employees.find(e=>e.id===id);
  setManual(current=>{const next={...current};if(id)next[line]=id;else delete next[line];return next;});
  setPreview(old=>old.map(r=>{
   if(r.sourceLine!==line)return r;
   if(!emp)return {...r,employeeId:null,npk:null,employeeName:null,status:"UNMATCHED",reason:"Belum dicocokkan.",duplicate:false};
   const exact=!!exactName(r.name)&&exactName(emp.full_name)===exactName(r.name);
   const duplicate=old.some(other=>other.sourceLine!==line&&other.employeeId===emp.id&&other.scanAt===r.scanAt);
   const canMatch=exact&&!!r.scanAt&&r.direction!=="UNKNOWN"&&!duplicate;
   const reason=canMatch?"Nama cocok dengan Master Data Karyawan dan dikonfirmasi manual HRD.":!exact?"Nama dari file ("+r.name+") berbeda dari nama karyawan pilihan ("+emp.full_name+"). Tidak dapat ditandai Cocok.":duplicate?"Duplikat scan untuk karyawan dan waktu yang sama.":!r.scanAt?"Waktu scan tidak valid.":"Status scan tidak dikenali.";
   return {...r,employeeId:emp.id,npk:emp.npk,employeeName:emp.full_name,status:canMatch?"MATCHED":"REVIEW",reason,duplicate};
  }));
 }
 const ready=preview.filter(r=>r.status==="MATCHED"&&r.employeeId&&r.scanAt&&!r.duplicate);
 const filtered=useMemo(()=>preview.filter(r=>filter==="ALL"||r.status===filter),[preview,filter]);
 async function save(){
  if(!file||!ready.length)return;
  const invalidReady=ready.filter(r=>{
   const employee=employees.find(e=>e.id===r.employeeId);
   if(!employee||!exactName(r.name)||exactName(employee.full_name)!==exactName(r.name)||!r.scanAt||r.direction==="UNKNOWN"||r.duplicate)return true;
   return false;
  });
  if(invalidReady.length){setError(invalidReady.length+" baris berstatus Cocok tetapi tidak lolos validasi akhir (nama, waktu, status scan, atau duplikasi). Semua baris tersebut ditahan.");return;}
  setBusy(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
   const hash=await digest(file);const {data:existing,error:dupeErr}=await db.from("attendance_imports").select("id").eq("file_hash",hash).maybeSingle();if(dupeErr)throw dupeErr;if(existing)throw new Error("File ini sudah pernah diimpor. Sistem mencegah import file yang sama.");
   const rejected=preview.length-ready.length;
   const {data:imp,error:impErr}=await db.from("attendance_imports").insert({file_name:file.name,file_hash:hash,source_device:"SOLUTION",imported_by:user.id,total_rows:preview.length,accepted_rows:ready.length,rejected_rows:rejected,status:"VALIDATED"}).select("id").single();if(impErr)throw impErr;
   const payload=ready.map(r=>({import_id:imp.id,npk:r.npk!,scan_at:r.scanAt!,device_user_id:r.deviceId||null,raw_payload:{departemen:r.department,nama:r.name,no_id:r.deviceId,lokasi_id:r.locationId,bagian:r.pin,kode_kerja:r.workCode,kode_verifikasi:r.verifyCode,no_kartu:r.cardNo,tgl_waktu:r.jam,status:r.statusText,direction:r.direction,source_line:r.sourceLine,matched_employee_id:r.employeeId}}));
   const {error:rawErr}=await db.from("attendance_raw_logs").upsert(payload,{onConflict:"import_id,npk,scan_at",ignoreDuplicates:true});if(rawErr){await db.from("attendance_imports").update({status:"FAILED"}).eq("id",imp.id);throw rawErr;}
   const correctionPayload=preview.map(r=>({import_id:imp.id,source_line:r.sourceLine,source_name:r.name,source_department:r.department,matched_employee_id:r.employeeId,matched_npk:r.npk,status:r.status,correction_note:(notes[r.sourceLine]||r.reason||"")+"\n[FINGERPRINT_META]"+JSON.stringify({scanAt:r.scanAt||null,rawTime:r.jam||null,statusText:r.statusText||null,direction:r.direction||"UNKNOWN",deviceId:r.deviceId||null}),corrected_by:user.id}));
   const {error:cErr}=await db.from("attendance_import_corrections").insert(correctionPayload);if(cErr)throw cErr;
   const {error:uErr}=await db.from("attendance_imports").update({status:"PROCESSED"}).eq("id",imp.id);if(uErr)throw uErr;
   setNotice("Import selesai. "+ready.length+" log tersimpan; "+rejected+" baris ditahan untuk perbaikan. Riwayat pencocokan disimpan.");setFile(null);setPreview([]);await load();
  }catch(e){setError(errMsg(e));}finally{setBusy(false);}
 }
 async function saveMapping(){
  const deviceId=mappingDeviceId.trim();
  if(!deviceId||!mappingEmployeeId||!mappingStart){setError("No.ID mesin, karyawan, dan tanggal mulai wajib diisi.");return;}
  if(mappingEnd&&mappingEnd<mappingStart){setError("Tanggal akhir tidak boleh lebih awal dari tanggal mulai.");return;}
  setBusy(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
   const {data:existingMappings,error:checkError}=await db.from("fingerprint_employee_mappings").select("id,effective_from,effective_to").eq("source_device","SOLUTION").eq("device_user_id",deviceId);
   if(checkError)throw checkError;
   const endLimit=mappingEnd||"9999-12-31";
   const overlaps=(existingMappings||[]).some(row=>row.id!==mappingId&&row.effective_from<=endLimit&&(!row.effective_to||row.effective_to>=mappingStart));
   if(overlaps)throw new Error("Rentang tanggal No.ID ini bertumpang tindih dengan pemetaan yang sudah ada. Periksa tanggal mulai dan tanggal akhir agar satu No.ID hanya terhubung ke satu karyawan pada tanggal yang sama.");
   const payload={source_device:"SOLUTION",device_user_id:deviceId,employee_id:mappingEmployeeId,effective_from:mappingStart,effective_to:mappingEnd||null,is_active:!mappingEnd,notes:mappingNotes.trim()||null,created_by:user.id,updated_at:new Date().toISOString()};
   if(mappingId){
    const {error:e}=await db.from("fingerprint_employee_mappings").update({device_user_id:deviceId,employee_id:mappingEmployeeId,effective_from:mappingStart,effective_to:mappingEnd||null,is_active:!mappingEnd,notes:mappingNotes.trim()||null,updated_at:new Date().toISOString()}).eq("id",mappingId);
    if(e)throw e;
    setNotice("Pemetaan ID mesin berhasil diperbarui.");
   }else{
    const {error:e}=await db.from("fingerprint_employee_mappings").insert(payload);
    if(e){if(e.code==="23505")throw new Error("No.ID mesin tersebut sudah memiliki pemetaan aktif. Edit pemetaan yang ada atau nonaktifkan dahulu.");throw e;}
    setNotice("Pemetaan ID mesin berhasil ditambahkan.");
   }
   resetMappingForm();await load();
  }catch(e){setError(errMsg(e));}finally{setBusy(false);}
 }
 async function downloadMappingTemplate(){
  const rows=[
   ["No.ID Mesin","NPK","Nama Karyawan","Berlaku Mulai","Berlaku Sampai","Catatan"],
   ["00125","M082321","AHMAD ROSADI","2026-12-14","","Plant 1"]
  ];
  const wb=XLSX.utils.book_new();
  const ws=XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"]=[{wch:18},{wch:16},{wch:28},{wch:18},{wch:18},{wch:30}];
  XLSX.utils.book_append_sheet(wb,ws,"Pemetaan ID");
  XLSX.writeFile(wb,"template-pemetaan-id-fingerprint.xlsx");
 }
 function parseMappingDate(value:unknown):string|null{
  if(value===null||value===undefined||value==="")return null;
  if(value instanceof Date&&!Number.isNaN(value.getTime()))return value.toISOString().slice(0,10);
  if(typeof value==="number"){
   const d=XLSX.SSF.parse_date_code(value);if(!d)return null;
   return new Date(Date.UTC(d.y,d.m-1,d.d)).toISOString().slice(0,10);
  }
  const raw=String(value).trim();
  if(/^\\d{4}-\\d{2}-\\d{2}$/.test(raw))return raw;
  const m=raw.match(/^(\\d{1,2})[\\/-](\\d{1,2})[\\/-](\\d{4})$/);
  if(m){const d=new Date(Date.UTC(Number(m[3]),Number(m[2])-1,Number(m[1])));if(d.getUTCFullYear()===Number(m[3])&&d.getUTCMonth()===Number(m[2])-1&&d.getUTCDate()===Number(m[1]))return d.toISOString().slice(0,10);}
  return null;
 }
 async function previewMappingFile(selected:File|null){
  setMappingFile(selected);setMappingPreview([]);setMappingImportSummary("");setError("");setNotice("");
  if(!selected)return;
  if(selected.size>MAX_SIZE){setError("Ukuran file maksimal 10 MB.");return;}
  try{
   const buffer=await selected.arrayBuffer();
   const wb=XLSX.read(buffer,{type:"array",cellDates:true});
   const ws=wb.Sheets[wb.SheetNames[0]];
   if(!ws)throw new Error("Sheet pertama tidak ditemukan.");
   const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(ws,{defval:"",raw:true});
   if(!rows.length)throw new Error("File tidak memiliki baris data.");
   const headerMap=new Map<string,string>();
   Object.keys(rows[0]).forEach(k=>headerMap.set(norm(k),k));
   const pick=(r:Record<string,unknown>,...keys:string[])=>{for(const k of keys){const actual=headerMap.get(norm(k));if(actual!==undefined&&r[actual]!==""&&r[actual]!==null)return r[actual];}return "";};
   const parsed=rows.map((r,i)=>{
    const deviceId=String(pick(r,"No.ID Mesin","No ID Mesin","No.ID","Device User ID")).trim();
    const npk=String(pick(r,"NPK","Kode Karyawan")).trim().toUpperCase();
    const start=parseMappingDate(pick(r,"Berlaku Mulai","Tanggal Mulai","Effective From"));
    const endRaw=pick(r,"Berlaku Sampai","Tanggal Akhir","Effective To");
    const end=endRaw===""?null:parseMappingDate(endRaw);
    const notes=String(pick(r,"Catatan","Keterangan")).trim();
    const employee=employees.find(e=>e.npk.trim().toUpperCase()===npk);
    let reason="";
    if(!deviceId)reason="No.ID Mesin wajib diisi.";
    else if(!npk)reason="NPK wajib diisi.";
    else if(!employee)reason="NPK tidak ditemukan pada Master Data Karyawan aktif.";
    else if(!start)reason="Berlaku Mulai wajib diisi dengan tanggal yang valid.";
    else if(endRaw!==""&&!end)reason="Berlaku Sampai tidak valid.";
    else if(end&&start&&end<start)reason="Tanggal akhir lebih awal dari tanggal mulai.";
    return {row:i+2,deviceId,npk,employeeId:employee?.id||null,employeeName:employee?.full_name||null,start:start||"",end,notes,status:reason?"ERROR" as const:"READY" as const,reason};
   });
   const idGroups=new Map<string,typeof parsed>();
   parsed.forEach(row=>{const key=row.deviceId+"|"+(row.start||"");const group=idGroups.get(key)||[];group.push(row);idGroups.set(key,group);});
   parsed.forEach(row=>{if(row.status==="READY"&&(idGroups.get(row.deviceId+"|"+row.start)?.length||0)>1){row.status="ERROR";row.reason="No.ID dan tanggal mulai yang sama muncul lebih dari sekali dalam file.";row.employeeId=null;}});
   const existing=machineMappings;
   parsed.forEach(row=>{
    if(row.status!=="READY")return;
    const endLimit=row.end||"9999-12-31";
    const overlap=existing.some(m=>m.device_user_id.trim()===row.deviceId&&m.effective_from<=endLimit&&(!m.effective_to||m.effective_to>=row.start));
    if(overlap){row.status="ERROR";row.reason="Periode bertabrakan dengan pemetaan yang sudah tersimpan; edit/nonaktifkan pemetaan lama terlebih dahulu.";}
   });
   // Also guard overlaps between rows within this upload, including distinct start dates.
   for(let i=0;i<parsed.length;i++){
    const a=parsed[i];if(a.status!=="READY")continue;
    for(let j=i+1;j<parsed.length;j++){
     const b=parsed[j];if(b.status!=="READY"||a.deviceId!==b.deviceId)continue;
     const aEnd=a.end||"9999-12-31",bEnd=b.end||"9999-12-31";
     if(a.start<=bEnd&&b.start<=aEnd){a.status="ERROR";a.reason="Periode bertabrakan dengan baris "+b.row+" dalam file.";b.status="ERROR";b.reason="Periode bertabrakan dengan baris "+a.row+" dalam file.";}
    }
   }
   setMappingPreview(parsed);
   setMappingImportSummary(parsed.filter(x=>x.status==="READY").length+" baris siap diimpor · "+parsed.filter(x=>x.status==="ERROR").length+" baris perlu diperbaiki.");
  }catch(e){setError(errMsg(e));}
 }
 async function importMappingFile(){
  const ready=mappingPreview.filter(x=>x.status==="READY"&&x.employeeId);
  if(!ready.length)return;
  setBusy(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
   const payload=ready.map(r=>({source_device:"SOLUTION",device_user_id:r.deviceId,employee_id:r.employeeId!,effective_from:r.start,effective_to:r.end,is_active:!r.end,notes:r.notes||null,created_by:user.id,updated_at:new Date().toISOString()}));
   const {error:e}=await db.from("fingerprint_employee_mappings").insert(payload);
   if(e){if(e.code==="23P01"||e.code==="23505")throw new Error("Import ditolak karena ada No.ID atau periode yang bertabrakan. Periksa daftar kesalahan dan data yang sudah tersimpan.");throw e;}
   setNotice("Import pemetaan berhasil: "+ready.length+" baris ditambahkan. "+(mappingPreview.length-ready.length)+" baris tidak diimpor.");
   setMappingFile(null);setMappingPreview([]);setMappingImportSummary("");await load();
  }catch(e){setError(errMsg(e));}finally{setBusy(false);}
 }
 function resetMappingForm(){
  setMappingId(null);setMappingDeviceId("");setMappingEmployeeId("");setMappingStart(new Date().toISOString().slice(0,10));setMappingEnd("");setMappingNotes("");
 }
 function editMapping(m:MachineMapping){
  setMappingId(m.id);setMappingDeviceId(m.device_user_id);setMappingEmployeeId(m.employee_id);setMappingStart(m.effective_from);setMappingEnd(m.effective_to||"");setMappingNotes(m.notes||"");setTab("MAPPINGS");setError("");setNotice("");
 }
 async function deactivateMapping(m:MachineMapping){
  if(!window.confirm("Nonaktifkan pemetaan ID mesin "+m.device_user_id+" untuk "+(m.employee?.full_name||"karyawan ini")+"?"))return;
  setBusy(true);setError("");setNotice("");
  try{
   const db=createClient();const {error:e}=await db.from("fingerprint_employee_mappings").update({is_active:false,effective_to:new Date().toISOString().slice(0,10),updated_at:new Date().toISOString()}).eq("id",m.id);
   if(e)throw e;setNotice("Pemetaan berhasil dinonaktifkan.");await load();
  }catch(e){setError(errMsg(e));}finally{setBusy(false);}
 }
 async function deleteImportBatch(item:ImportHistory){
  const confirmText=[
   "Hapus batch import fingerprint ini?",
   "",
   "Nama file: "+item.file_name,
   "Waktu import: "+new Date(item.imported_at).toLocaleString("id-ID"),
   "Total baris: "+item.total_rows,
   "Diterima: "+item.accepted_rows,
   "Ditahan: "+item.rejected_rows,
   "",
   "Penghapusan hanya berlaku untuk import_id ini. Batch lain dengan nama file sama tidak akan terhapus.",
   "Batch yang sudah dipakai sebagai sumber lembur atau absensi terverifikasi akan ditolak oleh database.",
   "",
   "Lanjutkan?"
  ].join("\\n");
  if(!window.confirm(confirmText))return;
  setDeletingHistoryId(item.id);setError("");setNotice("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();
   if(authError)throw authError;
   if(!user)throw new Error("Sesi login berakhir.");
   const {data,error:deleteError}=await db.rpc("delete_attendance_import_batch",{p_import_id:item.id});
   if(deleteError)throw deleteError;
   const result=data as {deleted_raw_logs?:number;deleted_corrections?:number;file_name?:string}|null;
   setNotice("Batch import berhasil dihapus: "+item.file_name+". "+(result?.deleted_raw_logs??0)+" raw log dan "+(result?.deleted_corrections??0)+" riwayat koreksi dihapus. Audit penghapusan tersimpan.");
   if(selectedHistory===item.id){setSelectedHistory("");setCorrections([]);if(tab==="CORRECTIONS")setTab("HISTORY");}
   await load();
  }catch(e){
   setError(errMsg(e));
  }finally{
   setDeletingHistoryId(null);
  }
 }
 async function loadCorrections(id:string){
  setSelectedHistory(id);setTab("CORRECTIONS");setError("");setNotice("");
  try{const db=createClient();const {data,error:e}=await db.from("attendance_import_corrections").select("*").eq("import_id",id).order("source_line");if(e)throw e;setCorrections((data||[]) as Correction[]);if(!(data||[]).length)setNotice("Belum ada catatan koreksi untuk file import ini.");}
  catch(e){setError(errMsg(e));}
 }
 return <div className="space-y-6">
  <header className="flex flex-col gap-2"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Import Fingerprint</h1><p className="mt-2 max-w-3xl text-sm text-slate-500">Unggah file mesin Solution. Pencocokan karyawan dilakukan otomatis berdasarkan nama pada Master Data Karyawan; No.ID dan departemen tidak menjadi syarat pencocokan.</p></div></header>
  <nav className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2"><Tab active={tab==="IMPORT"} onClick={()=>setTab("IMPORT")}>Import & Pencocokan</Tab><Tab active={tab==="MAPPINGS"} onClick={()=>{setTab("MAPPINGS");resetMappingForm();}}>Pemetaan ID Mesin</Tab><Tab active={tab==="HISTORY"} onClick={()=>setTab("HISTORY")}>Riwayat Import</Tab><Tab active={tab==="CORRECTIONS"} onClick={()=>setTab("CORRECTIONS")}>Riwayat Koreksi</Tab></nav>
  <div className="flex justify-end"><button onClick={templateXlsx} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"><Download size={16}/> Unduh Template Excel</button></div>
  <div className="grid gap-3 sm:grid-cols-3"><Stat title="Riwayat Import" value={history.length}/><Stat title="Baris Cocok" value={preview.filter(r=>r.status==="MATCHED").length}/><Stat title="Perlu Pemeriksaan / Belum Cocok" value={preview.filter(r=>r.status!=="MATCHED").length}/></div>

  {tab==="MAPPINGS"&&<section className="space-y-4">
   <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">{mappingId?"Ubah Pemetaan ID Mesin":"Tambah Pemetaan ID Mesin"}</h2><p className="mt-1 text-xs text-slate-500">Hubungkan No.ID pada mesin Solution dengan NPK karyawan. Satu ID mesin hanya boleh memiliki satu pemetaan aktif.</p></div><button type="button" onClick={resetMappingForm} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50" title="Kosongkan form"><X size={16}/></button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
     <label className="text-xs font-medium text-slate-600">No.ID Mesin Solution *<input value={mappingDeviceId} onChange={e=>setMappingDeviceId(e.target.value)} placeholder="Contoh: 349" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label>
     <label className="text-xs font-medium text-slate-600">Karyawan / NPK *<select value={mappingEmployeeId} onChange={e=>setMappingEmployeeId(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="">Pilih karyawan</option>{employees.map(e=><option key={e.id} value={e.id}>{e.npk} · {e.full_name}</option>)}</select></label>
     <label className="text-xs font-medium text-slate-600">Berlaku Mulai *<input type="date" value={mappingStart} onChange={e=>setMappingStart(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label>
     <label className="text-xs font-medium text-slate-600">Berlaku Sampai (kosong = aktif)<input type="date" value={mappingEnd} onChange={e=>setMappingEnd(e.target.value)} min={mappingStart} className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label>
     <label className="text-xs font-medium text-slate-600 sm:col-span-2">Catatan (opsional)<input value={mappingNotes} onChange={e=>setMappingNotes(e.target.value)} placeholder="Contoh: Mesin Plant 1 / pergantian kartu" className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm"/></label>
    </div>
    <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={()=>void saveMapping()} disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{busy?"Menyimpan...":mappingId?"Simpan Perubahan":"Tambah Pemetaan"}</button>{mappingId&&<button type="button" onClick={resetMappingForm} className="h-10 rounded-xl border border-slate-200 px-4 text-sm text-slate-600">Batal Edit</button>}</div>
   </div>
   <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold text-slate-900">Import Pemetaan dari Excel</h3><p className="mt-1 text-xs text-slate-500">Gunakan template. Kolom wajib: No.ID Mesin, NPK, dan Berlaku Mulai. NPK harus terdaftar aktif.</p></div><button type="button" onClick={()=>void downloadMappingTemplate()} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-medium"><Download size={14}/> Unduh Template</button></div>
    <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center hover:border-emerald-500"><FileSpreadsheet size={24} className="text-emerald-700"/><span className="mt-2 text-sm font-semibold text-slate-800">{mappingFile?mappingFile.name:"Pilih file Excel pemetaan"}</span><span className="mt-1 text-xs text-slate-500">.xlsx atau .xls · Maksimum 10 MB</span><input type="file" accept=".xlsx,.xls" className="hidden" onChange={e=>void previewMappingFile(e.target.files?.[0]||null)}/></label>
    {mappingImportSummary&&<p className="mt-3 text-sm font-medium text-slate-700">{mappingImportSummary}</p>}
    {mappingPreview.length>0&&<div className="mt-4 space-y-3"><div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[850px] text-left text-xs"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-2">Baris</th><th className="p-2">No.ID</th><th className="p-2">NPK</th><th className="p-2">Nama Karyawan</th><th className="p-2">Berlaku Mulai</th><th className="p-2">Berlaku Sampai</th><th className="p-2">Validasi</th></tr></thead><tbody className="divide-y divide-slate-100">{mappingPreview.map(r=><tr key={r.row}><td className="p-2">{r.row}</td><td className="p-2">{r.deviceId||"—"}</td><td className="p-2">{r.npk||"—"}</td><td className="p-2">{r.employeeName||"—"}</td><td className="p-2">{r.start||"—"}</td><td className="p-2">{r.end||"Aktif"}</td><td className={"p-2 "+(r.status==="READY"?"text-emerald-700":"text-rose-700")}>{r.status==="READY"?"Siap diimpor":r.reason}</td></tr>)}</tbody></table></div><div className="flex flex-wrap gap-2"><button type="button" onClick={()=>void importMappingFile()} disabled={busy||!mappingPreview.some(x=>x.status==="READY")} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{busy?"Mengimpor...":"Import "+mappingPreview.filter(x=>x.status==="READY").length+" Baris Valid"}</button><button type="button" onClick={()=>{setMappingPreview([]);setMappingFile(null);setMappingImportSummary("");}} className="h-10 rounded-xl border border-slate-200 px-4 text-sm text-slate-600">Batalkan Pratinjau</button></div><p className="text-xs text-slate-500">Baris yang tidak valid tidak akan diimpor. Baris valid dapat diimpor setelah ditinjau. Proses akan ditolak oleh database bila terjadi benturan periode.</p></div>}
   </div>
   <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4"><h3 className="font-semibold text-slate-900">Daftar Pemetaan ID Mesin</h3><p className="mt-1 text-xs text-slate-500">{machineMappings.filter(m=>m.is_active).length} aktif · {machineMappings.filter(m=>!m.is_active).length} nonaktif</p></div><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">No.ID Mesin</th><th className="p-3">NPK</th><th className="p-3">Nama Karyawan</th><th className="p-3">Mulai</th><th className="p-3">Sampai</th><th className="p-3">Status</th><th className="p-3">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{machineMappings.map(m=><tr key={m.id}><td className="p-3 font-medium">{m.device_user_id}</td><td className="p-3">{m.employee?.npk||"—"}</td><td className="p-3">{m.employee?.full_name||"Tidak ditemukan"}</td><td className="p-3">{m.effective_from}</td><td className="p-3">{m.effective_to||"—"}</td><td className="p-3"><span className={m.is_active?"font-medium text-emerald-700":"text-slate-500"}>{m.is_active?"Aktif":"Nonaktif"}</span></td><td className="p-3"><div className="flex gap-2"><button type="button" onClick={()=>editMapping(m)} className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><Pencil size={13}/> Edit</button>{m.is_active&&<button type="button" disabled={busy} onClick={()=>void deactivateMapping(m)} className="inline-flex items-center gap-1 text-xs font-medium text-rose-700"><Ban size={13}/> Nonaktifkan</button>}</div></td></tr>)}</tbody></table>{!machineMappings.length&&<p className="p-6 text-center text-sm text-slate-500">Belum ada pemetaan ID mesin.</p>}</div></div>
  </section>}
  {tab==="IMPORT"&&<>
   <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">1. Pilih File Fingerprint</h2><p className="mt-1 text-xs text-slate-500">Format .xlsx, .xls, atau .csv · Maksimum 10 MB. Kolom sesuai ekspor Solution: Departemen, Nama, No.ID, Tgl/Waktu, Status, Lokasi ID, Bagian, Kode Kerja, Kode Verifikasi, No.Kartu.</p><label className="mt-4 block max-w-xs text-xs font-medium text-slate-600">Tanggal scan (hanya diperlukan jika waktu tidak memuat tanggal)<input type="date" value={workDate} onChange={e=>{setWorkDate(e.target.value);setPreview([]);}} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"/></label><label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-emerald-500"><Upload size={25} className="text-emerald-700"/><span className="mt-2 text-sm font-semibold text-slate-800">{file?file.name:"Pilih file dari perangkat"}</span><span className="mt-1 text-xs text-slate-500">Excel / CSV · Maksimum 10 MB</span><input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e=>void onFile(e.target.files?.[0]||null)}/></label>{busy&&<p className="mt-3 text-sm text-slate-500">Memproses dan mencocokkan data...</p>}</section>
   {preview.length>0&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">2. Pemeriksaan & Pencocokan</h2><p className="mt-1 text-xs text-slate-500">{ready.length} siap disimpan · {preview.length-ready.length} ditahan untuk pemeriksaan</p></div><div className="flex flex-wrap gap-2"><select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua Status</option><option value="MATCHED">Cocok</option><option value="REVIEW">Perlu Diperiksa</option><option value="UNMATCHED">Belum Cocok</option></select><button onClick={()=>void save()} disabled={!ready.length||busy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{busy?"Menyimpan...":"Simpan "+ready.length+" Baris Cocok"}</button></div></div><div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-3">Baris</th><th className="px-3 py-3">Departemen</th><th className="px-3 py-3">Nama dari File</th><th className="px-3 py-3">No.ID / Bagian</th><th className="px-3 py-3">Tgl/Waktu</th><th className="px-3 py-3">Status Scan</th><th className="px-3 py-3">Hasil Pencocokan</th><th className="px-3 py-3">Status / Koreksi</th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.slice(0,1000).map(r=><tr key={r.sourceLine}><td className="px-3 py-3">{r.sourceLine}</td><td className="px-3 py-3">{r.department}</td><td className="px-3 py-3 font-medium">{r.name}</td><td className="px-3 py-3">{r.deviceId} / {r.pin||"—"}</td><td className="px-3 py-3">{r.jam}</td><td className="px-3 py-3">{r.statusText==="C/Masuk"?"Masuk":r.statusText==="C/Keluar"?"Keluar":r.statusText}</td><td className="px-3 py-3"><select value={manual[r.sourceLine]??r.employeeId??""} onChange={e=>setManualMatch(r.sourceLine,e.target.value)} className="h-9 max-w-[270px] rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="">Pilih karyawan jika perlu koreksi</option>{employees.map(e=><option key={e.id} value={e.id}>{e.full_name} · {e.npk} · {e.departments?.name||"Tanpa departemen"}</option>)}</select><p className="mt-1 text-[11px] text-slate-500">{r.employeeName||"Belum dipetakan"} {r.npk?"· "+r.npk:""}</p></td><td className="px-3 py-3"><span className={r.status==="MATCHED"?"font-medium text-emerald-700":r.status==="REVIEW"?"font-medium text-amber-700":"font-medium text-rose-700"}>{r.status==="MATCHED"?"Cocok":r.status==="REVIEW"?"Perlu Diperiksa":"Belum Cocok"}</span><p className="mt-1 max-w-[260px] text-[11px] text-slate-500">{r.reason}</p><input value={notes[r.sourceLine]??""} onChange={e=>setNotes(x=>({...x,[r.sourceLine]:e.target.value}))} placeholder="Catatan koreksi (opsional)" className="mt-1 h-8 w-full rounded-lg border border-slate-200 px-2 text-xs"/></td></tr>)}</tbody></table>{filtered.length>1000&&<p className="p-3 text-xs text-slate-500">Tampilan dibatasi 1.000 baris.</p>}</div><p className="border-t border-slate-100 p-3 text-xs text-slate-500">Baris dengan nama yang cocok otomatis dapat disimpan. Nama yang tidak ditemukan atau terdaftar lebih dari satu kali perlu diperiksa dan dipilih manual. No.ID dan departemen hanya menjadi informasi tambahan, bukan syarat pencocokan.</p></section>}
  </>}
  {tab==="HISTORY"&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4 font-semibold">Riwayat Import</div><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Nama File</th><th className="p-3">Waktu</th><th className="p-3">Total</th><th className="p-3">Diterima</th><th className="p-3">Ditahan</th><th className="p-3">Status</th><th className="p-3">Detail</th><th className="p-3">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{history.map(h=><tr key={h.id}><td className="p-3">{h.file_name}</td><td className="p-3">{new Date(h.imported_at).toLocaleString("id-ID")}</td><td className="p-3">{h.total_rows}</td><td className="p-3 text-emerald-700">{h.accepted_rows}</td><td className="p-3 text-amber-700">{h.rejected_rows}</td><td className="p-3">{h.status}</td><td className="p-3"><button onClick={()=>void loadCorrections(h.id)} className="inline-flex items-center rounded-lg border border-emerald-200 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50">Lihat koreksi</button></td><td className="p-3"><button type="button" onClick={()=>void deleteImportBatch(h)} disabled={busy||deletingHistoryId!==null} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"><Trash2 size={13}/>{deletingHistoryId===h.id?"Menghapus...":"Hapus"}</button></td></tr>)}</tbody></table>{!history.length&&<p className="p-6 text-center text-sm text-slate-500">Belum ada riwayat import.</p>}</div></section>}
  {tab==="CORRECTIONS"&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4"><div><h2 className="font-semibold">Riwayat Hasil Pencocokan & Koreksi</h2><p className="mt-1 text-xs text-slate-500">{selectedHistory?("Menampilkan rincian file: "+(history.find(h=>h.id===selectedHistory)?.file_name||selectedHistory)):"Menampilkan seluruh koreksi import"}</p></div><div className="flex gap-2"><button type="button" onClick={()=>{setSelectedHistory("");void load();}} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">Semua Import</button><button type="button" onClick={()=>setTab("HISTORY")} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">Kembali ke Riwayat Import</button></div></div><div className="overflow-x-auto"><table className="w-full min-w-[1250px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Baris</th><th className="p-3">Nama Asli</th><th className="p-3">Departemen</th><th className="p-3">NPK Hasil</th><th className="p-3">Keterangan Fingerprint</th><th className="p-3">No.ID Mesin</th><th className="p-3">Status</th><th className="p-3">Catatan Koreksi / Hasil</th><th className="p-3">Waktu Koreksi</th></tr></thead><tbody className="divide-y divide-slate-100">{corrections.map(item=>{const raw=fingerprintLogs.find(log=>log.import_id===item.import_id&&Number((log.raw_payload||{}).source_line)===item.source_line);const note=item.correction_note||"";const marker=note.match(/\[FINGERPRINT_META\](\{.*\})$/);let meta:Record<string,unknown>={};try{if(marker)meta=JSON.parse(marker[1]);}catch{}const statusText=String(raw?.raw_payload?.status??meta.statusText??"");const direction=String(raw?.raw_payload?.direction??meta.direction??"UNKNOWN");const scanAt=raw?.scan_at??(typeof meta.scanAt==="string"?meta.scanAt:null);const scanLabel=scanAt?new Date(scanAt).toLocaleString("id-ID"):(String(meta.rawTime||"Tidak tersedia"));const directionLabel=direction==="IN"?"Masuk":direction==="OUT"?"Keluar":statusText||"Tidak dikenali";const deviceId=raw?.device_user_id??String(raw?.raw_payload?.no_id??meta.deviceId??"—");const cleanNote=note.replace(new RegExp("\\n\\[FINGERPRINT_META\\]\\{.*\\}$"),"");return <tr key={item.id}><td className="p-3">{item.source_line}</td><td className="p-3">{item.source_name}</td><td className="p-3">{item.source_department}</td><td className="p-3">{item.matched_npk||"—"}</td><td className="whitespace-nowrap p-3"><div className="font-medium">{scanLabel}</div><div className="mt-1 text-xs text-slate-500">{directionLabel}</div></td><td className="p-3">{deviceId}</td><td className="p-3"><span className={"rounded-full px-2 py-1 text-xs "+(item.status==="MATCHED"?"bg-emerald-50 text-emerald-700":item.status==="REVIEW"?"bg-amber-50 text-amber-700":"bg-rose-50 text-rose-700")}>{item.status}</span></td><td className="max-w-md whitespace-normal p-3">{cleanNote||"—"}</td><td className="whitespace-nowrap p-3">{item.corrected_at?new Date(item.corrected_at).toLocaleString("id-ID"):"—"}</td></tr>})}</tbody></table>{!corrections.length&&<p className="p-6 text-center text-sm text-slate-500">{selectedHistory?"Tidak ada catatan untuk file import ini.":"Belum ada riwayat koreksi."}</p>}</div></section>}
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}{notice.startsWith("Import selesai.")&&<a href="/hrm-management-system/attendance/" className="ml-3 inline-flex font-semibold text-emerald-800 underline underline-offset-2">Lanjut ke Absensi Harian →</a>}</div>}
  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900"><strong>Alur setelah import:</strong> Log fingerprint yang sudah dicocokkan tersimpan sebagai data mentah. Buka Absensi Harian, pilih rentang tanggal, klik <strong>Bentuk Draft Absensi</strong>, periksa hasil pasangan scan dan shift, lalu simpan draft. Jadwal kerja/shift harus tersedia; jadwal OFF dan catatan sakit yang disetujui akan dikecualikan dari pembentukan kehadiran otomatis. Draft tetap belum diverifikasi sampai diperiksa HRD.</div>
 </div>;
}
function Stat({title,value}:{title:string;value:number}){return <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{title}</p><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></div>}
function Tab({active,onClick,children}:{active:boolean;onClick:()=>void;children:React.ReactNode}){return <button type="button" onClick={onClick} className={"min-h-10 rounded-lg px-3 py-2 text-sm font-medium transition-colors "+(active?"bg-[#176044] text-white shadow-sm":"bg-transparent text-slate-600 hover:bg-slate-100")}>{children}</button>}
