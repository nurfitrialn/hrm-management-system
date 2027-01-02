"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CalendarDays, RefreshCw, Search, Download, CheckCircle2, Clock3, AlertCircle, Save, X, Trash2 } from "lucide-react";

type AttendanceStatus = "PENDING"|"PRESENT"|"LATE"|"ABSENT"|"SICK"|"WORK_ACCIDENT"|"LEAVE"|"PERMISSION"|"MISSING_IN"|"MISSING_OUT"|"HOLIDAY";
type Verification = "UNVERIFIED"|"VERIFIED"|"LOCKED";
type Attendance = {
  id:string; employee_id:string; work_schedule_id:string; attendance_date:string;
  check_in:string|null; check_out:string|null; late_minutes:number; effective_work_minutes:number;
  status:AttendanceStatus; verification_status:Verification; notes:string|null;
  work_schedules?:{id:string;shift_id:string|null;shifts?:{shift_code:string;start_time:string}|Array<{shift_code:string;start_time:string}>|null}|Array<{id:string;shift_id:string|null;shifts?:{shift_code:string;start_time:string}|Array<{shift_code:string;start_time:string}>|null}>|null;
};
type Employee = {id:string;npk:string;full_name:string;placement?:string|null;department_id:string|null;position_id:string|null};
type Lookup = {id:string;name:string};
type Draft = {status:AttendanceStatus;notes:string;check_in:string;check_out:string};
type PlantDecision = "PENDING_HRD"|"APPROVED_OFF"|"UNPAID_ABSENCE"|"PAID_ABSENCE";
const statusLabels:Record<AttendanceStatus,string>={PENDING:"Menunggu",PRESENT:"Hadir",LATE:"Terlambat",ABSENT:"Tidak Hadir",SICK:"Sakit (SKD)",WORK_ACCIDENT:"Kecelakaan Kerja",LEAVE:"Cuti",PERMISSION:"Izin",MISSING_IN:"Tidak Scan Masuk",MISSING_OUT:"Tidak Scan Pulang",HOLIDAY:"Libur"};
const verificationLabels:Record<Verification,string>={UNVERIFIED:"Belum Diverifikasi",VERIFIED:"Terverifikasi",LOCKED:"Dikunci"};
const statuses=Object.keys(statusLabels) as AttendanceStatus[];
function localDate(){const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);}
function messageOf(e:unknown){return e&&typeof e==="object"&&"message" in e?String((e as {message:unknown}).message):"Terjadi kesalahan saat memproses absensi.";}
function toLocalInput(value:string|null){if(!value)return "";const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
function toIso(value:string){return value?new Date(value).toISOString():null;}
function minutesLabel(value:number){const h=Math.floor(value/60);const m=value%60;return h? h+"j "+m+"m":m+"m";}
function jakartaClock(value:string|null){
  if(!value)return "";
  return new Date(value).toLocaleTimeString("en-GB",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",hour12:false});
}
function effectiveLateMinutes(row:Pick<Attendance,"check_in"|"late_minutes"|"work_schedules">){
  if(!row.check_in)return 0;
  const schedule=Array.isArray(row.work_schedules)?row.work_schedules[0]:row.work_schedules;
  const shift=Array.isArray(schedule?.shifts)?schedule.shifts[0]:schedule?.shifts;
  const start=String(shift?.start_time||"").slice(0,5);
  if(!start)return Math.max(0,Number(row.late_minutes||0));
  const [startHour,startMinute]=start.split(":").map(Number);
  const [actualHour,actualMinute]=jakartaClock(row.check_in).split(":").map(Number);
  if(!Number.isFinite(startHour)||!Number.isFinite(startMinute)||!Number.isFinite(actualHour)||!Number.isFinite(actualMinute))return 0;
  return Math.max(0,actualHour*60+actualMinute-(startHour*60+startMinute));
}
function isLateDeductionEligible(row:Pick<Attendance,"check_in"|"late_minutes"|"work_schedules">){
  return effectiveLateMinutes(row)>0;
}
function attendanceStatusForDisplay(row:Pick<Attendance,"status"|"check_in"|"check_out"|"late_minutes"|"work_schedules">):AttendanceStatus{
  // Only derive PRESENT/LATE from both scans; a single scan remains incomplete
  // and non-attendance statuses are always preserved.
  if(row.status==="ABSENT"||row.status==="SICK"||row.status==="WORK_ACCIDENT"||row.status==="LEAVE"||row.status==="PERMISSION"||row.status==="HOLIDAY"||row.status==="MISSING_IN"||row.status==="MISSING_OUT")return row.status;
  if(!row.check_in||!row.check_out)return "PENDING";
  if(effectiveLateMinutes(row)>0)return "LATE";
  if(row.status==="PRESENT"||row.status==="PENDING"||row.status==="LATE")return "PRESENT";
  return row.status;
}

export function AttendanceDaily(){
  const [rows,setRows]=useState<Attendance[]>([]);
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [departments,setDepartments]=useState<Lookup[]>([]);
  const [positions,setPositions]=useState<Lookup[]>([]);
  const [dateFrom,setDateFrom]=useState(localDate());
  const [dateTo,setDateTo]=useState(localDate());
  const [search,setSearch]=useState("");
  const [statusFilter,setStatusFilter]=useState("ALL");
  const [verificationFilter,setVerificationFilter]=useState("ALL");
  const [attendanceTab,setAttendanceTab]=useState<"all"|"single">("all");
  const [dataSection,setDataSection]=useState<"review"|"draft"|"complete"|"single"|"late">("draft");
  const [locationTab,setLocationTab]=useState<"PLANT1"|"PLANT2">("PLANT1");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [selectedIds,setSelectedIds]=useState<string[]>([]);
  const [selectedDraftKeys,setSelectedDraftKeys]=useState<string[]>([]);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [selected,setSelected]=useState<Attendance|null>(null);
  const [draft,setDraft]=useState<Draft>({status:"PENDING",notes:"",check_in:"",check_out:""});
  const [manualOpen,setManualOpen]=useState(false);
  const [manualEmployeeId,setManualEmployeeId]=useState("");
  const [manualDepartmentFilter,setManualDepartmentFilter]=useState("ALL");
  const [manualPositionFilter,setManualPositionFilter]=useState("ALL");
  const [manualPlacementFilter,setManualPlacementFilter]=useState("ALL");
  const [manualDate,setManualDate]=useState(localDate());
  const [manualIn,setManualIn]=useState("08:00");
  const [manualOut,setManualOut]=useState("17:00");
  const [manualNotes,setManualNotes]=useState("");
  const [decisionRows,setDecisionRows]=useState<Array<{employee_id:string;work_date:string;decision:PlantDecision;note:string|null}>>([]);
  const [decisionChoice,setDecisionChoice]=useState<PlantDecision>("PENDING_HRD");
  const [decisionNote,setDecisionNote]=useState("");
  const [lateExemptions,setLateExemptions]=useState<Array<any>>([]);
  const [lateExemptionAudits,setLateExemptionAudits]=useState<Array<any>>([]);
  const [historyTarget,setHistoryTarget]=useState<string|null>(null);
  const [exemptionModal,setExemptionModal]=useState<Attendance|null>(null);
  const [exemptionReason,setExemptionReason]=useState("FLAT_TIRE");
  const [exemptionDetail,setExemptionDetail]=useState("");
  const [exemptionDecisionNote,setExemptionDecisionNote]=useState("");
  const [decisionTarget,setDecisionTarget]=useState<{id:string;decision:"APPROVED"|"REJECTED"}|null>(null);
  const [lateFilter,setLateFilter]=useState("ALL");
  const [lateSearch,setLateSearch]=useState("");


  async function load(){
    setLoading(true);setError("");setNotice("");
    try{
      const supabase=createClient();
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Silakan login menggunakan akun Super Admin atau HRD.");
      const {data:profile,error:profileError}=await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak. Absensi Harian hanya untuk Super Admin dan HRD.");
      const [attendanceResult,employeeResult,deptResult,posResult]=await Promise.all([
        supabase.from("attendance_records").select("id,employee_id,work_schedule_id,attendance_date,check_in,check_out,late_minutes,effective_work_minutes,status,verification_status,notes,work_schedules:work_schedules(id,shift_id,shifts:shifts(shift_code,start_time))").gte("attendance_date",dateFrom).lte("attendance_date",dateTo).order("attendance_date").order("created_at"),
        supabase.from("employees").select("id,npk,full_name,placement,department_id,position_id").order("full_name"),
        supabase.from("departments").select("id,name"),
        supabase.from("positions").select("id,name")
      ]);
      if(attendanceResult.error)throw attendanceResult.error;
      if(employeeResult.error)throw employeeResult.error;
      if(deptResult.error)throw deptResult.error;
      if(posResult.error)throw posResult.error;
      setRows((attendanceResult.data||[]) as Attendance[]);
      const {data:decisions,error:decisionError}=await supabase.from("plant1_absence_decisions").select("employee_id,work_date,decision,note").gte("work_date",dateFrom).lte("work_date",dateTo);
      if(decisionError)throw decisionError;
      setDecisionRows((decisions||[]) as any[]);
      const {data:exemptions,error:exemptionError}=await supabase
        .from("attendance_late_exemptions")
        .select("id,attendance_record_id,employee_id,attendance_date,check_in_snapshot,late_minutes_snapshot,payroll_period_id,reason_code,reason_detail,status,payroll_resolution_status,submitted_by,submitted_at,decided_by,decided_at,decision_note")
        .gte("attendance_date",dateFrom).lte("attendance_date",dateTo);
      if(exemptionError && exemptionError.code!=="42P01")throw exemptionError;
      setLateExemptions((exemptions||[]) as any[]);
      const exemptionIds=(exemptions||[]).map((x:any)=>x.id);
      if(exemptionIds.length){
        const {data:auditRows,error:auditError}=await supabase.from("attendance_late_exemption_audit")
          .select("id,exemption_id,action,actor_id,actor_role,note,previous_status,new_status,payroll_period_id,created_at")
          .in("exemption_id",exemptionIds).order("created_at",{ascending:true});
        if(auditError)throw auditError;
        setLateExemptionAudits((auditRows||[]) as any[]);
      }else setLateExemptionAudits([]);

      setEmployees((employeeResult.data||[]) as Employee[]);
      setDepartments(deptResult.data||[]);
      setPositions(posResult.data||[]);
    }catch(e){setError(messageOf(e));setRows([]);}
    finally{setLoading(false);}
  }
  useEffect(()=>{void load();},[dateFrom,dateTo]);

  const employeeMap=useMemo(()=>new Map(employees.map(e=>[e.id,e])),[employees]);
  const deptMap=useMemo(()=>new Map(departments.map(d=>[d.id,d.name])),[departments]);
  const posMap=useMemo(()=>new Map(positions.map(p=>[p.id,p.name])),[positions]);
  const visibleRows=useMemo(()=>rows.filter(r=>{const placement=String(employeeMap.get(r.employee_id)?.placement||"").trim().toLowerCase().replace(/\s+/g," ");return locationTab==="PLANT1"?placement.includes("plant 1"):placement.includes("plant 2");}),[rows,employeeMap,locationTab]);
  const singleScanRows=useMemo(()=>visibleRows.filter(r=>Boolean(r.check_in)!==Boolean(r.check_out)),[visibleRows]);
  const singleScanIds=useMemo(()=>new Set(singleScanRows.map(r=>r.id)),[singleScanRows]);
  const baseFiltered=useMemo(()=>visibleRows.filter(r=>{
    const e=employeeMap.get(r.employee_id);const q=search.trim().toLowerCase();
    const matches=!q||[e?.npk||"",e?.full_name||"",deptMap.get(e?.department_id||"")||"",posMap.get(e?.position_id||"")||""].some(v=>v.toLowerCase().includes(q));
    const matchesStatus=statusFilter==="ALL"||attendanceStatusForDisplay(r)===statusFilter;
    const matchesVerification=verificationFilter==="ALL"||r.verification_status===verificationFilter;
    const matchesCategory=attendanceTab==="single"?singleScanIds.has(r.id):!singleScanIds.has(r.id);
    return matches&&matchesStatus&&matchesVerification&&matchesCategory;
  }),[visibleRows,employeeMap,deptMap,posMap,search,statusFilter,verificationFilter,attendanceTab,singleScanIds]);
  const filtered=baseFiltered;
  const reviewRows=useMemo(()=>visibleRows.filter(r=>r.verification_status==="UNVERIFIED"),[visibleRows]);
  const reviewFilteredRows=useMemo(()=>visibleRows.filter(r=>{
    const e=employeeMap.get(r.employee_id);const q=search.trim().toLowerCase();
    const matchesSearch=!q||[e?.npk||"",e?.full_name||"",deptMap.get(e?.department_id||"")||"",posMap.get(e?.position_id||"")||""].some(v=>v.toLowerCase().includes(q));
    const matchesStatus=statusFilter==="ALL"||attendanceStatusForDisplay(r)===statusFilter;
    const matchesVerification=verificationFilter==="ALL"||r.verification_status===verificationFilter;
    return r.verification_status==="UNVERIFIED"&&matchesSearch&&matchesStatus&&matchesVerification;
  }),[visibleRows,employeeMap,deptMap,posMap,search,statusFilter,verificationFilter]);
  const selectableRows=dataSection==="review"?reviewFilteredRows:filtered;
  const selectableIds=selectableRows.filter(r=>r.verification_status==="UNVERIFIED").map(r=>r.id);
  const allSelectableSelected=selectableIds.length>0&&selectableIds.every(id=>selectedIds.includes(id));
  function toggleSelected(id:string,checked:boolean){setSelectedIds(current=>checked?Array.from(new Set([...current,id])):current.filter(x=>x!==id));}
  function toggleAllSelected(checked:boolean){setSelectedIds(current=>checked?Array.from(new Set([...current,...selectableIds])):current.filter(id=>!selectableIds.includes(id)));}
  const count=(s:AttendanceStatus)=>visibleRows.filter(r=>attendanceStatusForDisplay(r)===s).length;
  const verified=visibleRows.filter(r=>r.verification_status==="VERIFIED"||r.verification_status==="LOCKED").length;
  const lateRows=useMemo(()=>visibleRows.filter(r=>effectiveLateMinutes(r)>0).sort((a,b)=>effectiveLateMinutes(b)-effectiveLateMinutes(a)),[visibleRows]);
  const totalLateMinutes=lateRows.reduce((sum,r)=>sum+effectiveLateMinutes(r),0);
  const exemptionsByAttendance=useMemo(()=>new Map(lateExemptions.map(x=>[x.attendance_record_id,x])),[lateExemptions]);
  const selectedLateRows=useMemo(()=>lateRows.filter(r=>{
    const e=employeeMap.get(r.employee_id);const q=lateSearch.trim().toLowerCase();
    const item=exemptionsByAttendance.get(r.id);
    const matchesSearch=!q||[e?.npk||"",e?.full_name||"",deptMap.get(e?.department_id||"")||"",posMap.get(e?.position_id||"")||""].some(v=>v.toLowerCase().includes(q));
    const matchesStatus=lateFilter==="ALL"||(lateFilter==="NOT_SUBMITTED"?!item&&isLateDeductionEligible(r):item?.status===lateFilter);
    return matchesSearch&&matchesStatus;
  }),[lateRows,employeeMap,deptMap,posMap,lateSearch,lateFilter,exemptionsByAttendance]);
  const lateSearchableEmployees=useMemo(()=>employees.filter(e=>{
    const q=lateSearch.trim().toLowerCase();
    return !q||[e.npk||"",e.full_name||"",deptMap.get(e.department_id||"")||"",posMap.get(e.position_id||"")||""].some(v=>v.toLowerCase().includes(q));
  }),[employees,deptMap,posMap,lateSearch]);
  async function submitLateExemption(){
    if(!exemptionModal)return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {error:rpcError}=await db.rpc("submit_attendance_late_exemption",{
        p_attendance_record_id:exemptionModal.id,
        p_reason_code:exemptionReason,
        p_reason_detail:exemptionDetail.trim()||null
      });
      if(rpcError)throw rpcError;
      setExemptionModal(null);setExemptionDetail("");
      setNotice("Pengajuan dispensasi berhasil dikirim dan menunggu keputusan HRD.");
      await load();
    }catch(e){setError(messageOf(e));}
    finally{setSaving(false);}
  }
  async function decideLateExemption(id:string,decision:"APPROVED"|"REJECTED",note:string):Promise<boolean>{
    if(note.trim().length<3){setError("Catatan keputusan HRD minimal 3 karakter.");return false;}
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {error:rpcError}=await db.rpc("decide_attendance_late_exemption",{
        p_exemption_id:id,p_decision:decision,p_decision_note:note.trim()
      });
      if(rpcError)throw rpcError;
      setNotice("Keputusan dispensasi berhasil disimpan.");
      await load();
      return true;
    }catch(e){setError(messageOf(e));return false;}
    finally{setSaving(false);}
  }

  const plantDecisionMap=useMemo(()=>new Map(decisionRows.map(x=>[x.employee_id+"|"+x.work_date,x])),[decisionRows]);
  const plantOneEmployees=employees.filter(e=>String(e.placement||"").trim().toLowerCase().replace(/\s+/g," ").includes("plant 1"));
  const getPlacement=(e:Employee|undefined)=>String(e?.placement||"").trim();
  const normalizePlacement=(value:string)=>value.toLowerCase().replace(/\s+/g," ");
  const manualEmployees=employees.filter(e=>Boolean(getPlacement(e)));
  const manualFilteredEmployees=manualEmployees.filter(e=>(manualDepartmentFilter==="ALL"||e.department_id===manualDepartmentFilter)&&(manualPositionFilter==="ALL"||e.position_id===manualPositionFilter));
  const manualPlacementOptions=Array.from(new Set(manualEmployees.map(e=>getPlacement(e)))).sort((a,b)=>a.localeCompare(b));

  const isPlantOneEmployee=(e:Employee|undefined)=>Boolean(e&&String(e.placement||"").trim().toLowerCase().replace(/\s+/g," ").includes("plant 1"));
  const plantOneMissing=useMemo(()=>{
    const days:string[]=[];const d=new Date(dateFrom+"T00:00:00");const end=new Date(dateTo+"T00:00:00");
    while(d<=end&&days.length<63){if(d.getDay()!==0)days.push(dateKey(d));d.setDate(d.getDate()+1);}
    const existing=new Set(visibleRows.map(r=>r.employee_id+"|"+r.attendance_date));
    return locationTab==="PLANT1"?plantOneEmployees.flatMap(e=>days.filter(day=>!existing.has(e.id+"|"+day)).map(day=>({employee:e,date:day}))):[];
  },[plantOneEmployees,visibleRows,dateFrom,dateTo,locationTab]);

  async function saveManualAttendance(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();setError("");setNotice("");
    const employee=employees.find(e=>e.id===manualEmployeeId);
    const placement=getPlacement(employee);
    if(!employee||!placement){setError("Pilih karyawan dengan penempatan yang valid.");return;}
    if(manualPlacementFilter!=="ALL"&&normalizePlacement(placement)!==normalizePlacement(manualPlacementFilter)){setError("Penempatan karyawan tidak sesuai filter yang dipilih.");return;}
    if(manualDepartmentFilter!=="ALL"&&employee.department_id!==manualDepartmentFilter){setError("Departemen karyawan tidak sesuai filter yang dipilih.");return;}
    if(manualPositionFilter!=="ALL"&&employee.position_id!==manualPositionFilter){setError("Jabatan karyawan tidak sesuai filter yang dipilih.");return;}
    const isPlantOne=normalizePlacement(placement).includes("plant 1");
    if(!manualDate){setError("Tanggal absensi wajib diisi.");return;}
    
    if(manualOut<=manualIn){setError("Jam pulang harus setelah jam masuk.");return;}
    setSaving(true);
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const [{data:schedule,error:scheduleError},{data:existing,error:existingError}]=await Promise.all([
        db.from("work_schedules").select("id,schedule_status,work_schedule_batches:work_schedule_batches(status,batch_code),shifts:shifts(shift_code,break_minutes,is_overnight,start_time,end_time)").eq("employee_id",manualEmployeeId).eq("work_date",manualDate).maybeSingle(),
        db.from("attendance_records").select("id,verification_status").eq("employee_id",manualEmployeeId).eq("attendance_date",manualDate).maybeSingle()
      ]);
      if(scheduleError)throw scheduleError;if(existingError)throw existingError;
      const shift=Array.isArray((schedule as any)?.shifts)?(schedule as any).shifts[0]:(schedule as any)?.shifts;
      const linkedBatch=Array.isArray((schedule as any)?.work_schedule_batches)?(schedule as any).work_schedule_batches[0]:(schedule as any)?.work_schedule_batches;
      if(!schedule?.id||schedule.schedule_status!=="SCHEDULED")throw new Error("Jadwal kerja karyawan untuk tanggal ini belum dibentuk. Terapkan jadwal terlebih dahulu.");
      if(linkedBatch?.status==="CANCELLED")throw new Error("Jadwal berasal dari batch "+(linkedBatch.batch_code||"CANCELLED")+" yang dibatalkan. Revisi atau bentuk jadwal aktif terlebih dahulu.");
      if(existing)throw new Error("Absensi pada tanggal ini sudah tercatat. Gunakan koreksi absensi untuk memperbaruinya.");
      if(isPlantOne){
        const shiftCode=String(shift?.shift_code||"").trim().toUpperCase();
        const scheduledStart=String(shift?.start_time||"").slice(0,5);
        const scheduledEnd=String(shift?.end_time||"").slice(0,5);
        const validPlantOneShift=shiftCode==="PLANT1"&&scheduledStart==="08:00"&&scheduledEnd==="17:00"&&shift?.is_overnight!==true;
        if(!validPlantOneShift){
          throw new Error("Jadwal Plant 1 belum sesuai. Diperlukan shift PLANT1 pukul 08:00–17:00. Periksa konfigurasi Shift & Jadwal.");
        }
      }
      if(!isPlantOne&&!shift?.shift_code)throw new Error("Jadwal/shift karyawan belum memiliki kode shift yang valid.");
      const start=new Date(manualDate+"T"+manualIn+":00");
      const endDay=manualOut<=manualIn?dateKey(new Date(new Date(manualDate+"T00:00:00").getTime()+86400000)):manualDate;
      const end=new Date(endDay+"T"+manualOut+":00");
      if(end<=start)throw new Error("Jam pulang harus setelah jam masuk.");
      const elapsed=Math.max(0,Math.floor((end.getTime()-start.getTime())/60000));
      const breakMinutes=isPlantOne?60:Number(shift?.break_minutes??50);
      const effective=Math.max(0,elapsed-breakMinutes);
      const scheduledStart=String(shift?.start_time||"08:00").slice(0,5);
      const standardStart=isPlantOne?"08:00":scheduledStart;
      const late=Math.max(0,Math.floor((start.getTime()-new Date(manualDate+"T"+standardStart+":00").getTime())/60000));
      const status:AttendanceStatus=late>0?"LATE":"PRESENT";
      const {error:insertError}=await db.from("attendance_records").insert({
        employee_id:manualEmployeeId,work_schedule_id:schedule.id,attendance_date:manualDate,
        check_in:start.toISOString(),check_out:end.toISOString(),late_minutes:late,
        effective_work_minutes:effective,status,verification_status:"UNVERIFIED",
        notes:["Input manual "+placement+" oleh HRD",manualNotes.trim()].filter(Boolean).join(" — ")
      });
      if(insertError)throw insertError;
      setManualOpen(false);setManualEmployeeId("");setManualIn("08:00");setManualOut("17:00");setManualNotes("");
      setNotice("Absensi manual "+placement+" tersimpan dan menunggu verifikasi HRD.");await load();
    }catch(e){setError(messageOf(e));}finally{setSaving(false);}
  }
  async function savePlantDecision(employee:Employee,workDate:string){
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const {error}=await db.from("plant1_absence_decisions").upsert({employee_id:employee.id,work_date:workDate,decision:decisionChoice,note:decisionNote.trim()||null,decided_by:user.id,decided_at:new Date().toISOString()},{onConflict:"employee_id,work_date"});
      if(error)throw error;
      setNotice("Keputusan HRD untuk "+employee.full_name+" tanggal "+workDate+" berhasil disimpan.");setDecisionNote("");await load();
    }catch(e){setError(messageOf(e));}finally{setSaving(false);}
  }
  type RawLog={id:string;npk:string|null;device_user_id:string|null;scan_at:string;raw_payload:Record<string,unknown>};
  type DraftLog={employee_id:string;work_schedule_id:string;npk:string;name:string;attendance_date:string;check_in:string|null;check_out:string|null;status:string;notes:string;logs:number;late_minutes:number;effective_work_minutes:number;shift:string;review:boolean};
  const [draftLogs,setDraftLogs]=useState<DraftLog[]>([]);
  const [draftRange,setDraftRange]=useState<{from:string;to:string}|null>(null);
  const [draftDepartmentFilter,setDraftDepartmentFilter]=useState("ALL");
  const [draftPositionFilter,setDraftPositionFilter]=useState("ALL");
  const [generating,setGenerating]=useState(false);
  const [generationSummary,setGenerationSummary]=useState("");
  const [mappingAlertIssues,setMappingAlertIssues]=useState<string[]>([]);
  function localStamp(day:string,hour:number,minute:number){
    const [y,m,d]=day.split("-").map(Number);
    return new Date(y,m-1,d,hour,minute,0,0);
  }
  function dateKey(d:Date){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");}
  function scanDirection(payload:Record<string,unknown>):"IN"|"OUT"|"UNKNOWN"{
    const explicit=String(payload.direction||"").toUpperCase();
    if(explicit==="IN"||explicit==="OUT")return explicit;
    const label=String(payload.status||payload.keterangan||"").normalize("NFKD").toLowerCase();
    if(label.includes("masuk")||label==="cin")return "IN";
    if(label.includes("keluar")||label==="cout"||label.includes("pulang"))return "OUT";
    return "UNKNOWN";
  }
  async function prepareAttendanceDraft(){
    if(dateTo<dateFrom){setError("Tanggal akhir tidak boleh lebih awal dari tanggal awal.");return;}
    const startDay=new Date(dateFrom+"T00:00:00");
    const endDay=new Date(dateTo+"T00:00:00");
    const days=Math.round((endDay.getTime()-startDay.getTime())/86400000)+1;
    if(days>62){setError("Rentang maksimal 62 hari untuk satu proses pembentukan draft.");return;}
    setGenerating(true);setError("");setGenerationSummary("");setDraftLogs([]);setDraftRange(null);setMappingAlertIssues([]);
    try{
      const db=createClient();
      const from=new Date(dateFrom+"T00:00:00");from.setDate(from.getDate()-1);
      const to=new Date(dateTo+"T23:59:59");to.setDate(to.getDate()+1);
      const raw:RawLog[]=[];
      const pageSize=1000;
      for(let offset=0;offset<100000;offset+=pageSize){
        const {data:page,error:pageError}=await db.from("attendance_raw_logs")
          .select("id,npk,device_user_id,scan_at,raw_payload")
          .gte("scan_at",from.toISOString()).lte("scan_at",to.toISOString())
          .order("scan_at").order("id").range(offset,offset+pageSize-1);
        if(pageError)throw pageError;
        const batch=(page||[]) as RawLog[];
        raw.push(...batch);
        if(batch.length<pageSize)break;
        if(offset+pageSize>=100000)throw new Error("Lebih dari 100.000 log ditemukan. Pecah rentang tanggal menjadi beberapa proses.");
      }
      const {data:empData,error:empError}=await db.from("employees")
        .select("id,npk,full_name,position_id,department_id,placement").eq("employment_status","ACTIVE");
      if(empError)throw empError;
      const [{data:posData,error:posError},{data:groupRuleData,error:groupRuleError}]=await Promise.all([
        db.from("positions").select("id,workdays_per_week,effective_minutes_per_day,saturday_effective_minutes,break_minutes,short_break_minutes,default_employment_type,employee_group"),
        db.from("work_rule_settings").select("employee_group,workdays_per_week,effective_minutes_per_day,saturday_effective_minutes,break_minutes,short_break_minutes")
      ]);
      if(posError)throw new Error("Aturan kerja per jabatan belum tersedia. Detail: "+posError.message);
      if(groupRuleError)throw new Error("Aturan kerja kelompok belum tersedia. Detail: "+groupRuleError.message);
      const groupRules=new Map((groupRuleData||[]).map((rule:{employee_group:string;workdays_per_week:number;effective_minutes_per_day:number;saturday_effective_minutes:number;break_minutes:number;short_break_minutes:number})=>[rule.employee_group,rule]));
      const positionsMap=new Map((posData||[]).map((p:{id:string;employee_group:string;workdays_per_week:number;saturday_effective_minutes:number;effective_minutes_per_day:number;break_minutes:number;short_break_minutes:number})=>[p.id,p]));
      // Resolve fingerprint mappings against ALL active employees first.
      // Department/position filters must not make a valid mapped employee look missing.
      const empMap=new Map((empData||[]).map((e:{id:string;npk:string;full_name:string;position_id:string|null;department_id:string|null;placement?:string|null})=>{
        const position=e.position_id?positionsMap.get(e.position_id):undefined;
        const groupRule=position?groupRules.get(position.employee_group):undefined;
        const fallback=position?.employee_group==="OPERATOR"||position?.employee_group==="LEADER";
        const rule=position?{
          weekday:position.effective_minutes_per_day??groupRule?.effective_minutes_per_day??(fallback?430:490),
          saturday:position.saturday_effective_minutes??groupRule?.saturday_effective_minutes??(fallback?300:0),
          breakMinutes:position.break_minutes??groupRule?.break_minutes??50,
          shortBreakMinutes:position.short_break_minutes??groupRule?.short_break_minutes??10,
          workdays:position.workdays_per_week??groupRule?.workdays_per_week??(fallback?6:5)
        }:null;
        return [e.id,{...e,rule}] as const;
      }));
      const {data:mappingData,error:mappingError}=await db.from("fingerprint_employee_mappings")
        .select("source_device,device_user_id,employee_id,effective_from,effective_to,is_active")
        .eq("source_device","SOLUTION");
      if(mappingError)throw new Error("Pemetaan No.ID fingerprint belum dapat dibaca. Pastikan Migration 028 sudah diterapkan dan akses HRD aktif. Detail: "+mappingError.message);
      const mappings=(mappingData||[]) as Array<{source_device:string;device_user_id:string;employee_id:string;effective_from:string;effective_to:string|null;is_active:boolean}>;
      const [{data:scheduleData,error:scheduleError},{data:sicknessData,error:sicknessError}]=await Promise.all([
        db.from("work_schedules")
          .select("id,employee_id,shift_id,work_date,schedule_status,batch_id,work_schedule_batches:work_schedule_batches(id,status,batch_code),shifts:shifts(id,shift_code,shift_name,start_time,end_time,break_minutes,is_overnight)")
          .gte("work_date",dateFrom).lte("work_date",dateTo),
        db.from("sickness_records")
          .select("employee_id,sick_date,sick_category,is_approved")
          .gte("sick_date",dateFrom).lte("sick_date",dateTo).eq("is_approved",true)
      ]);
      if(scheduleError)throw new Error("Jadwal kerja belum dapat dibaca. Pastikan Migration 013 dan hak akses jadwal sudah aktif. Detail: "+scheduleError.message);
      if(sicknessError)throw new Error("Catatan sakit belum dapat dibaca. Pastikan Migration 050 sudah diterapkan dan akses HRD aktif. Detail: "+sicknessError.message);
      const scheduleMap=new Map((scheduleData||[]).map((row:any)=>[row.employee_id+"|"+row.work_date,row]));
      const sicknessMap=new Map((sicknessData||[]).map((row:any)=>[row.employee_id+"|"+row.sick_date,row.sick_category]));
      const employeeLogs=new Map<string,Array<{stamp:Date;direction:"IN"|"OUT"|"UNKNOWN"}>>();
      const mappingIssues=new Set<string>();
      // Fingerprint identity is resolved from the effective, active device mapping.
      // Imported NPK is retained as an audit snapshot and is checked separately;
      // an inactive or expired mapping must never be treated as valid just because
      // a historical NPK happens to match a currently active employee.
      raw.forEach(log=>{
        if(!log.scan_at)return;
        const stamp=new Date(log.scan_at);
        if(Number.isNaN(stamp.getTime()))return;
        const deviceId=String(log.device_user_id||log.raw_payload?.no_id||"").trim();
        if(!deviceId){mappingIssues.add("Log "+log.id+": No.ID mesin tidak tersedia; tidak dibuat draft.");return;}
        const scanDay=dateKey(stamp);
        const allDeviceMappings=mappings.filter(m=>m.device_user_id.trim()===deviceId);
        const effectiveMappings=allDeviceMappings.filter(m=>m.effective_from<=scanDay&&(!m.effective_to||m.effective_to>=scanDay));
        const activeMappings=effectiveMappings.filter(m=>m.is_active);
        if(activeMappings.length>1){
          mappingIssues.add("No.ID "+deviceId+" ("+scanDay+"): memiliki lebih dari satu pemetaan aktif pada tanggal tersebut; log ditahan untuk HRD.");
          return;
        }
        let employeeId:string|null=null;
        if(activeMappings.length===1){
          employeeId=activeMappings[0].employee_id;
        }else{
          const inactiveOrExpired=effectiveMappings.length>0||allDeviceMappings.some(m=>!m.is_active&&m.effective_from<=scanDay&&(!m.effective_to||m.effective_to>=scanDay));
          if(inactiveOrExpired){
            mappingIssues.add("No.ID "+deviceId+" ("+scanDay+"): pemetaan ditemukan tetapi tidak aktif; aktifkan atau koreksi masa berlaku melalui menu Pemetaan ID Mesin.");
            return;
          }
          // Backward-compatible fallback for accepted historical logs without any
          // mapping record. This does not override an existing inactive/expired mapping.
          const importedEmployee=log.npk?Array.from(empMap.values()).find((e:any)=>e.npk===log.npk):undefined;
          if(importedEmployee)employeeId=importedEmployee.id;
          else{
            mappingIssues.add("No.ID "+deviceId+" ("+scanDay+"): tidak memiliki pemetaan aktif dan NPK hasil import tidak cocok dengan master karyawan; log ditahan untuk HRD.");
            return;
          }
        }
        const mappedEmployee=employeeId?empMap.get(employeeId):undefined;
        if(!mappedEmployee){
          const inactiveEmployee=(empData||[]).find((e:any)=>e.id===employeeId);
          if(inactiveEmployee){
            mappingIssues.add("No.ID "+deviceId+" ("+scanDay+"): pemetaan mengarah ke karyawan "+inactiveEmployee.npk+" ("+inactiveEmployee.full_name+") yang statusnya tidak aktif; log ditahan untuk HRD.");
          }else{
            mappingIssues.add("No.ID "+deviceId+" ("+scanDay+"): employee_id pada pemetaan tidak ditemukan di master karyawan aktif; periksa relasi pemetaan.");
          }
          return;
        }
        const importedNpk=String(log.npk||"").trim();
        if(importedNpk&&importedNpk!==mappedEmployee.npk){
          mappingIssues.add("No.ID "+deviceId+" ("+scanDay+"): NPK snapshot import "+importedNpk+" berbeda dengan pemetaan aktif ke "+mappedEmployee.npk+"; log ditahan untuk pemeriksaan HRD.");
          return;
        }
        const bucket=employeeLogs.get(employeeId!)||[];
        bucket.push({stamp,direction:scanDirection(log.raw_payload||{})});
        employeeLogs.set(employeeId!,bucket);
      });
      const preview:DraftLog[]=[];
      const issues:string[]=[...mappingIssues];
      for(let day=startDay;day<=endDay;day.setDate(day.getDate()+1)){
        const workDate=dateKey(day);
        for(const [employeeId,allScans] of employeeLogs){
          const emp=empMap.get(employeeId);
          if(!emp)continue;
          const placement=String(emp.placement||"").trim().toLowerCase().replace(/\s+/g," ");
          const isPlantOne=placement.includes("plant 1");
          const isPlantTwo=placement.includes("plant 2");
          const expectedPlacement=locationTab==="PLANT1"?isPlantOne:isPlantTwo;
          if(!expectedPlacement)continue;
          if(draftDepartmentFilter!=="ALL"&&emp.department_id!==draftDepartmentFilter)continue;
          if(draftPositionFilter!=="ALL"&&emp.position_id!==draftPositionFilter)continue;
          const approvedSickness=sicknessMap.get(employeeId+"|"+workDate);
          if(approvedSickness){
            issues.push(emp.full_name+" ("+workDate+"): terdapat catatan "+(approvedSickness==="WORK_ACCIDENT"?"kecelakaan kerja":approvedSickness==="SICK_UNPAID"?"sakit tanpa SKD":"sakit SKD")+" yang sudah disetujui; log fingerprint tidak dibentuk menjadi absensi hadir agar tidak terjadi penghitungan ganda. Periksa jika karyawan tetap melakukan scan.");
            continue;
          }
          const rule=emp.rule;
          if(!rule){issues.push(emp.full_name+" ("+workDate+"): jabatan belum dipilih atau aturan kerja belum disetel.");continue;}
          const scheduled=scheduleMap.get(employeeId+"|"+workDate);
          const linkedBatch=Array.isArray(scheduled?.work_schedule_batches)?scheduled.work_schedule_batches[0]:scheduled?.work_schedule_batches;
          if(scheduled?.batch_id&&linkedBatch?.status==="CANCELLED"){
            issues.push(emp.full_name+" ("+workDate+"): jadwal berasal dari batch "+(linkedBatch.batch_code||scheduled.batch_id)+" yang berstatus CANCELLED; kandidat tidak disimpan. HRD perlu merevisi/membentuk jadwal aktif terlebih dahulu.");
            continue;
          }
          const isRestDayWork=scheduled?.schedule_status==="DAY_OFF"||scheduled?.schedule_status==="HOLIDAY";
          if(!scheduled){
            issues.push(emp.full_name+" ("+workDate+"): jadwal kerja belum ditetapkan; draft ditahan agar absensi tidak terhubung ke jadwal yang salah.");
            continue;
          }
          if(!isRestDayWork&&(!scheduled.shift_id||!scheduled.shifts)){
            issues.push(emp.full_name+" ("+workDate+"): shift belum dipilih pada jadwal; draft ditahan untuk HRD.");
            continue;
          }
          // DAY_OFF/HOLIDAY schedules may intentionally have no shift. Their work
          // indication is paired from actual scans on that local work date and
          // remains UNVERIFIED for HRD review. Scheduled shifts keep their own windows.
          if(isRestDayWork){
            // Hari libur bukan absensi harian. Log fingerprint mentah tetap disimpan
            // dan akan diproses sebagai kandidat pada menu Manajemen Lembur.
            // Jangan membuat attendance_records, paid days, atau status hadir.
            issues.push(emp.full_name+" ("+workDate+"): scan pada "+scheduled.schedule_status+" tidak dibuat sebagai absensi harian; proses melalui kandidat lembur fingerprint untuk pemeriksaan HRD.");
            continue;
          }
          // Define a shift work window first; include next-calendar-day scans for overnight Shift 2.
          const shift2Start=localStamp(workDate,14,0);
          const shift1Start=localStamp(workDate,0,0);
          const previousDay=new Date(workDate+"T00:00:00");previousDay.setDate(previousDay.getDate()-1);
          const previousKey=dateKey(previousDay);
          const nextDay=new Date(workDate+"T00:00:00");nextDay.setDate(nextDay.getDate()+1);
          const nextKey=dateKey(nextDay);
          const scheduleShift=scheduled.shifts as {shift_code:string;start_time:string;end_time:string;break_minutes:number;is_overnight:boolean};
          const shift2=scheduleShift.shift_code==="S2" || scheduleShift.is_overnight;
          const fixedMorning=scheduleShift.shift_code==="NS5"||scheduleShift.shift_code==="NS6";
          const shift=scheduleShift.shift_code;
          const shift2End=localStamp(nextKey,6,0);
          const scheduledEnd=String(scheduleShift.end_time).slice(0,5).split(":").map(Number);
          const shiftWindowEnd=shift2?localStamp(nextKey,scheduledEnd[0],scheduledEnd[1]):localStamp(workDate,scheduledEnd[0],scheduledEnd[1]);
          // Saturday shifts have an earlier operational end, including S2 at 21:00.
          const workdayForWindow=new Date(workDate+"T00:00:00");
          const saturdayWindow=workdayForWindow.getDay()===6;
          const operationalEnd=saturdayWindow
            ?(shift==="S2"?localStamp(workDate,21,0):(["S1","NS6"].includes(shift)?localStamp(workDate,13,0):shiftWindowEnd))
            :shiftWindowEnd;
          // For non-overnight schedules, retain every scan on the scheduled work
          // date, including late departures beyond the normal +4h tolerance. These
          // late scans must remain visible for HRD review instead of disappearing.
          // Overnight schedules keep a bounded next-day window to avoid consuming
          // scans belonging to the following work shift.
          const shiftWindowCutoff=shift2
            ?new Date(operationalEnd.getTime()+240*60000)
            :localStamp(nextKey,0,0);
          // Scan ownership follows this work schedule: current-day scans plus next-day
          // scans only for overnight shifts. No previous shift can consume this day's IN.
          const scansForDate=allScans.filter(scan=>{
            const day=dateKey(scan.stamp);
            if(shift2)return (day===workDate&&scan.stamp>=localStamp(workDate,14,0))||(day===nextKey&&scan.stamp<=shiftWindowCutoff);
            return day===workDate&&scan.stamp>=shift1Start;
          }).sort((a,b)=>a.stamp.getTime()-b.stamp.getTime());
          const shiftScans=scansForDate;
          const inScans=shiftScans.filter(scan=>scan.direction==="IN");
          const unknownScans=shiftScans.filter(scan=>scan.direction==="UNKNOWN");
          const shift2Candidates=inScans.filter(scan=>scan.stamp>=shift2Start);
          // Shift 1 ownership is determined by the schedule, not a hard-coded
          // 14:00 cutoff. Late IN scans must remain visible for HRD review.
          // Shift 2 still uses its evening window to avoid cross-shift pairing.
          const shift1Candidates=inScans;
          const entryCandidates=shift2?shift2Candidates:shift1Candidates;
          if(!entryCandidates.length){
            const checkoutScans=shiftScans.filter(scan=>scan.direction==="OUT");
            // Some Solution exports omit the direction/status field entirely. If
            // exactly one physical scan exists in the scheduled window and no
            // valid IN exists, retain it as a checkout-only record for HRD review
            // instead of silently dropping the raw fingerprint.
            const singleUndirectedScan=shiftScans.length===1&&shiftScans[0].direction==="UNKNOWN"
              ?shiftScans[0]:null;
            const checkout=checkoutScans.length
              ?checkoutScans[checkoutScans.length-1].stamp
              :singleUndirectedScan?.stamp||null;
            if(checkout){
              preview.push({
                employee_id:emp.id,work_schedule_id:scheduled.id,npk:emp.npk,name:emp.full_name,attendance_date:workDate,
                check_in:null,check_out:checkout.toISOString(),status:"MISSING_IN",
                notes:singleUndirectedScan
                  ?"Satu scan ditemukan tanpa arah IN/OUT dan tanpa scan masuk yang valid. Ditampilkan sebagai kandidat jam pulang; wajib diperiksa HRD."
                  :"Scan keluar ditemukan tanpa scan masuk yang valid. Perlu pemeriksaan dan koreksi HRD.",
                logs:shiftScans.length,late_minutes:0,effective_work_minutes:0,shift,review:true
              });
              continue;
            }
            if(unknownScans.length)issues.push(emp.full_name+" ("+workDate+"): keterangan scan tidak dikenali; lebih dari satu scan tanpa arah dan tanpa scan masuk valid, perlu pemeriksaan HRD.");
            continue;
          }
          const entry=entryCandidates[0].stamp;
          const scheduledStart=String(scheduleShift.start_time).slice(0,5).split(":").map(Number);
          const expectedStart=localStamp(workDate,scheduledStart[0],scheduledStart[1]);
          const workdayForShift=new Date(workDate+"T00:00:00");
          const isSaturday=workdayForShift.getDay()===6;
          const saturdayShiftCode=isSaturday&&["S1","S2","NS6"].includes(shift);
          const scheduledWindowEnd=operationalEnd;
          const windowEnd=shiftWindowCutoff;
          if((shift2&&entry<localStamp(workDate,14,0))||(!shift2&&!fixedMorning&&entry>=localStamp(workDate,14,0))){
            issues.push(emp.full_name+" ("+workDate+"): waktu scan tidak sesuai shift "+shift+" pada jadwal; periksa HRD.");
            continue;
          }
          const pairedScans=shiftScans.filter(scan=>scan.stamp>=entry&&scan.stamp<=windowEnd).sort((a,b)=>a.stamp.getTime()-b.stamp.getTime());
          // The device may label both the arrival and departure event as IN.
          // The first valid IN establishes check-in; the last later physical scan
          // in the scheduled shift window establishes check-out, regardless of
          // direction label. Exact same-timestamp events are counted once in the
          // derived attendance preview; raw logs are retained unchanged for audit.
          const uniquePairedScans=pairedScans.filter((scan,index,all)=>all.findIndex(x=>x.stamp.getTime()===scan.stamp.getTime())===index);
          const exitCandidates=uniquePairedScans.filter(scan=>scan.stamp>entry);
          const exit=exitCandidates.length?exitCandidates[exitCandidates.length-1].stamp:null;
          const scanCount=uniquePairedScans.length;
          const workday=new Date(workDate+"T00:00:00");
          const dow=workday.getDay();
          if(dow===0||(dow===6&&rule.saturday===0)){
            issues.push(emp.full_name+" ("+workDate+"): terdapat scan pada hari yang tidak dijadwalkan; periksa manual.");
            continue;
          }
          const late=Math.max(0,Math.round((entry.getTime()-expectedStart.getTime())/60000));
          const breakMinutes=(scheduleShift.break_minutes??rule.breakMinutes)+(rule.shortBreakMinutes??10);
          const cap=dow===6?(saturdayShiftCode?Math.max(0,300-breakMinutes):rule.saturday):rule.weekday;
          const elapsed=exit?Math.max(0,Math.round((exit.getTime()-entry.getTime())/60000)):0;
          const effective=exit?Math.max(0,Math.min(cap,elapsed-breakMinutes)):0;
          const exitBeyondOperationalWindow=!!exit&&exit>operationalEnd;
          const needsReview=!exit||exitBeyondOperationalWindow||unknownScans.some(scan=>scan.stamp>=entry&&scan.stamp<=windowEnd);
          const notes=[
            "Draft dari fingerprint Solution ("+shift+").",
            "Masuk: scan IN valid pertama pada jendela shift; pulang: scan fisik terakhir setelah jam masuk dalam jendela shift, tanpa bergantung pada label arah mesin.",
            "Label arah IN pada scan kedua tidak menghalangi penentuan jam pulang; log mentah tetap dipertahankan untuk audit.",
            "Jumlah scan terkait: "+scanCount+".",
            scanCount>2?"Terdapat "+(scanCount-2)+" scan tambahan dalam jendela shift; seluruhnya tetap dipertahankan pada log mentah untuk audit.":null,
            unknownScans.some(scan=>scan.stamp>=entry&&scan.stamp<=windowEnd)?"Terdapat scan dengan keterangan tidak dikenali dalam jendela kerja.":null,
            !exit?"Scan pulang belum dapat ditentukan otomatis.":null,
            exitBeyondOperationalWindow?"Scan pulang tercatat setelah batas operasional shift ("+operationalEnd.toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"})+"); waktu scan tetap ditampilkan, tetapi wajib diperiksa HRD. Jam efektif tetap dibatasi aturan kerja dan tidak otomatis menjadi lembur.":null,
            "Istirahat utama dan break tambahan total "+breakMinutes+" menit dikurangkan dari jam efektif.",
            saturdayShiftCode?"Aturan Sabtu: "+(shift==="S2"?"Shift 2 16.00–21.00":"Shift 08.00–13.00")+"; batas akhir tersebut menjadi awal penghitungan lembur.":null,
            "Wajib diverifikasi HRD."
          ].filter(Boolean).join(" ");
          preview.push({
            employee_id:emp.id,work_schedule_id:scheduled.id,npk:emp.npk,name:emp.full_name,attendance_date:workDate,
            check_in:entry.toISOString(),check_out:exit?.toISOString()||null,
            status:exit?(needsReview?"PENDING":late>0?"LATE":"PRESENT"):"MISSING_OUT",notes,logs:scanCount,
            late_minutes:late,effective_work_minutes:effective,shift,review:needsReview
          });
        }
      }
      setMappingAlertIssues(Array.from(mappingIssues));
      setDraftLogs(preview);
      setDraftRange({from:dateFrom,to:dateTo});
      setGenerationSummary("Draft "+preview.length+" karyawan-hari disiapkan untuk "+dateFrom+" s.d. "+dateTo+". "+preview.length+" kandidat di penempatan "+(locationTab==="PLANT1"?"Plant 1":"Plant 2")+" yang dipilih; "+preview.filter(p=>p.review).length+" perlu pemeriksaan HRD; "+issues.length+" catatan scan perlu ditinjau.");
      if(issues.length)setError(issues.slice(0,10).join(" | "));
    }catch(e){setError(messageOf(e));}
    finally{setGenerating(false);}
  }
  async function saveAttendanceDraft(){
    if(!draftLogs.length||!draftRange)return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const payload=draftLogs.map(d=>({
        employee_id:d.employee_id,
        work_schedule_id:d.work_schedule_id,
        attendance_date:d.attendance_date,
        check_in:d.check_in,
        check_out:d.check_out,
        late_minutes:d.late_minutes,
        effective_work_minutes:d.effective_work_minutes,
        status:d.status,
        notes:d.notes
      }));
      const {data:result,error:saveError}=await db.rpc("save_attendance_draft_batch",{p_rows:payload});
      if(saveError)throw saveError;
      const outcome=result as {success:boolean;inserted:number;updated:number;protected:number};
      if(!outcome?.success)throw new Error("Penyimpanan draft tidak dapat dikonfirmasi.");
      setGenerationSummary("Draft berhasil disimpan secara atomik. "+outcome.inserted+" baru, "+outcome.updated+" diperbarui, "+outcome.protected+" terverifikasi/dikunci tetap dilindungi.");
      setSelectedDraftKeys([]);
      setDraftLogs([]);setDraftRange(null);
      setNotice("Draft fingerprint tersimpan. Semua perubahan dilakukan dalam satu transaksi database.");
      await load();
    }catch(e){setError(messageOf(e));}
    finally{setSaving(false);}
  }

  function openEdit(row:Attendance){
    if(row.verification_status!=="UNVERIFIED"){
      setError("Absensi VERIFIED/LOCKED dilindungi. Batalkan verifikasi secara resmi terlebih dahulu sebelum koreksi.");
      return;
    }
    setSelected(row);setDraft({status:row.status,notes:row.notes||"",check_in:toLocalInput(row.check_in),check_out:toLocalInput(row.check_out)});setError("");setNotice("");
  }
  async function save(){
    if(!selected)return;
    if(selected.verification_status!=="UNVERIFIED"){setError("Absensi VERIFIED/LOCKED tidak dapat diubah.");return;}
    if(draft.check_in&&draft.check_out&&new Date(draft.check_out)<=new Date(draft.check_in)){setError("Jam pulang harus setelah jam masuk.");return;}
    setSaving(true);setError("");
    try{
      const supabase=createClient();
      const nextCheckIn=toIso(draft.check_in);
      const nextCheckOut=toIso(draft.check_out);
      if(nextCheckIn&&nextCheckOut&&new Date(nextCheckOut)<=new Date(nextCheckIn)){throw new Error("Jam pulang harus setelah jam masuk.");}
      let nextEffective=Number(selected.effective_work_minutes||0);
      if(nextCheckIn&&nextCheckOut){
        const elapsed=Math.floor((new Date(nextCheckOut).getTime()-new Date(nextCheckIn).getTime())/60000);
        if(!Number.isFinite(elapsed)||elapsed<=0)throw new Error("Durasi kerja tidak valid.");
        const {data:schedule,error:scheduleError}=await supabase.from("work_schedules").select("id,employee_id,work_date,schedule_status,shifts:shifts(break_minutes)").eq("id",selected.work_schedule_id).maybeSingle();
        if(scheduleError)throw scheduleError;
        if(!schedule||schedule.employee_id!==selected.employee_id||schedule.work_date!==selected.attendance_date||schedule.schedule_status!=="SCHEDULED")throw new Error("Jadwal kerja tidak cocok; koreksi durasi diblokir sampai jadwal diperbaiki.");
        const shift=Array.isArray((schedule as any).shifts)?(schedule as any).shifts[0]:(schedule as any).shifts;
        const breakMinutes=Number(shift?.break_minutes??50);
        nextEffective=Math.max(0,elapsed-breakMinutes);
      }
      const nextStatus:AttendanceStatus=(!nextCheckIn||!nextCheckOut)?(!nextCheckIn?"MISSING_IN":"MISSING_OUT"):(effectiveLateMinutes({...selected,check_in:nextCheckIn})>0?"LATE":"PRESENT");
      const payload={status:nextStatus,notes:draft.notes.trim()||null,check_in:nextCheckIn,check_out:nextCheckOut,effective_work_minutes:nextEffective,updated_at:new Date().toISOString()};
      const {error:updateError}=await supabase.from("attendance_records").update(payload).eq("id",selected.id).eq("verification_status","UNVERIFIED");
      if(updateError)throw updateError;
      setSelected(null);setNotice("Data absensi berhasil diperbarui.");await load();
    }catch(e){setError(messageOf(e));}
    finally{setSaving(false);}
  }
  async function deleteAttendance(row:Attendance){
    if(row.verification_status!=="UNVERIFIED") {setError("Absensi VERIFIED/LOCKED tidak dapat dihapus.");return;}
    if(!window.confirm("Hapus catatan absensi karyawan ini untuk tanggal "+row.attendance_date+"?"))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(profileError)throw profileError;
      if(!profile?.is_active||![ "SUPER_ADMIN","HRD" ].includes(profile.role))throw new Error("Akses ditolak.");
      const {error:deleteError}=await db.from("attendance_records").delete().eq("id",row.id).eq("verification_status","UNVERIFIED");
      if(deleteError)throw deleteError;
      setNotice("Catatan absensi berhasil dihapus.");await load();
    }catch(e){setError(messageOf(e));}finally{setSaving(false);}
  }
  async function deleteSelectedAttendance(){
    const eligibleIds=selectableIds.filter(id=>selectedIds.includes(id));
    if(!eligibleIds.length){setError("Pilih minimal satu absensi yang belum diverifikasi.");return;}
    if(!window.confirm("Hapus "+eligibleIds.length+" catatan absensi terpilih? Hanya data UNVERIFIED yang akan dihapus. Data VERIFIED/LOCKED tetap aman."))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(profileError)throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak.");
      const {data:deleted,error:deleteError}=await db.from("attendance_records").delete().in("id",eligibleIds).eq("verification_status","UNVERIFIED").select("id");
      if(deleteError)throw deleteError;
      const deletedCount=deleted?.length||0;
      setSelectedIds([]);setNotice(deletedCount+" catatan absensi berhasil dihapus. Data terverifikasi/dikunci tidak dihapus.");await load();
    }catch(e){setError(messageOf(e));}finally{setSaving(false);}
  }
  async function verify(row:Attendance){
    if(row.verification_status==="LOCKED")return;
    const next:Verification=row.verification_status==="VERIFIED"?"UNVERIFIED":"VERIFIED";
    try{
      const supabase=createClient();
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      if(next==="VERIFIED"){
        const blockers:string[]=[];
        if(!row.work_schedule_id)blockers.push("Relasi jadwal kerja (work_schedule_id) belum tersedia.");
        if(!row.check_in)blockers.push("Jam masuk (check-in) belum tersedia.");
        if(!row.check_out)blockers.push("Jam pulang (check-out) belum tersedia.");
        if(row.check_in&&row.check_out&&new Date(row.check_out)<=new Date(row.check_in))blockers.push("Jam pulang harus lebih besar daripada jam masuk.");
        if(!Number.isFinite(Number(row.effective_work_minutes))||Number(row.effective_work_minutes)<=0)blockers.push("Durasi kerja efektif harus lebih besar dari 0 menit.");
        if(!["PENDING","PRESENT","LATE"].includes(String(row.status).toUpperCase()))blockers.push("Status absensi tidak termasuk status hadir normal yang dapat diverifikasi.");
        if(blockers.length){throw new Error("Verifikasi diblokir: "+blockers.join(" "));}
        const {data:schedule,error:scheduleError}=await supabase.from("work_schedules")
          .select("id,employee_id,work_date,schedule_status,work_schedule_batches:work_schedule_batches(status,batch_code)")
          .eq("id",row.work_schedule_id).maybeSingle();
        if(scheduleError)throw scheduleError;
        if(!schedule)blockers.push("Jadwal kerja yang dirujuk tidak ditemukan.");
        else{
          if(schedule.employee_id!==row.employee_id)blockers.push("Jadwal kerja bukan milik karyawan pada absensi ini.");
          if(schedule.work_date!==row.attendance_date)blockers.push("Tanggal jadwal tidak sama dengan tanggal absensi.");
          if(schedule.schedule_status!=="SCHEDULED")blockers.push("Jadwal bukan SCHEDULED; hari OFF/HOLIDAY tidak dapat diverifikasi sebagai hadir normal.");
          const linkedBatch=Array.isArray((schedule as any).work_schedule_batches)?(schedule as any).work_schedule_batches[0]:(schedule as any).work_schedule_batches;
          if(linkedBatch?.status==="CANCELLED")blockers.push("Batch jadwal "+(linkedBatch.batch_code||"yang dipakai")+" sudah CANCELLED; gunakan jadwal aktif sebelum verifikasi.");
        }
        if(blockers.length)throw new Error("Verifikasi diblokir: "+blockers.join(" "));
        const status:AttendanceStatus=effectiveLateMinutes(row)>0?"LATE":"PRESENT";
        const {data:updated,error:updateError}=await supabase.from("attendance_records").update({
          status,verification_status:"VERIFIED",verified_by:user.id,verified_at:new Date().toISOString(),updated_at:new Date().toISOString()
        }).eq("id",row.id).eq("verification_status","UNVERIFIED").select("id");
        if(updateError)throw updateError;
        if(!updated?.length)throw new Error("Absensi tidak diperbarui karena statusnya berubah. Muat ulang sebelum mencoba lagi.");
        setNotice("Absensi lengkap dan sesuai jadwal berhasil diverifikasi.");
      }else{
        const {data:updated,error:updateError}=await supabase.from("attendance_records").update({verification_status:"UNVERIFIED",verified_by:null,verified_at:null,updated_at:new Date().toISOString()})
          .eq("id",row.id).eq("verification_status","VERIFIED").select("id");
        if(updateError)throw updateError;
        if(!updated?.length)throw new Error("Verifikasi tidak dibatalkan karena statusnya berubah. Muat ulang data.");
        setNotice("Verifikasi absensi dibatalkan.");
      }
      await load();
    }catch(e){setError(messageOf(e));}
  }
  function exportCsv(){
    const header=["Tanggal","NPK","Nama","Departemen","Jabatan","Jam Masuk","Jam Pulang","Terlambat (menit)","Jam Efektif (menit)","Status","Verifikasi","Catatan"];
    const lines=filtered.map(r=>{const e=employeeMap.get(r.employee_id);return [r.attendance_date,e?.npk||"",e?.full_name||"",deptMap.get(e?.department_id||"")||"",posMap.get(e?.position_id||"")||"",r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"",r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"",r.late_minutes,r.effective_work_minutes,statusLabels[r.status],verificationLabels[r.verification_status],r.notes||""].map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",");});
    const blob=new Blob(["\uFEFF"+[header.join(","),...lines].join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="absensi-"+dateFrom+"-sampai-"+dateTo+".csv";a.click();URL.revokeObjectURL(url);
  }
  const field="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600";
  const bulkToolbar=(count:number,all:boolean,onAll:(checked:boolean)=>void,action:()=>void)=> <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3"><label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={all} onChange={e=>onAll(e.target.checked)} disabled={count===0} className="h-4 w-4 rounded border-slate-300 text-emerald-700"/> Pilih semua yang dapat dihapus ({count})</label><div className="flex items-center gap-3"><span className="text-xs text-slate-500">{selectedIds.filter(id=>selectableIds.includes(id)).length} dipilih</span><button type="button" onClick={action} disabled={saving||!selectedIds.some(id=>selectableIds.includes(id))} className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><Trash2 size={14}/> Hapus Terpilih</button></div></div>;
  const label="block text-xs font-medium text-slate-600";
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[0.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Absensi Harian</h1><p className="mt-2 text-sm text-slate-500">Pantau kehadiran, jam kerja, dan verifikasi absensi karyawan.</p></div><div className="flex flex-wrap items-center gap-2"><button onClick={()=>{setManualPlacementFilter(locationTab==="PLANT1"?"Plant 1":"Plant 2");setManualDepartmentFilter("ALL");setManualPositionFilter("ALL");setManualEmployeeId("");setManualOpen(true);}} disabled={manualEmployees.length===0} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-3 text-sm font-semibold text-white">Input Absensi Manual</button><button onClick={exportCsv} disabled={!filtered.length} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 disabled:opacity-40"><Download size={15}/> Ekspor CSV</button><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></div></header>
    <nav aria-label="Pilih lokasi absensi" className="flex gap-2 rounded-xl border border-slate-200 bg-white p-1">
      <button type="button" onClick={()=>{setLocationTab("PLANT1");setAttendanceTab("all");}} className={locationTab==="PLANT1"?"flex-1 rounded-lg bg-[#176044] px-4 py-3 text-sm font-semibold text-white":"flex-1 rounded-lg px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"}>Plant 1</button>
      <button type="button" onClick={()=>{setLocationTab("PLANT2");setAttendanceTab("all");}} className={locationTab==="PLANT2"?"flex-1 rounded-lg bg-[#176044] px-4 py-3 text-sm font-semibold text-white":"flex-1 rounded-lg px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"}>Plant 2</button>
    </nav>
    {locationTab==="PLANT2"&&mappingAlertIssues.length>0&&<section role="alert" aria-live="polite" className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3"><div className="mt-0.5 rounded-full bg-rose-100 p-2 text-rose-700"><AlertCircle size={20}/></div><div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-bold text-rose-950">Penting: Log Fingerprint Ditahan untuk Pemeriksaan HRD</h2><span className="rounded-full bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white">{mappingAlertIssues.length} temuan</span></div>
        <p className="mt-1 text-sm leading-6 text-rose-900">Log ini belum dapat dipasangkan secara aman ke master karyawan. Periksa No.ID fingerprint, tanggal berlaku pemetaan, serta NPK hasil import. Log yang ditahan tidak digunakan untuk membentuk absensi sampai pemetaan diperbaiki dan diverifikasi HRD.</p>
        <details className="mt-3 rounded-xl border border-rose-200 bg-white/80 p-3" open><summary className="cursor-pointer select-none text-sm font-semibold text-rose-900">Lihat daftar No.ID dan alasan ({mappingAlertIssues.length})</summary><ul className="mt-3 max-h-64 list-disc space-y-2 overflow-auto pl-5 text-sm leading-5 text-rose-900">{mappingAlertIssues.map((issue,index)=><li key={index} className="break-words">{issue}</li>)}</ul></details>
      </div></div>
    </section>}
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat label="Total Rekaman" value={visibleRows.length} detail="Absensi tercatat" icon={<CalendarDays size={17}/>}/>
        <Stat label="Hadir" value={count("PRESENT")+count("LATE")} detail="Termasuk terlambat" icon={<CheckCircle2 size={17}/>}/>
        <Stat label="Tidak Hadir" value={count("ABSENT")} detail="Status tidak hadir" icon={<AlertCircle size={17}/>}/>
        <Stat label="Terlambat" value={lateRows.length} detail="Jumlah rekaman terlambat" icon={<Clock3 size={17}/>}/>
        <Stat label="Total Menit Terlambat" value={totalLateMinutes} detail={minutesLabel(totalLateMinutes)+" akumulasi keterlambatan"} icon={<AlertCircle size={17}/>}/>
        <Stat label="Terverifikasi" value={verified} detail={visibleRows.length?Math.round(verified/visibleRows.length*100)+"% dari rekaman":"Belum ada rekaman"} icon={<CheckCircle2 size={17}/>}/>
      </section>
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end"><label className={label}>Tanggal awal<input type="date" value={dateFrom} max={dateTo} onChange={e=>{setDateFrom(e.target.value);setDraftLogs([]);setDraftRange(null);setMappingAlertIssues([]);}} className={field}/></label><label className={label}>Tanggal akhir<input type="date" value={dateTo} min={dateFrom} onChange={e=>{setDateTo(e.target.value);setDraftLogs([]);setDraftRange(null);setMappingAlertIssues([]);}} className={field}/></label><div className="flex-1 text-xs text-slate-500"><CalendarDays size={15} className="mb-1 inline"/> Menampilkan dan membentuk absensi untuk seluruh rentang tanggal. Maksimal 62 hari per proses.</div></section>
    <nav aria-label="Tab data absensi" className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
      <button type="button" onClick={()=>setDataSection("draft")} className={dataSection==="draft"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"}>1. Pembentukan Draft</button>
      <button type="button" onClick={()=>setDataSection("review")} className={dataSection==="review"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"}>2. Pemeriksaan Absensi ({visibleRows.filter(r=>r.verification_status==="UNVERIFIED").length})</button>
      <button type="button" onClick={()=>{setDataSection("complete");setAttendanceTab("all");}} className={dataSection==="complete"?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"}>3. Rekap Absensi Lengkap ({visibleRows.length-singleScanRows.length})</button>
      <button type="button" onClick={()=>{setDataSection("single");setAttendanceTab("single");}} className={dataSection==="single"?"rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-amber-50"}>4. Scan Tidak Lengkap ({singleScanRows.length})</button>
          <button type="button" onClick={()=>setDataSection("late")} className={dataSection==="late"?"rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-amber-50"}>5. Keterlambatan ({lateRows.length})</button>
    </nav>
    {dataSection==="late"&&<section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div><h2 className="font-semibold text-slate-900">Manajemen Keterlambatan & Dispensasi</h2><p className="mt-1 text-xs text-slate-500">HRD memverifikasi kebenaran absensi terlebih dahulu, kemudian menilai dispensasi secara terpisah. Keputusan dispensasi tidak mengubah fingerprint atau menit keterlambatan aktual.</p></div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center"><label className="relative flex-1"><span className="sr-only">Cari karyawan terlambat berdasarkan NPK, nama, departemen, atau jabatan</span><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={lateSearch} onChange={e=>setLateSearch(e.target.value)} placeholder="Cari NPK, nama, departemen, atau jabatan..." className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-600"/></label><select value={lateFilter} onChange={e=>setLateFilter(e.target.value)} className="h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="ALL">Semua status dispensasi</option><option value="NOT_SUBMITTED">Belum diajukan</option><option value="PENDING">Menunggu persetujuan</option><option value="APPROVED">Disetujui</option><option value="REJECTED">Ditolak</option></select></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total Keterlambatan" value={lateRows.length} detail="Rekaman terlambat" icon={<Clock3 size={17}/>}/>
        <Stat label="Total Menit Terlambat" value={totalLateMinutes} detail={minutesLabel(totalLateMinutes)} icon={<AlertCircle size={17}/>}/>
        <Stat label="Menunggu Verifikasi Absensi" value={lateRows.filter(x=>x.verification_status==="UNVERIFIED").length} detail="Pemeriksaan data absensi" icon={<Clock3 size={17}/>}/>
        <Stat label="Menunggu Persetujuan Dispensasi" value={lateExemptions.filter(x=>x.status==="PENDING").length} detail="Keputusan HRD" icon={<Clock3 size={17}/>}/>
        <Stat label="Dispensasi Disetujui" value={lateExemptions.filter(x=>x.status==="APPROVED").length} detail="Bebas potongan 1 jam" icon={<CheckCircle2 size={17}/>}/>
        <Stat label="Dispensasi Ditolak" value={lateExemptions.filter(x=>x.status==="REJECTED").length} detail="Potongan mengikuti kebijakan" icon={<AlertCircle size={17}/>}/>
        <Stat label="Total Bebas Potongan" value={lateRows.filter(r=>exemptionsByAttendance.get(r.id)?.status==="APPROVED").length} detail="Rekaman dengan dispensasi disetujui" icon={<CheckCircle2 size={17}/>}/>
      </div>
      <div className="rounded-xl border border-amber-100 bg-amber-50 p-3 text-sm text-amber-900">
        Ambang pemeriksaan potensi potongan: pukul 09.00 WIB. Dispensasi disetujui membebaskan potongan 1 jam sepenuhnya. Formula nominal potongan 1 jam belum ditemukan pada payroll engine; karena itu nominal tidak dihitung otomatis dan perlu mengikuti komponen potongan resmi setelah ditetapkan.
      </div>
      <div className="overflow-x-auto">
        {selectedLateRows.length===0?<div className="px-4 py-12 text-center text-sm text-slate-500">Tidak ada keterlambatan sesuai filter.</div>:<table className="w-full min-w-[1550px] text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-3">Tanggal</th><th className="px-3 py-3">NPK</th><th className="px-3 py-3">Nama</th><th className="px-3 py-3">Departemen</th><th className="px-3 py-3">Jabatan</th><th className="px-3 py-3">Shift</th><th className="px-3 py-3">Jam Masuk Aktual</th><th className="px-3 py-3">Jam Masuk Seharusnya</th><th className="px-3 py-3">Menit Terlambat</th><th className="px-3 py-3">Verifikasi Absensi</th><th className="px-3 py-3">Status Dispensasi</th><th className="px-3 py-3">Status Potongan</th><th className="px-3 py-3">Aksi</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{selectedLateRows.map(r=>{
            const e=employeeMap.get(r.employee_id);const x=exemptionsByAttendance.get(r.id);
            const schedule=Array.isArray(r.work_schedules)?r.work_schedules[0]:r.work_schedules;
            const shift=Array.isArray(schedule?.shifts)?schedule?.shifts[0]:schedule?.shifts;
            const eligible=isLateDeductionEligible(r);
            const dispStatus=x?.status==="PENDING"?"Menunggu Persetujuan":x?.status==="APPROVED"?"Disetujui":x?.status==="REJECTED"?"Ditolak":"Belum Diajukan";
            const payrollStatus=!eligible?"Tidak Memenuhi Ambang 09.00":r.verification_status!=="VERIFIED"?"Menunggu Verifikasi Absensi":x?.status==="APPROVED"?"Bebas Potongan 1 Jam":x?.status==="PENDING"?"Menunggu Keputusan HRD":"Potongan 1 Jam Berlaku";
            return <tr key={r.id}>
              <td className="px-3 py-3 whitespace-nowrap">{r.attendance_date}</td>
              <td className="px-3 py-3">{e?.npk||"—"}</td>
              <td className="px-3 py-3 font-medium">{e?.full_name||"—"}</td>
              <td className="px-3 py-3">{deptMap.get(e?.department_id||"")||"—"}</td>
              <td className="px-3 py-3">{posMap.get(e?.position_id||"")||"—"}</td>
              <td className="px-3 py-3">{shift?.shift_code||"—"}</td>
              <td className="px-3 py-3 whitespace-nowrap">{jakartaClock(r.check_in)||"—"}</td>
              <td className="px-3 py-3 whitespace-nowrap">{shift?.start_time?String(shift.start_time).slice(0,5):"—"}</td>
              <td className="px-3 py-3 font-semibold text-amber-700">{minutesLabel(r.late_minutes)}</td>
              <td className="px-3 py-3">{verificationLabels[r.verification_status]}</td>
              <td className="px-3 py-3">{dispStatus}</td>
              <td className="px-3 py-3">{payrollStatus}</td>
              <td className="px-3 py-3"><div className="flex flex-wrap gap-1">
                {r.verification_status==="UNVERIFIED"&&<button type="button" disabled={saving} onClick={()=>void verify(r)} className="rounded-lg border border-emerald-200 px-2 py-1 text-xs text-emerald-700">Verifikasi</button>}
                {!x&&eligible&&r.verification_status==="VERIFIED"&&<button type="button" disabled={saving} onClick={()=>{setExemptionModal(r);setExemptionReason("FLAT_TIRE");setExemptionDetail("");}} className="rounded-lg border border-amber-200 px-2 py-1 text-xs text-amber-800">Catat Pengajuan</button>}
                {x?.status==="PENDING"&&<><button type="button" disabled={saving} onClick={()=>{setExemptionDecisionNote("");setDecisionTarget({id:x.id,decision:"APPROVED"});}} className="rounded-lg border border-emerald-200 px-2 py-1 text-xs text-emerald-700">Setujui</button><button type="button" disabled={saving} onClick={()=>{setExemptionDecisionNote("");setDecisionTarget({id:x.id,decision:"REJECTED"});}} className="rounded-lg border border-rose-200 px-2 py-1 text-xs text-rose-700">Tolak</button></>}
                {x&&<button type="button" onClick={()=>setHistoryTarget(x.id)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600">Riwayat</button>}
              </div></td>
            </tr>;
          })}</tbody>
        </table>}
      </div>
    </section>}
    {historyTarget&&<div className="fixed inset-0 z-[82] grid place-items-center bg-slate-950/50 p-3"><div className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Riwayat Dispensasi</h2><button type="button" onClick={()=>setHistoryTarget(null)} className="text-sm text-slate-500">Tutup</button></div><div className="mt-4 max-h-[60vh] space-y-3 overflow-auto">{lateExemptionAudits.filter(x=>x.exemption_id===historyTarget).map(x=><div key={x.id} className="rounded-lg border border-slate-200 p-3"><div className="flex justify-between gap-2 text-sm font-medium"><span>{x.action}</span><span className="text-xs text-slate-500">{new Date(x.created_at).toLocaleString("id-ID",{timeZone:"Asia/Jakarta"})}</span></div><p className="mt-1 text-xs text-slate-600">{x.actor_role} · {x.previous_status||"—"} → {x.new_status||"—"}</p>{x.note&&<p className="mt-1 text-sm">{x.note}</p>}</div>)}{lateExemptionAudits.filter(x=>x.exemption_id===historyTarget).length===0&&<p className="text-sm text-slate-500">Belum ada riwayat yang tersedia.</p>}</div></div></div>}
    {decisionTarget&&<div className="fixed inset-0 z-[81] grid place-items-center bg-slate-950/50 p-3"><div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><h2 className="text-lg font-semibold">{decisionTarget.decision==="APPROVED"?"Setujui Dispensasi":"Tolak Dispensasi"}</h2><p className="mt-2 text-sm text-slate-600">Catatan keputusan HRD wajib diisi dan tersimpan dalam audit trail. Persetujuan membebaskan potongan 1 jam sepenuhnya. HRD yang mencatat pengajuan tidak dapat menyetujui pengajuannya sendiri; keputusan harus diberikan HRD lain.</p><textarea value={exemptionDecisionNote} onChange={e=>setExemptionDecisionNote(e.target.value)} rows={3} className="mt-3 w-full rounded-lg border border-slate-200 p-3" placeholder="Catatan keputusan HRD..."/><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={()=>setDecisionTarget(null)} className="rounded-lg border px-4 py-2 text-sm">Batal</button><button type="button" disabled={saving||exemptionDecisionNote.trim().length<3} onClick={async()=>{const saved=await decideLateExemption(decisionTarget.id,decisionTarget.decision,exemptionDecisionNote);if(saved){setDecisionTarget(null);setExemptionDecisionNote("");}}} className="rounded-lg bg-[#176044] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving?"Menyimpan...":"Simpan Keputusan"}</button></div></div></div>}
    {exemptionModal&&<div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-3"><div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Pengajuan Dispensasi Keterlambatan</h2><button type="button" onClick={()=>setExemptionModal(null)} className="text-sm text-slate-500">Tutup</button></div><p className="mt-2 text-sm text-slate-600">{employeeMap.get(exemptionModal.employee_id)?.npk} · {employeeMap.get(exemptionModal.employee_id)?.full_name} · {exemptionModal.attendance_date} · terlambat {minutesLabel(exemptionModal.late_minutes)}</p><label className="mt-4 block text-sm font-medium">Alasan keterlambatan<select value={exemptionReason} onChange={e=>setExemptionReason(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3"><option value="FLAT_TIRE">Ban kendaraan bocor</option><option value="VEHICLE_BREAKDOWN">Kendaraan rusak</option><option value="ROAD_EMERGENCY">Kecelakaan / darurat perjalanan</option><option value="TRANSPORT_DISRUPTION">Gangguan transportasi</option><option value="FAMILY_EMERGENCY">Keadaan darurat keluarga</option><option value="OTHER">Lainnya</option></select></label><label className="mt-3 block text-sm font-medium">Keterangan tambahan {exemptionReason==="OTHER"?"(wajib)":"(opsional)"}<textarea value={exemptionDetail} onChange={e=>setExemptionDetail(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-slate-200 p-3" placeholder="Jelaskan kondisi yang dialami..."/></label><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={()=>setExemptionModal(null)} className="rounded-lg border px-4 py-2 text-sm">Batal</button><button type="button" disabled={saving||(exemptionReason==="OTHER"&&!exemptionDetail.trim())} onClick={()=>void submitLateExemption()} className="rounded-lg bg-[#176044] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving?"Mengirim...":"Kirim Pengajuan"}</button></div></div></div>}

    {(dataSection==="review"||dataSection==="complete"||dataSection==="single")&&<section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-col gap-3 lg:flex-row"><div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari NPK, nama, departemen, atau jabatan..." className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-600"/></div><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} className="h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="ALL">Semua Status Kehadiran</option>{statuses.map(x=><option key={x} value={x}>{statusLabels[x]}</option>)}</select><select value={verificationFilter} onChange={e=>setVerificationFilter(e.target.value)} className="h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="ALL">Semua Verifikasi</option><option value="UNVERIFIED">Belum Diverifikasi</option><option value="VERIFIED">Terverifikasi</option><option value="LOCKED">Dikunci</option></select></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-slate-500">{selectedIds.length} dipilih · hanya catatan belum diverifikasi dapat dihapus</span><button type="button" onClick={()=>void deleteSelectedAttendance()} disabled={saving||selectedIds.length===0} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-40"><Trash2 size={15}/> Hapus Terpilih</button></div></section>}
    {dataSection==="review"&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Pemeriksaan Absensi {locationTab==="PLANT1"?"Plant 1":"Plant 2"}</h2><p className="mt-1 text-xs text-slate-500">Daftar absensi yang menunggu pemeriksaan HRD. Hanya catatan UNVERIFIED yang dapat diverifikasi.</p></div>
      {reviewFilteredRows.length===0&&!plantOneMissing.length?<div className="px-5 py-12 text-center"><CheckCircle2 className="mx-auto mb-3 text-emerald-600" size={28}/><p className="font-semibold text-slate-800">Tidak ada absensi yang menunggu pemeriksaan HRD pada periode ini.</p><p className="mt-1 text-sm text-slate-500">Seluruh rekaman yang tersedia sudah diverifikasi atau tidak memerlukan tindakan.</p></div>:<>{bulkToolbar(reviewFilteredRows.length,allSelectableSelected,toggleAllSelected,deleteSelectedAttendance)}<div className="overflow-x-auto"><table className="w-full min-w-[1200px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">Pilih</th><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3">NPK</th><th className="px-4 py-3">Nama Karyawan</th><th className="px-4 py-3">Departemen</th><th className="px-4 py-3">Jabatan</th><th className="px-4 py-3">Jam Masuk</th><th className="px-4 py-3">Jam Pulang</th><th className="px-4 py-3">Terlambat</th><th className="px-4 py-3">Jam Efektif</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Verifikasi</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{reviewFilteredRows.map(r=>{const e=employeeMap.get(r.employee_id);return <tr key={r.id}><td className="px-4 py-3"><input type="checkbox" checked={selectedIds.includes(r.id)} onChange={e=>toggleSelected(r.id,e.target.checked)} aria-label={"Pilih absensi "+(e?.full_name||r.employee_id)+" "+r.attendance_date} className="h-4 w-4 rounded border-slate-300"/></td><td className="px-4 py-3 whitespace-nowrap">{r.attendance_date}</td><td className="px-4 py-3">{e?.npk||"—"}</td><td className="px-4 py-3 font-semibold">{e?.full_name||"Karyawan tidak ditemukan"}</td><td className="px-4 py-3">{deptMap.get(e?.department_id||"")||"—"}</td><td className="px-4 py-3">{posMap.get(e?.position_id||"")||"—"}</td><td className="px-4 py-3">{r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-4 py-3">{r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-4 py-3">{minutesLabel(r.late_minutes)}</td><td className="px-4 py-3">{minutesLabel(r.effective_work_minutes)}</td><td className="px-4 py-3">{statusLabels[attendanceStatusForDisplay(r)]}</td><td className="px-4 py-3 text-amber-700">{verificationLabels[r.verification_status]}</td><td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button onClick={()=>void verify(r)} title="Verifikasi" className="rounded-lg border border-slate-200 p-2 text-emerald-700"><CheckCircle2 size={15}/></button><button onClick={()=>openEdit(r)} title="Koreksi absensi" className="rounded-lg border border-slate-200 p-2 text-slate-600"><Save size={15}/></button><button onClick={()=>void deleteAttendance(r)} disabled={saving} title="Hapus draft belum diverifikasi" className="rounded-lg border border-rose-200 p-2 text-rose-700 disabled:opacity-30"><Trash2 size={15}/></button></div></td></tr>})}</tbody></table></div></>}
    </section>}
    {dataSection==="review"&&locationTab==="PLANT1"&&plantOneEmployees.length>0&&<section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4"><h2 className="font-semibold text-slate-900">Pemeriksaan Absensi Plant 1</h2><p className="mt-1 text-xs text-slate-600">Baris di bawah bukan status ALPA. Ini hanya tanggal kerja yang belum memiliki rekaman absensi. HRD harus menentukan perlakuan secara manual sebelum payroll diproses.</p><div className="mt-3 max-h-60 overflow-auto"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-amber-50 text-slate-500"><tr><th className="p-2">Tanggal</th><th className="p-2">NPK</th><th className="p-2">Nama</th><th className="p-2">Status</th><th className="p-2">Keputusan HRD</th><th className="p-2">Catatan</th><th className="p-2">Aksi</th></tr></thead><tbody>{plantOneMissing.map(item=>{const key=item.employee.id+"|"+item.date;const decision=plantDecisionMap.get(key);return <tr key={key} className="border-t border-amber-100"><td className="p-2">{item.date}</td><td className="p-2">{item.employee.npk}</td><td className="p-2">{item.employee.full_name}</td><td className="p-2 font-semibold text-amber-800">Belum Ada Absensi</td><td className="p-2"><select value={decision?.decision||"PENDING_HRD"} onChange={e=>setDecisionChoice(e.target.value as PlantDecision)} className="h-8 rounded border border-slate-200 bg-white px-2"><option value="PENDING_HRD">Belum diputuskan</option><option value="APPROVED_OFF">OFF disetujui</option><option value="UNPAID_ABSENCE">Tidak dibayar</option><option value="PAID_ABSENCE">Dibayar / perlakuan khusus</option></select></td><td className="p-2"><input defaultValue={decision?.note||""} onChange={e=>setDecisionNote(e.target.value)} placeholder="Catatan HRD" className="h-8 w-40 rounded border border-slate-200 px-2"/></td><td className="p-2"><button type="button" disabled={saving} onClick={()=>void savePlantDecision(item.employee,item.date)} className="rounded bg-[#176044] px-3 py-1.5 text-xs font-semibold text-white">Simpan</button></td></tr>})}{plantOneMissing.length===0&&<tr><td colSpan={7} className="p-3 text-center text-slate-500">Semua tanggal kerja Plant 1 pada periode ini sudah memiliki catatan absensi.</td></tr>}</tbody></table></div></section>}
    {dataSection==="draft"&&locationTab==="PLANT1"&&<section className="rounded-2xl border border-slate-200 bg-slate-50 p-5"><h2 className="font-semibold text-slate-900">Pembentukan Draft Absensi</h2><p className="mt-1 text-sm text-slate-600">Pembentukan draft fingerprint hanya tersedia untuk Plant 2. Untuk Plant 1, gunakan input absensi manual dan keputusan HRD pada tab Pemeriksaan Absensi.</p></section>}
    {dataSection==="draft"&&locationTab==="PLANT2"&&<section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div className="min-w-0 flex-1"><h2 className="font-semibold text-slate-900">Pembentukan Absensi dari Fingerprint</h2><p className="mt-1 text-xs text-slate-600">Pilih departemen dan jabatan agar draft hanya dibentuk untuk karyawan yang dipilih. Hasil tetap Belum Diverifikasi sampai diperiksa HRD.</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><label className={label}>Filter Departemen<select value={draftDepartmentFilter} onChange={e=>{setDraftDepartmentFilter(e.target.value);setDraftLogs([]);setDraftRange(null);setGenerationSummary("");setMappingAlertIssues([]);}} className={field}><option value="ALL">Semua departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label className={label}>Filter Jabatan<select value={draftPositionFilter} onChange={e=>{setDraftPositionFilter(e.target.value);setDraftLogs([]);setDraftRange(null);setGenerationSummary("");setMappingAlertIssues([]);}} className={field}><option value="ALL">Semua jabatan</option>{positions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div><p className="mt-2 text-xs text-slate-500">Pilihan saat ini: {draftDepartmentFilter==="ALL"?"Semua departemen":deptMap.get(draftDepartmentFilter)||"Departemen"} · {draftPositionFilter==="ALL"?"Semua jabatan":posMap.get(draftPositionFilter)||"Jabatan"}</p></div><button onClick={()=>void prepareAttendanceDraft()} disabled={generating||dateTo<dateFrom} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{generating?"Memproses...":"Bentuk Draft Absensi"}</button></div>{generationSummary&&<p className="mt-3 text-sm text-emerald-800">{generationSummary}</p>}{draftLogs.length>0&&<><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><label className="inline-flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={draftLogs.length>0&&selectedDraftKeys.length===draftLogs.length} onChange={e=>setSelectedDraftKeys(e.target.checked?draftLogs.map(d=>d.employee_id+"|"+d.attendance_date):[])} className="h-4 w-4 rounded border-slate-300"/> Pilih semua kandidat draft ({draftLogs.length})</label><button type="button" disabled={!selectedDraftKeys.length} onClick={()=>{setDraftLogs(current=>current.filter(d=>!selectedDraftKeys.includes(d.employee_id+"|"+d.attendance_date)));setSelectedDraftKeys([]);setGenerationSummary("Kandidat terpilih dihapus dari pratinjau draft. Log fingerprint mentah tidak dihapus.");}} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-40">Hapus dari Draft Terpilih</button></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead><tr className="border-b border-emerald-100 text-slate-500"><th className="p-2">Pilih</th><th className="p-2">Tanggal</th><th className="p-2">NPK</th><th className="p-2">Nama</th><th className="p-2">Masuk (kandidat)</th><th className="p-2">Pulang (kandidat)</th><th className="p-2">Jumlah Scan</th><th className="p-2">Shift</th><th className="p-2">Pemeriksaan</th><th className="p-2">Status</th></tr></thead><tbody>{draftLogs.map(d=><tr key={d.employee_id+"|"+d.attendance_date} className="border-b border-emerald-50"><td className="p-2"><input type="checkbox" checked={selectedDraftKeys.includes(d.employee_id+"|"+d.attendance_date)} onChange={e=>setSelectedDraftKeys(current=>e.target.checked?[...current,d.employee_id+"|"+d.attendance_date]:current.filter(x=>x!==d.employee_id+"|"+d.attendance_date))} aria-label={"Pilih kandidat "+d.name+" "+d.attendance_date} className="h-4 w-4 rounded border-slate-300"/></td><td className="p-2 whitespace-nowrap">{new Date(d.attendance_date+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"})}</td><td className="p-2">{d.npk}</td><td className="p-2">{d.name}</td><td className="p-2">{d.check_in?new Date(d.check_in).toLocaleTimeString("id-ID"):"—"}</td><td className="p-2">{d.check_out?new Date(d.check_out).toLocaleTimeString("id-ID"):"—"}</td><td className="p-2">{d.logs}</td><td className="p-2">{d.shift==="DAY_OFF"?"Hari Libur Mingguan":d.shift==="HOLIDAY"?"Libur Nasional":d.shift}</td><td className="p-2">{d.review?"Perlu diperiksa":"Normal"}</td><td className="p-2">{d.status==="PENDING"?"Perlu Verifikasi":"Scan Tidak Lengkap"}</td></tr>)}</tbody></table></div><div className="mt-3 flex justify-end"><button onClick={()=>void saveAttendanceDraft()} disabled={saving} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving?"Menyimpan...":"Simpan Draft Absensi"}</button></div></>}</section>}

    {dataSection==="review"&&<section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="font-semibold text-slate-900">{locationTab==="PLANT1"?"Pemeriksaan Absensi Plant 1":"Pemeriksaan Absensi Plant 2"}</h2><p className="mt-1 text-xs text-slate-500">Daftar absensi yang menunggu pemeriksaan HRD. Hanya catatan UNVERIFIED yang dapat diverifikasi.</p></section>}
    {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
    {notice&&!selected&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    {(dataSection==="complete"||dataSection==="single")&&    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">{locationTab==="PLANT1"?"Absensi Plant 1":"Absensi Plant 2"} · {attendanceTab==="single"?"Scan Fingerprint Tidak Lengkap":"Rekap Absensi Lengkap"}</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length} rekaman untuk {dateFrom===dateTo?new Date(dateFrom+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"long",year:"numeric"}):dateFrom+" s.d. "+dateTo}. {attendanceTab==="single"?"Rekaman hanya memiliki satu scan masuk atau scan pulang.":"Rekaman yang memiliki jam masuk dan jam pulang."}</p></div>{bulkToolbar(filtered.filter(r=>r.verification_status==="UNVERIFIED").length,allSelectableSelected,toggleAllSelected,deleteSelectedAttendance)}<div className="overflow-x-auto"><table className="w-full min-w-[1200px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">Pilih</th>{attendanceTab==="single"&&<th className="px-4 py-3">Arah Scan</th>}<th className="px-4 py-3">Tanggal</th><th className="px-4 py-3">NPK</th><th className="px-4 py-3">Nama Karyawan</th><th className="px-4 py-3">Departemen</th><th className="px-4 py-3">Jabatan</th><th className="px-4 py-3">Jam Masuk</th><th className="px-4 py-3">Jam Pulang</th><th className="px-4 py-3">Terlambat</th><th className="px-4 py-3">Jam Efektif</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Verifikasi</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={attendanceTab==="single"?12:11} className="px-4 py-12 text-center text-slate-500">Memuat absensi...</td></tr>:filtered.length===0?<tr><td colSpan={attendanceTab==="single"?11:10} className="px-4 py-12 text-center text-slate-500">{attendanceTab==="single"?"Tidak ada scan tidak lengkap pada rentang tanggal ini.":"Belum ada rekaman absensi lengkap pada tanggal ini."}</td></tr>:filtered.map(r=>{const e=employeeMap.get(r.employee_id);return <tr key={r.id} className="hover:bg-slate-50"><td className="px-4 py-3"><input type="checkbox" checked={selectedIds.includes(r.id)} disabled={r.verification_status!=="UNVERIFIED"} onChange={e=>toggleSelected(r.id,e.target.checked)} aria-label={"Pilih absensi "+(e?.full_name||r.employee_id)+" "+r.attendance_date} className="h-4 w-4 rounded border-slate-300"/></td>{attendanceTab==="single"&&<td className="px-4 py-3"><span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">{r.check_in?"Masuk saja":"Pulang saja"}</span></td>}<td className="px-4 py-3 whitespace-nowrap tabular-nums">{new Date(r.attendance_date+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"})}</td><td className="px-4 py-3 font-medium text-slate-700">{e?.npk||"—"}</td><td className="px-4 py-3 font-semibold text-slate-800">{e?.full_name||"Karyawan tidak ditemukan"}</td><td className="px-4 py-3">{deptMap.get(e?.department_id||"")||"—"}</td><td className="px-4 py-3">{posMap.get(e?.position_id||"")||"—"}</td><td className="px-4 py-3 tabular-nums">{r.check_in?new Date(r.check_in).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-4 py-3 tabular-nums">{r.check_out?new Date(r.check_out).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"—"}</td><td className="px-4 py-3">{minutesLabel(r.late_minutes)}</td><td className="px-4 py-3">{minutesLabel(r.effective_work_minutes)}</td><td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{statusLabels[attendanceStatusForDisplay(r)]}</span></td><td className="px-4 py-3"><span className={r.verification_status==="VERIFIED"?"text-emerald-700":r.verification_status==="LOCKED"?"text-slate-500":"text-amber-700"}>{verificationLabels[r.verification_status]}</span></td><td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button onClick={()=>void verify(r)} disabled={r.verification_status==="LOCKED"} title={r.verification_status==="VERIFIED"?"Batalkan verifikasi":"Verifikasi"} className="rounded-lg border border-slate-200 p-2 text-emerald-700 disabled:opacity-40"><CheckCircle2 size={15}/></button><button onClick={()=>openEdit(r)} title="Edit absensi" className="rounded-lg border border-slate-200 p-2 text-slate-600"><Save size={15}/></button><button onClick={()=>void deleteAttendance(r)} disabled={saving||r.verification_status!=="UNVERIFIED"} title={r.verification_status==="LOCKED"?"Absensi dikunci":r.verification_status==="VERIFIED"?"Batalkan verifikasi sebelum menghapus":"Hapus absensi"} className="rounded-lg border border-rose-200 p-2 text-rose-700 disabled:opacity-30"><Trash2 size={15}/></button></div></td></tr>})}</tbody></table></div></section>
    }
    {manualOpen&&<div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-950/50 p-3"><form onSubmit={saveManualAttendance} className="my-4 w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold">Input Absensi Manual</h2><p className="mt-1 text-xs text-slate-500">Berlaku untuk seluruh penempatan karyawan. Data menunggu verifikasi HRD.</p></div><button type="button" onClick={()=>setManualOpen(false)} className="text-sm text-slate-500">Tutup</button></div><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className={label}>Penempatan<select required value={manualPlacementFilter} onChange={e=>{setManualPlacementFilter(e.target.value);setManualEmployeeId("");}} className={field}><option value="ALL">Semua penempatan</option>{manualPlacementOptions.map(p=><option key={p} value={p}>{p}</option>)}</select></label><label className={label}>Departemen<select value={manualDepartmentFilter} onChange={e=>{setManualDepartmentFilter(e.target.value);setManualEmployeeId("");}} className={field}><option value="ALL">Semua departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label className={label}>Jabatan<select value={manualPositionFilter} onChange={e=>{setManualPositionFilter(e.target.value);setManualEmployeeId("");}} className={field}><option value="ALL">Semua jabatan</option>{positions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className={label}>Karyawan<select required value={manualEmployeeId} onChange={e=>setManualEmployeeId(e.target.value)} className={field}><option value="">Pilih karyawan ({manualFilteredEmployees.length})</option>{manualFilteredEmployees.filter(e=>manualPlacementFilter==="ALL"||normalizePlacement(getPlacement(e))===normalizePlacement(manualPlacementFilter)).map(e=><option key={e.id} value={e.id}>{e.npk} — {e.full_name} ({getPlacement(e)})</option>)}</select></label><label className={label}>Tanggal kerja<input type="date" required value={manualDate} onChange={e=>setManualDate(e.target.value)} className={field}/></label><div className="grid grid-cols-2 gap-3"><label className={label}>Jam masuk<input type="time" required value={manualIn} onChange={e=>setManualIn(e.target.value)} className={field}/></label><label className={label}>Jam pulang<input type="time" required value={manualOut} onChange={e=>setManualOut(e.target.value)} className={field}/></label></div><label className={label+" sm:col-span-2"}>Catatan HRD<textarea rows={3} value={manualNotes} onChange={e=>setManualNotes(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label></div><p className="mt-3 text-xs text-slate-500">Karyawan tersedia: {manualFilteredEmployees.filter(e=>manualPlacementFilter==="ALL"||normalizePlacement(getPlacement(e))===normalizePlacement(manualPlacementFilter)).length}. Pastikan jadwal kerja karyawan sudah dibentuk untuk tanggal yang dipilih.</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={()=>setManualOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Batal</button><button disabled={saving||!manualEmployeeId} className="rounded-xl bg-[#176044] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving?"Menyimpan...":"Simpan Absensi"}</button></div></form></div>}
    {selected&&<div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/50 p-3"><div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold">Koreksi Absensi</h2><p className="mt-1 text-xs text-slate-500">{employeeMap.get(selected.employee_id)?.full_name||"Karyawan"} · {selected.attendance_date}</p></div><button onClick={()=>setSelected(null)} className="rounded-lg p-2 text-slate-400"><X size={18}/></button></div>{error&&<p className="mt-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}<div className="mt-4 grid gap-3 sm:grid-cols-2"><label className={label}>Status<select value={draft.status} onChange={e=>setDraft(v=>({...v,status:e.target.value as AttendanceStatus}))} className={field}>{statuses.map(s=><option key={s} value={s}>{statusLabels[s]}</option>)}</select></label><label className={label}>Jam Masuk<input type="datetime-local" value={draft.check_in} onChange={e=>setDraft(v=>({...v,check_in:e.target.value}))} className={field}/></label><label className={label}>Jam Pulang<input type="datetime-local" value={draft.check_out} onChange={e=>setDraft(v=>({...v,check_out:e.target.value}))} className={field}/></label><label className={label+" sm:col-span-2"}>Catatan<textarea value={draft.notes} onChange={e=>setDraft(v=>({...v,notes:e.target.value}))} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-emerald-600"/></label></div><div className="mt-5 flex justify-end gap-2"><button onClick={()=>setSelected(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Batal</button><button onClick={()=>void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-[#176044] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":"Simpan Perubahan"}</button></div></div></div>}
  </div>;
}
function Stat({label,value,detail,icon}:{label:string;value:number;detail:string;icon:React.ReactNode}){return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between text-sm text-slate-500"><span>{label}</span><span className="text-emerald-700">{icon}</span></div><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-400">{detail}</p></div>}