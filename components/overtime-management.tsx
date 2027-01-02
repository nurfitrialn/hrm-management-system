"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { Clock3, RefreshCw, CheckCircle2, XCircle, AlertCircle, Eye, Plus, Search, Trash2, Pencil } from "lucide-react";

type Status = "SUBMITTED" | "APPROVED" | "REJECTED" | "PAID";
type OrgRelation = {name:string} | {name:string}[] | null;
function relationName(value:OrgRelation|undefined){return Array.isArray(value)?value[0]?.name||"—":value?.name||"—";}
type Employee = { id: string; npk: string; full_name: string; placement?: string | null; departments?: OrgRelation; positions?: OrgRelation };
type Overtime = {
  id: string; employee_id: string; work_date: string; start_at: string; end_at: string;
  approved_minutes: number; status: Status; approved_by: string | null; approved_at: string | null; notes: string | null; source_attendance_id?: string | null; source_type?: string; source_work_schedule_id?: string | null; source_fingerprint_in_log_id?: string | null; source_fingerprint_out_log_id?: string | null;
  employee?: { npk: string; full_name: string; placement?: string | null; departments?: OrgRelation; positions?: OrgRelation } | null;
};
type Filter = "ALL" | Status;
type AttendanceCandidate = {id:string;employee_id:string;attendance_date:string;check_in:string|null;check_out:string|null;verification_status:string;status:string;early_overtime_authorized?:boolean;early_overtime_approved_start?:string|null;employee?:{npk:string;full_name:string;departments?:OrgRelation;positions?:OrgRelation;position?:{employee_group?:string;workdays_per_week?:number;saturday_effective_minutes?:number}|null}|null;shift?:{shift_code:string;start_time:string;end_time:string;is_overnight:boolean}|null};
type HolidayCandidate = {id:string;employee_id:string;work_date:string;start_at:string;end_at:string;source_work_schedule_id:string;source_fingerprint_in_log_id:string|null;source_fingerprint_out_log_id:string|null;needs_review:boolean;detected_minutes:number;schedule_status:string;placement:string|null;employee?:{npk:string;full_name:string;departments?:OrgRelation;positions?:OrgRelation}|null};
function isSaturdayAttendance(row:AttendanceCandidate){
  const parts=row.attendance_date.split("-").map(Number);
  if(parts.length!==3||!parts.every(Number.isFinite))return false;
  const date=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]));
  return date.getUTCDay()===6;
}
function saturdayWorkdayPolicy(row:AttendanceCandidate){
  if(!isSaturdayAttendance(row))return null;
  const position=row.employee?.position;
  const workdays=Number(position?.workdays_per_week||0);
  const saturdayMinutes=Number(position?.saturday_effective_minutes??0);
  // Workweek metadata is the source of truth; do not infer eligibility from employee group.
  if(workdays!==6||saturdayMinutes<=0)return null;
  return {normalMinutes:saturdayMinutes};
}
function scheduledEndForCandidate(row:AttendanceCandidate){
  const saturdayPolicy=saturdayWorkdayPolicy(row);
  const configuredEnd=String(row.shift?.end_time||"").slice(0,5);
  const shiftStart=String(row.shift?.start_time||"").slice(0,5);
  if(saturdayPolicy&&/^\d{2}:\d{2}$/.test(shiftStart)){
    const [hour,minute]=shiftStart.split(":").map(Number);
    const startMinutes=hour*60+minute;
    const totalMinutes=startMinutes+saturdayPolicy.normalMinutes;
    const endMinutes=((totalMinutes%(24*60))+(24*60))%(24*60);
    const endTime=String(Math.floor(endMinutes/60)).padStart(2,"0")+":"+String(endMinutes%60).padStart(2,"0");
    return {time:endTime,overnight:Boolean(row.shift?.is_overnight)||totalMinutes>=24*60};
  }
  return {time:configuredEnd,overnight:Boolean(row.shift?.is_overnight)};
}
function saturdayOvertimeWorkedMinutes(row:AttendanceCandidate){
  const policy=saturdayWorkdayPolicy(row);
  if(!policy||!row.check_out)return null;
  const boundary=scheduledEndForCandidate(row);
  if(!boundary.time)return null;
  const normalEnd=localJakartaDateTime(row.attendance_date,boundary.time);
  if(boundary.overnight)normalEnd.setDate(normalEnd.getDate()+1);
  const checkOut=new Date(row.check_out);
  // Saturday NS6 normal end is derived from shift start plus the position's
  // effective Saturday minutes, independently of the regular shift end_time.
  return Math.max(0,Math.floor((checkOut.getTime()-normalEnd.getTime())/60000));
}
type HolidayFingerprintLog = {id:string;scan_at:string;raw_payload?:Record<string,unknown>|null};
type HolidayFingerprintPair = {schedule:any;firstIn:HolidayFingerprintLog|null;lastOut:HolidayFingerprintLog|null;needsReview:boolean;detectedMinutes:number};
function buildHolidayFingerprintPairs(
  schedules:Array<any>,
  logsByEmployee:Map<string,HolidayFingerprintLog[]>,
  maximumMinutes=24*60
):HolidayFingerprintPair[]{
  const results:HolidayFingerprintPair[]=[];
  const instant=(value:string)=>new Date(value).getTime();
  const direction=(row:HolidayFingerprintLog)=>String(row.raw_payload?.direction||row.raw_payload?.status||"").trim().toUpperCase();
  const isIn=(row:HolidayFingerprintLog)=>["IN","C/MASUK","MASUK"].includes(direction(row))||/masuk/i.test(direction(row));
  const isOut=(row:HolidayFingerprintLog)=>["OUT","C/KELUAR","KELUAR"].includes(direction(row))||/keluar/i.test(direction(row));
  const jakartaStart=(workDate:string)=>{
    const [year,month,day]=workDate.split("-").map(Number);
    return Date.UTC(year,month-1,day,0,0,0)-7*60*60*1000;
  };
  const scheduleWindow=(schedule:any)=>{
    const dayStart=jakartaStart(String(schedule.work_date));
    const shift=Array.isArray(schedule.shifts)?schedule.shifts[0]||null:schedule.shifts||schedule.shift||null;
    const startTime=String(shift?.start_time||"").slice(0,5);
    const endTime=String(shift?.end_time||"").slice(0,5);
    if(!/^\d{2}:\d{2}$/.test(startTime)||!/^\d{2}:\d{2}$/.test(endTime)){
      return {start:dayStart,end:dayStart+24*60*60*1000};
    }
    const [sh,sm]=startTime.split(":").map(Number),[eh,em]=endTime.split(":").map(Number);
    const overnight=Boolean(shift.is_overnight)||(eh*60+em)<=(sh*60+sm);
    const shiftStart=dayStart+((sh*60+sm)-7*60)*60000;
    const shiftEnd=dayStart+((eh*60+em)-7*60+(overnight?24*60:0))*60000;
    return {start:Math.max(dayStart,shiftStart-4*60*60*1000),end:overnight?shiftEnd+4*60*60*1000:Math.min(dayStart+24*60*60*1000,shiftEnd+4*60*60*1000)};
  };
  for(const schedule of schedules){
    const employeeLogs=[...(logsByEmployee.get(schedule.employee_id)||[])].sort((a,b)=>instant(a.scan_at)-instant(b.scan_at));
    const window=scheduleWindow(schedule);
    const within=employeeLogs.filter(row=>instant(row.scan_at)>=window.start&&instant(row.scan_at)<window.end);
    const directedIn=within.find(isIn)||null;
    const firstIn=directedIn||within[0]||null;
    const firstTime=firstIn?instant(firstIn.scan_at):NaN;
    const directedOut=firstIn?[...within].reverse().find(row=>isOut(row)&&instant(row.scan_at)>firstTime&&instant(row.scan_at)-firstTime<=maximumMinutes*60000)||null:null;
    const lastOut=directedOut||(firstIn?[...within].reverse().find(row=>instant(row.scan_at)>firstTime&&instant(row.scan_at)-firstTime<=maximumMinutes*60000)||null:null);
    const minutes=firstIn&&lastOut?Math.floor((instant(lastOut.scan_at)-firstTime)/60000):0;
    const valid=Boolean(firstIn&&lastOut&&minutes>0&&minutes<=maximumMinutes);
    results.push({schedule,firstIn,lastOut,needsReview:!valid||!Boolean(directedIn&&directedOut),detectedMinutes:valid?minutes:0});
  }
  return results;
}
function overtimeNetMinutes(row:AttendanceCandidate){
  if(!row.check_out)return 0;
  const saturdayMinutes=saturdayOvertimeWorkedMinutes(row);
  if(saturdayMinutes!==null)return saturdayMinutes;
  const actualEnd=new Date(row.check_out);
  const boundary=scheduledEndForCandidate(row);
  const [hour,minute]=boundary.time.split(":").map(Number);
  const scheduledEnd=new Date(row.attendance_date+"T00:00:00");
  scheduledEnd.setHours(hour,minute,0,0);
  if(boundary.overnight)scheduledEnd.setDate(scheduledEnd.getDate()+1);
  return Math.max(0,Math.floor((actualEnd.getTime()-scheduledEnd.getTime())/60000));
}
const labels: Record<Status, string> = { SUBMITTED: "Menunggu Persetujuan", APPROVED: "Disetujui", REJECTED: "Ditolak", PAID: "Dibayar" };
const dayLabel = (v: string) => new Date(v + "T00:00:00").toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric" });
const jakartaDateTime = (v: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(v));
const jakartaDate = (v: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(v));
const timeLabel = (v: string) => new Date(v).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false });
const localJakartaDateTime = (date: string, time: string) => {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  if (![year, month, day, hour, minute].every(Number.isFinite)) throw new Error("Tanggal atau jam lembur tidak valid.");
  const utc = new Date(Date.UTC(year, month - 1, day, hour - 7, minute));
  return utc;
};
const durationMinutes = (start: Date, end: Date) => Math.floor((end.getTime() - start.getTime()) / 60000);
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const errText = (e: unknown) => e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "Terjadi kesalahan.";

export function OvertimeManagement() {
  const [rows, setRows] = useState<Overtime[]>([]);
  const [candidates,setCandidates]=useState<AttendanceCandidate[]>([]);
  const [holidayCandidates,setHolidayCandidates]=useState<HolidayCandidate[]>([]);
  const [activeTab,setActiveTab]=useState<"records"|"candidates">("records");
  const [candidateCategory,setCandidateCategory]=useState<"ORDINARY"|"DAY_OFF"|"HOLIDAY">("ORDINARY");
  const [holidayCorrections,setHolidayCorrections]=useState<Record<string,{startDate:string;startTime:string;endDate:string;endTime:string}>>({});
  const [editingHolidayCandidate,setEditingHolidayCandidate]=useState<HolidayCandidate|null>(null);
  const [holidayEditRange,setHolidayEditRange]=useState({startDate:"",startTime:"",endDate:"",endTime:""});
  const [candidateFrom,setCandidateFrom]=useState(()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-01";});
  const [candidateTo,setCandidateTo]=useState(today());
  const [candidateDiagnostics,setCandidateDiagnostics]=useState({verified:0,withoutSchedule:0,withoutCheckout:0});
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [filter, setFilter] = useState<Filter>("SUBMITTED");
  const [search, setSearch] = useState("");
  const [candidateSearch,setCandidateSearch]=useState("");
  const [recordTypeFilter,setRecordTypeFilter]=useState<"ALL"|"ORDINARY"|"HOLIDAY">("ALL");
  const [departmentFilter,setDepartmentFilter]=useState("ALL");
  const [positionFilter,setPositionFilter]=useState("ALL");
  const [placementFilter,setPlacementFilter]=useState("ALL");
  const [dateFrom,setDateFrom]=useState("");
  const [dateTo,setDateTo]=useState("");
  const [holidayDayFilter,setHolidayDayFilter]=useState<"ALL"|"DAY_OFF"|"HOLIDAY">("ALL");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [selected, setSelected] = useState<Overtime | null>(null);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [workDate, setWorkDate] = useState(today());
  const [endDate, setEndDate] = useState(today());
  const [startTime, setStartTime] = useState("16:00");
  const [endTime, setEndTime] = useState("17:00");
  const [minutes, setMinutes] = useState("1");
  const [status, setStatus] = useState<"SUBMITTED" | "APPROVED">("SUBMITTED");
  const [notes, setNotes] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [approvedMinutesInput, setApprovedMinutesInput] = useState("");

  async function fetchPagedRows<T=any>(buildPage:(from:number,to:number)=>any):Promise<T[]>{
    const result:T[]=[];const pageSize=1000;
    for(let from=0;from<50000;from+=pageSize){
      const {data,error}=await buildPage(from,from+pageSize-1);
      if(error)throw error;
      const page=(data||[]) as T[];result.push(...page);
      if(page.length<pageSize)return result;
    }
    throw new Error("Data fingerprint melebihi 50.000 baris. Persempit periode deteksi.");
  }

  async function load() {
    setLoading(true); setError("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Silakan login sebagai Super Admin atau HRD.");
      const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Akses modul Lembur hanya untuk Super Admin dan HRD.");
      const [overtime, employeeResult, departmentResult, positionResult] = await Promise.all([
        db.from("overtime_records").select("id,employee_id,work_date,start_at,end_at,approved_minutes,status,approved_by,approved_at,notes,source_attendance_id,source_type,source_work_schedule_id,source_fingerprint_in_log_id,source_fingerprint_out_log_id,employee:employees(id,npk,full_name,placement,department_id,position_id,departments(name),positions(name))").order("work_date", { ascending: false }).limit(500),
        db.from("employees").select("id,npk,full_name,placement,department_id,position_id,departments(name),positions(name)").eq("employment_status", "ACTIVE").order("full_name"),
        db.from("departments").select("id,name"),
        db.from("positions").select("id,name")
      ]);
      if (overtime.error) throw overtime.error;
      if (employeeResult.error) throw employeeResult.error;
      if (departmentResult.error) throw departmentResult.error;
      if (positionResult.error) throw positionResult.error;
      const departmentById=new Map((departmentResult.data||[]).map((item:any)=>[item.id,item.name]));
      const positionById=new Map((positionResult.data||[]).map((item:any)=>[item.id,item.name]));
      const normalizedEmployees=(employeeResult.data||[]).map((employee:any)=>({
        ...employee,
        departments:employee.departments|| (employee.department_id&&departmentById.has(employee.department_id)?{name:departmentById.get(employee.department_id)}:null),
        positions:employee.positions|| (employee.position_id&&positionById.has(employee.position_id)?{name:positionById.get(employee.position_id)}:null)
      }));
      const employeeById=new Map(normalizedEmployees.map((employee:any)=>[employee.id,employee]));
      const normalizeEmployeeRelation=(value:any)=>{
        const relation=Array.isArray(value)?value[0]||null:value||null;
        if(!relation)return null;
        const master=employeeById.get((relation as any).id) as any;
        return {
          ...relation,
          departments:relation.departments||(master?.departments)||null,
          positions:relation.positions||(master?.positions)||null
        };
      };
      setRows((overtime.data || []).map((row:any)=>({...row,employee:normalizeEmployeeRelation(row.employee)})) as Overtime[]);
      setEmployees(normalizedEmployees as Employee[]);
      if(candidateFrom>candidateTo)throw new Error("Tanggal awal periode tidak boleh melewati tanggal akhir.");
      const savedSourceIds=new Set(((overtime.data||[]) as any[]).map(x=>x.source_attendance_id).filter(Boolean));
      const savedEmployeeDateKeys=new Set(((overtime.data||[]) as any[]).map(x=>String(x.employee_id)+"|"+String(x.work_date)));
      const savedHolidayScheduleIds=new Set(((overtime.data||[]) as any[]).map(x=>x.source_work_schedule_id).filter(Boolean));
      const [attendanceData,scheduleData,rawData,mappingResult]=await Promise.all([
        fetchPagedRows((from,to)=>db.from("attendance_records").select("id,work_schedule_id,employee_id,attendance_date,check_in,check_out,verification_status,status,employee:employees(id,npk,full_name,placement,department_id,position_id,departments(name),positions(name),position:positions(employee_group,workdays_per_week,saturday_effective_minutes))").in("verification_status",["VERIFIED","LOCKED"]).gte("attendance_date",candidateFrom).lte("attendance_date",candidateTo).order("attendance_date",{ascending:false}).range(from,to)),
        fetchPagedRows((from,to)=>db.from("work_schedules").select("id,employee_id,work_date,schedule_status,shift_id,shifts:shifts(shift_code,start_time,end_time,is_overnight)").gte("work_date",new Date(new Date(candidateFrom+"T00:00:00").getTime()-86400000).toISOString().slice(0,10)).lte("work_date",candidateTo).order("work_date",{ascending:true}).range(from,to)),
        fetchPagedRows((from,to)=>db.from("attendance_raw_logs").select("id,npk,device_user_id,scan_at,raw_payload").gte("scan_at",new Date(new Date(candidateFrom+"T00:00:00").getTime()-86400000).toISOString()).lt("scan_at",new Date(new Date(candidateTo+"T23:59:59.999").getTime()+86400000).toISOString()).order("scan_at",{ascending:true}).range(from,to)),
        db.from("fingerprint_employee_mappings").select("source_device,device_user_id,employee_id,effective_from,effective_to,is_active").eq("source_device","SOLUTION")
      ]);
      if(mappingResult.error)throw mappingResult.error;
      const mappingData=mappingResult.data||[];
      const scheduleById=new Map((scheduleData||[]).map((row:any)=>{const sh=Array.isArray(row.shifts)?row.shifts[0]||null:row.shifts||null;return [row.id,{...row,shift:sh}];}));
      const attendanceRows=(attendanceData||[]) as any[];
      const withoutCheckout=attendanceRows.filter(row=>row.check_in&&!row.check_out).length;
      const withoutSchedule=attendanceRows.filter(row=>!scheduleById.has(row.work_schedule_id)||!scheduleById.get(row.work_schedule_id)?.shift?.end_time).length;
      const eligible=attendanceRows.filter(row=>row.check_in&&row.check_out&&!["ABSENT","SICK","WORK_ACCIDENT","LEAVE","PERMISSION","HOLIDAY"].includes(row.status)&&!savedSourceIds.has(row.id)&&!savedEmployeeDateKeys.has(String(row.employee_id)+"|"+String(row.attendance_date))).map(row=>{const schedule=scheduleById.get(row.work_schedule_id);return {...row,employee:{...normalizeEmployeeRelation(row.employee),position:(Array.isArray(row.employee?.position)?row.employee.position[0]:row.employee?.position)||null},shift:schedule?.shift||null,schedule_status:schedule?.schedule_status||null};}).filter(row=>row.shift?.end_time&&row.schedule_status==="SCHEDULED").filter(row=>roundedOvertimeMinutes(overtimeNetMinutes(row))>0);
      setCandidateDiagnostics({verified:attendanceRows.length,withoutSchedule,withoutCheckout});
      setCandidates(eligible);

      // Reuse normalized master employee data so department/position names remain available even when embedded relations are null.
      const schedulesByEmployeeDate=new Map<string,any>();
      for(const sch of scheduleData||[])if(sch.schedule_status==="DAY_OFF"||sch.schedule_status==="HOLIDAY")schedulesByEmployeeDate.set(sch.employee_id+"|"+sch.work_date,sch);
      const scansBySchedule=new Map<string,{schedule:any;scans:any[]}>();
      // Always derive the scan's calendar date in Asia/Jakarta, never from the browser/server local timezone.
      const jakartaDateKey=(value:string|Date)=>{
        const instant=value instanceof Date?value:new Date(value);
        if(!Number.isFinite(instant.getTime()))return "";
        const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(instant);
        const part=(type:string)=>parts.find(x=>x.type===type)?.value||"";
        return part("year")+"-"+part("month")+"-"+part("day");
      };
      const addDays=(date:string,days:number)=>{
        const [year,month,day]=date.split("-").map(Number);
        const utc=new Date(Date.UTC(year,month-1,day+days));
        return utc.getUTCFullYear()+"-"+String(utc.getUTCMonth()+1).padStart(2,"0")+"-"+String(utc.getUTCDate()).padStart(2,"0");
      };
      const mappings=(mappingData||[]) as Array<{source_device:string;device_user_id:string;employee_id:string;effective_from:string;effective_to:string|null;is_active:boolean}>;
      const employeeByNpk=new Map<string,any[]>();
      for(const employee of employeeResult.data||[]){
        const key=String((employee as any).npk||"").trim().toUpperCase();
        if(!key)continue;
        const group=employeeByNpk.get(key)||[];group.push(employee);employeeByNpk.set(key,group);
      }
      const logsByEmployee=new Map<string,any[]>();
      let ignoredUnmatchedLogs=0,ignoredAmbiguousLogs=0,matchedByImportEvidence=0,matchedByDeviceMapping=0;
      for(const raw of rawData||[]){
        const deviceId=String(raw.device_user_id||raw.raw_payload?.no_id||"").trim();
        const scanDate=jakartaDateKey(raw.scan_at);
        if(!scanDate){ignoredUnmatchedLogs++;continue;}
        const matching=mappings.filter(m=>m.device_user_id.trim()===deviceId&&m.effective_from<=scanDate&&(!m.effective_to||m.effective_to>=scanDate));
        const active=matching.filter(m=>m.is_active);
        let employeeId:string|null=null;
        if(active.length===1){
          employeeId=active[0].employee_id;
          matchedByDeviceMapping++;
        }else if(active.length>1){
          ignoredAmbiguousLogs++;continue;
        }else{
          // Import already stores matched_employee_id after exact master-data matching.
          // Prefer that immutable import evidence; only use exact unique NPK as a last fallback.
          const importedId=String(raw.raw_payload?.matched_employee_id||"").trim();
          const importedEmployee=importedId?(employeeById.get(importedId) as any):null;
          const rawNpk=String(raw.npk||"").trim().toUpperCase();
          if(importedEmployee&&rawNpk&&String(importedEmployee.npk||"").trim().toUpperCase()===rawNpk){
            employeeId=importedId;matchedByImportEvidence++;
          }else if(rawNpk){
            const npkMatches=employeeByNpk.get(rawNpk)||[];
            if(npkMatches.length===1){employeeId=(npkMatches[0] as any).id;matchedByImportEvidence++;}
            else if(npkMatches.length>1){ignoredAmbiguousLogs++;continue;}
          }
        }
        if(!employeeId){ignoredUnmatchedLogs++;continue;}
        const employee=employeeById.get(employeeId) as any;
        if(!employee){ignoredUnmatchedLogs++;continue;}
        const rawNpk=String(raw.npk||"").trim().toUpperCase();
        if(rawNpk&&rawNpk!==String(employee.npk||"").trim().toUpperCase()){ignoredAmbiguousLogs++;continue;}
        const employeeLogs=logsByEmployee.get(employeeId)||[];
        employeeLogs.push(raw);logsByEmployee.set(employeeId,employeeLogs);
      }
      const maximumCandidateMinutes=24*60;
      const holidayPairs=buildHolidayFingerprintPairs([...schedulesByEmployeeDate.values()],logsByEmployee,maximumCandidateMinutes);
      const holidayRows:HolidayCandidate[]=[];
      for(const pair of holidayPairs){
        const {schedule,firstIn,lastOut,needsReview,detectedMinutes}=pair;
        // Once a holiday schedule has been submitted to the overtime queue, hide it
        // from fingerprint candidates (both weekly and national-holiday tabs).
        // Keep the raw fingerprint logs and overtime record intact for audit/history.
        if(savedHolidayScheduleIds.has(schedule.id))continue;
        const emp=employeeById.get(schedule.employee_id) as any;
        if(!emp)continue;
        const [year,month,day]=String(schedule.work_date).split("-").map(Number);
        const dayStart=Date.UTC(year,month-1,day)-7*60*60*1000;
        const shift=Array.isArray(schedule.shifts)?schedule.shifts[0]||null:schedule.shifts||null;
        const startTime=String(shift?.start_time||"").slice(0,5),endTime=String(shift?.end_time||"").slice(0,5);
        let fallbackStart=dayStart,fallbackEnd=dayStart+24*60*60*1000;
        if(/^\d{2}:\d{2}$/.test(startTime)&&/^\d{2}:\d{2}$/.test(endTime)){
          const [sh,sm]=startTime.split(":").map(Number),[eh,em]=endTime.split(":").map(Number);
          const overnight=Boolean(shift.is_overnight)||(eh*60+em)<=(sh*60+sm);
          fallbackStart=Math.max(dayStart,dayStart+((sh*60+sm)-7*60)*60000-4*60*60*1000);
          fallbackEnd=overnight?dayStart+((eh*60+em)-7*60+24*60)*60000+4*60*60*1000:Math.min(dayStart+24*60*60*1000,dayStart+((eh*60+em)-7*60)*60000+4*60*60*1000);
        }
        const fallback=[...(logsByEmployee.get(schedule.employee_id)||[])].filter(raw=>{
          const at=new Date(raw.scan_at).getTime();
          return at>=fallbackStart&&at<fallbackEnd;
        }).sort((a,b)=>new Date(a.scan_at).getTime()-new Date(b.scan_at).getTime());
        const first=firstIn||fallback[0];
        const last=lastOut||fallback[fallback.length-1]||first;
        if(!first)continue;
        holidayRows.push({id:schedule.id,employee_id:schedule.employee_id,work_date:schedule.work_date,start_at:first.scan_at,end_at:last?.scan_at||first.scan_at,source_work_schedule_id:schedule.id,source_fingerprint_in_log_id:firstIn?.id||null,source_fingerprint_out_log_id:lastOut?.id||null,needs_review:needsReview,detected_minutes:detectedMinutes,schedule_status:schedule.schedule_status,placement:emp.placement||null,employee:{npk:emp.npk,full_name:emp.full_name,departments:emp.departments||null,positions:emp.positions||null}});
      }
      setHolidayCandidates(holidayRows);
      if(ignoredUnmatchedLogs||ignoredAmbiguousLogs){
        setNotice("Deteksi hari libur: "+holidayRows.length+" kandidat. "+matchedByDeviceMapping+" log dipetakan melalui ID mesin, "+matchedByImportEvidence+" log memakai bukti NPK hasil import; "+ignoredUnmatchedLogs+" log tidak memiliki identitas unik dan "+ignoredAmbiguousLogs+" log ambigu ditahan.");
      }else if(matchedByImportEvidence>0){
        setNotice("Deteksi hari libur selesai: "+holidayRows.length+" kandidat; "+matchedByImportEvidence+" log berhasil dikenali melalui bukti pencocokan saat import fingerprint.");
      }
    } catch (e) { setError(errText(e)); setRows([]); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  const manualRange = (() => { try { const start = localJakartaDateTime(workDate,startTime); const end = localJakartaDateTime(endDate,endTime); const actual = durationMinutes(start,end); return { start, end, minutes: actual, valid: endDate >= workDate && actual > 0 && actual <= 1440 && Number(minutes)*60 <= actual }; } catch { return { start: new Date(0), end: new Date(0), minutes: 0, valid: false }; } })();
  const isValidManualRange = manualRange.valid;
  const employee = employees.find(e => e.id === employeeId);
  const matches = employeeSearch.trim() ? employees.filter(e => (e.npk + " " + e.full_name).toLowerCase().includes(employeeSearch.trim().toLowerCase())).slice(0, 10) : [];
  const counts = useMemo(() => ({
    all: rows.length, submitted: rows.filter(r => r.status === "SUBMITTED").length,
    approved: rows.filter(r => r.status === "APPROVED").length, paid: rows.filter(r => r.status === "PAID").length,
    rejected: rows.filter(r => r.status === "REJECTED").length
  }), [rows]);
  const filtered = useMemo(() => rows.filter(r => {
    const q = search.trim().toLowerCase();
    const placement=r.employee?.placement||"—";
    const matchesText = !q || [r.employee?.npk || "", r.employee?.full_name || "", relationName(r.employee?.departments||null), relationName(r.employee?.positions||null), placement, r.notes || ""].some(v => v.toLowerCase().includes(q));
    const isHoliday=r.source_type==="HOLIDAY_FINGERPRINT";
    const department=relationName(r.employee?.departments||null); const position=relationName(r.employee?.positions||null);
    const startDate=jakartaDate(r.start_at),endDate=jakartaDate(r.end_at);
    const inDateRange=(!dateFrom||endDate>=dateFrom)&&(!dateTo||startDate<=dateTo);
    return matchesText && inDateRange && (departmentFilter==="ALL"||department===departmentFilter) && (positionFilter==="ALL"||position===positionFilter) && (placementFilter==="ALL"||placement===placementFilter) && (filter === "ALL" || r.status === filter) && (recordTypeFilter==="ALL" || (recordTypeFilter==="HOLIDAY"?isHoliday:!isHoliday));
  }), [rows, search, filter, recordTypeFilter, departmentFilter, positionFilter, placementFilter, dateFrom, dateTo]);
  const departmentOptions=useMemo(()=>Array.from(new Set(employees.map(e=>relationName(e.departments||null)).filter(x=>x!=="—"))).sort((a,b)=>a.localeCompare(b,"id")), [employees]);
  const positionOptions=useMemo(()=>Array.from(new Set(employees.map(e=>relationName(e.positions||null)).filter(x=>x!=="—"))).sort((a,b)=>a.localeCompare(b,"id")), [employees]);

  const candidateDuration=(row:AttendanceCandidate)=>overtimeNetMinutes(row);
  const filteredHolidayCandidates=useMemo(()=>holidayCandidates.filter(row=>{
    const q=candidateSearch.trim().toLowerCase();
    const matchesText=!q||[row.employee?.npk||"",row.employee?.full_name||"",relationName(row.employee?.departments||null),relationName(row.employee?.positions||null),row.placement||""].some(v=>v.toLowerCase().includes(q));
    return matchesText&&(holidayDayFilter==="ALL"||row.schedule_status===holidayDayFilter);
  }),[holidayCandidates,candidateSearch,holidayDayFilter]);
  async function submitCandidate(row:AttendanceCandidate){
    const suggested=overtimeNetMinutes(row);
    const roundedMinutes=roundedOvertimeMinutes(suggested);
    const suggestedHours=roundedMinutes/60;
    if(!Number.isInteger(suggestedHours)||suggestedHours<=0){setError("Durasi lembur hasil deteksi kurang dari satu jam; tidak diajukan otomatis.");return;}
    const saturdayStart=saturdayWorkdayPolicy(row) ? scheduledEndForCandidate(row).time : null;
    const approvedEarlyStart=row.early_overtime_authorized&&row.early_overtime_approved_start?localJakartaDateTime(row.attendance_date,row.early_overtime_approved_start):null;
    const startAt=saturdayStart
      ? (approvedEarlyStart||localJakartaDateTime(row.attendance_date,saturdayStart))
      : (()=>{const boundary=scheduledEndForCandidate(row);const [hour,minute]=boundary.time.split(":").map(Number);const value=new Date(row.attendance_date+"T00:00:00");value.setHours(hour,minute,0,0);if(boundary.overnight)value.setDate(value.getDate()+1);return value;})();
    const endAt=new Date(row.check_out!);
    if(endAt<=startAt){setError("Jam pulang aktual tidak melewati titik awal waktu kerja yang diakui.");return;}
    setBusy(row.id);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const {data:existingRecord,error:existingError}=await db.from("overtime_records").select("id,status").eq("employee_id",row.employee_id).eq("work_date",row.attendance_date).limit(1).maybeSingle();
      if(existingError)throw existingError;
      if(existingRecord)throw new Error("Karyawan ini sudah memiliki catatan lembur pada tanggal tersebut (status: "+existingRecord.status+"). Periksa Daftar Lembur; kandidat tidak boleh dikirim dua kali.");
      const isSaturday=Boolean(saturdayStart);
      const overtimeStart=isSaturday
        ? localJakartaDateTime(row.attendance_date,scheduledEndForCandidate(row).time)
        : startAt;
      const {error}=await db.from("overtime_records").insert({
        employee_id:row.employee_id,work_date:row.attendance_date,
        start_at:overtimeStart.toISOString(),end_at:endAt.toISOString(),
        approved_minutes:0,status:"SUBMITTED",approved_by:null,approved_at:null,
        source_attendance_id:row.id,
        notes:isSaturday
          ? "Kandidat lembur Sabtu berdasarkan kebijakan 5 jam normal. Jam kerja yang diakui mulai "+saturdayStart+" WIB; jam sebelum shift tidak dihitung otomatis. Batas akhir normal "+scheduledEndForCandidate(row).time+" WIB; potensi lembur "+hourLabel(roundedMinutes/60)+". Absensi tetap mengikuti status aslinya dan menunggu pemeriksaan HRD."
          : "Kandidat lembur dari fingerprint. Absensi telah diverifikasi HRD. Selisih waktu pulang dari jadwal: "+hourLabel(roundedMinutes/60)+". Menunggu pemeriksaan dan persetujuan HRD."
      });
      if(error){if(error.code==="23505")throw new Error("Kandidat ini sudah pernah dikirim ke menu Lembur.");throw error;}
      setNotice("Kandidat lembur berhasil dikirim ke antrean persetujuan HRD.");
      await load();
    }catch(e){setError(errText(e));}finally{setBusy("");}
  }
  async function submitHolidayCandidate(row:HolidayCandidate){
    const correction=holidayCorrections[row.id];
    let startAt=new Date(row.start_at),endAt=new Date(row.end_at);
    if(correction){
      try{startAt=localJakartaDateTime(correction.startDate,correction.startTime);endAt=localJakartaDateTime(correction.endDate,correction.endTime);}
      catch(e){setError(errText(e));return;}
    }
    const actualMinutes=durationMinutes(startAt,endAt);
    if(!correction&&(row.needs_review||roundedOvertimeHours(row.detected_minutes)<=0)){setError("Scan belum lengkap atau durasi hasil deteksi 0. Gunakan Edit untuk memperbaiki tanggal dan jam fingerprint.");return;}
    if(actualMinutes<=0||actualMinutes>1440){setError("Rentang tanggal dan jam fingerprint harus lebih dari 0 dan maksimal 24 jam.");return;}
    setBusy(row.id);setError("");setNotice("");
    try{
      const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Hanya HRD atau Super Admin yang dapat mengirim kandidat.");
      const correctionNote=correction?" Koreksi HRD pada rentang fingerprint: "+correction.startDate+" "+correction.startTime+" sampai "+correction.endDate+" "+correction.endTime+" WIB. Data scan mentah tetap tersimpan untuk audit.":"";
      const {error}=await db.from("overtime_records").insert({employee_id:row.employee_id,work_date:row.work_date,start_at:startAt.toISOString(),end_at:endAt.toISOString(),approved_minutes:0,status:"SUBMITTED",approved_by:null,approved_at:null,source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:row.source_work_schedule_id,source_fingerprint_in_log_id:row.source_fingerprint_in_log_id,source_fingerprint_out_log_id:row.source_fingerprint_out_log_id,notes:"Kandidat fingerprint pada "+row.schedule_status+"."+correctionNote+" Menunggu pemeriksaan dan persetujuan HRD."});
      if(error){if(error.code==="23505")throw new Error("Kandidat untuk jadwal ini sudah pernah dibuat.");throw error;}
      setHolidayCorrections(current=>{const next={...current};delete next[row.id];return next;});
      setNotice("Kandidat lembur hari libur dikirim ke antrean persetujuan HRD.");await load();
    }catch(e){setError(errText(e));}finally{setBusy("");}
  }
  function openHolidayEdit(row:HolidayCandidate){
    const saved=holidayCorrections[row.id];
    setHolidayEditRange(saved||{startDate:jakartaDate(row.start_at),startTime:new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(row.start_at)),endDate:jakartaDate(row.end_at),endTime:new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(row.end_at))});
    setEditingHolidayCandidate(row);setError("");
  }
  function saveHolidayFingerprintRange(){
    if(!editingHolidayCandidate)return;
    try{
      const start=localJakartaDateTime(holidayEditRange.startDate,holidayEditRange.startTime);
      const end=localJakartaDateTime(holidayEditRange.endDate,holidayEditRange.endTime);
      const duration=durationMinutes(start,end);
      if(duration<=0||duration>1440){setError("Rentang fingerprint harus lebih dari 0 dan maksimal 24 jam.");return;}
      setHolidayCorrections(current=>({...current,[editingHolidayCandidate.id]:{...holidayEditRange}}));
      setEditingHolidayCandidate(null);setError("");setNotice("Tanggal dan jam fingerprint berhasil dikoreksi. Perubahan akan dicatat saat kandidat dikirim ke HRD.");
    }catch(e){setError(errText(e));}
  }
  function resetForm() {
    setEmployeeSearch(""); setEmployeeId(""); setWorkDate(today()); setEndDate(today()); setStartTime("16:00"); setEndTime("17:00");
    setMinutes("1"); setStatus("SUBMITTED"); setNotes("");
  }
  async function createRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    if (!employee) { setError("Pilih karyawan dari hasil pencarian NPK atau nama."); return; }
    if (endDate < workDate) { setError("Tanggal selesai tidak boleh lebih awal daripada tanggal mulai."); return; }
    let startAt: Date, endAt: Date;
    try {
      startAt = localJakartaDateTime(workDate, startTime);
      endAt = localJakartaDateTime(endDate, endTime);
    } catch (e) { setError(errText(e)); return; }
    const actualMinutes = durationMinutes(startAt, endAt);
    if (actualMinutes <= 0) { setError("Waktu selesai harus lebih akhir daripada waktu mulai."); return; }
    if (actualMinutes > 24 * 60) { setError("Durasi lembur maksimal 24 jam. Pengajuan lebih lama harus diperiksa dan dicatat terpisah oleh HRD."); return; }
    const hours = Number(minutes);
    if (!Number.isInteger(hours) || hours < 1 || hours > 24) { setError("Durasi persetujuan harus berupa bilangan bulat 1–24 jam."); return; }
    const mins = hours * 60;
    const maxApprovedMinutes = roundedOvertimeMinutes(actualMinutes);
    if (mins > maxApprovedMinutes) {
      setError("Durasi yang disetujui tidak boleh melebihi hasil pembulatan lembur (" + roundedOvertimeHours(actualMinutes) + " jam).");
      return;
    }
    if (status === "APPROVED" && maxApprovedMinutes <= 0) {
      setError("Lembur dengan hasil pembulatan 0 jam tidak dapat langsung disetujui.");
      return;
    }
    setSaving(true);
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: pError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (pError) throw pError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Hanya HRD atau Super Admin yang dapat mencatat lembur.");
      const actualStartAt = startAt;
      const actualEndAt = endAt;
      const { error: insertError } = await db.from("overtime_records").insert({
        employee_id: employee.id, work_date: workDate, start_at: actualStartAt.toISOString(), end_at: actualEndAt.toISOString(),
        approved_minutes: status === "APPROVED" ? mins : 0, status,
        approved_by: status === "APPROVED" ? user.id : null,
        approved_at: status === "APPROVED" ? new Date().toISOString() : null,
        notes: notes.trim() || null
      });
      if (insertError) throw insertError;
      setNotice("Catatan lembur berhasil disimpan.");
      setFormOpen(false); resetForm(); await load();
    } catch (e) { setError(errText(e)); }
    finally { setSaving(false); }
  }
  const estimatedDuration = (row: Overtime) => Math.max(0, durationMinutes(new Date(row.start_at), new Date(row.end_at)));
  const overtimeRangeLabel = (row: Overtime) => `${jakartaDateTime(row.start_at)} – ${jakartaDateTime(row.end_at)} WIB`;
  const crossesPayrollBoundary = (row: Overtime) => { const start = jakartaDate(row.start_at); const end = jakartaDate(row.end_at); const monthStart = (d: string) => { const [y,m] = d.split("-"); return Number(y)*12+Number(m); }; return start.slice(0,7)!==end.slice(0,7) || start.slice(0,7)!==row.work_date.slice(0,7); };
  // Kebijakan PT APP: tambahan 30 menit dibulatkan menjadi 1 jam; kurang dari 30 menit tidak dihitung.
  const roundedOvertimeMinutes = (rawMinutes: number) => { const safe=Math.max(0,Math.floor(Number.isFinite(rawMinutes)?rawMinutes:0)); return safe<30?0:Math.floor(safe/60)*60+(safe%60>=30?60:0); };
  const roundedOvertimeHours = (rawMinutes: number) => roundedOvertimeMinutes(rawMinutes) / 60;
  const hourLabel = (hours: number) => `${hours.toLocaleString("id-ID", { maximumFractionDigits: 2 })} jam`;
  async function decide(row: Overtime, next: "APPROVED" | "REJECTED") {
    const approvedHours = Number(approvedMinutesInput);
    const approvedMinutes = approvedHours * 60;
    if (next === "APPROVED" && (!Number.isInteger(approvedHours) || approvedHours < 1 || approvedHours > 24)) {
      setError("Durasi disetujui harus berupa bilangan bulat 1–24 jam."); return;
    }
    const actualMinutes = estimatedDuration(row);
    const maxApprovedMinutes = roundedOvertimeMinutes(actualMinutes);
    if (next === "APPROVED" && maxApprovedMinutes <= 0) {
      setError("Hasil pembulatan durasi lembur adalah 0 jam; pengajuan tidak dapat disetujui sebagai lembur.");
      return;
    }
    if (next === "APPROVED" && approvedMinutes > maxApprovedMinutes) {
      setError("Durasi yang disetujui tidak boleh melebihi hasil pembulatan lembur (" + roundedOvertimeHours(actualMinutes) + " jam).");
      return;
    }
    setBusy(row.id); setError(""); setNotice("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: pError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (pError) throw pError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Akun tidak memiliki hak persetujuan.");
      const { error: updateError } = await db.from("overtime_records").update({
        status: next, approved_minutes: next === "APPROVED" ? approvedMinutes : 0, approved_by: user.id, approved_at: new Date().toISOString(),
        notes: [row.notes?.trim(), decisionNote.trim() ? "Catatan HRD: " + decisionNote.trim() : ""].filter(Boolean).join("\n\n") || null
      }).eq("id", row.id).eq("status", "SUBMITTED");
      if (updateError) throw updateError;
      setNotice("Pengajuan lembur " + (next === "APPROVED" ? "disetujui" : "ditolak") + ".");
      setSelected(null); setDecisionNote(""); await load();
    } catch (e) { setError(errText(e)); }
    finally { setBusy(""); }
  }
  async function deleteOvertime(row:Overtime){
    if(!window.confirm("Hapus catatan lembur "+(row.employee?.full_name||"karyawan")+" tanggal "+dayLabel(row.work_date)+"? Status Dibayar hanya status aplikasi dan akan ikut dihapus."))return;
    setBusy(row.id);setError("");setNotice("");
    try{
      const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pError)throw pError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak.");
      const {error:delError}=await db.from("overtime_records").delete().eq("id",row.id);if(delError)throw delError;
      setSelected(null);setNotice("Catatan lembur berhasil dihapus.");await load();
    }catch(e){setError(errText(e));}finally{setBusy("");}
  }
  async function markPaid(row: Overtime) {
    setBusy(row.id); setError(""); setNotice("");
    try {
      const db = createClient();
      const { data: { user } } = await db.auth.getUser();
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Akses ditolak.");
      const { error: updateError } = await db.from("overtime_records").update({ status: "PAID" }).eq("id", row.id).eq("status", "APPROVED");
      if (updateError) throw updateError;
      setNotice("Status pembayaran lembur diperbarui."); await load();
    } catch (e) { setError(errText(e)); }
    finally { setBusy(""); }
  }

  const input = "mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600";
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Lembur</h1><p className="mt-2 text-sm text-slate-500">Pencatatan lembur berdasarkan formulir manual dan proses persetujuan HRD.</p></div>
      <div className="flex flex-wrap items-center justify-end gap-2"><button onClick={() => void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button><button onClick={() => { setError(""); setNotice(""); setFormOpen(true); }} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white"><Plus size={16}/> Input Lembur Manual</button></div>
    </header>
    <nav aria-label="Tab menu lembur" className="flex w-full items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
      <button type="button" onClick={()=>setActiveTab("records")} className={activeTab==="records"?"flex-1 rounded-lg bg-[#176044] px-4 py-3 text-sm font-semibold text-white":"flex-1 rounded-lg px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"}>Daftar Lembur</button>
      <button type="button" onClick={()=>{setActiveTab("candidates");void load();}} className={activeTab==="candidates"?"flex-1 rounded-lg bg-[#176044] px-4 py-3 text-sm font-semibold text-white":"flex-1 rounded-lg px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"}>Deteksi Fingerprint ({candidates.length+holidayCandidates.length})</button>
    </nav>
    {error && <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={17}/>{error}</div>}
    {notice && <div role="status" className="flex gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17}/>{notice}</div>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Total Catatan" value={counts.all}/><Stat label="Menunggu Persetujuan" value={counts.submitted}/><Stat label="Disetujui" value={counts.approved}/><Stat label="Sudah Dibayar" value={counts.paid}/>
    </section>
    
    {activeTab==="records"&&<>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-4">
        <label className="block xl:col-span-2"><span className="mb-1 block text-xs font-medium text-slate-600">Pencarian</span><div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari NPK, nama karyawan, departemen, jabatan, penempatan, atau catatan..." className={input + " min-w-0 w-full pl-9"}/></div></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Departemen</span><select value={departmentFilter} onChange={e=>setDepartmentFilter(e.target.value)} className={input+" w-full"}><option value="ALL">Semua Departemen</option>{departmentOptions.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Jabatan</span><select value={positionFilter} onChange={e=>setPositionFilter(e.target.value)} className={input+" w-full"}><option value="ALL">Semua Jabatan</option>{positionOptions.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Penempatan</span><select value={placementFilter} onChange={e=>setPlacementFilter(e.target.value)} className={input+" w-full"}><option value="ALL">Semua Penempatan</option>{Array.from(new Set(employees.map(e=>e.placement||"").filter(Boolean))).sort().map(v=><option key={v} value={v}>{v}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Dari Tanggal</span><input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)} className={input+" w-full"}/></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Sampai Tanggal</span><input type="date" value={dateTo} min={dateFrom||undefined} onChange={e=>setDateTo(e.target.value)} className={input+" w-full"}/></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Jenis Hari</span><select value={recordTypeFilter} onChange={e=>setRecordTypeFilter(e.target.value as typeof recordTypeFilter)} className={input+" w-full"}><option value="ALL">Semua Jenis Hari</option><option value="ORDINARY">Lembur Hari Biasa</option><option value="HOLIDAY">Lembur Hari Libur</option></select></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Status</span><select value={filter} onChange={e => setFilter(e.target.value as Filter)} className={input+" w-full"}><option value="SUBMITTED">Menunggu Persetujuan</option><option value="APPROVED">Disetujui</option><option value="REJECTED">Ditolak</option><option value="PAID">Dibayar</option><option value="ALL">Semua Status</option></select></label>
      </div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Daftar Lembur</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length} dari {rows.length} catatan.</p></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">Karyawan</th><th className="px-4 py-3">Departemen</th><th className="px-4 py-3">Jabatan</th><th className="px-4 py-3">Jenis Hari</th><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3">Jam</th><th className="px-4 py-3">Durasi disetujui</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
        {loading ? <tr><td colSpan={9} className="px-4 py-12 text-center text-slate-500">Memuat data...</td></tr> : filtered.length === 0 ? <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-500">Belum ada catatan lembur. Gunakan Input Lembur untuk mencatat formulir manual.</td></tr> : filtered.map(row => <tr key={row.id}><td className="px-4 py-3"><p className="font-medium text-slate-800">{row.employee?.full_name || "Karyawan"}</p><p className="text-xs text-slate-400">{row.employee?.npk || "—"}</p></td><td className="px-4 py-3">{relationName(row.employee?.departments||null)}</td><td className="px-4 py-3">{relationName(row.employee?.positions||null)}</td><td className="px-4 py-3">{row.source_type==="HOLIDAY_FINGERPRINT"?"Hari Libur":"Hari Biasa"}</td><td className="px-4 py-3">{dayLabel(row.work_date)}</td><td className="px-4 py-3"><span className="whitespace-nowrap">{overtimeRangeLabel(row)}</span>{crossesPayrollBoundary(row)&&<span className="mt-1 block text-[10px] text-amber-700">Lintas batas bulan · periksa periode payroll</span>}</td><td className="px-4 py-3">{row.status === "SUBMITTED" ? "Usulan " + hourLabel(roundedOvertimeHours(estimatedDuration(row))) : row.approved_minutes > 0 ? hourLabel(row.approved_minutes / 60) : "—"}</td><td className="px-4 py-3"><span className={"rounded-full px-2.5 py-1 text-xs " + (row.status === "APPROVED" ? "bg-emerald-50 text-emerald-700" : row.status === "REJECTED" ? "bg-rose-50 text-rose-700" : row.status === "PAID" ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700")}>{labels[row.status]}</span></td><td className="px-4 py-3 text-right"><button onClick={() => { setSelected(row); setDecisionNote(""); setApprovedMinutesInput(String(Math.round((row.approved_minutes || roundedOvertimeMinutes(estimatedDuration(row)) || 0) / 60) || "")); }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs">Detail</button>{row.status === "APPROVED" && <button onClick={() => void markPaid(row)} disabled={!!busy} className="ml-2 rounded-lg border border-sky-200 px-3 py-1.5 text-xs text-sky-700">{busy === row.id ? "..." : "Tandai Dibayar"}</button>}<button onClick={() => void deleteOvertime(row)} disabled={!!busy} title="Hapus catatan lembur" className="ml-2 inline-flex items-center rounded-lg border border-rose-200 p-1.5 text-rose-700 disabled:opacity-30"><Trash2 size={14}/></button></td></tr>)}
      </tbody></table></div>
    </section>
    </>}
    {activeTab==="candidates"&&<section className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-slate-900">Deteksi Potensi Lembur dari Fingerprint</h2>
        <p className="mt-1 text-xs text-slate-500">Deteksi mencakup hari kerja biasa dari absensi fingerprint yang sudah diverifikasi serta hari libur dari attendance_raw_logs dan work_schedules. Semua kandidat wajib diperiksa dan disetujui HRD sebelum masuk Payroll.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-600">Dari tanggal<input type="date" value={candidateFrom} onChange={e=>setCandidateFrom(e.target.value)} className="mt-1 block h-10 rounded-lg border border-slate-200 px-3 text-sm"/></label>
          <label className="text-xs font-medium text-slate-600">Sampai tanggal<input type="date" value={candidateTo} onChange={e=>setCandidateTo(e.target.value)} className="mt-1 block h-10 rounded-lg border border-slate-200 px-3 text-sm"/></label>
          <button type="button" onClick={()=>void load()} disabled={loading||candidateFrom>candidateTo} className="h-10 rounded-lg bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">Terapkan Periode</button>
        </div>
      </section>
      <nav aria-label="Kategori deteksi fingerprint" className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
        {([{key:"ORDINARY",label:`Lembur Hari Kerja (${candidates.length})`},{key:"DAY_OFF",label:`Libur Mingguan (${holidayCandidates.filter(x=>x.schedule_status==="DAY_OFF").length})`},{key:"HOLIDAY",label:`Libur Khusus/Nasional (${holidayCandidates.filter(x=>x.schedule_status==="HOLIDAY").length})`}] as const).map(item=><button key={item.key} type="button" onClick={()=>{setCandidateCategory(item.key);if(item.key!=="ORDINARY")setHolidayDayFilter(item.key);}} className={candidateCategory===item.key?"rounded-lg bg-[#176044] px-4 py-2.5 text-sm font-semibold text-white":"rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"}>{item.label}</button>)}
      </nav>
      {candidateCategory==="ORDINARY" ? <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-4"><div className="flex flex-col gap-3 lg:flex-row"><div className="min-w-0 flex-1"><h3 className="font-semibold">Kandidat Lembur Hari Kerja ({candidates.length})</h3><p className="mt-1 text-xs text-slate-500">Berdasarkan absensi fingerprint yang sudah diverifikasi HRD dan jadwal SCHEDULED. Periksa jam dan durasi sebelum dikirim.</p></div><input value={candidateSearch} onChange={e=>setCandidateSearch(e.target.value)} placeholder="Cari NPK atau nama karyawan..." className={input+" min-w-0 flex-1"}/></div></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Karyawan</th><th className="p-3">Departemen</th><th className="p-3">Jabatan</th><th className="p-3">Tanggal</th><th className="p-3">Jam Masuk</th><th className="p-3">Jam Pulang</th><th className="p-3">Potensi Lembur</th><th className="p-3">Verifikasi</th><th className="p-3">Aksi</th></tr></thead><tbody>
          {candidates.filter(row=>{const q=candidateSearch.trim().toLowerCase();return !q||[row.employee?.npk||"",row.employee?.full_name||"",relationName(row.employee?.departments||null),relationName(row.employee?.positions||null)].some(v=>v.toLowerCase().includes(q));}).map(row=><tr key={row.id} className="border-t border-slate-100"><td className="p-3"><div className="font-medium">{row.employee?.full_name||"—"}</div><div className="text-xs text-slate-500">{row.employee?.npk||"—"}</div></td><td className="p-3">{relationName(row.employee?.departments||null)}</td><td className="p-3">{relationName(row.employee?.positions||null)}</td><td className="p-3">{dayLabel(row.attendance_date)}</td><td className="p-3">{row.check_in?timeLabel(row.check_in):"—"}</td><td className="p-3">{row.check_out?timeLabel(row.check_out):"—"}</td><td className="p-3">{hourLabel(roundedOvertimeHours(candidateDuration(row)))}</td><td className="p-3"><span className="text-emerald-700">Terverifikasi</span></td><td className="p-3"><button type="button" disabled={!!busy||roundedOvertimeMinutes(candidateDuration(row))<=0} onClick={()=>void submitCandidate(row)} className="rounded-lg bg-[#176044] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Kirim ke HRD</button></td></tr>)}
          {candidates.length===0&&<tr><td colSpan={9} className="p-8 text-center text-sm text-slate-500">Belum ada kandidat lembur hari kerja. Pastikan absensi sudah diverifikasi HRD.</td></tr>}
        </tbody></table></div>
      </section> : <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-4"><div className="flex flex-col gap-3 lg:flex-row"><div className="min-w-0 flex-1"><h3 className="font-semibold">Kandidat Hari Libur ({filteredHolidayCandidates.length} dari {holidayCandidates.length})</h3><p className="mt-1 text-xs text-slate-500">DAY_OFF dan HOLIDAY · harus diverifikasi HRD</p></div><input value={candidateSearch} onChange={e=>setCandidateSearch(e.target.value)} placeholder="Cari NPK, nama, departemen, jabatan, atau Plant..." className={input+" min-w-0 flex-1"}/><select value={holidayDayFilter} onChange={e=>setHolidayDayFilter(e.target.value as typeof holidayDayFilter)} className={input+" lg:max-w-[230px]"}><option value="ALL">Semua Hari Libur</option><option value="DAY_OFF">Libur Mingguan</option><option value="HOLIDAY">Libur Khusus/Nasional</option></select></div></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Karyawan</th><th className="p-3">Departemen</th><th className="p-3">Jabatan</th><th className="p-3">Plant</th><th className="p-3">Tanggal</th><th className="p-3">Jenis Hari</th><th className="p-3">Scan Masuk</th><th className="p-3">Scan Pulang</th><th className="p-3">Durasi</th><th className="p-3">Status</th><th className="p-3">Aksi</th></tr></thead><tbody>
        {filteredHolidayCandidates.length===0?<tr><td colSpan={11} className="p-8 text-center text-sm text-slate-500">Belum ada kandidat fingerprint pada hari libur.</td></tr>:filteredHolidayCandidates.map(row=><tr key={row.id} className="border-t border-slate-100"><td className="p-3"><div className="font-medium">{row.employee?.full_name}</div><div className="text-xs text-slate-500">{row.employee?.npk}</div></td><td className="p-3">{relationName(row.employee?.departments||null)}</td><td className="p-3">{relationName(row.employee?.positions||null)}</td><td className="p-3">{row.placement||"—"}</td><td className="p-3">{dayLabel(holidayCorrections[row.id]?.startDate||row.work_date)}{holidayCorrections[row.id]&&holidayCorrections[row.id].endDate!==holidayCorrections[row.id].startDate&&<div className="text-[10px] text-blue-700">s.d. {dayLabel(holidayCorrections[row.id].endDate)}</div>}</td><td className="p-3">{row.schedule_status==="DAY_OFF"?"Libur Mingguan":"Libur Nasional/Khusus"}</td><td className="p-3">{holidayCorrections[row.id]?dayLabel(holidayCorrections[row.id].startDate)+" "+holidayCorrections[row.id].startTime:jakartaDateTime(row.start_at)}</td><td className="p-3">{holidayCorrections[row.id]?dayLabel(holidayCorrections[row.id].endDate)+" "+holidayCorrections[row.id].endTime:jakartaDateTime(row.end_at)}</td><td className="p-3"><div className="font-medium">{holidayCorrections[row.id]?hourLabel(durationMinutes(localJakartaDateTime(holidayCorrections[row.id].startDate,holidayCorrections[row.id].startTime),localJakartaDateTime(holidayCorrections[row.id].endDate,holidayCorrections[row.id].endTime))/60):hourLabel(roundedOvertimeHours(row.detected_minutes))}</div>{holidayCorrections[row.id]&&<div className="text-[10px] text-blue-700">Koreksi HRD</div>}</td><td className="p-3">{holidayCorrections[row.id]?<span className="text-blue-700">Dikoreksi Manual</span>:row.needs_review?<span className="text-amber-700">NEEDS_REVIEW</span>:<span className="text-emerald-700">Siap diajukan</span>}</td><td className="p-3"><div className="flex flex-wrap gap-1"><button type="button" disabled={!!busy} onClick={()=>openHolidayEdit(row)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"><Pencil size={13}/> Edit</button><button type="button" disabled={!!busy||(!holidayCorrections[row.id]&&(row.needs_review||roundedOvertimeMinutes(row.detected_minutes)<=0))} onClick={()=>void submitHolidayCandidate(row)} className="rounded-lg bg-[#176044] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Kirim ke HRD</button></div></td></tr>)}
        </tbody></table></div>
      </section>}
    </section>}
    {editingHolidayCandidate&&<div className="fixed inset-0 z-[75] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Edit Data Fingerprint Hari Libur</h2><p className="mt-1 text-xs text-slate-500">{editingHolidayCandidate.employee?.full_name||"Karyawan"} · {editingHolidayCandidate.employee?.npk||"—"}</p></div><button type="button" onClick={()=>setEditingHolidayCandidate(null)} className="text-sm text-slate-500">Tutup</button></div><div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Periksa bukti fingerprint, lalu koreksi tanggal serta jam masuk dan jam pulang. Data scan mentah tidak diubah. Rentang waktu hasil koreksi tetap menunggu persetujuan HRD.</div><div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium text-slate-700">Tanggal finger masuk<input type="date" required value={holidayEditRange.startDate} onChange={e=>setHolidayEditRange(v=>({...v,startDate:e.target.value}))} className={input+" mt-1"}/></label><label className="block text-sm font-medium text-slate-700">Jam finger masuk<input type="time" required value={holidayEditRange.startTime} onChange={e=>setHolidayEditRange(v=>({...v,startTime:e.target.value}))} className={input+" mt-1"}/></label><label className="block text-sm font-medium text-slate-700">Tanggal finger keluar<input type="date" required min={holidayEditRange.startDate} value={holidayEditRange.endDate} onChange={e=>setHolidayEditRange(v=>({...v,endDate:e.target.value}))} className={input+" mt-1"}/></label><label className="block text-sm font-medium text-slate-700">Jam finger keluar<input type="time" required value={holidayEditRange.endTime} onChange={e=>setHolidayEditRange(v=>({...v,endTime:e.target.value}))} className={input+" mt-1"}/></label></div><p className="mt-3 text-xs text-slate-500">Contoh shift melewati tengah malam: tanggal masuk 05 Des 2026 pukul 20.00, tanggal keluar 06 Des 2026 pukul 02.00.</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={()=>setEditingHolidayCandidate(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Batal</button><button type="button" onClick={saveHolidayFingerprintRange} className="rounded-lg bg-[#176044] px-4 py-2 text-sm font-semibold text-white">Simpan</button></div></div></div>}
    {formOpen && <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><form onSubmit={createRecord} className="my-6 w-full max-w-xl rounded-2xl bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold">Input Formulir Lembur Manual</h2><p className="mt-1 text-xs text-slate-500">Catat berdasarkan formulir lembur yang diterima HRD.</p></div><button type="button" onClick={() => setFormOpen(false)} className="text-sm text-slate-500">Tutup</button></div>
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="text-xs font-medium text-slate-600">Cari Karyawan (NPK atau Nama)<input value={employeeSearch} onChange={e => { setEmployeeSearch(e.target.value); setEmployeeId(""); }} required={!employee} placeholder="Ketik NPK atau nama..." className={input}/></label>{employeeSearch && !employee && <div className="mt-1 max-h-40 overflow-auto rounded-xl border border-slate-200">{matches.length ? matches.map(e => <button type="button" key={e.id} onClick={() => { setEmployeeId(e.id); setEmployeeSearch(e.npk + " — " + e.full_name); }} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50"><span>{e.full_name}</span><span className="text-slate-500">{e.npk}</span></button>) : <p className="p-3 text-xs text-slate-500">Tidak ditemukan.</p>}</div>}{employee && <div className="mt-2 grid grid-cols-2 gap-2"><Info label="NPK" value={employee.npk}/><Info label="Nama" value={employee.full_name}/></div>}</div>
        <label className="text-xs font-medium text-slate-600">Tanggal mulai<input type="date" required value={workDate} onChange={e => {setWorkDate(e.target.value);if(endDate<e.target.value)setEndDate(e.target.value);}} className={input}/></label>
        <label className="text-xs font-medium text-slate-600">Jam mulai<input type="time" required value={startTime} onChange={e => setStartTime(e.target.value)} className={input}/></label>
        <label className="text-xs font-medium text-slate-600">Tanggal selesai<input type="date" required min={workDate} value={endDate} onChange={e => setEndDate(e.target.value)} className={input}/></label>
        <label className="text-xs font-medium text-slate-600">Jam selesai<input type="time" required value={endTime} onChange={e => setEndTime(e.target.value)} className={input}/></label>
        <div className="sm:col-span-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Waktu dihitung berdasarkan Asia/Jakarta. Contoh: 25 Des 2026 pukul 20.00 sampai 26 Des 2026 pukul 02.00 = 6 jam.
          {manualRange.valid?<><p className="mt-1 font-semibold text-emerald-800">Durasi aktual: {hourLabel(manualRange.minutes/60)}</p><p className="font-semibold text-slate-700">Maksimal sesuai pembulatan PT APP: {hourLabel(roundedOvertimeHours(manualRange.minutes))}</p></>:<p className="mt-1 font-semibold text-amber-800">{endDate<workDate?"Tanggal selesai lebih awal daripada tanggal mulai.":manualRange.minutes<=0?"Rentang waktu belum valid.":manualRange.minutes>1440?"Durasi melebihi batas maksimal 24 jam.":"Durasi disetujui melebihi durasi aktual."}</p>}
        </div>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Durasi disetujui (jam)<input type="number" min="1" max="24" step="1" required value={minutes} onChange={e => setMinutes(e.target.value)} className={input}/><span className="mt-1 block text-xs font-normal text-slate-400">Maksimal {hourLabel(roundedOvertimeHours(manualRange.minutes))} sesuai pembulatan PT APP; HRD dapat menyetujui lebih rendah.</span></label>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Catatan formulir<textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Nomor formulir, alasan, atau keterangan..."/></label>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Status awal<select value={status} onChange={e => setStatus(e.target.value as "SUBMITTED" | "APPROVED")} className={input}><option value="SUBMITTED">Menunggu Persetujuan</option><option value="APPROVED">Sudah disetujui manual</option></select><span className="mt-1 block text-xs font-normal text-slate-400">Jika langsung disetujui, durasi disetujui disimpan sesuai input HRD.</span></label>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4"><button type="button" onClick={() => { setFormOpen(false); resetForm(); }} className="h-10 rounded-xl border border-slate-200 px-4 text-sm">Batal</button><button disabled={saving || !isValidManualRange} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Menyimpan..." : "Simpan Catatan"}</button></div>
    </form></div>}
    {selected && <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-lg rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">Detail Lembur</h2><button onClick={() => setSelected(null)} className="text-sm text-slate-500">Tutup</button></div><div className="space-y-3 p-5"><Info label="Karyawan" value={(selected.employee?.npk || "—") + " · " + (selected.employee?.full_name || "—")}/><Info label="Tanggal kerja acuan" value={dayLabel(selected.work_date)}/><Info label="Rentang waktu (WIB)" value={overtimeRangeLabel(selected)}/>{crossesPayrollBoundary(selected)&&(<Info label="Pemeriksaan payroll" value="Lembur melewati batas bulan/periode kalender. HRD harus memastikan alokasi periode sebelum finalisasi."/>)}<Info label="Selisih aktual dari jadwal" value={hourLabel(roundedOvertimeHours(estimatedDuration(selected)))}/>{selected.status === "SUBMITTED" && <Info label="Usulan otomatis sesuai aturan PT APP" value={hourLabel(roundedOvertimeHours(estimatedDuration(selected)))}/>}{selected.status !== "SUBMITTED" && <Info label="Durasi disetujui" value={selected.approved_minutes > 0 ? hourLabel(selected.approved_minutes / 60) : "—"}/>}<Info label="Status" value={labels[selected.status]}/><p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{selected.notes || "Tidak ada catatan."}</p>{selected.status === "SUBMITTED" && <><label className="block text-xs font-medium text-slate-600">Durasi yang disetujui (jam)<input type="number" min="1" max="24" step="1" required value={approvedMinutesInput} onChange={e => setApprovedMinutesInput(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm"/><span className="mt-1 block text-xs font-normal text-slate-400">Masukkan bilangan bulat jam (1–24), maksimal {hourLabel(roundedOvertimeHours(estimatedDuration(selected)))} sesuai pembulatan PT APP.</span></label><label className="block text-xs font-medium text-slate-600">Catatan keputusan<textarea rows={3} value={decisionNote} onChange={e => setDecisionNote(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label><div className="flex justify-end gap-2"><button onClick={() => void decide(selected, "REJECTED")} disabled={!!busy} className="h-10 rounded-xl border border-rose-200 px-4 text-sm text-rose-700">Tolak</button><button onClick={() => void decide(selected, "APPROVED")} disabled={!!busy} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white">Setujui</button></div></>}</div></div></div>}
  </div>;
}
function Stat({ label, value }: { label: string; value: number }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500"><Clock3 size={17}/>{label}</div><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></div>;
}
function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-slate-100 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-sm font-medium text-slate-800">{value}</p></div>;
}
