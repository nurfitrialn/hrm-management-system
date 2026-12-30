"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { classifyFingerprintDay } from "@/lib/fingerprint-off-day.mjs";
import { CalendarClock, RefreshCw, Save, Trash2, AlertCircle, CheckCircle2, Users, CalendarDays, Fingerprint, Search } from "lucide-react";

type Employee = { id:string; npk:string; full_name:string; department_id:string|null; position_id:string|null; placement:string|null; employment_type:string|null; positions?:{name:string}|{name:string}[]|null };
type ScheduleStatus = "SCHEDULED"|"DAY_OFF"|"HOLIDAY";
type DetectionRow = {key:string;employee:Employee;date:string;scheduleId:string|null;scheduleStatus:ScheduleStatus|"UNASSIGNED";scanCount:number;mappingIssue:string|null;reviewStatus:string|null};
type FingerprintMapping = {device_user_id:string;employee_id:string;effective_from:string;effective_to:string|null;is_active:boolean};
type RawFingerprint = {id:string;npk:string|null;device_user_id:string|null;scan_at:string;raw_payload:Record<string,unknown>|null};
type Department = { id:string; name:string };
type OffRow = { id:string; employee_id:string; work_date:string; notes:string|null; schedule_status:string };
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
function currentPayrollPeriod(){
 const now=new Date(today()+"T00:00:00Z");const year=now.getUTCFullYear(),month=now.getUTCMonth(),day=now.getUTCDate();
 const startMonth=day>=29?month:month-1;
 const start=new Date(Date.UTC(year,startMonth,29));
 const end=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,28));
 const fmt=(d:Date)=>d.toISOString().slice(0,10);
 return {from:fmt(start),to:fmt(end)};
}
const errorText = (e:unknown) => e && typeof e==="object" && "message" in e ? String((e as {message:unknown}).message) : "Terjadi kesalahan.";

export function DayOffManagement(){
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [departments,setDepartments]=useState<Department[]>([]);
 const [rows,setRows]=useState<OffRow[]>([]);
 const [selected,setSelected]=useState<string[]>([]);
 const [selectedRows,setSelectedRows]=useState<string[]>([]);
 const [department,setDepartment]=useState("ALL");
 const [offDate,setOffDate]=useState(today());
 const [notes,setNotes]=useState("");
 const [from,setFrom]=useState(today().slice(0,8)+"01");
 const [to,setTo]=useState(today());
 const [search,setSearch]=useState("");
 const [listSearch,setListSearch]=useState("");
 const [listDepartment,setListDepartment]=useState("ALL");
 const [listPosition,setListPosition]=useState("ALL");
 const [listOffType,setListOffType]=useState("ALL");
 const [listWeekday,setListWeekday]=useState("ALL");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [activeTab,setActiveTab]=useState<"MANUAL"|"DETECTION">("MANUAL");
 const [position,setPosition]=useState("ALL");
 const [placement,setPlacement]=useState("ALL");
 const [detectionRows,setDetectionRows]=useState<DetectionRow[]>([]);
 const [detectionLoading,setDetectionLoading]=useState(false);
 const [detectionDone,setDetectionDone]=useState(false);
 const [detectionSearch,setDetectionSearch]=useState("");
 const [detectionStatus,setDetectionStatus]=useState("ALL");
 const [selectedCandidates,setSelectedCandidates]=useState<string[]>([]);
 const [reviewNotes,setReviewNotes]=useState("");
 const [mappingWarnings,setMappingWarnings]=useState<string[]>([]);

 async function fetchPagedRows<T=any>(buildPage:(from:number,to:number)=>any):Promise<T[]>{
  const result:T[]=[];const pageSize=1000;
  for(let from=0;from<50000;from+=pageSize){
   const {data,error}=await buildPage(from,from+pageSize-1);
   if(error)throw error;
   const page=(data||[]) as T[];result.push(...page);
   if(page.length<pageSize)return result;
  }
  throw new Error("Data melebihi 50.000 baris. Persempit rentang tanggal.");
 }



 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Silakan login terlebih dahulu.");
   const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(profileError)throw profileError;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Jadwal OFF hanya dapat dikelola Super Admin dan HRD.");
   const [er,dr,sr]=await Promise.all([
    db.from("employees").select("id,npk,full_name,department_id,position_id,placement,employment_type,positions(name)").eq("employment_status","ACTIVE").order("full_name"),
    db.from("departments").select("id,name").eq("is_active",true).order("name"),
    fetchPagedRows((start,end)=>db.from("work_schedules").select("id,employee_id,work_date,notes,schedule_status").eq("schedule_status","DAY_OFF").gte("work_date",from).lte("work_date",to).order("work_date").range(start,end))
   ]);
   if(er.error)throw er.error;if(dr.error)throw dr.error;
   setEmployees((er.data||[]) as Employee[]);setDepartments((dr.data||[]) as Department[]);setRows(sr as OffRow[]);setSelectedRows(old=>old.filter(id=>sr.some((r:any)=>r.id===id)));
  }catch(e){setError(errorText(e));}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[from,to]);

 const departmentMap=useMemo(()=>new Map(departments.map(d=>[d.id,d.name])),[departments]);
 const eligible=useMemo(()=>employees.filter(e=>(department==="ALL"||e.department_id===department)&&(position==="ALL"||e.position_id===position)&&(placement==="ALL"||(placement==="Plant 1"?String(e.placement||"").toLowerCase().includes("plant 1"):String(e.placement||"").toLowerCase().includes("plant 2")))&&(!search.trim()||(e.npk+" "+e.full_name).toLowerCase().includes(search.trim().toLowerCase()))),[employees,department,position,placement,search]);
 const employeeMap=useMemo(()=>new Map(employees.map(e=>[e.id,e])),[employees]);
 const listPositionOptions=useMemo(()=>Array.from(new Map(employees.filter((e):e is Employee & {position_id:string}=>Boolean(e.position_id)).filter(e=>listDepartment==="ALL"||e.department_id===listDepartment).map(e=>[e.position_id,Array.isArray(e.positions)?e.positions[0]?.name||"":e.positions?.name||""] as [string,string])).entries()).filter(([,name])=>!!name).sort((a,b)=>a[1].localeCompare(b[1])),[employees,listDepartment]);
 const filteredOffRows=useMemo(()=>{
  const query=listSearch.trim().toLocaleLowerCase("id-ID");
  return rows.filter(row=>{
   const employee=employeeMap.get(row.employee_id);if(!employee)return false;
   const pos=Array.isArray(employee.positions)?employee.positions[0]?.name||"":employee.positions?.name||"";
   const dept=departmentMap.get(employee.department_id||"")||"";
   const weekday=String(new Date(row.work_date+"T00:00:00Z").getUTCDay());
   const weekend=weekday==="0"||weekday==="6";
   if(listDepartment!=="ALL"&&employee.department_id!==listDepartment)return false;
   if(listPosition!=="ALL"&&employee.position_id!==listPosition)return false;
   if(listOffType==="DAY_OFF"&&!weekend)return false;
   if(listOffType==="WORKDAY_OFF"&&weekend)return false;
   if(listWeekday!=="ALL"&&weekday!==listWeekday)return false;
   if(query&&![employee.npk,employee.full_name,dept,pos].some(v=>String(v||"").toLocaleLowerCase("id-ID").includes(query)))return false;
   return true;
  });
 },[rows,employeeMap,departmentMap,listSearch,listDepartment,listPosition,listOffType,listWeekday]);
 const resetOffFilters=()=>{setListSearch("");setListDepartment("ALL");setListPosition("ALL");setListOffType("ALL");setListWeekday("ALL");setSelectedRows([]);};
 const toggle=(id:string)=>setSelected(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);
 function toggleVisible(){const ids=eligible.map(e=>e.id);setSelected(old=>ids.every(id=>old.includes(id))?old.filter(id=>!ids.includes(id)):[...new Set([...old,...ids])]);}

 
 const positionOptions:Array<[string,string]>=Array.from(new Map(employees.filter((e):e is Employee & {position_id:string}=>Boolean(e.position_id)).map(e=>[e.position_id,Array.isArray(e.positions)?e.positions[0]?.name||"":e.positions?.name||""] as [string,string])).entries()).filter(([,name])=>!!name).sort((a,b)=>a[1].localeCompare(b[1]));
 const localDate=(value:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
 const selectedDetectionRows=detectionRows.filter(row=>
   (department==="ALL"||row.employee.department_id===department)&&
   (position==="ALL"||row.employee.position_id===position)&&
   (placement==="ALL"||(placement==="Plant 1"?String(row.employee.placement||"").toLowerCase().includes("plant 1"):String(row.employee.placement||"").toLowerCase().includes("plant 2")))&&
   (!detectionSearch.trim()||(row.employee.npk+" "+row.employee.full_name).toLowerCase().includes(detectionSearch.trim().toLowerCase()))&&
   (detectionStatus==="ALL"||row.scheduleStatus===detectionStatus||row.reviewStatus===detectionStatus||classifyFingerprintDay(row.scheduleStatus,row.scanCount,row.reviewStatus).status===detectionStatus)
 );
 const offCandidates=selectedDetectionRows.filter(r=>classifyFingerprintDay(r.scheduleStatus,r.scanCount,r.reviewStatus).canReviewAsOff);
 function toggleCandidate(key:string){setSelectedCandidates(old=>old.includes(key)?old.filter(x=>x!==key):[...old,key]);}
 async function detectFingerprintGaps(){
  if(!from||!to||to<from){setError("Rentang tanggal deteksi tidak valid.");return;}
  const start=new Date(from+"T00:00:00+07:00"),end=new Date(to+"T00:00:00+07:00");
  const totalDays=Math.floor((end.getTime()-start.getTime())/86400000)+1;
  if(totalDays<1||totalDays>62){setError("Rentang deteksi maksimal 62 hari.");return;}
  setDetectionLoading(true);setError("");setNotice("");setDetectionDone(false);setDetectionRows([]);setSelectedCandidates([]);
  try{
   const db=createClient();
   const [schedules,mappingResult,reviewData]=await Promise.all([
    fetchPagedRows((start,end)=>db.from("work_schedules").select("id,employee_id,work_date,schedule_status").gte("work_date",from).lte("work_date",to).order("work_date").range(start,end)),
    db.from("fingerprint_employee_mappings").select("device_user_id,employee_id,effective_from,effective_to,is_active").eq("source_device","SOLUTION"),
    fetchPagedRows((start,end)=>db.from("fingerprint_off_day_reviews").select("employee_id,work_date,status").gte("work_date",from).lte("work_date",to).range(start,end))
   ]);
   if(mappingResult.error)throw mappingResult.error;
   const rawLogs:RawFingerprint[]=[];const fromIso=start.toISOString();const until=new Date(end.getTime()+86400000).toISOString();
   for(let offset=0;offset<100000;offset+=1000){
    const {data,error:rawError}=await db.from("attendance_raw_logs").select("id,npk,device_user_id,scan_at,raw_payload").gte("scan_at",fromIso).lt("scan_at",until).order("scan_at").order("id").range(offset,offset+999);
    if(rawError)throw rawError;
    const batch=(data||[]) as RawFingerprint[];rawLogs.push(...batch);
    if(batch.length<1000)break;
    if(offset>=99000)throw new Error("Log fingerprint melebihi 100.000 baris. Pecah rentang pemeriksaan.");
   }
   const mappings=(mappingResult.data||[]) as FingerprintMapping[];
   const logCounts=new Map<string,number>();const mappingIssues=new Set<string>();
   for(const log of rawLogs){
    if(!log.scan_at)continue;
    const scanDate=localDate(log.scan_at);
    const deviceId=String(log.device_user_id||log.raw_payload?.no_id||"").trim();
    if(!deviceId)continue;
    const matches=mappings.filter(m=>m.device_user_id.trim()===deviceId&&m.effective_from<=scanDate&&(!m.effective_to||m.effective_to>=scanDate));
    const active=matches.filter(m=>m.is_active);
    if(active.length!==1){mappingIssues.add(deviceId);continue;}
    const employee=employees.find(e=>e.id===active[0].employee_id);
    if(!employee)continue;
    if(log.npk&&String(log.npk).trim()!==employee.npk.trim())continue;
    const key=employee.id+"|"+scanDate;logCounts.set(key,(logCounts.get(key)||0)+1);
   }
   const scheduleMap=new Map((schedules||[]).map((row:any)=>[row.employee_id+"|"+row.work_date,row]));
   const reviewMap=new Map((reviewData||[]).map((row:any)=>[row.employee_id+"|"+row.work_date,row.status]));
   const dates:string[]=[];const utcDate=new Date(from+"T00:00:00.000Z");for(let i=0;i<totalDays;i++){const day=new Date(utcDate.getTime()+i*86400000);dates.push(day.toISOString().slice(0,10));}
   const output:DetectionRow[]=[];
   for(const employee of employees.filter(e=>(department==="ALL"||e.department_id===department)&&(position==="ALL"||e.position_id===position)&&(placement==="ALL"||(placement==="Plant 1"?String(e.placement||"").toLowerCase().includes("plant 1"):String(e.placement||"").toLowerCase().includes("plant 2"))))){
    for(const date of dates){
     const schedule=(scheduleMap.get(employee.id+"|"+date) as any)||null;
     const status=(schedule?.schedule_status||"UNASSIGNED") as DetectionRow["scheduleStatus"];
     const scanCount=logCounts.get(employee.id+"|"+date)||0;
     const reviewStatus=(reviewMap.get(employee.id+"|"+date) as string|null)||null;
     output.push({key:employee.id+"|"+date,employee,date,scheduleId:schedule?.id||null,scheduleStatus:status,scanCount,reviewStatus,mappingIssue:null});
    }
   }
   setDetectionRows(output);setDetectionDone(true);setMappingWarnings(Array.from(mappingIssues).slice(0,20));
   const missing=output.filter(r=>r.scheduleStatus==="SCHEDULED"&&r.scanCount===0).length;
   setNotice("Pemeriksaan selesai: "+output.length+" pasangan karyawan/tanggal diperiksa; "+missing+" tanggal kerja tidak memiliki fingerprint. Tidak ada jadwal yang diubah otomatis.");
  }catch(e){setError(errorText(e));}
  finally{setDetectionLoading(false);}
 }
 async function reviewCandidates(approve:boolean){
  const targets=selectedDetectionRows.filter(r=>selectedCandidates.includes(r.key));
  if(!targets.length){setError("Pilih kandidat yang akan diperiksa.");return;}
  if(!reviewNotes.trim()){setError("Catatan/alasan HRD wajib diisi.");return;}
  const label=approve?"DISETUJUI menjadi OFF":"DITOLAK sebagai OFF";
  if(!window.confirm("Anda akan "+label+" untuk "+targets.length+" tanggal. Pastikan sudah memeriksa penyebab fingerprint kosong."))return;
  setSaving(true);setError("");setNotice("");
  try{
   for(const row of targets){
    if(row.scheduleStatus!=="SCHEDULED"||row.scanCount!==0)throw new Error("Kandidat "+row.employee.full_name+" "+row.date+" tidak lagi memenuhi syarat. Jalankan deteksi ulang.");
   }
   const db=createClient();
   const {data:decisionResult,error:decisionError}=await db.rpc("review_fingerprint_off_days",{
    p_reviews:targets.map(row=>({employee_id:row.employee.id,work_date:row.date,detected_log_count:row.scanCount})),
    p_decision:approve?"APPROVED":"REJECTED",
    p_source_from:from,p_source_to:to,p_review_note:reviewNotes.trim()
   });
   if(decisionError)throw decisionError;
   if(!decisionResult?.success||Number(decisionResult.processed)!==targets.length)throw new Error("Database tidak mengonfirmasi seluruh keputusan OFF.");
   setSelectedCandidates([]);setReviewNotes("");setNotice(targets.length+" pemeriksaan OFF berhasil disimpan. "+(approve?"Jadwal disinkronkan menjadi DAY_OFF.":"Jadwal SCHEDULED tetap dipertahankan."));
   await detectFingerprintGaps();await load();
  }catch(e){setError(errorText(e));}
  finally{setSaving(false);}
 }
 async function saveOff(){
  if(!selected.length){setError("Pilih minimal satu karyawan.");return;}
  if(!offDate){setError("Tanggal OFF wajib diisi.");return;}
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();
   const {data:existing,error:existingError}=await db.from("work_schedules")
    .select("id,employee_id,work_date,schedule_status,batch_id")
    .in("employee_id",selected).eq("work_date",offDate);
   if(existingError)throw existingError;
   const conflicts=(existing||[]).filter(r=>r.schedule_status!=="DAY_OFF");
   if(conflicts.length){
    const names=conflicts.map(r=>employeeMap.get(r.employee_id)?.full_name||"Karyawan").join(", ");
    throw new Error("Tanggal ini sudah memiliki jadwal kerja untuk: "+names+". Ubah melalui Shift & Jadwal setelah memeriksa transaksi terkait.");
   }
   const existingIds=new Set((existing||[]).map((row:any)=>row.employee_id));
   const fresh=selected.filter(employee_id=>!existingIds.has(employee_id));
   const unchanged=selected.length-fresh.length;
   if(!fresh.length){
    setNotice("Seluruh "+unchanged+" karyawan sudah memiliki jadwal OFF pada "+offDate+". Tidak ada batch baru dibuat.");
    setSelected([]);setNotes("");return;
   }
   const {data:result,error}=await db.rpc("apply_work_schedule_batch_changes",{
    p_batch:{
     batch_code:"WS-OFF-"+Date.now()+"-"+Math.random().toString(36).slice(2,6).toUpperCase(),
     department_id:department==="ALL"?null:department,
     location_label:"Jadwal OFF Manual",
     position_id:null,start_date:offDate,end_date:offDate,
     schedule_pattern:"MANUAL / DAY OFF",
     total_employees:fresh.length,total_slots:selected.length,
     total_skipped:0,total_unchanged:unchanged,total_protected:0
    },
    p_changes:fresh.map(employee_id=>({
     id:null,employee_id,work_date:offDate,schedule_status:"DAY_OFF",
     shift_id:null,notes:notes.trim()||"Jadwal OFF tidak dibayar"
    })),
    p_allow_updates:false,
    p_reason:"Penetapan OFF manual HRD"
   });
   if(error)throw error;
   if(!result?.success||!result?.batch_id)throw new Error("Database tidak mengonfirmasi pembuatan jadwal OFF secara utuh.");
   setNotice("Batch "+result.batch_code+": "+Number(result.total_created||0)+" jadwal OFF dibuat; "+Number(result.total_unchanged||0)+" sudah tersedia. Semua perubahan tersimpan secara atomik.");
   setSelected([]);setNotes("");await load();
  }catch(e){setError(errorText(e));}
  finally{setSaving(false);}
 }
 async function removeOff(row:OffRow){
  const emp=employeeMap.get(row.employee_id);
  if(!window.confirm("Hapus jadwal OFF "+(emp?.full_name||"karyawan")+" tanggal "+row.work_date+"? Jadwal dengan batch atau transaksi terkait akan ditolak."))return;
  const reason=window.prompt("Alasan penghapusan jadwal OFF (minimal 5 karakter):");
  if(!reason||reason.trim().length<5){setError("Alasan penghapusan wajib diisi minimal 5 karakter.");return;}
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();
   const {data,error}=await db.rpc("delete_legacy_work_schedules_safely",{p_schedule_ids:[row.id],p_reason:reason.trim()});
   if(error)throw error;
   if(!data?.success||Number(data.deleted_count)!==1)throw new Error("Database tidak mengonfirmasi penghapusan jadwal.");
   setNotice("Jadwal OFF berhasil dihapus secara aman.");await load();
  }catch(e){setError(errorText(e));}
  finally{setSaving(false);}
 }

 function toggleRow(id:string){setSelectedRows(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);}
 function toggleAllRows(){setSelectedRows(old=>rows.length>0&&rows.every(r=>old.includes(r.id))?[]:rows.map(r=>r.id));}
 async function removeSelectedRows(){
  const targets=rows.filter(r=>selectedRows.includes(r.id));
  if(!targets.length){setError("Pilih minimal satu jadwal OFF pada tabel.");return;}
  const message=targets.length===rows.length
   ?"Hapus SEMUA "+targets.length+" jadwal OFF pada rentang tanggal yang ditampilkan?"
   :"Hapus "+targets.length+" jadwal OFF yang dipilih?";
  if(!window.confirm(message+" Jadwal dengan batch, absensi, lembur, payroll, atau histori batch akan menolak seluruh transaksi."));
  else {
   const reason=window.prompt("Alasan penghapusan massal jadwal OFF (minimal 5 karakter):");
   if(!reason||reason.trim().length<5){setError("Alasan penghapusan wajib diisi minimal 5 karakter.");return;}
   setSaving(true);setError("");setNotice("");
   try{
    const db=createClient();
    const {data,error}=await db.rpc("delete_legacy_work_schedules_safely",{
     p_schedule_ids:targets.map(row=>row.id),p_reason:reason.trim()
    });
    if(error)throw error;
    if(!data?.success||Number(data.deleted_count)!==targets.length)throw new Error("Database tidak mengonfirmasi seluruh penghapusan.");
    setSelectedRows([]);
    setNotice(Number(data.deleted_count)+" jadwal OFF berhasil dihapus dalam satu transaksi.");
    await load();
   }catch(e){setError(errorText(e));}
   finally{setSaving(false);}
  }
 }

 function toggleRow(id:string){setSelectedRows(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);}
 function toggleAllRows(){setSelectedRows(old=>rows.length>0&&rows.every(r=>old.includes(r.id))?[]:rows.map(r=>r.id));}
 async function removeSelectedRows(){
  const targets=rows.filter(r=>selectedRows.includes(r.id));
  if(!targets.length){setError("Pilih minimal satu jadwal OFF pada tabel.");return;}
  const message=targets.length===rows.length
   ?"Hapus SEMUA "+targets.length+" jadwal OFF pada rentang tanggal yang ditampilkan? Tindakan ini tidak dapat dibatalkan."
   :"Hapus "+targets.length+" jadwal OFF yang dipilih? Tindakan ini tidak dapat dibatalkan.";
  if(!window.confirm(message))return;
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();
   const {error:e}=await db.from("work_schedules").delete().in("id",targets.map(r=>r.id)).eq("schedule_status","DAY_OFF");
   if(e)throw e;
   setSelectedRows([]);
   setNotice(targets.length+" jadwal OFF berhasil dihapus. Periksa kembali jadwal kerja pengganti bila diperlukan.");
   await load();
  }catch(e){setError(errorText(e));}
  finally{setSaving(false);}
 }

 const input="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800";
 return <div className="space-y-6">
  <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Jadwal OFF / DAY OFF</h1><p className="mt-2 max-w-3xl text-sm text-slate-500">Atur hari istirahat secara fleksibel per karyawan atau kelompok. Hari OFF PHL tidak dibayar dan tidak dianggap alpha.</p></div><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></header>
  <nav className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
   <button type="button" onClick={()=>setActiveTab("MANUAL")} className={activeTab==="MANUAL"?"rounded-lg bg-[#176044] px-4 py-2 text-sm font-semibold text-white":"rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"}>Penetapan OFF Manual</button>
   <button type="button" onClick={()=>setActiveTab("DETECTION")} className={activeTab==="DETECTION"?"rounded-lg bg-[#176044] px-4 py-2 text-sm font-semibold text-white":"rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"}><Fingerprint size={14} className="mr-1 inline"/>Deteksi dari Fingerprint</button>
  </nav>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}</div>}
  {activeTab==="MANUAL"&&<>
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
   <div className="flex items-center gap-2"><CalendarClock className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Tetapkan hari OFF</h2><p className="text-xs text-slate-500">Pilih satu tanggal, lalu pilih satu atau beberapa karyawan. Ulangi untuk jadwal bergilir.</p></div></div>
   <div className="mt-4 grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-medium text-slate-600">Tanggal OFF<input type="date" value={offDate} onChange={e=>setOffDate(e.target.value)} className={input}/></label>
    <label className="text-xs font-medium text-slate-600">Departemen<select value={department} onChange={e=>{setDepartment(e.target.value);setSelected([]);}} className={input}><option value="ALL">Semua departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
   </div>
   <label className="mt-3 block text-xs font-medium text-slate-600">Catatan (opsional)<input value={notes} onChange={e=>setNotes(e.target.value)} className={input} placeholder="Contoh: OFF mingguan / rolling shift"/></label>
   <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Users size={16}/>{selected.length} karyawan dipilih</div><button type="button" onClick={toggleVisible} className="text-xs font-semibold text-emerald-700">{eligible.length>0&&eligible.every(e=>selected.includes(e.id))?"Batalkan pilihan yang tampil":"Pilih semua yang tampil"}</button></div>
   <input value={search} onChange={e=>setSearch(e.target.value)} className={input} placeholder="Cari NPK atau nama karyawan..."/>
   <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-slate-200">{loading?<p className="p-4 text-sm text-slate-500">Memuat karyawan...</p>:eligible.map(e=><label key={e.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0 hover:bg-slate-50"><input type="checkbox" checked={selected.includes(e.id)} onChange={()=>toggle(e.id)} className="h-4 w-4 accent-emerald-700"/><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-800">{e.full_name}</span><span className="block text-xs text-slate-500">{e.npk} · {departmentMap.get(e.department_id||"")||"Tanpa departemen"} · {e.employment_type||"Jenis kerja belum diisi"}</span></span></label>)}{!loading&&!eligible.length&&<p className="p-4 text-sm text-slate-500">Tidak ada karyawan yang cocok.</p>}</div>
   <div className="mt-4 flex flex-col gap-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900"><b>Aturan payroll PHL</b><span>Hari OFF tidak menghasilkan upah harian. Hari OFF juga tidak dimasukkan sebagai alpha atau hari hadir. Jika karyawan bekerja pada tanggal OFF, HRD harus mengubah jadwal menjadi hari kerja sebelum membentuk draft absensi.</span></div>
   <div className="mt-4 flex justify-end"><button onClick={()=>void saveOff()} disabled={saving||loading||!selected.length} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":"Simpan Jadwal OFF"}</button></div>
  </section>
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
   <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 className="font-semibold text-slate-900">Daftar Jadwal OFF</h2><p className="mt-1 text-xs text-slate-500">Jadwal OFF yang tersimpan pada rentang tanggal berikut.</p></div><div className="grid grid-cols-2 gap-2"><label className="text-xs text-slate-600">Dari<input type="date" value={from} onChange={e=>setFrom(e.target.value)} className={input}/></label><label className="text-xs text-slate-600">Sampai<input type="date" value={to} onChange={e=>setTo(e.target.value)} className={input}/></label></div></div>
   <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    <label className="text-xs font-medium text-slate-600">Pencarian<input value={listSearch} onChange={e=>setListSearch(e.target.value)} className={input} placeholder="Cari NPK, nama, departemen, atau jabatan..."/></label>
    <label className="text-xs font-medium text-slate-600">Departemen<select value={listDepartment} onChange={e=>{setListDepartment(e.target.value);setListPosition("ALL");setSelectedRows([]);}} className={input}><option value="ALL">Semua departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label className="text-xs font-medium text-slate-600">Jabatan<select value={listPosition} onChange={e=>setListPosition(e.target.value)} className={input}><option value="ALL">Semua jabatan</option>{listPositionOptions.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label className="text-xs font-medium text-slate-600">Jenis OFF<select value={listOffType} onChange={e=>setListOffType(e.target.value)} className={input}><option value="ALL">Semua jenis OFF</option><option value="DAY_OFF">DAY OFF (Sabtu–Minggu)</option><option value="WORKDAY_OFF">OFF Hari Kerja (Senin–Jumat)</option></select></label>
    <label className="text-xs font-medium text-slate-600">Hari OFF<select value={listWeekday} onChange={e=>setListWeekday(e.target.value)} className={input}><option value="ALL">Semua hari</option><option value="1">Senin</option><option value="2">Selasa</option><option value="3">Rabu</option><option value="4">Kamis</option><option value="5">Jumat</option><option value="6">Sabtu</option><option value="0">Minggu</option></select></label>
    <div className="flex items-end"><button type="button" onClick={resetOffFilters} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600"><RefreshCw size={14}/> Reset Filter</button></div>
   </div>
   <div className="mt-4 mb-3 flex flex-wrap items-center justify-between gap-3">
    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={filteredOffRows.length>0&&filteredOffRows.every(r=>selectedRows.includes(r.id))} onChange={()=>{const ids=filteredOffRows.map(r=>r.id);setSelectedRows(old=>ids.length>0&&ids.every(id=>old.includes(id))?old.filter(id=>!ids.includes(id)):[...new Set([...old,...ids])]);}} disabled={!filteredOffRows.length||saving} className="h-4 w-4 accent-emerald-700"/>Pilih semua hasil filter</label>
    <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-500">{selectedRows.filter(id=>filteredOffRows.some(r=>r.id===id)).length} dari {filteredOffRows.length} dipilih</span><button type="button" onClick={()=>void removeSelectedRows()} disabled={saving||selectedRows.length===0} className="inline-flex h-9 items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={14}/>{saving?"Memproses...":"Hapus yang dipilih"}</button></div>
   </div>
   <div className="overflow-x-auto"><table className="w-full min-w-[920px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="w-10 p-3"><span className="sr-only">Pilih</span></th><th className="p-3">Tanggal</th><th className="p-3">NPK</th><th className="p-3">Nama</th><th className="p-3">Departemen</th><th className="p-3">Jabatan</th><th className="p-3">Kategori OFF</th><th className="p-3">Catatan</th><th className="p-3 text-right">Aksi</th></tr></thead><tbody>{filteredOffRows.map(row=>{const e=employeeMap.get(row.employee_id);const weekday=new Date(row.work_date+"T00:00:00Z").getUTCDay();const weekend=weekday===0||weekday===6;const pos=Array.isArray(e?.positions)?e.positions[0]?.name||"—":e?.positions?.name||"—";return <tr key={row.id} className="border-t border-slate-100"><td className="p-3"><input type="checkbox" aria-label={"Pilih jadwal OFF "+(e?.full_name||"karyawan")+" "+row.work_date} checked={selectedRows.includes(row.id)} onChange={()=>toggleRow(row.id)} disabled={saving} className="h-4 w-4 accent-emerald-700"/></td><td className="p-3 whitespace-nowrap">{new Date(row.work_date+"T00:00:00").toLocaleDateString("id-ID")}</td><td className="p-3">{e?.npk||"—"}</td><td className="p-3 font-medium">{e?.full_name||"Karyawan"}</td><td className="p-3">{departmentMap.get(e?.department_id||"")||"—"}</td><td className="p-3">{pos}</td><td className="p-3"><span className={weekend?"inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700":"inline-flex rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700"}>{weekend?"DAY OFF":"OFF Hari Kerja"}</span></td><td className="p-3">{row.notes||"—"}</td><td className="p-3 text-right"><button onClick={()=>void removeOff(row)} disabled={saving} title="Hapus jadwal OFF" className="rounded-lg border border-rose-200 p-2 text-rose-700 disabled:opacity-40"><Trash2 size={14}/></button></td></tr>})}{!filteredOffRows.length&&<tr><td colSpan={9} className="p-6 text-center text-sm text-slate-500">{rows.length?"Tidak ada jadwal OFF yang sesuai dengan filter.":"Belum ada jadwal OFF pada rentang ini."}</td></tr>}</tbody></table></div>
  </section></>}
  {activeTab==="DETECTION"&&<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
   <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><Fingerprint className="text-emerald-700"/><h2 className="font-semibold text-slate-900">Deteksi Kandidat OFF dari Fingerprint</h2></div><p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">Bandingkan hari kerja terjadwal dengan log fingerprint yang sudah dipetakan berdasarkan No.ID mesin dan masa berlaku pemetaan. Fingerprint kosong hanya menjadi temuan untuk pemeriksaan HRD, bukan otomatis OFF atau alfa.</p></div><button onClick={()=>void detectFingerprintGaps()} disabled={detectionLoading||loading} className="inline-flex items-center gap-2 rounded-lg bg-[#176044] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Search size={14}/>{detectionLoading?"Memeriksa...":"Periksa Fingerprint"}</button></div>
   <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <label className="text-xs text-slate-600">Tanggal awal<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setDetectionDone(false);}} className={input}/></label>
    <label className="text-xs text-slate-600">Tanggal akhir<input type="date" value={to} onChange={e=>{setTo(e.target.value);setDetectionDone(false);}} className={input}/></label>
    <label className="text-xs text-slate-600">Departemen<select value={department} onChange={e=>setDepartment(e.target.value)} className={input}><option value="ALL">Semua departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label className="text-xs text-slate-600">Jabatan<select value={position} onChange={e=>setPosition(e.target.value)} className={input}><option value="ALL">Semua jabatan</option>{positionOptions.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label className="text-xs text-slate-600">Lokasi<select value={placement} onChange={e=>setPlacement(e.target.value)} className={input}><option value="ALL">Semua lokasi</option><option value="Plant 1">Plant 1</option><option value="Plant 2">Plant 2</option></select></label>
    <label className="text-xs text-slate-600">Cari karyawan<input value={detectionSearch} onChange={e=>setDetectionSearch(e.target.value)} className={input} placeholder="NPK atau nama"/></label>
    <label className="text-xs text-slate-600">Status jadwal<select value={detectionStatus} onChange={e=>setDetectionStatus(e.target.value)} className={input}><option value="ALL">Semua status</option><option value="SCHEDULED">Hari kerja</option><option value="DAY_OFF">OFF</option><option value="HOLIDAY">Libur</option><option value="UNASSIGNED">Belum dijadwalkan</option><option value="MISSING_FINGERPRINT">Kerja tanpa fingerprint</option><option value="SCHEDULED_WITH_FINGERPRINT">Kerja dengan fingerprint</option><option value="OFF_WORKED">Fingerprint pada hari OFF</option><option value="HOLIDAY_WORKED">Fingerprint pada hari libur</option><option value="UNASSIGNED_WITH_FINGERPRINT">Scan tanpa jadwal</option><option value="APPROVED">OFF disetujui HRD</option><option value="REJECTED">OFF ditolak HRD</option></select></label>
   </div>
   <div className="mt-4 flex flex-wrap gap-2 text-xs"><span className="rounded-lg bg-emerald-50 px-2 py-1 text-emerald-800">ADA FINGERPRINT</span><span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">BELUM ADA FINGERPRINT</span><span className="rounded-lg bg-slate-100 px-2 py-1 text-slate-700">SUDAH OFF / LIBUR</span><span className="rounded-lg bg-rose-50 px-2 py-1 text-rose-800">BELUM DIJADWALKAN</span></div>
   {mappingWarnings.length>0&&<div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"><b>Perlu pemeriksaan pemetaan No.ID:</b> {mappingWarnings.length} No.ID tidak memiliki tepat satu pemetaan yang berlaku pada tanggal scan. Log dengan No.ID tersebut tidak dikaitkan ke karyawan. Contoh: {mappingWarnings.join(", ")}.</div>}
   {detectionDone&&<>
    <div className="mt-4 grid gap-2 sm:grid-cols-4">
     <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Tanggal diperiksa</div><div className="mt-1 text-xl font-semibold">{selectedDetectionRows.length}</div></div>
     <div className="rounded-xl bg-amber-50 p-3"><div className="text-xs text-amber-800">Kerja tanpa fingerprint</div><div className="mt-1 text-xl font-semibold text-amber-900">{selectedDetectionRows.filter(r=>r.scheduleStatus==="SCHEDULED"&&r.scanCount===0).length}</div></div>
     <div className="rounded-xl bg-emerald-50 p-3"><div className="text-xs text-emerald-800">Hari kerja dengan scan</div><div className="mt-1 text-xl font-semibold text-emerald-900">{selectedDetectionRows.filter(r=>r.scheduleStatus==="SCHEDULED"&&r.scanCount>0).length}</div></div>
     <div className="rounded-xl bg-rose-50 p-3"><div className="text-xs text-rose-800">Belum dijadwalkan</div><div className="mt-1 text-xl font-semibold text-rose-900">{selectedDetectionRows.filter(r=>r.scheduleStatus==="UNASSIGNED").length}</div></div>
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={offCandidates.length>0&&offCandidates.every(r=>selectedCandidates.includes(r.key))} onChange={()=>setSelectedCandidates(old=>offCandidates.every(r=>old.includes(r.key))?old.filter(k=>!offCandidates.some(r=>r.key===k)):[...new Set([...old,...offCandidates.map(r=>r.key)])])} disabled={!offCandidates.length}/> Pilih semua temuan hari kerja tanpa scan</label><span className="text-xs text-slate-500">{selectedCandidates.length} dipilih</span></div>
    <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[1100px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-2">Pilih</th><th className="p-2">Tanggal</th><th className="p-2">NPK / Karyawan</th><th className="p-2">Departemen / Jabatan</th><th className="p-2">Lokasi</th><th className="p-2">Jadwal</th><th className="p-2">Fingerprint</th><th className="p-2">Rekomendasi / Persetujuan</th></tr></thead><tbody>{selectedDetectionRows.map(row=>{const review=row.reviewStatus;const dept=departmentMap.get(row.employee.department_id||"")||"—";const pos=Array.isArray(row.employee.positions)?row.employee.positions[0]?.name:row.employee.positions?.name||"—";const schedLabel=row.scheduleStatus==="SCHEDULED"?"KERJA":row.scheduleStatus==="DAY_OFF"?"OFF":row.scheduleStatus==="HOLIDAY"?"LIBUR":"BELUM DIJADWALKAN";const noScan=row.scanCount===0;const assessment=classifyFingerprintDay(row.scheduleStatus,row.scanCount,row.reviewStatus);const eligible=assessment.canReviewAsOff;return <tr key={row.key} className="border-t border-slate-100"><td className="p-2">{eligible?<input type="checkbox" checked={selectedCandidates.includes(row.key)} onChange={()=>toggleCandidate(row.key)}/>:<span className="text-slate-300">—</span>}</td><td className="p-2 whitespace-nowrap">{new Date(row.date+"T00:00:00").toLocaleDateString("id-ID")}</td><td className="p-2"><div className="font-semibold">{row.employee.npk}</div><div>{row.employee.full_name}</div></td><td className="p-2">{dept} / {pos}</td><td className="p-2">{row.employee.placement||"—"}</td><td className="p-2">{schedLabel}</td><td className="p-2">{row.scanCount>0?<span className="font-semibold text-emerald-700">{row.scanCount} scan</span>:<span className="font-semibold text-amber-700">Tidak ada scan</span>}</td><td className="p-2">{review==="APPROVED"?<span className="font-semibold text-emerald-700">OFF disetujui HRD</span>:review==="REJECTED"?<span className="font-semibold text-slate-600">Ditolak HRD</span>:eligible?<span className="font-semibold text-amber-700">Kandidat OFF — menunggu pemeriksaan HRD</span>:row.scheduleStatus==="UNASSIGNED"?<span className="text-rose-700">Belum dijadwalkan; bukan OFF otomatis</span>:row.scheduleStatus==="DAY_OFF"?(row.scanCount>0?"Ada fingerprint saat OFF — periksa kandidat lembur":"Sudah OFF"):row.scheduleStatus==="HOLIDAY"?(row.scanCount>0?"Ada fingerprint saat libur — periksa kandidat lembur":"Libur; tidak perlu scan"):row.scanCount>0?"Fingerprint tersedia":"—"}</td></tr>})}{!selectedDetectionRows.length&&<tr><td colSpan={8} className="p-5 text-center text-slate-500">Tidak ada data untuk filter ini. Klik Periksa Fingerprint setelah memilih rentang tanggal.</td></tr>}</tbody></table></div>
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"><b>Perhatian:</b> kosongnya fingerprint pada jadwal SCHEDULED bukan bukti karyawan OFF. Periksa jadwal produksi, catatan HRD, mesin, dan kelengkapan import. Persetujuan di bawah ini adalah tindakan manual HRD untuk mengubah jadwal SCHEDULED menjadi DAY_OFF; keputusan dan perubahan akan tercatat.</div>
    <label className="mt-3 block text-xs font-medium text-slate-600">Catatan pemeriksaan HRD (wajib)<input value={reviewNotes} onChange={e=>setReviewNotes(e.target.value)} className={input} placeholder="Contoh: dikonfirmasi OFF berdasarkan jadwal produksi"/></label>
    <div className="mt-3 flex flex-wrap justify-end gap-2"><button onClick={()=>void reviewCandidates(false)} disabled={saving||!selectedCandidates.length} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40">Tolak sebagai OFF (tetap hari kerja)</button><button onClick={()=>void reviewCandidates(true)} disabled={saving||!selectedCandidates.length||mappingWarnings.length>0} className="rounded-lg bg-[#176044] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Setujui OFF & perbarui jadwal</button></div>
   </>}
   {!detectionDone&&<p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Pilih periode 29–28 atau rentang tanggal manual, lalu klik Periksa Fingerprint. Sistem membandingkan scan yang berhasil dipetakan dengan jadwal SCHEDULED, DAY_OFF, dan HOLIDAY.</p>}
  </section>}
 </div>;
}
