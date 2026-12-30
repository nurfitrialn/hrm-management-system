"use client";

import React, { useEffect, useState } from "react";
import { Search, History, Eye, Pencil, Ban, X, Filter } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { DayOffManagement } from "@/components/day-off-management";
import { Clock3, RefreshCw, Save, AlertCircle, CheckCircle2, CalendarDays } from "lucide-react";

type Rule = { employee_group:"OPERATOR"|"LEADER"|"MANAGEMENT"; workdays_per_week:number; effective_minutes_per_day:number; saturday_effective_minutes:number; break_minutes:number; short_break_minutes:number };
type Shift = { id:string; shift_code:string; shift_name:string; start_time:string; end_time:string; break_minutes:number; is_overnight:boolean; is_active:boolean };
const initial:Rule[]=[
 {employee_group:"OPERATOR",workdays_per_week:6,effective_minutes_per_day:430,saturday_effective_minutes:300,break_minutes:50,short_break_minutes:10},
 {employee_group:"LEADER",workdays_per_week:6,effective_minutes_per_day:430,saturday_effective_minutes:300,break_minutes:50,short_break_minutes:10},
 {employee_group:"MANAGEMENT",workdays_per_week:5,effective_minutes_per_day:490,saturday_effective_minutes:0,break_minutes:50,short_break_minutes:10}
];
const label:Record<Rule["employee_group"],string>={OPERATOR:"Operator",LEADER:"Leader",MANAGEMENT:"Manajemen"};
const hm=(n:number)=>Math.floor(n/60)+" jam "+n%60+" menit";
const short=(v:string)=>v.slice(0,5);

type Holiday={date:string;name:string;kind:"NATIONAL"|"JOINT_LEAVE"};
// SKB 3 Menteri 2027: No. 1205/2026, No. 3/2026, No. 2/2026.
const INDONESIA_HOLIDAYS_2027:Holiday[]=[["2027-01-01","Tahun Baru 2027 Masehi","NATIONAL"],["2027-01-05","Isra Mikraj Nabi Muhammad SAW","NATIONAL"],["2027-02-05","Cuti Bersama Tahun Baru Imlek 2578 Kongzili","JOINT_LEAVE"],["2027-02-06","Tahun Baru Imlek 2578 Kongzili","NATIONAL"],["2027-03-08","Hari Suci Nyepi (Tahun Baru Saka 1949)","NATIONAL"],["2027-03-09","Cuti Bersama Idulfitri 1448 Hijriah","JOINT_LEAVE"],["2027-03-10","Idulfitri 1448 Hijriah","NATIONAL"],["2027-03-11","Idulfitri 1448 Hijriah","NATIONAL"],["2027-03-12","Cuti Bersama Idulfitri 1448 Hijriah","JOINT_LEAVE"],["2027-03-15","Cuti Bersama Idulfitri 1448 Hijriah","JOINT_LEAVE"],["2027-03-25","Cuti Bersama Wafat Yesus Kristus","JOINT_LEAVE"],["2027-03-26","Wafat Yesus Kristus","NATIONAL"],["2027-03-28","Hari Kebangkitan Yesus Kristus (Paskah)","NATIONAL"],["2027-05-01","Hari Buruh Internasional","NATIONAL"],["2027-05-06","Kenaikan Yesus Kristus","NATIONAL"],["2027-05-17","Iduladha 1448 Hijriah","NATIONAL"],["2027-05-18","Cuti Bersama Iduladha 1448 Hijriah","JOINT_LEAVE"],["2027-05-19","Cuti Bersama Hari Raya Waisak 2571 BE","JOINT_LEAVE"],["2027-05-20","Hari Raya Waisak 2571 BE","NATIONAL"],["2027-06-01","Hari Lahir Pancasila","NATIONAL"],["2027-06-06","1 Muharam Tahun Baru Islam 1449 Hijriah","NATIONAL"],["2027-08-15","Maulid Nabi Muhammad SAW","NATIONAL"],["2027-08-17","Proklamasi Kemerdekaan RI","NATIONAL"],["2027-12-24","Cuti Bersama Kelahiran Yesus Kristus (Natal)","JOINT_LEAVE"],["2027-12-25","Kelahiran Yesus Kristus (Natal)","NATIONAL"],["2027-12-26","Isra Mikraj Nabi Muhammad SAW 1449 Hijriah","NATIONAL"]].map(([date,name,kind])=>({date,name,kind:kind as Holiday["kind"]}));
const holidayByDate=new Map(INDONESIA_HOLIDAYS_2027.map(h=>[h.date,h]));
const errorText=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String((e as {message:unknown}).message):"Terjadi kesalahan.";

export function ShiftSchedule(){
 const [rules,setRules]=useState<Rule[]>(initial);
 const [shifts,setShifts]=useState<Shift[]>([]);
 const [positionRules,setPositionRules]=useState<Array<{id:string;name:string;employee_group:string;workdays_per_week:number;effective_minutes_per_day:number;saturday_effective_minutes:number;break_minutes:number;short_break_minutes:number;default_employment_type:string}>>([]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [scheduleFrom,setScheduleFrom]=useState(new Date().toISOString().slice(0,10));
 const [scheduleTo,setScheduleTo]=useState(new Date(Date.now()+13*86400000).toISOString().slice(0,10));
 const [scheduleEmployees,setScheduleEmployees]=useState<any[]>([]);
 const [departments,setDepartments]=useState<Array<{id:string;name:string}>>([]);
 const [scheduleRows,setScheduleRows]=useState<any[]>([]);
 const [scheduleAudit,setScheduleAudit]=useState<{total:number;valid:number;missing:number;needsCorrection:number;protected:number;items:any[]}|null>(null);
 const [scheduleDepartment,setScheduleDepartment]=useState("ALL");
 const [schedulePosition,setSchedulePosition]=useState("ALL");
 const [schedulePlacement,setSchedulePlacement]=useState<"ALL"|"Plant 1"|"Plant 2">("ALL");
 const [scheduleMode,setScheduleMode]=useState<"NS6"|"NS5"|"PLANT1">("NS6");
 const [scheduleShift,setScheduleShift]=useState("");
 const [scheduleLoading,setScheduleLoading]=useState(false);
 const [scheduleSaving,setScheduleSaving]=useState(false);
 const [scheduleError,setScheduleError]=useState("");
 const [scheduleNotice,setScheduleNotice]=useState("");
 const [includeJointLeave,setIncludeJointLeave]=useState(false);
 const [scheduleBatches,setScheduleBatches]=useState<any[]>([]);
 const [batchLoading,setBatchLoading]=useState(false);
 const [batchError,setBatchError]=useState("");
 const [batchDepartment,setBatchDepartment]=useState("ALL");
 const [batchLocation,setBatchLocation]=useState("ALL");
 const [batchStatus,setBatchStatus]=useState("ALL");
 const [batchSearch,setBatchSearch]=useState("");
 const [selectedBatch,setSelectedBatch]=useState<any|null>(null);
 const [batchDetailRows,setBatchDetailRows]=useState<any[]>([]);
 const [batchPlantOneShiftAnomalies,setBatchPlantOneShiftAnomalies]=useState<any[]>([]);
 const [batchDependencies,setBatchDependencies]=useState<{schedule_count:number;attendance_count:number;overtime_count:number;payroll_count:number;can_cancel:boolean;history_count?:number;history_event_count?:number;visible_row_count?:number}|null>(null);
 const [batchDetailLoading,setBatchDetailLoading]=useState(false);
 const [batchDetailSearch,setBatchDetailSearch]=useState("");
 const [batchReferenceSearch,setBatchReferenceSearch]=useState("");
 const [batchReferenceResults,setBatchReferenceResults]=useState<any[]>([]);
 const [batchReferenceLoading,setBatchReferenceLoading]=useState(false);
 const [batchReferenceError,setBatchReferenceError]=useState("");

 const [batchReason,setBatchReason]=useState("");
 const [batchActionLoading,setBatchActionLoading]=useState(false);
 const [recoveryFrom,setRecoveryFrom]=useState(new Date(Date.now()-30*86400000).toISOString().slice(0,10));
 const [recoveryTo,setRecoveryTo]=useState(new Date().toISOString().slice(0,10));
 const [recoveryDepartment,setRecoveryDepartment]=useState("ALL");
 const [recoveryLocation,setRecoveryLocation]=useState("ALL");
 const [recoveryPreview,setRecoveryPreview]=useState<any|null>(null);
 const [recoveryLoading,setRecoveryLoading]=useState(false);
 const [recoveryError,setRecoveryError]=useState("");
 const [recoveryResult,setRecoveryResult]=useState<any|null>(null);
 const [recoveryEmployeeSearch,setRecoveryEmployeeSearch]=useState("");
 const [recoveryStatusFilter,setRecoveryStatusFilter]=useState("ALL");
 const [recoverySelectedEmployees,setRecoverySelectedEmployees]=useState<string[]>([]);
 const [recoveryExpandedEmployees,setRecoveryExpandedEmployees]=useState<string[]>([]);
 const [recoveryDetailRows,setRecoveryDetailRows]=useState<any[]>([]);
 const [recoveryExporting,setRecoveryExporting]=useState(false);
 const [batchEditRows,setBatchEditRows]=useState<Record<string,{status:"SCHEDULED"|"DAY_OFF"|"HOLIDAY";shift_id:string|null}>>({});
 const [showBatchEditor,setShowBatchEditor]=useState(false);
 const [cleanupTarget,setCleanupTarget]=useState<any|null>(null);
 const [cleanupPreview,setCleanupPreview]=useState<any|null>(null);
 const [cleanupLoading,setCleanupLoading]=useState(false);
 const [cleanupError,setCleanupError]=useState("");
 const [cleanupResult,setCleanupResult]=useState<any|null>(null);


 async function loadScheduleBatches(){
  setBatchLoading(true);setBatchError("");
  try{const db=createClient();const {data,error}=await db.from("work_schedule_batches").select("*,departments(name),positions(name),user_profiles:created_by(full_name)").order("created_at",{ascending:false}).limit(500);if(error)throw error;setScheduleBatches(data||[]);}
  catch(e){setBatchError(errorText(e));}
  finally{setBatchLoading(false);}
 }

 async function fetchPagedRows<T=any>(buildPage:(from:number,to:number)=>any):Promise<T[]>{
  const result:T[]=[];
  const pageSize=1000;
  for(let from=0;from<50000;from+=pageSize){
   const {data,error}=await buildPage(from,from+pageSize-1);
   if(error)throw error;
   const page=(data||[]) as T[];
   result.push(...page);
   if(page.length<pageSize)return result;
  }
  throw new Error("Data jadwal melebihi batas 50.000 baris. Persempit periode atau filter sebelum melanjutkan.");
 }
 function recoveryEmployeeMatchesFilter(employee:any){
  const q=recoveryEmployeeSearch.trim().toLowerCase();
  const nameMatch=!q||String(employee.npk||"").toLowerCase().includes(q)||String(employee.full_name||"").toLowerCase().includes(q);
  const rows=recoveryDetailRows.filter((row:any)=>row.employee_id===employee.employee_id);
  const statusMatch=recoveryStatusFilter==="ALL"||rows.some((row:any)=>row.schedule_status===recoveryStatusFilter);
  return nameMatch&&statusMatch;
 }
 async function previewLegacyScheduleRecovery(){
  setRecoveryLoading(true);setRecoveryError("");setRecoveryResult(null);setRecoveryPreview(null);
  setRecoverySelectedEmployees([]);setRecoveryExpandedEmployees([]);setRecoveryDetailRows([]);
  try{
   if(!recoveryFrom||!recoveryTo||recoveryTo<recoveryFrom)throw new Error("Rentang tanggal recovery tidak valid.");
   const db=createClient();
   const {data,error}=await db.rpc("preview_legacy_schedule_batch_recovery",{
    p_start_date:recoveryFrom,p_end_date:recoveryTo,
    p_department_id:recoveryDepartment==="ALL"?null:recoveryDepartment,
    p_location_label:recoveryLocation==="ALL"?null:recoveryLocation,
    p_employee_ids:null
   });
   if(error)throw error;
   const employees=Array.isArray((data as any)?.employees)?(data as any).employees:[];
   const ids=employees.map((e:any)=>e.employee_id).filter(Boolean);
   const allRows:any[]=[];
   const pageSize=150;
   for(let offset=0;offset<ids.length;offset+=pageSize){
    const page=ids.slice(offset,offset+pageSize);
    const {data:rows,error:rowsError}=await db.from("work_schedules")
     .select("id,employee_id,work_date,shift_id,schedule_status,batch_id,notes,shifts:shift_id(shift_code,shift_name,start_time,end_time),employees:employee_id(npk,full_name,department_id,placement,departments:department_id(name))")
     .in("employee_id",page).is("batch_id",null)
     .gte("work_date",recoveryFrom).lte("work_date",recoveryTo)
     .order("work_date",{ascending:true}).range(0,9999);
    if(rowsError)throw rowsError;
    allRows.push(...(rows||[]));
   }
   const uniqueRows=allRows.filter((row:any)=>ids.includes(row.employee_id));
   setRecoveryDetailRows(uniqueRows);
   setRecoveryPreview({...data,employees:employees.map((e:any)=>({...e,schedule_count:uniqueRows.filter((row:any)=>row.employee_id===e.employee_id).length})).filter((e:any)=>e.schedule_count>0),total_schedules:uniqueRows.length,total_employees:new Set(uniqueRows.map((r:any)=>r.employee_id)).size});
  }catch(e){setRecoveryError(errorText(e));}
  finally{setRecoveryLoading(false);}
 }
 async function executeLegacyScheduleRecovery(){
  if(!recoveryPreview||recoverySelectedEmployees.length===0)return;
  const selectedRows=recoveryDetailRows.filter((row:any)=>recoverySelectedEmployees.includes(row.employee_id)&&!row.batch_id);
  const total=selectedRows.length;
  if(total===0)throw new Error("Pilihan tidak memiliki jadwal tanpa batch.");
  const selectedNames=(recoveryPreview.employees||[]).filter((e:any)=>recoverySelectedEmployees.includes(e.employee_id)).map((e:any)=>e.full_name+" ("+e.npk+")").join(", ");
  if(!window.confirm("Pulihkan "+recoverySelectedEmployees.length+" karyawan dan "+total+" record jadwal?\n"+selectedNames+"\n\nHanya batch_id jadwal yang masih kosong yang akan diisi. Jadwal aktual tidak diubah."))return;
  setRecoveryLoading(true);setRecoveryError("");
  try{
   const db=createClient();
   const {data,error}=await db.rpc("recover_legacy_schedule_batch_history",{
    p_start_date:recoveryFrom,p_end_date:recoveryTo,
    p_department_id:recoveryDepartment==="ALL"?null:recoveryDepartment,
    p_location_label:recoveryLocation==="ALL"?null:recoveryLocation,
    p_confirm:true,p_employee_ids:recoverySelectedEmployees
   });
   if(error)throw error;
   if(!(data as any)?.success)throw new Error("Recovery tidak dapat dikonfirmasi oleh database.");
   setRecoveryResult(data);setRecoveryPreview(null);setRecoverySelectedEmployees([]);
   await loadScheduleBatches();
   setNotice("Recovery selesai: "+Number((data as any).total_schedules_linked||0)+" jadwal milik "+Number((data as any).total_employees_processed||0)+" karyawan ditautkan ke "+Number((data as any).total_batches||0)+" batch. Jadwal aktual tidak diubah.");
  }catch(e){setRecoveryError(errorText(e));}
  finally{setRecoveryLoading(false);}
 }
 async function exportLegacyRecoveryReport(){
  if(!recoveryPreview)return;
  setRecoveryExporting(true);
  try{
   const XLSX=await import("xlsx");
   const employees=(recoveryPreview.employees||[]) as any[];
   const rows=recoveryDetailRows.map((row:any)=>({
    NPK:row.employees?.npk||"",Nama:row.employees?.full_name||"",
    Departemen:row.employees?.departments?.name||"",
    Lokasi:row.employees?.placement||"",
    Tanggal:row.work_date,Shift:row.shifts?.shift_code||"—",
    Status:row.schedule_status,Batch:row.batch_id||"BELUM ADA"
   }));
   const wb=XLSX.utils.book_new();
   XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),"Detail Jadwal");
   XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(employees.map((e:any)=>({NPK:e.npk,Nama:e.full_name,Departemen:e.department_name,Lokasi:e.location_label,Jumlah_Jadwal:e.schedule_count}))),"Per Karyawan");
   XLSX.writeFile(wb,"preview-legacy-schedule-recovery.xlsx");
  }catch(e){setRecoveryError(errorText(e));}
  finally{setRecoveryExporting(false);}
 }

 async function openBatchDetail(batch:any){
  setSelectedBatch(batch);setBatchDetailRows([]);setBatchDetailSearch("");setBatchReferenceSearch("");setBatchReferenceResults([]);setBatchReferenceError("");setBatchReason("");setBatchEditRows({});setBatchDependencies(null);
  setBatchDetailLoading(true);setBatchError("");
  try{
   const db=createClient();
   // Primary membership comes from append-only membership history.
   const {data:history,error:historyError}=await db.rpc("get_work_schedule_batch_history",{p_batch_id:batch.id});
   if(historyError)throw historyError;
   const historyItems=(history?.items||[]) as any[];
   const referenceHistoryRows=historyItems;

   const scheduleIds=Array.from(new Set(historyItems.map((item:any)=>item.work_schedule_id).filter(Boolean)));
   // Legacy batches created before migration 101 still use their original batch_id.
   const ownedRows=await fetchPagedRows((from,to)=>db.from("work_schedules")
    .select("id,batch_id,employee_id,work_date,schedule_status,shift_id,notes,employees:employee_id(id,npk,full_name,department_id,placement,departments:department_id(name),positions:position_id(name)),shifts:shift_id(shift_code,shift_name,start_time,end_time)")
    .eq("batch_id",batch.id)
    .gte("work_date",batch.start_date).lte("work_date",batch.end_date)
    .order("work_date",{ascending:true}).order("employee_id",{ascending:true}).range(from,to));
   let referencedRows:any[]=[];
   if(scheduleIds.length){
    referencedRows=await fetchPagedRows((from,to)=>db.from("work_schedules")
     .select("id,batch_id,employee_id,work_date,schedule_status,shift_id,notes,employees:employee_id(id,npk,full_name,department_id,placement,departments:department_id(name),positions:position_id(name)),shifts:shift_id(shift_code,shift_name,start_time,end_time)")
     .in("id",scheduleIds)
     .gte("work_date",batch.start_date).lte("work_date",batch.end_date)
     .range(from,to));
   }
   const rowsById=new Map<string,any>();
   for(const row of [...(ownedRows||[]),...referencedRows])rowsById.set(row.id,row);
   const sourceById=new Map<string,any>();
   for(const item of historyItems)sourceById.set(item.work_schedule_id,item);
   const sortedRows=Array.from(rowsById.values()).sort((a:any,b:any)=>
    String(a.work_date).localeCompare(String(b.work_date))||
    String(a.employees?.full_name||"").localeCompare(String(b.employees?.full_name||""))||
    String(a.employee_id).localeCompare(String(b.employee_id))
   );
   const originBatchIds=Array.from(new Set(sortedRows.map((row:any)=>row.batch_id).filter(Boolean)));
   const originBatchRows=originBatchIds.length?await fetchPagedRows((from,to)=>db.from("work_schedule_batches").select("id,batch_code").in("id",originBatchIds).range(from,to)):[];
   const originBatchMap=new Map(originBatchRows.map((item:any)=>[item.id,item.batch_code]));
   const seen=new Map<string,number>();
   for(const row of sortedRows){const key=String(row.employee_id)+"|"+String(row.work_date);seen.set(key,(seen.get(key)||0)+1);}
   const duplicateKeys=new Set(Array.from(seen.entries()).filter(([,count])=>count>1).map(([key])=>key));
   const annotatedRows=sortedRows.map((row:any)=>{
    const key=String(row.employee_id)+"|"+String(row.work_date);
    const membership=sourceById.get(row.id);
    const owned=row.batch_id===batch.id;
    const protectedStatus=Boolean(row.notes&&/protected|terlindungi/i.test(String(row.notes)));
    return {...row,
     history_source_batch:row.batch_id?(originBatchMap.get(row.batch_id)||"Batch asal tidak ditemukan"):"Legacy / Belum tertaut",
     history_change_status:protectedStatus?"TERLINDUNGI":duplicateKeys.has(key)?"ANOMALI — DUPLIKAT":membership?.action==="REFERENCED"?"REFERENSI":membership?.action==="UPDATED"?"DIPERBARUI":membership?.action==="RECOVERED"?"DIPULIHKAN":membership?.action==="CREATED"?"DIBUAT":owned?"BATCH ASAL":"BELUM TERTAUT",
     history_action:membership?.action|| (owned?"CREATED":"UNLINKED"),
     history_membership_id:membership?.membership_id||null,
     history_duplicate:duplicateKeys.has(key),
     history_read_only:!owned&&membership?.action!=="UPDATED",
     history_editable:owned||membership?.action==="UPDATED"||membership?.action==="CREATED"||membership?.action==="RECOVERED",
     history_can_reference:!owned&&!membership
    };
   });
   setBatchDetailRows(annotatedRows);
   // Rows without an immutable origin batch are surfaced as legacy references for audit.
   const selectedEmployeeIds=Array.from(new Set([
    ...(ownedRows||[]).map((row:any)=>row.employee_id),
    ...referencedRows.map((row:any)=>row.employee_id)
   ].filter(Boolean)));
   if(selectedEmployeeIds.length){
    const existingIds=new Set(sortedRows.map((row:any)=>row.id));
    const unlinkedRows=await fetchPagedRows((from,to)=>db.from("work_schedules")
     .select("id,batch_id,employee_id,work_date,schedule_status,shift_id,notes,employees:employee_id(id,npk,full_name,department_id,placement,departments:department_id(name),positions:position_id(name)),shifts:shift_id(shift_code,shift_name,start_time,end_time)")
     .in("employee_id",selectedEmployeeIds)
     .gte("work_date",batch.start_date).lte("work_date",batch.end_date)
     .is("batch_id",null).range(from,to));
    for(const row of unlinkedRows||[]){
     if(existingIds.has(row.id))continue;
     sortedRows.push(row);existingIds.add(row.id);
     annotatedRows.push({...row,
      history_source_batch:"Legacy / Belum tertaut",
      history_change_status:"BELUM TERTAUT",
      history_action:"UNLINKED",
      history_membership_id:null,
      history_duplicate:false,
      history_read_only:true
     });
    }
    sortedRows.sort((a:any,b:any)=>String(a.work_date).localeCompare(String(b.work_date))||String(a.employee_id).localeCompare(String(b.employee_id)));
    setBatchDetailRows(annotatedRows.sort((a:any,b:any)=>String(a.work_date).localeCompare(String(b.work_date))||String(a.employees?.full_name||"").localeCompare(String(b.employees?.full_name||""))));
   }
   const ownedCount=(ownedRows||[]).length;
   const expectedCount=Number(batch.total_created||0);
   if(ownedCount!==expectedCount){
    setBatchError("Rekonsiliasi batch: metadata mencatat "+expectedCount+" jadwal asal, sedangkan "+ownedCount+" record masih dimiliki batch ini. Baris referensi ditampilkan terpisah; tidak ada kepemilikan yang dipindahkan.");
   }
   const batchEmployeeIds=Array.from(new Set(sortedRows.map((row:any)=>row.employee_id).filter(Boolean)));
   if(batchEmployeeIds.length){
    const {data:anomalyRows,error:anomalyError}=await db.from("work_schedules")
     .select("id,employee_id,work_date,schedule_status,shift_id,shifts:shift_id(shift_code,start_time,end_time),employees:employee_id(id,npk,full_name,placement)")
     .in("employee_id",batchEmployeeIds).gte("work_date",batch.start_date).lte("work_date",batch.end_date)
     .not("shift_id","is",null).order("work_date",{ascending:true}).range(0,9999);
    if(anomalyError)throw anomalyError;
    const plantOneAnomalies=(anomalyRows||[]).filter((row:any)=>{
     const placement=String(row.employees?.placement||"").trim().toLowerCase().replace(/\\s+/g," ");
     const shift=Array.isArray(row.shifts)?row.shifts[0]:row.shifts;
     return placement.includes("plant 1")&&row.schedule_status==="SCHEDULED"&&Boolean(shift?.shift_code)&&shift.shift_code!=="PLANT1";
    });
    setBatchPlantOneShiftAnomalies(plantOneAnomalies);
   }else setBatchPlantOneShiftAnomalies([]);
   const {data:dependencies,error:dependencyError}=await db.rpc("get_work_schedule_batch_dependencies",{p_batch_id:batch.id});
   if(dependencyError)throw dependencyError;
   setBatchDependencies(dependencies as any);
   const referenceCount=historyItems.length;
   setBatchDependencies({...((dependencies||{}) as any),history_count:Number(history?.total_members||0),history_event_count:Number(history?.total_events||referenceCount),visible_row_count:annotatedRows.length});


  }catch(e){setBatchError(errorText(e));}
  finally{setBatchDetailLoading(false);}
 }

 async function searchCrossBatchScheduleReferences(){
  if(!selectedBatch)return;
  const term=batchReferenceSearch.trim();
  if(term.length<2){setBatchReferenceError("Masukkan minimal 2 karakter NPK atau nama karyawan.");return;}
  setBatchReferenceLoading(true);setBatchReferenceError("");setBatchReferenceResults([]);
  try{
   const db=createClient();
   const safeTerm=term.replace(/[%,]/g," ").trim();
   const [npkResult,nameResult]=await Promise.all([
    db.from("employees").select("id,npk,full_name,department_id,placement,departments:department_id(name)").ilike("npk","%"+safeTerm+"%").limit(30),
    db.from("employees").select("id,npk,full_name,department_id,placement,departments:department_id(name)").ilike("full_name","%"+safeTerm+"%").limit(30)
   ]);
   if(npkResult.error)throw npkResult.error;
   if(nameResult.error)throw nameResult.error;
   const employeeMap=new Map<string,any>();
   for(const employee of [...(npkResult.data||[]),...(nameResult.data||[])])employeeMap.set(employee.id,employee);
   const employeeIds=Array.from(employeeMap.keys());
   if(!employeeIds.length){setBatchReferenceResults([]);setBatchReferenceError("Karyawan tidak ditemukan.");return;}
   const rows=await fetchPagedRows((from,to)=>db.from("work_schedules")
    .select("id,batch_id,employee_id,work_date,schedule_status,shift_id,notes,shifts:shift_id(shift_code,start_time,end_time)")
    .in("employee_id",employeeIds)
    .gte("work_date",selectedBatch.start_date).lte("work_date",selectedBatch.end_date)
    .order("work_date",{ascending:true}).range(from,to));
   if(!rows.length){setBatchReferenceResults([]);setBatchReferenceError("Tidak ada jadwal pada periode batch ini untuk karyawan yang dicari.");return;}
   const scheduleIds=rows.map((row:any)=>row.id);
   const memberships=await fetchPagedRows((from,to)=>db.from("work_schedule_batch_items")
    .select("work_schedule_id,action,created_at")
    .eq("batch_id",selectedBatch.id).in("work_schedule_id",scheduleIds).order("created_at",{ascending:false}).range(from,to));
   const memberIds=new Set(memberships.map((item:any)=>item.work_schedule_id));
   const originIds=Array.from(new Set(rows.map((row:any)=>row.batch_id).filter(Boolean)));
   let originBatches:any[]=[];
   if(originIds.length){
    originBatches=await fetchPagedRows((from,to)=>db.from("work_schedule_batches")
     .select("id,batch_code").in("id",originIds).range(from,to));
   }
   const originMap=new Map(originBatches.map((batch:any)=>[batch.id,batch.batch_code]));
   setBatchReferenceResults(rows.map((row:any)=>({
    ...row,employees:employeeMap.get(row.employee_id),
    history_source_batch:row.batch_id?(originMap.get(row.batch_id)||"Batch asal"):"Legacy / Belum tertaut",
    history_can_reference:row.batch_id!==selectedBatch.id&&!memberIds.has(row.id),
    history_action:memberIds.has(row.id)?"SUDAH TERTAUT":row.batch_id?"BATCH LAIN":"UNLINKED"
   })));
   if(rows.every((row:any)=>row.batch_id===selectedBatch.id||memberIds.has(row.id))){
    setBatchReferenceError("Semua jadwal yang ditemukan sudah menjadi anggota atau referensi batch ini.");
   }
  }catch(e){setBatchReferenceError(errorText(e));}
  finally{setBatchReferenceLoading(false);}
 }

 async function referenceSchedulesToBatch(batch:any,rows:any[]){
  if(!batch||!rows.length)return;
  const candidates=rows.filter((row:any)=>row.history_can_reference);
  if(!candidates.length){setBatchError("Tidak ada jadwal tanpa relasi batch yang dapat ditautkan.");return;}
  if(!window.confirm("Tautkan "+candidates.length+" jadwal sebagai REFERENSI ke "+batch.batch_code+"? Kepemilikan batch asal tidak akan diubah."))return;
  setBatchActionLoading(true);setBatchError("");
  try{
   const db=createClient();
   const {data,error}=await db.rpc("reference_existing_work_schedules_to_batch",{
    p_batch_id:batch.id,p_schedule_ids:candidates.map((row:any)=>row.id)
   });
   if(error)throw error;
   setNotice(Number(data?.linked||0)+" jadwal ditautkan sebagai referensi. Batch asal dan nilai jadwal tidak diubah.");
   await openBatchDetail(batch);
  }catch(e){setBatchError(errorText(e));}
  finally{setBatchActionLoading(false);}
 }
 
async function cancelBatch(){
  if(!selectedBatch||!batchReason.trim()){setBatchError("Alasan pembatalan wajib diisi.");return;}
  setBatchActionLoading(true);setBatchError("");
  try{
   const db=createClient();
   const {data,error}=await db.rpc("cancel_work_schedule_batch",{p_batch_id:selectedBatch.id,p_reason:batchReason.trim()});
   if(error)throw error;
   if(!(data as any)?.success)throw new Error("Pembatalan batch tidak dapat dikonfirmasi.");
   setBatchReason("");setSelectedBatch(null);setBatchDependencies(null);await loadScheduleBatches();
   setNotice("Batch berhasil dibatalkan. Data absensi, lembur, dan payroll tidak dihapus.");
  }catch(e){setBatchError(errorText(e));}
  finally{setBatchActionLoading(false);}
 }

 async function previewCancelledBatchCleanup(batch:any){
  setCleanupTarget(batch);setCleanupPreview(null);setCleanupResult(null);setCleanupError("");setCleanupLoading(true);
  try{
   const db=createClient();
   const {data,error}=await db.rpc("preview_cancelled_schedule_cleanup",{p_batch_id:batch.id});
   if(error)throw error;
   setCleanupPreview(data);
  }catch(e){setCleanupError(errorText(e));}
  finally{setCleanupLoading(false);}
 }
 async function executeCancelledBatchCleanup(){
  if(!cleanupTarget||!cleanupPreview)return;
  const safeRows=Array.isArray(cleanupPreview.safe_preview)?cleanupPreview.safe_preview.filter((x:any)=>x.batch_id===cleanupTarget.id):[];
  const retainedRows=Array.isArray(cleanupPreview.retained_preview)?cleanupPreview.retained_preview.filter((x:any)=>x.batch_id===cleanupTarget.id):[];
  if(!safeRows.length){
   setCleanupError("Tidak ada referensi jadwal yang aman untuk dibersihkan pada batch ini. Jadwal yang masih memiliki dependensi tetap dipertahankan.");
   return;
  }
  if(!window.confirm("Lepaskan referensi batch CANCELLED "+cleanupTarget.batch_code+" pada "+safeRows.length+" jadwal yang lolos validasi? "+retainedRows.length+" jadwal dengan dependensi akan tetap dipertahankan. Baris jadwal, fingerprint mentah, absensi, lembur, dan payroll tidak akan dihapus."))return;
  setCleanupLoading(true);setCleanupError("");
  try{
   const db=createClient();
   const {data,error}=await db.rpc("execute_cancelled_schedule_cleanup",{p_batch_ids:[cleanupTarget.id]});
   if(error)throw error;
   if(!(data as any)?.success)throw new Error("Cleanup tidak dapat dikonfirmasi oleh database.");
   setCleanupResult(data);
   const {data:refreshed,error:refreshError}=await db.rpc("preview_cancelled_schedule_cleanup");
   if(refreshError)throw refreshError;
   setCleanupPreview(refreshed);
   await loadScheduleBatches();
   setNotice("Cleanup batch "+cleanupTarget.batch_code+" selesai. "+Number((data as any).detached_batch_links||0)+" referensi batch dilepaskan; "+Number((data as any).retained_with_dependencies||0)+" jadwal dipertahankan.");
  }catch(e){setCleanupError(errorText(e));}
  finally{setCleanupLoading(false);}
 }
 async function saveBatchRevision(){
  if(!selectedBatch||!batchReason.trim()){setBatchError("Alasan revisi wajib diisi.");return;}
  const batchOwnedIds=new Set(batchDetailRows.filter((row:any)=>row.history_editable).map((row:any)=>row.id));
  const edits=Object.entries(batchEditRows).filter(([id])=>batchOwnedIds.has(id));
  if(edits.length!==Object.keys(batchEditRows).length){
   setBatchError("Revisi hanya dapat dilakukan pada jadwal milik batch ini atau jadwal yang pernah diperbarui melalui batch ini. Referensi murni tidak dapat direvisi.");
   return;
  }
  if(!edits.length){setBatchError("Belum ada perubahan jadwal pada batch ini.");return;}
  setBatchActionLoading(true);setBatchError("");
  try{
   const db=createClient();
   const changes=edits.map(([id,edit])=>({id,schedule_status:edit.status,shift_id:edit.status==="SCHEDULED"?edit.shift_id:null}));
   const {data,error}=await db.rpc("revise_work_schedule_batch",{
    p_batch_id:selectedBatch.id,
    p_changes:changes,
    p_reason:batchReason.trim()
   });
   if(error)throw error;
   const result=data as any;
   setBatchEditRows({});setShowBatchEditor(false);
   setBatchReason("");
   await openBatchDetail({...selectedBatch,status:"REVISED"});
   await loadScheduleBatches();
   setNotice("Revisi tersimpan untuk "+Number(result?.updated_rows||edits.length)+" jadwal. Histori absensi tetap dipertahankan; payroll final dan lembur APPROVED/PAID tidak diubah.");
  }catch(e){setBatchError(errorText(e));}
  finally{setBatchActionLoading(false);}
 }
 const filteredScheduleBatches=scheduleBatches.filter(batch=>(batchDepartment==="ALL"||batch.department_id===batchDepartment)&&(batchLocation==="ALL"||batch.location_label===batchLocation)&&(batchStatus==="ALL"||batch.status===batchStatus)&&(!batchSearch.trim()||(batch.batch_code+" "+(batch.departments?.name||"")+" "+(batch.positions?.name||"")+" "+(batch.created_by||"")).toLowerCase().includes(batchSearch.trim().toLowerCase())));
 const filteredBatchDetails=batchDetailRows.filter(row=>!batchDetailSearch.trim()||((row.employees?.npk||"")+" "+(row.employees?.full_name||"")).toLowerCase().includes(batchDetailSearch.trim().toLowerCase()));
 async function loadScheduleData(){
  setScheduleLoading(true);setScheduleError("");
  try{
   if(!scheduleFrom||!scheduleTo||scheduleTo<scheduleFrom)throw new Error("Rentang tanggal jadwal tidak valid.");
   const db=createClient();
   const [er,dr,sr,sh]=await Promise.all([
    db.from("employees").select("id,npk,full_name,placement,department_id,position_id,positions:positions(name,employee_group,workdays_per_week,saturday_effective_minutes)").eq("employment_status","ACTIVE").order("full_name"),
    db.from("departments").select("id,name").eq("is_active",true).order("name"),
    fetchPagedRows((from,to)=>db.from("work_schedules").select("id,employee_id,shift_id,work_date,schedule_status,batch_id,notes").gte("work_date",scheduleFrom).lte("work_date",scheduleTo).order("work_date",{ascending:true}).range(from,to)),
    db.from("shifts").select("id,shift_code,shift_name,start_time,end_time,break_minutes,is_overnight,is_active").eq("is_active",true).order("shift_code")
   ]);
   if(er.error)throw er.error;if(dr.error)throw dr.error;if(sh.error)throw sh.error;
   const activeShifts=(sh.data||[]) as Shift[];
   setShifts(old=>activeShifts.length?activeShifts:old);
   setDepartments((dr.data||[]) as Array<{id:string;name:string}>);
   setScheduleEmployees((er.data||[]).map((e:any)=>({...e,position:Array.isArray(e.positions)?e.positions[0]:e.positions})));
   setScheduleRows(sr.map((row:any)=>({...row,shift:activeShifts.find(s=>s.id===row.shift_id)||null})));
   setScheduleShift(old=>old||activeShifts.find(s=>s.shift_code==="S1")?.id||activeShifts[0]?.id||"");
  }catch(e){setScheduleError(errorText(e));}finally{setScheduleLoading(false);}
 }
 useEffect(()=>{void loadScheduleData();},[]);
 const scheduleDayKeys=(()=>{const keys:string[]=[];if(!scheduleFrom||!scheduleTo||scheduleTo<scheduleFrom)return keys;const d=new Date(scheduleFrom+"T00:00:00");const end=new Date(scheduleTo+"T00:00:00");while(d<=end&&keys.length<62){keys.push([d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"));d.setDate(d.getDate()+1);}return keys;})();
 const isPlantOne=(e:any)=>String(e.placement||"").trim().toLowerCase().replace(/\s+/g," ").includes("plant 1");
 const visibleEmployees=scheduleEmployees.filter(e=>(scheduleDepartment==="ALL"||e.department_id===scheduleDepartment)&&(schedulePosition==="ALL"||e.position_id===schedulePosition)&&(scheduleMode==="PLANT1"?isPlantOne(e):!isPlantOne(e))&&(schedulePlacement==="ALL"||(schedulePlacement==="Plant 1"?isPlantOne(e):String(e.placement||"").trim().toLowerCase().replace(/\s+/g," ").includes("plant 2"))));
 function defaultDayStatus(e:any,date:string){
  const dow=new Date(date+"T00:00:00").getDay();const group=e.position?.employee_group;
  const fixedFiveDay=e.position?.workdays_per_week===5||group==="MANAGEMENT";
  if(fixedFiveDay&&(dow===0||dow===6))return "DAY_OFF" as const;
  if(dow===0)return "DAY_OFF" as const;
  if(dow===6&&((e.position?.saturday_effective_minutes??(group==="MANAGEMENT"?0:300))===0))return "DAY_OFF" as const;
  return "SCHEDULED" as const;
 }
 function getScheduleCell(employeeId:string,date:string){return scheduleRows.find(r=>r.employee_id===employeeId&&r.work_date===date)||null;}
 function holidayScheduleStatus(date:string){const h=holidayByDate.get(date);return h?.kind==="NATIONAL"?"HOLIDAY":includeJointLeave&&h?.kind==="JOINT_LEAVE"?"HOLIDAY":null;}
 function editScheduleCell(employeeId:string,date:string,status:"SCHEDULED"|"DAY_OFF"|"HOLIDAY",shiftId:string|null){
  setScheduleRows(old=>{const found=old.find(r=>r.employee_id===employeeId&&r.work_date===date);
   if(found)return old.map(r=>r.id===found.id?{...r,schedule_status:status,shift_id:status==="SCHEDULED"?shiftId:null,_dirty:true}:r);
   return [...old,{id:"new:"+employeeId+":"+date,employee_id:employeeId,work_date:date,schedule_status:status,shift_id:status==="SCHEDULED"?shiftId:null,notes:"Penyesuaian HRD."}];});
 }
 async function generateSchedule(){
  if(!scheduleDayKeys.length||scheduleDayKeys.length>62){setScheduleError("Rentang jadwal harus 1–62 hari.");return;}
  const plantOneMode=scheduleMode==="PLANT1";
  const effectiveShiftId=plantOneMode?shifts.find(s=>s.shift_code==="PLANT1"&&s.is_active)?.id||"":scheduleShift;
  if(!effectiveShiftId){setScheduleError(plantOneMode?"Shift PLANT1 belum tersedia atau tidak aktif. Periksa migration 067 dan master shift.":"Pilih default shift terlebih dahulu.");return;}
  const effectiveShift=shifts.find(s=>s.id===effectiveShiftId);
  if(plantOneMode&&(!effectiveShift||effectiveShift.shift_code!=="PLANT1"||String(effectiveShift.start_time).slice(0,5)!=="08:00"||String(effectiveShift.end_time).slice(0,5)!=="17:00"||effectiveShift.is_overnight)){
   setScheduleError("Mode Plant 1 wajib menggunakan shift PLANT1 aktif pukul 08:00–17:00. Shift NS5/NS6 tidak dapat digunakan.");
   return;
  }
  setScheduleSaving(true);setScheduleError("");setScheduleNotice("");
  try{
   const db=createClient();
   const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
   const employees=visibleEmployees;
   const employeeIds=employees.map((e:any)=>e.id);
   if(!employeeIds.length){setScheduleNotice("Tidak ada kandidat karyawan pada filter yang dipilih.");return;}
   const [existingRows,attendanceRows,overtimeRows]=await Promise.all([
    fetchPagedRows((from,to)=>db.from("work_schedules").select("id,employee_id,work_date,schedule_status,shift_id,batch_id").gte("work_date",scheduleFrom).lte("work_date",scheduleTo).in("employee_id",employeeIds).order("work_date",{ascending:true}).range(from,to)),
    fetchPagedRows((from,to)=>db.from("attendance_records").select("employee_id,attendance_date").gte("attendance_date",scheduleFrom).lte("attendance_date",scheduleTo).in("employee_id",employeeIds).range(from,to)),
    fetchPagedRows((from,to)=>db.from("overtime_records").select("employee_id,work_date,status").gte("work_date",scheduleFrom).lte("work_date",scheduleTo).in("employee_id",employeeIds).in("status",["APPROVED","PAID"]).range(from,to))
   ]);
   const existingByKey=new Map<string,any>();
   const duplicateKeys=new Set<string>();
   for(const row of existingRows||[]){
    const key=row.employee_id+"|"+row.work_date;
    if(existingByKey.has(key))duplicateKeys.add(key);
    else existingByKey.set(key,row);
   }
   const attendanceKeys=new Set((attendanceRows||[]).map((row:any)=>row.employee_id+"|"+row.attendance_date));
   const overtimeKeys=new Set((overtimeRows||[]).map((row:any)=>row.employee_id+"|"+row.work_date));
   const validRows:any[]=[];
   const missingRows:any[]=[];
   const needsCorrectionRows:any[]=[];
   const protectedRows:any[]=[];
   const candidateDetails:any[]=[];
   for(const employee of employees){
    for(const date of scheduleDayKeys){
     const key=employee.id+"|"+date;
     const existing=existingByKey.get(key);
     const holiday=holidayByDate.get(date);
     const holidayStatus=holidayScheduleStatus(date);
     const expectedStatus=holidayStatus||(plantOneMode?((existing?.schedule_status==="SCHEDULED"&&new Date(date+"T00:00:00").getDay()===0)?"SCHEDULED":new Date(date+"T00:00:00").getDay()===0?"DAY_OFF":defaultDayStatus(employee,date)):defaultDayStatus(employee,date));
     // Management and other fixed five-day positions use NS5 regardless of the
     // global default shift selected for operational/rolling-shift employees.
     const fixedFiveDay=employee.position?.employee_group==="MANAGEMENT"||employee.position?.workdays_per_week===5;
     const employeeShift=plantOneMode?effectiveShift:(fixedFiveDay?shifts.find(s=>s.shift_code==="NS5"&&s.is_active):effectiveShift);
     if(expectedStatus==="SCHEDULED"&&!employeeShift)throw new Error("Shift yang sesuai untuk "+employee.full_name+" belum tersedia. Pastikan master shift NS5 aktif untuk kelompok kerja 5 hari.");
     const expectedShiftId=expectedStatus==="SCHEDULED"?(employeeShift?.id||null):null;
     const expectedShiftCode=expectedStatus==="SCHEDULED"?(employeeShift?.shift_code||""):null;
     if(!existing){
      missingRows.push({employee,date,expectedStatus,expectedShiftId});
      continue;
     }
     const expectedMatch=existing.schedule_status===expectedStatus&&
       (expectedStatus!=="SCHEDULED" ? existing.shift_id===null : existing.shift_id===expectedShiftId);
     if(expectedMatch&&!duplicateKeys.has(key)){
      validRows.push({employee,date,existing});
      continue;
     }
     const protectedByTransactions=attendanceKeys.has(key)||overtimeKeys.has(key);
     const item={employee,date,existing,expectedStatus,expectedShiftCode,duplicate:duplicateKeys.has(key),hasAttendance:attendanceKeys.has(key),hasApprovedOvertime:overtimeKeys.has(key)};
     if(protectedByTransactions)protectedRows.push(item);
     else needsCorrectionRows.push(item);
     candidateDetails.push(item);
    }
   }
   const makeKey=(row:any)=>row.employee.id+"|"+row.date;
   const anomalyKeys=new Set(needsCorrectionRows.concat(protectedRows).map(makeKey));
   const safeMissingRows=missingRows.filter(row=>!existingByKey.has(row.employee.id+"|"+row.date));
   const insertRows=safeMissingRows;
   const scheduleSummary=""+employees.length+" kandidat karyawan / "+(employees.length*scheduleDayKeys.length)+" slot diperiksa: "+validRows.length+" jadwal valid, "+insertRows.length+" jadwal belum tersedia, "+needsCorrectionRows.length+" jadwal salah mapping tanpa transaksi, "+protectedRows.length+" jadwal perlu pemeriksaan transaksi.";
   setScheduleAudit({total:employees.length*scheduleDayKeys.length,valid:validRows.length,missing:safeMissingRows.length,needsCorrection:needsCorrectionRows.length,protected:protectedRows.length,items:needsCorrectionRows.concat(protectedRows).map((x:any)=>({date:x.date,npk:x.employee.npk,name:x.employee.full_name,placement:x.employee.placement,actualShift:(shifts.find(s=>s.id===x.existing.shift_id)?.shift_code||"Tidak diketahui"),expectedShift:x.expectedShiftCode||"OFF",status:x.expectedStatus,category:x.hasAttendance?"MEMILIKI_ABSENSI":x.hasApprovedOvertime?"MEMILIKI_LEMBUR":x.duplicate?"DUPLIKAT":"AMAN_DIKOREKSI"}))});
   if(!insertRows.length){
    setScheduleNotice(scheduleSummary+(anomalyKeys.size?" Jadwal anomali tidak diubah otomatis. Buka laporan anomali untuk pemeriksaan HRD.":" Tidak ada batch baru dibuat."));
    setScheduleRows(candidateDetails);
    await loadScheduleData();
    return;
   }
   const inserts=insertRows.map(row=>{
    const status=row.expectedStatus;
    const hasHoliday=Boolean(holidayByDate.get(row.date))&&holidayScheduleStatus(row.date)!==null;
    const holidayInfo=holidayByDate.get(row.date);
    return {employee_id:row.employee.id,work_date:row.date,schedule_status:status,shift_id:status==="SCHEDULED"?row.expectedShiftId:null,notes:hasHoliday?"Kalender Indonesia: "+holidayInfo!.name+" ("+(holidayInfo!.kind==="NATIONAL"?"Libur Nasional":"Cuti Bersama")+"). Status HOLIDAY dipilih otomatis; HRD dapat mengubahnya bila operasional tetap berjalan.":"Dibentuk dari aturan kerja kelompok/jabatan."};
   });
   const locationLabel=schedulePlacement!=="ALL"?schedulePlacement:
     (employees.every(isPlantOne)?"Plant 1":employees.every((e:any)=>String(e.placement||"").toLowerCase().includes("plant 2"))?"Plant 2":"Semua Lokasi");
   const batchPayload={
    batch_code:"WS-"+new Date().toISOString().replace(/[-:TZ.]/g,"").slice(0,14)+"-"+Math.random().toString(36).slice(2,6).toUpperCase(),
    department_id:scheduleDepartment==="ALL"?null:scheduleDepartment,
    location_label:locationLabel,
    position_id:schedulePosition==="ALL"?null:schedulePosition,
    start_date:scheduleFrom,end_date:scheduleTo,
    schedule_pattern:scheduleMode==="PLANT1"?"PLANT1":"AUTO / SHIFT PER KELOMPOK",
    total_employees:employees.length,
    total_slots:employees.length*scheduleDayKeys.length,
    total_skipped:needsCorrectionRows.length,
    total_unchanged:validRows.length,
    total_protected:protectedRows.length
   };
   const {data:result,error:saveError}=await db.rpc("apply_work_schedule_batch_changes",{
    p_batch:batchPayload,
    p_changes:inserts,
    p_allow_updates:false,
    p_reason:"Pembuatan jadwal otomatis melalui Planner"
   });
   if(saveError)throw saveError;
   if(!result?.success||!result?.batch_id)throw new Error("Database tidak mengonfirmasi penyimpanan batch secara utuh.");
   setScheduleNotice(scheduleSummary+" Batch "+result.batch_code+" berhasil disimpan secara atomik: "+Number(result.total_created||0)+" jadwal baru, "+Number(result.total_unchanged||0)+" tetap, "+Number(result.total_skipped||0)+" anomali dilewati, dan "+Number(result.total_protected||0)+" terlindungi.");
   await loadScheduleData();
  }catch(e){setScheduleError(errorText(e));}finally{setScheduleSaving(false);}
 }
 async function applyNonShiftSchedule(){
  if(!scheduleDayKeys.length||scheduleDayKeys.length>62){setScheduleError("Rentang jadwal harus 1–62 hari.");return;}
  if(!visibleEmployees.length){setScheduleError("Tidak ada karyawan pada filter yang dipilih.");return;}
  const plantOneMode=scheduleMode==="PLANT1";
  const nonShift=plantOneMode?null:shifts.find(s=>s.shift_code===scheduleMode&&s.is_active);
  if(!plantOneMode&&!nonShift){setScheduleError("Shift "+scheduleMode+" belum tersedia atau tidak aktif.");return;}
  let plantShift:Shift|undefined;
  if(plantOneMode){
   plantShift=shifts.find(s=>s.shift_code==="PLANT1"&&s.is_active);
   if(!plantShift||String(plantShift.start_time).slice(0,5)!=="08:00"||String(plantShift.end_time).slice(0,5)!=="17:00"||plantShift.is_overnight){
    setScheduleError("Konfigurasi shift PLANT1 harus aktif pukul 08:00–17:00 dan bukan overnight.");return;
   }
  }
  const modeLabel=plantOneMode?"Plant 1 08.00–17.00":scheduleMode==="NS5"?"Non Shift 5 Hari (08.00–17.00)":"Non Shift 6 Hari (08.00–16.00)";
  if(!window.confirm("Terapkan "+modeLabel+" untuk "+visibleEmployees.length+" karyawan pada "+scheduleDayKeys[0]+" s.d. "+scheduleDayKeys[scheduleDayKeys.length-1]+"? Jadwal yang tidak berubah tidak dibuat ulang. Jadwal dengan absensi, lembur APPROVED/PAID, atau payroll terkait akan dilindungi."))return;
  setScheduleSaving(true);setScheduleError("");setScheduleNotice("");
  try{
   const db=createClient();
   const employeeIds=visibleEmployees.map((e:any)=>e.id);
   const [attendanceRows,overtimeRows]=await Promise.all([
    fetchPagedRows((from,to)=>db.from("attendance_records").select("employee_id,attendance_date").gte("attendance_date",scheduleFrom).lte("attendance_date",scheduleTo).in("employee_id",employeeIds).range(from,to)),
    fetchPagedRows((from,to)=>db.from("overtime_records").select("employee_id,work_date,status").gte("work_date",scheduleFrom).lte("work_date",scheduleTo).in("employee_id",employeeIds).in("status",["APPROVED","PAID"]).range(from,to))
   ]);
   const attendanceSet=new Set(attendanceRows.map((x:any)=>x.employee_id+"|"+x.attendance_date));
   const overtimeSet=new Set(overtimeRows.map((x:any)=>x.employee_id+"|"+x.work_date));
   const changes:any[]=[];
   let unchanged=0,protectedCount=0;
   for(const employee of visibleEmployees){
    for(const date of scheduleDayKeys){
     const current=getScheduleCell(employee.id,date);
     const dow=new Date(date+"T00:00:00").getDay();
     let nextStatus:"SCHEDULED"|"DAY_OFF"|"HOLIDAY";
     if(plantOneMode){
      nextStatus=current?.schedule_status==="HOLIDAY"?"HOLIDAY":(dow===0&&current?.schedule_status!=="SCHEDULED"?"DAY_OFF":"SCHEDULED");
     }else{
      const fixedFiveDay=scheduleMode==="NS5"||employee.position?.workdays_per_week===5||employee.position?.employee_group==="MANAGEMENT";
      const weeklyOff=fixedFiveDay?(dow===0||dow===6):dow===0;
      nextStatus=current?.schedule_status==="HOLIDAY"?"HOLIDAY":weeklyOff?"DAY_OFF":(current?.schedule_status||defaultDayStatus(employee,date));
     }
     const nextShiftId=nextStatus==="SCHEDULED"?(plantOneMode?plantShift!.id:nonShift!.id):null;
     const nextNotes=current?.notes||(nextStatus==="SCHEDULED"?(plantOneMode?"Plant 1 fixed 08:00–17:00.":scheduleMode+" / Jadwal tetap pagi."):"Jadwal dibentuk dari pola kerja."));
     if(current&&current.schedule_status===nextStatus&&(current.shift_id||null)===nextShiftId){
      unchanged++;continue;
     }
     const key=employee.id+"|"+date;
     if(current&&(attendanceSet.has(key)||overtimeSet.has(key))){
      protectedCount++;continue;
     }
     changes.push({
      id:current?.id||null,employee_id:employee.id,work_date:date,
      schedule_status:nextStatus,shift_id:nextShiftId,notes:nextNotes
     });
    }
   }
   if(!changes.length){
    setScheduleNotice("Tidak ada perubahan yang perlu disimpan. "+unchanged+" jadwal sudah sesuai; "+protectedCount+" jadwal dilindungi. Tidak ada batch baru dibuat.");
    return;
   }
   const locationLabel=plantOneMode?"Plant 1":schedulePlacement==="ALL"?"Semua Lokasi":schedulePlacement;
   const batchPayload={
    batch_code:(plantOneMode?"WS-PLANT1-":"WS-"+scheduleMode+"-")+Date.now()+"-"+Math.random().toString(36).slice(2,6).toUpperCase(),
    department_id:scheduleDepartment==="ALL"?null:scheduleDepartment,
    location_label:locationLabel,
    position_id:schedulePosition==="ALL"?null:schedulePosition,
    start_date:scheduleFrom,end_date:scheduleTo,
    schedule_pattern:plantOneMode?"PLANT1 / 08:00-17:00":scheduleMode+" / "+nonShift!.shift_code,
    total_employees:visibleEmployees.length,
    total_slots:visibleEmployees.length*scheduleDayKeys.length,
    total_skipped:0,total_unchanged:unchanged,total_protected:protectedCount
   };
   const {data:result,error}=await db.rpc("apply_work_schedule_batch_changes",{
    p_batch:batchPayload,p_changes:changes,p_allow_updates:true,
    p_reason:"Penerapan pola "+(plantOneMode?"PLANT1":scheduleMode)+" melalui Planner"
   });
   if(error)throw error;
   if(!result?.success||!result?.batch_id)throw new Error("Database tidak mengonfirmasi penyimpanan batch secara utuh.");
   setScheduleNotice("Batch "+result.batch_code+" tersimpan secara atomik: "+Number(result.total_created||0)+" jadwal baru, "+Number(result.total_updated||0)+" diperbarui, "+Number(result.total_unchanged||0)+" tidak berubah, "+Number(result.total_protected||0)+" terlindungi. Batch asal jadwal yang diperbarui tetap dipertahankan.");
   await Promise.all([loadScheduleData(),loadScheduleBatches()]);
  }catch(e){setScheduleError(errorText(e));}
  finally{setScheduleSaving(false);}
 }
 async function saveScheduleChanges(){
  setScheduleSaving(true);setScheduleError("");setScheduleNotice("");
  try{
   const changedRows=scheduleRows.filter(r=>String(r.id).startsWith("new:")||Boolean(r._dirty));
   if(!changedRows.length){setScheduleNotice("Tidak ada perubahan jadwal untuk disimpan. Tidak ada batch baru dibuat.");return;}
   if(!scheduleFrom||!scheduleTo||scheduleTo<scheduleFrom)throw new Error("Rentang tanggal batch tidak valid.");
   const keys=new Set<string>();
   for(const row of changedRows){
    if(!row.employee_id||!row.work_date||row.work_date<scheduleFrom||row.work_date>scheduleTo)throw new Error("Ditemukan jadwal di luar periode batch.");
    const key=String(row.employee_id)+"|"+String(row.work_date);
    if(keys.has(key))throw new Error("Terdapat jadwal ganda untuk karyawan dan tanggal yang sama.");
    keys.add(key);
    if(row.schedule_status==="SCHEDULED"&&!row.shift_id)throw new Error("Shift wajib dipilih untuk jadwal berstatus Kerja.");
   }
   const db=createClient();
   const batchEmployees=Array.from(new Set(changedRows.map(r=>r.employee_id)));
   const batchPayload={
    batch_code:"WS-MANUAL-"+Date.now()+"-"+Math.random().toString(36).slice(2,6).toUpperCase(),
    department_id:scheduleDepartment==="ALL"?null:scheduleDepartment,
    location_label:schedulePlacement==="ALL"?"Semua Lokasi":schedulePlacement,
    position_id:schedulePosition==="ALL"?null:schedulePosition,
    start_date:scheduleFrom,end_date:scheduleTo,
    schedule_pattern:"MANUAL / SIMPAN PERUBAHAN",
    total_employees:batchEmployees.length,total_slots:changedRows.length,
    total_skipped:0,total_unchanged:0,total_protected:0
   };
   const changes=changedRows.map((row:any)=>({
    id:String(row.id).startsWith("new:")?null:row.id,
    employee_id:row.employee_id,work_date:row.work_date,
    schedule_status:row.schedule_status,
    shift_id:row.schedule_status==="SCHEDULED"?row.shift_id:null,
    notes:row.notes||null
   }));
   const {data:result,error}=await db.rpc("apply_work_schedule_batch_changes",{
    p_batch:batchPayload,p_changes:changes,p_allow_updates:true,
    p_reason:"Penyesuaian manual HRD melalui Planner"
   });
   if(error)throw error;
   if(!result?.success||!result?.batch_id)throw new Error("Database tidak mengonfirmasi penyimpanan batch secara utuh.");
   setScheduleNotice("Batch "+result.batch_code+" berhasil disimpan secara atomik: "+Number(result.total_created||0)+" jadwal baru dan "+Number(result.total_updated||0)+" jadwal diperbarui. Batch asal jadwal lama tidak dipindahkan.");
   await Promise.all([loadScheduleData(),loadScheduleBatches()]);
  }catch(e){setScheduleError(errorText(e));}
  finally{setScheduleSaving(false);}
 }

 async function deleteScheduleCell(row:any){
  if(String(row.id).startsWith("new:")){setScheduleRows(old=>old.filter(r=>r.id!==row.id));return;}
  if(!window.confirm("Hapus jadwal legacy ini? Jadwal yang sudah memiliki batch, absensi, lembur, payroll, atau histori batch akan otomatis ditolak oleh database."))return;
  const reason=window.prompt("Alasan penghapusan jadwal (minimal 5 karakter):");
  if(!reason||reason.trim().length<5){setScheduleError("Alasan penghapusan wajib diisi minimal 5 karakter.");return;}
  setScheduleSaving(true);setScheduleError("");
  try{
   const db=createClient();
   const {data,error}=await db.rpc("delete_legacy_work_schedule_safely",{p_schedule_id:row.id,p_reason:reason.trim()});
   if(error)throw error;
   if(!data?.success)throw new Error("Database tidak mengonfirmasi penghapusan.");
   await loadScheduleData();
   setScheduleNotice("Jadwal legacy berhasil dihapus dengan alasan tercatat.");
  }catch(e){setScheduleError(errorText(e));}
  finally{setScheduleSaving(false);}
 }

 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();
   const {data:{user},error:auth}=await db.auth.getUser();if(auth)throw auth;if(!user)throw new Error("Silakan login sebagai Super Admin atau HRD.");
   const {data:profile,error:p}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(p)throw p;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses modul ini hanya untuk Super Admin dan HRD.");
   const [rr,ss,pp]=await Promise.all([
    db.from("work_rule_settings").select("employee_group,workdays_per_week,effective_minutes_per_day,saturday_effective_minutes,break_minutes,short_break_minutes"),
    db.from("shifts").select("id,shift_code,shift_name,start_time,end_time,break_minutes,is_overnight,is_active").order("shift_code"),
    db.from("positions").select("id,name,employee_group,workdays_per_week,effective_minutes_per_day,saturday_effective_minutes,break_minutes,short_break_minutes,default_employment_type").order("name")
   ]);
   if(rr.error)throw rr.error;if(ss.error)throw ss.error;if(pp.error)throw pp.error;
   const actual=(rr.data||[]) as Rule[];
   setRules(initial.map(x=>actual.find(y=>y.employee_group===x.employee_group)||x));
   setShifts((ss.data||[]) as Shift[]);
   setPositionRules((pp.data||[]) as Array<{id:string;name:string;employee_group:string;workdays_per_week:number;effective_minutes_per_day:number;saturday_effective_minutes:number;break_minutes:number;short_break_minutes:number;default_employment_type:string}>);
  }catch(e){setError(errorText(e));}finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 function update(group:Rule["employee_group"],key:"workdays_per_week"|"effective_minutes_per_day"|"saturday_effective_minutes"|"break_minutes"|"short_break_minutes",value:number){
  setRules(old=>old.map(r=>r.employee_group===group?{...r,[key]:value}:r));
 }
 async function save(){
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user}}=await db.auth.getUser();
   if(!user)throw new Error("Sesi login berakhir. Silakan login kembali.");
   const {error:e}=await db.from("work_rule_settings").upsert(rules.map(r=>({...r,updated_at:new Date().toISOString(),updated_by:user.id})),{onConflict:"employee_group"});
   if(e)throw e;setNotice("Aturan hari kerja, istirahat utama, dan break tambahan berhasil disimpan.");
  }catch(e){setError(errorText(e));}finally{setSaving(false);}
 }
 const field="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800";
 const [activeScheduleTab,setActiveScheduleTab]=useState<"rules"|"planner"|"dayoff"|"history">("rules");
  useEffect(()=>{
   const requested=new URLSearchParams(window.location.search).get("tab");
   if(requested==="day-off")setActiveScheduleTab("dayoff");
   else if(requested==="planner"||requested==="history"||requested==="rules")setActiveScheduleTab(requested);
  },[]);
  function selectScheduleTab(tab:"rules"|"planner"|"dayoff"|"history"){
   setActiveScheduleTab(tab);
   const url=new URL(window.location.href);
   if(tab==="rules")url.searchParams.delete("tab");
   else url.searchParams.set("tab",tab==="dayoff"?"day-off":tab);
   window.history.replaceState(window.history.state,"",url.pathname+url.search+url.hash);
  }
 return <div className="space-y-6">
  <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[0.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Shift & Jadwal</h1><p className="mt-2 text-sm text-slate-500">Kelola aturan kerja, jadwal karyawan, hari OFF, dan riwayat pembuatan jadwal.</p></div><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></header>
  <nav aria-label="Tab Shift dan Jadwal" className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
   <button type="button" onClick={()=>selectScheduleTab("rules")} className={activeScheduleTab==="rules"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white shadow-sm":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900"}>1. Aturan Kerja & Shift</button>
   <button type="button" onClick={()=>{selectScheduleTab("planner");void loadScheduleData();}} className={activeScheduleTab==="planner"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white shadow-sm":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900"}>2. Jadwal Kerja</button>
   <button type="button" onClick={()=>selectScheduleTab("dayoff")} className={activeScheduleTab==="dayoff"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white shadow-sm":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900"}>3. Jadwal OFF</button>
   <button type="button" onClick={()=>{selectScheduleTab("history");void loadScheduleBatches();}} className={activeScheduleTab==="history"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white shadow-sm":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-white"}>4. Riwayat Pembuatan Jadwal</button>
  </nav>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}</div>}

  {activeScheduleTab==="planner"&&<>
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
   <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Penjadwalan Kerja Karyawan</h2><p className="text-xs text-slate-500">Bentuk jadwal aktual per karyawan dan tanggal untuk digunakan pada Absensi Harian.</p></div><button onClick={()=>void loadScheduleData()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">Muat Jadwal</button></div>
   {scheduleError&&<p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{scheduleError}</p>}
   {scheduleNotice&&<p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{scheduleNotice}</p>}
   {scheduleAudit&&<div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-amber-950">Hasil Validasi Jadwal Berdasarkan Lokasi</h3><span className="text-xs text-amber-900">{scheduleAudit.total} slot diperiksa</span></div><div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5"><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Jadwal valid</p><b className="text-lg">{scheduleAudit.valid}</b></div><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Belum tersedia</p><b className="text-lg">{scheduleAudit.missing}</b></div><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Salah mapping</p><b className="text-lg">{scheduleAudit.needsCorrection}</b></div><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Perlu pemeriksaan</p><b className="text-lg">{scheduleAudit.protected}</b></div><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Total slot</p><b className="text-lg">{scheduleAudit.total}</b></div></div>{scheduleAudit.items.length>0&&<details className="mt-2 rounded-lg border border-amber-200 bg-white p-2"><summary className="cursor-pointer text-xs font-semibold text-amber-950">Lihat detail jadwal yang memerlukan koreksi/pemeriksaan ({scheduleAudit.items.length})</summary><div className="mt-2 max-h-52 overflow-auto"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-amber-50"><tr><th className="p-2">Tanggal</th><th className="p-2">NPK / Karyawan</th><th className="p-2">Lokasi</th><th className="p-2">Shift aktual</th><th className="p-2">Seharusnya</th><th className="p-2">Kategori</th></tr></thead><tbody>{scheduleAudit.items.map((item:any,i:number)=><tr key={item.date+"|"+item.npk+"|"+i} className="border-t"><td className="p-2">{item.date}</td><td className="p-2">{item.npk} · {item.name}</td><td className="p-2">{item.placement}</td><td className="p-2">{item.actualShift}</td><td className="p-2">{item.expectedShift}</td><td className="p-2">{item.category}</td></tr>)}</tbody></table></div></details>}<p className="mt-2 text-xs text-amber-900">Jadwal salah mapping tidak ditimpa otomatis dan tidak dibuat duplikat. Koreksi historis harus melalui prosedur HRD.</p></div>}
   <div className="mt-4 grid gap-3 md:grid-cols-5">
    <label className="text-xs text-slate-600">Tanggal awal<input type="date" value={scheduleFrom} onChange={e=>setScheduleFrom(e.target.value)} className={field}/></label>
    <label className="text-xs text-slate-600">Tanggal akhir<input type="date" value={scheduleTo} onChange={e=>setScheduleTo(e.target.value)} className={field}/></label>
    <label className="text-xs text-slate-600">Departemen<select value={scheduleDepartment} onChange={e=>setScheduleDepartment(e.target.value)} className={field}><option value="ALL">Semua Departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label className="text-xs text-slate-600">Jabatan<select value={schedulePosition} onChange={e=>setSchedulePosition(e.target.value)} className={field}><option value="ALL">Semua Jabatan</option>{Array.from(new Map(scheduleEmployees.filter(e=>e.position_id&&e.position?.name).map(e=>[e.position_id,e.position.name])).entries()).sort((a,b)=>String(a[1]).localeCompare(String(b[1]))).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label className="text-xs text-slate-600">Lokasi (Penempatan)<select value={schedulePlacement} onChange={e=>{const value=e.target.value as "ALL"|"Plant 1"|"Plant 2";setSchedulePlacement(value);if(value==="Plant 1"){setScheduleMode("PLANT1");setScheduleShift(shifts.find(s=>s.shift_code==="PLANT1"&&s.is_active)?.id||"");}else if(value==="Plant 2"){setScheduleMode(old=>old==="PLANT1"?"NS6":old);setScheduleShift(old=>old&&shifts.some(s=>s.id===old&&s.is_active&&s.shift_code!=="PLANT1")?old:(shifts.find(s=>s.shift_code==="S1"&&s.is_active)?.id||shifts.find(s=>s.is_active&&s.shift_code!=="PLANT1")?.id||""));}else{setScheduleMode(old=>old==="PLANT1"?"NS6":old);setScheduleShift(old=>old&&shifts.some(s=>s.id===old&&s.is_active&&s.shift_code!=="PLANT1")?old:(shifts.find(s=>s.shift_code==="S1"&&s.is_active)?.id||""));}}} className={field}><option value="ALL">Semua Lokasi</option><option value="Plant 1">Plant 1</option><option value="Plant 2">Plant 2</option></select></label>
    <label className="text-xs text-slate-600">Default Shift<select value={scheduleShift} onChange={e=>setScheduleShift(e.target.value)} className={field}><option value="">Pilih shift</option>{shifts.filter(s=>s.is_active).map(s=><option key={s.id} value={s.id}>{s.shift_code} · {short(s.start_time)}–{short(s.end_time)}</option>)}</select></label>
   </div>
   <div className="mt-3 flex flex-wrap items-center gap-2"><button onClick={()=>void loadScheduleData()} disabled={scheduleLoading||scheduleSaving} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">Tampilkan Periode</button><button onClick={()=>void generateSchedule()} disabled={scheduleSaving||scheduleLoading||!visibleEmployees.length} className="rounded-lg bg-[#176044] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{scheduleSaving?"Memproses...":"Bentuk Jadwal Otomatis"}</button><label className="text-xs text-slate-600">Pola Non Shift<select value={scheduleMode} onChange={e=>setScheduleMode(e.target.value as "NS6"|"NS5"|"PLANT1")} className={field}><option value="NS6">NS6 · 08.00–16.00 · 6 hari</option><option value="NS5">NS5 · 08.00–17.00 · 5 hari</option><option value="PLANT1">Plant 1 · 08.00–17.00 · 6 hari</option></select></label><button onClick={()=>void applyNonShiftSchedule()} disabled={scheduleSaving||scheduleLoading||!visibleEmployees.length||!shifts.some(s=>s.shift_code===scheduleMode&&s.is_active)} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 disabled:opacity-50">Terapkan {scheduleMode} Tetap</button><button onClick={()=>void saveScheduleChanges()} disabled={scheduleSaving||scheduleLoading||!scheduleRows.length} className="rounded-lg border border-emerald-200 px-3 py-2 text-xs text-emerald-800">Simpan Perubahan</button><span className="text-xs text-slate-500">{visibleEmployees.length} karyawan · {scheduleDayKeys.length} hari</span></div>
   <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-slate-800">Kalender Masehi & Hari Libur Indonesia</h3><p className="text-xs text-slate-500">Tanggal menggunakan kalender Gregorian. Penanda hari libur tidak otomatis mengubah jadwal yang sudah tersimpan.</p></div><label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={includeJointLeave} onChange={e=>setIncludeJointLeave(e.target.checked)}/> Tampilkan Cuti Bersama</label></div><div className="mt-2 flex flex-wrap gap-2 text-xs"><span className="rounded-lg bg-rose-50 px-2 py-1 text-rose-700">● Libur Nasional</span><span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">● Cuti Bersama</span></div><div className="mt-3 flex flex-wrap gap-2">{INDONESIA_HOLIDAYS_2027.filter(h=>h.kind==="NATIONAL"||includeJointLeave).map(h=><span key={h.date} title={h.name} className={"rounded-md px-2 py-1 text-[10px] "+(h.kind==="NATIONAL"?"bg-rose-50 text-rose-700":"bg-amber-50 text-amber-800")}>{new Date(h.date+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short"})} · {h.name}</span>)}</div></div>
    <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="sticky left-0 bg-slate-50 p-3">Karyawan</th>{scheduleDayKeys.map(d=>{const h=holidayByDate.get(d);const marked=h&&(h.kind==="NATIONAL"||includeJointLeave);return <th key={d} title={marked?h.name:undefined} className={"min-w-[110px] p-2 text-center "+(marked?(h.kind==="NATIONAL"?"bg-rose-50 text-rose-700":"bg-amber-50 text-amber-800"):"")}><div>{new Date(d+"T00:00:00").toLocaleDateString("id-ID",{weekday:"short",day:"2-digit",month:"short"})}</div>{marked&&<div className="mt-1 text-[10px] font-semibold leading-3">{h.kind==="NATIONAL"?"Libur Nasional":"Cuti Bersama"}<br/>{h.name}</div>}</th>})}</tr></thead><tbody>{visibleEmployees.map(e=><tr key={e.id} className="border-t border-slate-100"><td className="sticky left-0 bg-white p-3"><div className="font-semibold">{e.full_name}</div><div className="text-slate-500">{e.npk}</div></td>{scheduleDayKeys.map(d=>{const row=getScheduleCell(e.id,d);const holidayStatus=holidayScheduleStatus(d);const sundayPlantOne=scheduleMode==="PLANT1"&&new Date(d+"T00:00:00").getDay()===0;const status=row?.schedule_status||(holidayStatus||(sundayPlantOne?"DAY_OFF":defaultDayStatus(e,d)));const shiftId=row?.shift_id||scheduleShift;return <td key={d} className="p-1"><div className="space-y-1">{holidayByDate.get(d)&&(holidayByDate.get(d)!.kind==="NATIONAL"||includeJointLeave)&&<div title={holidayByDate.get(d)!.name} className={"rounded px-1 py-0.5 text-center text-[9px] font-semibold "+(holidayByDate.get(d)!.kind==="NATIONAL"?"bg-rose-50 text-rose-700":"bg-amber-50 text-amber-800")}>{holidayByDate.get(d)!.kind==="NATIONAL"?"Libur Nasional":"Cuti Bersama"}</div>}<select value={status} aria-label={"Status "+e.full_name+" "+d} onChange={ev=>editScheduleCell(e.id,d,ev.target.value as "SCHEDULED"|"DAY_OFF"|"HOLIDAY",shiftId||null)} className="h-8 w-full rounded border border-slate-200 bg-white px-1"><option value="SCHEDULED">{scheduleMode==="PLANT1"&&new Date(d+"T00:00:00").getDay()===0?"Kerja Minggu (Kepala Produksi)":"Kerja"}</option><option value="DAY_OFF">OFF / Libur</option><option value="HOLIDAY">Libur Nasional / Libur Khusus</option></select>{status==="SCHEDULED"?<select value={scheduleMode==="PLANT1"?shifts.find(s=>s.shift_code==="PLANT1"&&s.is_active)?.id||shiftId:shiftId} aria-label={"Shift "+e.full_name+" "+d} onChange={ev=>editScheduleCell(e.id,d,"SCHEDULED",ev.target.value||null)} className="h-8 w-full rounded border border-slate-200 bg-white px-1"><option value="">Pilih shift</option>{shifts.filter(s=>s.is_active).map(s=><option key={s.id} value={s.id}>{s.shift_code}</option>)}</select>:<span className="block text-center text-[10px] text-slate-400">Libur</span>}{row&&<button onClick={()=>void deleteScheduleCell(row)} className="w-full text-[10px] text-rose-600">Hapus</button>}</div></td>})}</tr>)}</tbody></table>{!visibleEmployees.length&&<p className="p-6 text-center text-sm text-slate-500">Tidak ada karyawan aktif.</p>}</div>
   <p className="mt-3 text-xs leading-5 text-slate-500">Lokasi diambil dari kolom Penempatan pada master karyawan; master data dan template import tidak diubah. Plant 1 menggunakan pola PLANT1 (08.00–17.00 Senin–Sabtu). Hari Minggu default OFF; Kepala Produksi dapat mengubah karyawan tertentu menjadi Kerja (SCHEDULED) melalui kalender, menggunakan shift PLANT1. Plant 2 menggunakan pilihan shift yang tersedia (NS5, NS6, S1, S2). Pilihan lokasi hanya memfilter karyawan, tidak mengubah penempatan master. Jadwal yang sudah ada tidak ditimpa oleh pembentukan otomatis biasa. Maksimal 62 hari per proses.</p>
  </section>
  </>}
  {activeScheduleTab==="dayoff"&&<section className="rounded-2xl border border-slate-200 bg-white p-2 sm:p-4"><DayOffManagement/></section>}
  {activeScheduleTab==="history"&&<section className="space-y-4">
   <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Riwayat Pembuatan Jadwal</h2><p className="text-xs text-slate-500">Batch jadwal baru tercatat di sini. Jadwal lama tanpa batch tetap berada di kalender dan tidak diberi identitas batch secara asumtif.</p></div><button onClick={()=>void loadScheduleBatches()} className="rounded-lg border px-3 py-2 text-xs"><RefreshCw size={13} className="mr-1 inline"/> Muat Ulang</button></div>
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
     <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-amber-950">Pemulihan Riwayat Jadwal Lama</h3><p className="mt-1 text-xs text-amber-900">Fungsi umum untuk semua departemen, lokasi, dan periode. Hanya jadwal yang belum memiliki batch (batch_id kosong) yang dapat ditautkan; jadwal aktual tidak dibuat ulang atau diubah.</p></div><span className="rounded-full bg-white px-2 py-1 text-[11px] font-semibold text-amber-900">HRD / Super Admin</span></div>
     <div className="mt-3 grid gap-3 md:grid-cols-4">
      <label className="text-xs text-slate-700">Tanggal awal<input type="date" value={recoveryFrom} onChange={e=>{setRecoveryFrom(e.target.value);setRecoveryPreview(null);}} className={field}/></label>
      <label className="text-xs text-slate-700">Tanggal akhir<input type="date" value={recoveryTo} onChange={e=>{setRecoveryTo(e.target.value);setRecoveryPreview(null);}} className={field}/></label>
      <label className="text-xs text-slate-700">Departemen<select value={recoveryDepartment} onChange={e=>{setRecoveryDepartment(e.target.value);setRecoveryPreview(null);}} className={field}><option value="ALL">Semua Departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label className="text-xs text-slate-700">Lokasi<select value={recoveryLocation} onChange={e=>{setRecoveryLocation(e.target.value);setRecoveryPreview(null);}} className={field}><option value="ALL">Semua Lokasi</option><option value="Plant 1">Plant 1</option><option value="Plant 2">Plant 2</option></select></label>
     </div>
     <div className="mt-3 flex flex-wrap gap-2"><button onClick={()=>void previewLegacyScheduleRecovery()} disabled={recoveryLoading} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-950">{recoveryLoading?"Memeriksa...":"Preview Jadwal Tanpa Batch"}</button>{recoveryPreview&&<button onClick={()=>void exportLegacyRecoveryReport()} disabled={recoveryExporting} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">{recoveryExporting?"Menyiapkan...":"Export Detail Excel"}</button>}{recoveryPreview&&recoverySelectedEmployees.length>0&&<button onClick={()=>void executeLegacyScheduleRecovery()} disabled={recoveryLoading} className="rounded-lg bg-[#176044] px-3 py-2 text-xs font-semibold text-white">{recoveryLoading?"Memproses...":"Pulihkan "+recoverySelectedEmployees.length+" Karyawan Terpilih"}</button>}</div>
     {recoveryError&&<p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-white p-3 text-xs text-rose-700">{recoveryError}</p>}
     {recoveryPreview&&<div className="mt-3 rounded-lg border border-amber-200 bg-white p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><div><p className="text-[11px] text-slate-500">Jadwal tanpa batch</p><b className="text-xl">{recoveryPreview.total_schedules||0}</b></div><div><p className="text-[11px] text-slate-500">Karyawan terdampak</p><b className="text-xl">{recoveryPreview.total_employees||0}</b></div><div><p className="text-[11px] text-slate-500">Kelompok batch</p><b className="text-xl">{Array.isArray(recoveryPreview.groups)?recoveryPreview.groups.length:0}</b></div></div>
      <div className="mt-3 grid gap-2 md:grid-cols-3"><input value={recoveryEmployeeSearch} onChange={e=>setRecoveryEmployeeSearch(e.target.value)} placeholder="Cari NPK / nama karyawan" className={field}/><select value={recoveryStatusFilter} onChange={e=>setRecoveryStatusFilter(e.target.value)} className={field}><option value="ALL">Semua Status Jadwal</option><option value="SCHEDULED">Kerja / SCHEDULED</option><option value="DAY_OFF">OFF / DAY_OFF</option><option value="HOLIDAY">Libur / HOLIDAY</option></select><div className="flex gap-2"><button onClick={()=>setRecoverySelectedEmployees((recoveryPreview.employees||[]).filter((e:any)=>recoveryEmployeeMatchesFilter(e)).map((e:any)=>e.employee_id))} className="flex-1 rounded-lg border px-2 py-2 text-[11px]">Pilih Ditampilkan</button><button onClick={()=>setRecoverySelectedEmployees([])} className="flex-1 rounded-lg border px-2 py-2 text-[11px]">Batalkan Pilihan</button></div></div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-semibold">{recoverySelectedEmployees.length} karyawan dipilih · {recoveryDetailRows.filter((r:any)=>recoverySelectedEmployees.includes(r.employee_id)&&!r.batch_id).length} jadwal akan dipulihkan</span><button onClick={()=>{const ids=(recoveryPreview.employees||[]).map((e:any)=>e.employee_id);setRecoverySelectedEmployees(ids);}} className="rounded-lg border px-3 py-1.5">Pilih Semua Hasil Preview</button></div>
      <div className="mt-3 max-h-[480px] overflow-auto rounded-lg border"><table className="w-full min-w-[920px] text-left text-xs"><thead className="sticky top-0 bg-slate-50"><tr><th className="p-2">Pilih</th><th className="p-2">NPK</th><th className="p-2">Nama Karyawan</th><th className="p-2">Departemen / Lokasi</th><th className="p-2">Jumlah Jadwal</th><th className="p-2">Rincian</th></tr></thead><tbody>{(recoveryPreview.employees||[]).filter((e:any)=>recoveryEmployeeMatchesFilter(e)).map((employee:any)=><React.Fragment key={employee.employee_id}><tr className="border-t"><td className="p-2"><input type="checkbox" checked={recoverySelectedEmployees.includes(employee.employee_id)} onChange={e=>setRecoverySelectedEmployees(old=>e.target.checked?Array.from(new Set([...old,employee.employee_id])):old.filter(id=>id!==employee.employee_id))}/></td><td className="p-2 font-medium">{employee.npk}</td><td className="p-2">{employee.full_name}</td><td className="p-2">{employee.department_name} / {employee.location_label}</td><td className="p-2">{employee.schedule_count}</td><td className="p-2"><button onClick={()=>setRecoveryExpandedEmployees(old=>old.includes(employee.employee_id)?old.filter(id=>id!==employee.employee_id):[...old,employee.employee_id])} className="rounded border px-2 py-1">{recoveryExpandedEmployees.includes(employee.employee_id)?"Tutup":"Lihat jadwal"}</button></td></tr>{recoveryExpandedEmployees.includes(employee.employee_id)&&recoveryDetailRows.filter((row:any)=>row.employee_id===employee.employee_id&&(recoveryStatusFilter==="ALL"||row.schedule_status===recoveryStatusFilter)).map((row:any)=><tr key={row.id} className="bg-slate-50 border-t"><td className="p-2"/><td className="p-2" colSpan={2}>{row.work_date}</td><td className="p-2">{row.shifts?.shift_code||"—"}</td><td className="p-2">{row.schedule_status}</td><td className="p-2">{row.batch_id?"Sudah tertaut":"Belum memiliki batch"}</td></tr>)}</React.Fragment>)}{!recoveryPreview.employees?.length&&<tr><td colSpan={6} className="p-6 text-center text-slate-500">Tidak ada jadwal tanpa batch pada filter ini.</td></tr>}</tbody></table></div>
      <p className="mt-2 text-[11px] text-slate-500">Filter dan pencarian hanya mengatur tampilan. Pilihan recovery dikirim kembali ke RPC database sebagai daftar employee_id. Jadwal yang sudah tertaut otomatis dilewati.</p>
     </div>}
     {recoveryResult&&<div className="mt-3 rounded-lg border border-emerald-200 bg-white p-3 text-xs text-emerald-800"><b>Recovery selesai</b><p>{recoveryResult.total_employees_processed||0} karyawan · {recoveryResult.total_schedules_linked||0} jadwal · {recoveryResult.total_batches||0} batch.</p>{(recoveryResult.batches||[]).map((b:any)=><p key={b.batch_id}>{b.batch_code} — {b.department_name} / {b.location_label}: {b.schedule_count} jadwal</p>)}</div>}
    </div>
    <div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Batch aktif</p><b className="text-2xl">{scheduleBatches.filter(x=>x.status==="ACTIVE").length}</b></div><div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-amber-700">Batch direvisi</p><b className="text-2xl">{scheduleBatches.filter(x=>x.status==="REVISED").length}</b></div><div className="rounded-xl bg-slate-100 p-3"><p className="text-xs text-slate-600">Batch dibatalkan</p><b className="text-2xl">{scheduleBatches.filter(x=>x.status==="CANCELLED").length}</b></div></div>
    <div className="mt-4 grid gap-3 md:grid-cols-4"><select value={batchDepartment} onChange={e=>setBatchDepartment(e.target.value)} className={field}><option value="ALL">Semua Departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select><select value={batchLocation} onChange={e=>setBatchLocation(e.target.value)} className={field}><option value="ALL">Semua Lokasi</option><option>Plant 1</option><option>Plant 2</option></select><select value={batchStatus} onChange={e=>setBatchStatus(e.target.value)} className={field}><option value="ALL">Semua Status</option><option value="ACTIVE">AKTIF</option><option value="REVISED">DIREVISI</option><option value="CANCELLED">DIBATALKAN</option></select><div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={batchSearch} onChange={e=>setBatchSearch(e.target.value)} placeholder="Cari batch / departemen" className={field+" pl-9"}/></div></div>
    {batchError&&<p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{batchError}</p>}
    <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-3">Dibuat</th><th className="p-3">Kode Batch</th><th className="p-3">Departemen / Lokasi</th><th className="p-3">Periode</th><th className="p-3">Pola / Shift</th><th className="p-3">Karyawan</th><th className="p-3">Baru / Diperbarui / Dilewati</th><th className="p-3">Status</th><th className="p-3">Aksi</th></tr></thead><tbody>{filteredScheduleBatches.map(batch=><tr key={batch.id} className="border-t"><td className="p-3">{new Date(batch.created_at).toLocaleString("id-ID")}</td><td className="p-3 font-semibold">{batch.batch_code}</td><td className="p-3">{batch.departments?.name||"Semua"} / {batch.location_label||"—"}</td><td className="p-3">{batch.start_date} – {batch.end_date}</td><td className="p-3">{batch.schedule_pattern||"—"}</td><td className="p-3">{batch.total_employees}</td><td className="p-3">{Number(batch.total_created||0)} / {Number(batch.total_updated||0)} / {Number(batch.total_skipped||0)}</td><td className="p-3"><span className={"rounded-full px-2 py-1 "+(batch.status==="CANCELLED"?"bg-slate-100":batch.status==="REVISED"?"bg-amber-100 text-amber-800":"bg-emerald-100 text-emerald-800")}>{batch.status==="CANCELLED"?"DIBATALKAN":batch.status==="REVISED"?"DIREVISI":"AKTIF"}</span></td><td className="p-3"><div className="flex flex-wrap gap-1.5"><button onClick={()=>void openBatchDetail(batch)} className="rounded-lg border px-3 py-1.5">Detail</button>{batch.status==="CANCELLED"&&<button onClick={()=>void previewCancelledBatchCleanup(batch)} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-medium text-amber-800">Bersihkan</button>}</div></td></tr>)}{!filteredScheduleBatches.length&&<tr><td colSpan={9} className="p-8 text-center text-slate-500">{batchLoading?"Memuat riwayat...":"Belum ada batch pada filter ini. Batch lama mungkin belum memiliki identitas batch."}</td></tr>}</tbody></table></div>
   </div>

   {cleanupTarget&&<div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="cleanup-title"><div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
    <div className="flex items-start justify-between gap-3"><div><h3 id="cleanup-title" className="font-semibold text-slate-900">Bersihkan Referensi Batch CANCELLED</h3><p className="mt-1 text-xs text-slate-500">{cleanupTarget.batch_code} · {cleanupTarget.start_date} – {cleanupTarget.end_date}</p></div><button onClick={()=>setCleanupTarget(null)} className="rounded-lg border px-3 py-2 text-xs"><X size={13} className="mr-1 inline"/> Tutup</button></div>
    <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Fungsi ini bukan hard delete. Sistem hanya melepaskan batch_id dari jadwal yang tidak memiliki dependensi. Jadwal, fingerprint mentah, histori absensi, lembur, dan payroll tetap dipertahankan. Preview harus berhasil sebelum tombol eksekusi tersedia.</p>
    {cleanupLoading&&!cleanupPreview&&!cleanupResult?<p className="py-8 text-center text-sm text-slate-500">Memeriksa dependensi jadwal...</p>:null}
    {cleanupPreview&&(()=>{const safeRows=(cleanupPreview.safe_preview||[]).filter((x:any)=>x.batch_id===cleanupTarget.id);const retainedRows=(cleanupPreview.retained_preview||[]).filter((x:any)=>x.batch_id===cleanupTarget.id);const totalForBatch=safeRows.length+retainedRows.length;return <><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-100 p-3"><p className="text-xs text-slate-500">Total jadwal CANCELLED (semua batch)</p><b className="text-2xl">{Number(cleanupPreview.cancelled_schedule_count||0)}</b></div><div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Aman dibersihkan (semua batch)</p><b className="text-2xl">{Number(cleanupPreview.safe_to_detach_count||0)}</b></div><div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-amber-800">Dipertahankan (semua batch)</p><b className="text-2xl">{Number(cleanupPreview.retained_with_dependencies_count||0)}</b></div></div><div className="mt-3 rounded-xl border p-3"><h4 className="text-sm font-semibold">Hasil untuk batch ini</h4><div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4"><div className="rounded-lg bg-slate-50 p-2"><p className="text-[11px] text-slate-500">Total jadwal</p><b>{totalForBatch}</b></div><div className="rounded-lg bg-emerald-50 p-2"><p className="text-[11px] text-emerald-700">Aman dibersihkan</p><b>{safeRows.length}</b></div><div className="rounded-lg bg-amber-50 p-2"><p className="text-[11px] text-amber-800">Dipertahankan</p><b>{retainedRows.length}</b></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-[11px] text-slate-500">Sudah dibersihkan</p><b>{Math.max(0,Number(cleanupTarget.total_created||0)-totalForBatch)}</b></div></div><p className="mt-2 text-xs text-slate-600">{safeRows.length===0?"Tidak ada referensi jadwal yang perlu dibersihkan.":retainedRows.length>0?"Jadwal aman dapat dibersihkan; jadwal dengan dependensi akan tetap dipertahankan.":"Seluruh jadwal pada batch ini tidak memiliki dependensi yang menghalangi cleanup."}</p></div><details className="mt-3 rounded-xl border p-3"><summary className="cursor-pointer text-xs font-semibold">Lihat jadwal yang dipertahankan untuk batch ini</summary><div className="mt-2 max-h-48 overflow-auto text-xs">{retainedRows.map((x:any)=><p key={x.work_schedule_id} className="border-t py-2">{x.work_date} · {x.employee_id} — Absensi: {x.attendance_count}, lembur: {x.overtime_count}, payroll: {x.payroll_count}, sumber fingerprint lembur: {x.fingerprint_overtime_source_count}</p>)}</div></details></>;})()}
    {cleanupResult&&<div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">Cleanup selesai: {cleanupResult.detached_batch_links} referensi dilepaskan, {cleanupResult.retained_with_dependencies} jadwal dipertahankan. Tidak ada data histori yang dihapus.</div>}
    {cleanupError&&<p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{cleanupError}</p>}
    <div className="mt-4 flex flex-wrap justify-end gap-2"><button onClick={()=>void previewCancelledBatchCleanup(cleanupTarget)} disabled={cleanupLoading} className="rounded-lg border px-3 py-2 text-xs">Preview Ulang</button><button onClick={()=>void executeCancelledBatchCleanup()} disabled={cleanupLoading||!cleanupPreview||Boolean(cleanupPreview.retained_preview?.some((x:any)=>x.batch_id===cleanupTarget.id))||!(cleanupPreview.safe_preview||[]).some((x:any)=>x.batch_id===cleanupTarget.id)||Boolean(cleanupResult)} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{cleanupLoading?"Memproses...":"Konfirmasi Bersihkan Referensi"}</button></div>
   </div></div>}
   {selectedBatch&&<div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="batch-detail-title"><div className="max-h-[90vh] w-full max-w-6xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 id="batch-detail-title" className="font-semibold text-slate-900">Detail {selectedBatch.batch_code}</h3><p className="mt-1 text-xs text-slate-500">{selectedBatch.start_date} – {selectedBatch.end_date} · {selectedBatch.departments?.name||"Semua departemen"} · {selectedBatch.location_label||"Semua lokasi"} · {selectedBatch.total_employees} karyawan</p></div><button onClick={()=>setSelectedBatch(null)} className="rounded-lg border px-3 py-2 text-xs"><X size={13} className="mr-1 inline"/> Tutup</button></div>
    <div className="mt-3 flex flex-wrap items-center gap-2"><input value={batchDetailSearch} onChange={e=>setBatchDetailSearch(e.target.value)} placeholder="Cari nama / NPK" className={field+" max-w-sm"}/>{selectedBatch.status!=="CANCELLED"&&<button onClick={()=>setShowBatchEditor(x=>!x)} className="rounded-lg bg-[#176044] px-3 py-2 text-xs text-white"><Pencil size={13} className="mr-1 inline"/> Revisi Jadwal</button>}</div>
    {selectedBatch.status!=="CANCELLED"&&<div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3">
     <h4 className="text-sm font-semibold text-slate-800">Cari jadwal dari batch lain</h4>
     <p className="mt-1 text-xs text-slate-600">Cari NPK atau nama karyawan untuk menemukan jadwal pada periode batch ini. Penautan hanya membuat referensi; batch asal tidak dipindahkan.</p>
     <div className="mt-2 flex flex-wrap gap-2">
      <input value={batchReferenceSearch} onChange={e=>setBatchReferenceSearch(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")void searchCrossBatchScheduleReferences();}} placeholder="Contoh: P022516 atau Purba Abdul" className={field+" max-w-sm"}/>
      <button type="button" onClick={()=>void searchCrossBatchScheduleReferences()} disabled={batchReferenceLoading} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{batchReferenceLoading?"Mencari...":"Cari Jadwal"}</button>
     </div>
     {batchReferenceError&&<p className="mt-2 text-xs text-amber-800">{batchReferenceError}</p>}
     {batchReferenceResults.filter((row:any)=>row.history_can_reference).length>0&&<div className="mt-2 max-h-48 overflow-auto rounded-lg border bg-white">
      {batchReferenceResults.filter((row:any)=>row.history_can_reference).map((row:any)=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b p-2 text-xs last:border-b-0">
       <div><b>{row.employees?.npk} · {row.employees?.full_name}</b><div className="mt-1 text-slate-500">{row.work_date} · {row.schedule_status} · {row.shifts?.shift_code||"Tanpa shift"} · Asal: {row.history_source_batch}</div></div>
       <button type="button" onClick={()=>void referenceSchedulesToBatch(selectedBatch,[row])} disabled={batchActionLoading} className="rounded-lg border border-emerald-300 px-3 py-1.5 font-semibold text-emerald-800 disabled:opacity-50">Tautkan Referensi</button>
      </div>)}
     </div>}
     {batchReferenceResults.length>0&&batchReferenceResults.every((row:any)=>!row.history_can_reference)&&<p className="mt-2 text-xs text-slate-500">Jadwal yang ditemukan sudah terkait dengan batch ini.</p>}
    </div>}
    {batchDetailLoading?<p className="p-6 text-center text-sm text-slate-500">Memuat detail batch...</p>:<div className="mt-3 max-h-[55vh] overflow-auto rounded-xl border"><table className="w-full min-w-[900px] text-left text-xs"><thead className="sticky top-0 bg-slate-50"><tr><th className="p-3">Tanggal</th><th className="p-3">NPK / Karyawan</th><th className="p-3">Departemen</th><th className="p-3">Lokasi</th><th className="p-3">Status Jadwal</th><th className="p-3">Shift</th><th className="p-3">Jam</th><th className="p-3">Sumber Batch</th><th className="p-3">Status Perubahan</th></tr></thead><tbody>{filteredBatchDetails.map(row=>{const edit=batchEditRows[row.id];const status=edit?.status||row.schedule_status;const shift=edit?.shift_id??row.shift_id;return <tr key={row.id} className="border-t"><td className="p-3">{row.work_date}</td><td className="p-3"><b>{row.employees?.npk}</b><br/>{row.employees?.full_name}</td><td className="p-3">{row.employees?.departments?.name||"—"}</td><td className="p-3">{row.employees?.placement||"—"}</td><td className="p-3">{showBatchEditor&&row.history_editable?<select value={status} onChange={e=>setBatchEditRows(old=>({...old,[row.id]:{status:e.target.value as any,shift_id:shift}}))} className="rounded border p-2"><option value="SCHEDULED">KERJA</option><option value="DAY_OFF">OFF</option><option value="HOLIDAY">LIBUR</option></select>:status}</td><td className="p-3">{showBatchEditor&&row.history_editable&&status==="SCHEDULED"?<select value={shift||""} onChange={e=>setBatchEditRows(old=>({...old,[row.id]:{status:"SCHEDULED",shift_id:e.target.value||null}}))} className="rounded border p-2"><option value="">Pilih shift</option>{shifts.map(sh=><option key={sh.id} value={sh.id}>{sh.shift_code}</option>)}</select>:row.shifts?.shift_code||"—"}</td><td className="p-3">{row.shifts?short(row.shifts.start_time)+"–"+short(row.shifts.end_time):"—"}</td><td className="p-3"><span className="rounded bg-slate-100 px-2 py-1">{row.history_source_batch||"Legacy / Tidak diketahui"}</span>{row.history_action&&<div className="mt-1 text-[10px] text-slate-500">{row.history_action==="UNLINKED"?"Belum ada relasi batch":("Relasi "+row.history_action)}</div>}{row.history_can_reference&&<div className="mt-1"><button type="button" onClick={()=>void referenceSchedulesToBatch(selectedBatch,[row])} className="text-[10px] font-semibold text-emerald-700 underline">Tautkan sebagai referensi</button></div>}</td><td className="p-3"><span className={row.history_duplicate?"rounded bg-rose-50 px-2 py-1 text-rose-700":"rounded bg-slate-100 px-2 py-1"}>{row.history_change_status||"LEGACY / TIDAK DIKETAHUI"}</span></td></tr>;})}{!filteredBatchDetails.length&&<tr><td colSpan={9} className="p-6 text-center text-slate-500">Tidak ada jadwal relevan pada rentang periode batch ini.</td></tr>}</tbody></table></div>}
    {batchPlantOneShiftAnomalies.length>0&&<div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3" role="status"><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-amber-950">Audit Anomali Shift Plant 1</h4><span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">{batchPlantOneShiftAnomalies.length} jadwal tidak sesuai</span></div><p className="mt-1 text-xs text-amber-900">Ditemukan jadwal karyawan Plant 1 yang memakai shift selain PLANT1. Laporan ini hanya membaca data; tidak ada jadwal historis yang diubah otomatis.</p><div className="mt-2 max-h-40 overflow-auto rounded-lg border border-amber-200 bg-white"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-amber-50"><tr><th className="p-2">Tanggal</th><th className="p-2">NPK / Karyawan</th><th className="p-2">Shift aktual</th></tr></thead><tbody>{batchPlantOneShiftAnomalies.map((row:any)=><tr key={row.id} className="border-t border-amber-100"><td className="p-2">{row.work_date}</td><td className="p-2">{row.employees?.npk||"—"} · {row.employees?.full_name||"—"}</td><td className="p-2">{(Array.isArray(row.shifts)?row.shifts[0]:row.shifts)?.shift_code||"Tidak diketahui"}</td></tr>)}</tbody></table></div></div>}
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="flex items-center justify-between gap-2"><h4 className="text-sm font-semibold text-slate-800">Status Referensi Transaksi</h4><button onClick={()=>void openBatchDetail(selectedBatch)} className="rounded-lg border bg-white px-2 py-1 text-[11px]">Periksa Ulang</button></div>{batchDependencies?<><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5"><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Jadwal asal</p><b>{batchDependencies.schedule_count}</b></div><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Anggota histori</p><b>{batchDependencies.history_count||0}</b></div><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Absensi terkait</p><b>{batchDependencies.attendance_count}</b></div><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Lembur terkait</p><b>{batchDependencies.overtime_count}</b></div><div className="rounded-lg bg-white p-2"><p className="text-[11px] text-slate-500">Payroll terkait</p><b>{batchDependencies.payroll_count}</b></div></div><p className={"mt-2 text-xs "+(batchDependencies.can_cancel?"text-emerald-700":"text-amber-800")}>{batchDependencies.can_cancel?"Belum ada transaksi terkait. Batch dapat dibatalkan.":"Ada transaksi terkait. Pembatalan diblokir untuk menjaga histori. Gunakan revisi atau prosedur koreksi transaksi."}</p></>:<p className="mt-2 text-xs text-slate-500">Memeriksa referensi absensi, lembur, dan payroll…</p>}</div>
    {showBatchEditor&&<div className="mt-3 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs text-amber-900">Revisi dapat dilakukan pada jadwal milik batch ini atau jadwal yang pernah diperbarui melalui batch ini. Referensi murni dari batch lain tetap hanya-baca. Payroll final akan memblokir revisi. Absensi terkait dipertahankan dan tidak diproses ulang otomatis. Alasan wajib dicatat.</p><textarea value={batchReason} onChange={e=>setBatchReason(e.target.value)} placeholder="Alasan revisi..." className="min-h-20 w-full rounded-lg border p-3 text-sm"/><div className="flex justify-end gap-2"><button onClick={()=>setShowBatchEditor(false)} className="rounded-lg border px-3 py-2 text-xs">Batal</button><button onClick={()=>void saveBatchRevision()} disabled={batchActionLoading} className="rounded-lg bg-[#176044] px-3 py-2 text-xs text-white">Simpan Revisi ({Object.keys(batchEditRows).length})</button></div></div>}
    {selectedBatch.status!=="CANCELLED"&&<div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3"><h4 className="text-sm font-semibold text-rose-900">Batalkan Batch</h4><p className="mt-1 text-xs text-rose-800">Soft delete. Jika ditemukan referensi absensi, lembur, atau payroll, pembatalan akan ditolak. Tidak ada data historis terkait yang dihapus.</p><textarea value={batchReason} onChange={e=>setBatchReason(e.target.value)} placeholder="Alasan pembatalan..." className="mt-2 min-h-16 w-full rounded-lg border p-3 text-sm"/>{batchError&&<p role="alert" className="mt-2 rounded-lg border border-rose-300 bg-white p-3 text-xs font-medium text-rose-800">{batchError}</p>}<button onClick={()=>void cancelBatch()} disabled={batchActionLoading||!batchDependencies?.can_cancel} className="mt-2 rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">{batchActionLoading?"Memproses pembatalan...":"Konfirmasi Batalkan Batch"}</button></div>}
    </div>
   </div>}
  </section>}
  {activeScheduleTab==="rules"&&<>
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><CalendarDays className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Standar Hari Kerja & Jam Efektif</h2><p className="text-xs text-slate-500">Jam efektif di luar waktu istirahat.</p></div></div>
   <div className="mt-4 grid gap-3 md:grid-cols-3">{rules.map(r=><article key={r.employee_group} className="rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-900">{label[r.employee_group]}</h3><label className="mt-3 block text-xs text-slate-600">Hari kerja per minggu<input type="number" min="1" max="7" value={r.workdays_per_week} onChange={e=>update(r.employee_group,"workdays_per_week",Number(e.target.value))} className={field}/></label><label className="mt-3 block text-xs text-slate-600">Jam efektif per hari (menit)<input type="number" min="1" max="1440" value={r.effective_minutes_per_day} onChange={e=>update(r.employee_group,"effective_minutes_per_day",Number(e.target.value))} className={field}/></label><p className="mt-2 text-sm font-medium text-emerald-800">Senin–Jumat: {hm(r.effective_minutes_per_day)} per hari</p><label className="mt-3 block text-xs text-slate-600">Jam efektif hari Sabtu (menit)<input type="number" min="0" max="1440" value={r.saturday_effective_minutes} onChange={e=>update(r.employee_group,"saturday_effective_minutes",Number(e.target.value))} className={field}/></label><p className="mt-2 text-xs text-slate-500">Sabtu: {r.saturday_effective_minutes?hm(r.saturday_effective_minutes):"Tidak dijadwalkan"}</p><label className="mt-3 block text-xs text-slate-600">Istirahat utama (menit)<input type="number" min="0" max="600" value={r.break_minutes} onChange={e=>update(r.employee_group,"break_minutes",Number(e.target.value))} className={field}/></label><label className="mt-3 block text-xs text-slate-600">Break tambahan (menit)<input type="number" min="0" max="120" value={r.short_break_minutes} onChange={e=>update(r.employee_group,"short_break_minutes",Number(e.target.value))} className={field}/></label><p className="mt-2 text-xs text-slate-500">Total jeda harian: {r.break_minutes+r.short_break_minutes} menit.</p><p className="mt-2 text-xs text-slate-500">Total efektif mingguan: {hm((r.workdays_per_week===6?5*r.effective_minutes_per_day+r.saturday_effective_minutes:5*r.effective_minutes_per_day))}</p></article>)}</div>
   <div className="mt-4 flex justify-end"><button onClick={()=>void save()} disabled={saving||loading} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":"Simpan Aturan Kerja"}</button></div>
  </section>
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><CalendarDays className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Aturan Kerja per Jabatan</h2><p className="text-xs text-slate-500">Aturan jabatan menjadi override di atas standar kelompok karyawan.</p></div></div>
   <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Jabatan</th><th className="p-3">Kelompok</th><th className="p-3">Hari / minggu</th><th className="p-3">Menit efektif</th><th className="p-3">Sabtu</th><th className="p-3">Istirahat utama</th><th className="p-3">Break tambahan</th><th className="p-3">Default gaji</th></tr></thead><tbody>{positionRules.map((p)=><tr key={p.id} className="border-t border-slate-100"><td className="p-3 font-medium">{p.name}</td><td className="p-3">{p.employee_group}</td><td className="p-3">{p.workdays_per_week}</td><td className="p-3">{p.effective_minutes_per_day}</td><td className="p-3">{p.saturday_effective_minutes}</td><td className="p-3">{p.break_minutes}</td><td className="p-3">{p.short_break_minutes}</td><td className="p-3">{p.default_employment_type}</td></tr>)}</tbody></table></div>
  </section>
  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><Clock3 className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Pengaturan Shift Fingerprint</h2><p className="text-xs text-slate-500">Tanpa jadwal individu; shift dibaca dari rangkaian scan dan ditinjau HRD bila ambigu.</p></div></div>
   <div className="mt-4 grid gap-3 md:grid-cols-3">{shifts.map(s=><article key={s.id} className="rounded-xl border border-slate-200 p-4"><div className="flex items-center justify-between"><h3 className="font-semibold">{s.shift_code} · {s.shift_name}</h3><span className="text-xs text-slate-500">{s.is_active?"Aktif":"Nonaktif"}</span></div><p className="mt-2 text-sm text-slate-700">{short(s.start_time)} – {short(s.end_time)}{s.is_overnight?" (melewati tengah malam)":""}</p><p className="mt-1 text-xs text-slate-500">Istirahat {s.break_minutes} menit</p>{(s.shift_code==="NS6"||s.shift_code==="NS5")&&<p className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs font-medium text-emerald-800">{s.shift_code==="NS5"?"Jadwal tetap pagi 08.00–17.00, Senin–Jumat; Sabtu dan Minggu Libur.":"Senin–Jumat 08.00–16.00; Sabtu 08.00–13.00. Istirahat 50 menit, Sabtu efektif 4 jam 10 menit."} Tidak mengikuti rolling Shift 1/Shift 2.</p>}{(s.shift_code==="S1"||s.shift_code==="S2")&&<p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs font-medium text-amber-900">{s.shift_code==="S1"?"Senin–Jumat 08.00–16.00; Sabtu 08.00–13.00.":"Senin–Jumat 16.00–00.00; Sabtu 16.00–21.00."} Istirahat 50 menit dikurangkan satu kali dari jam efektif. Fingerprint pulang setelah batas Sabtu menjadi kandidat lembur.</p>}</article>)}</div>
   <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs leading-5 text-emerald-900">NS6: Senin–Jumat 08.00–16.00 dan Sabtu 08.00–13.00. S1: Senin–Jumat 08.00–16.00 dan Sabtu 08.00–13.00. S2: Senin–Jumat 16.00–00.00 dan Sabtu 16.00–21.00. Istirahat 50 menit dikurangkan satu kali saat menghitung jam efektif; jam pulang setelah batas Sabtu menjadi kandidat lembur. NS5 tetap 08.00–17.00 Senin–Jumat dan Sabtu–Minggu Libur. NS5/NS6 tidak dirotasi. Atur penempatan karyawan melalui tab Jadwal Kerja.</div><div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Shift 2 boleh fingerprint paling awal pukul 14.00. Sistem belum boleh menetapkan shift otomatis secara final sampai format penanda masuk/pulang pada kolom Keterangan file Solution dipastikan. Data yang ambigu harus masuk pemeriksaan HRD.</div>
  </section>
  </>}
 </div>;
}
