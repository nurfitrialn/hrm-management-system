"use client";

import { calculateDailyTransport, calculateMonthlyProrata, resolvePtAppDailyTransportRate, calculateBpjsFixedAssignment, resolvePayrollPreviewCutoff, getJakartaDate, resolvePayrollAttendanceDays, resolveApprovedOvertimeMinutes } from "@/lib/payroll-calculation.mjs";
import {useEffect, useMemo, useState, type FormEvent, useRef} from "react";
import { createClient } from "@/lib/supabase/client";

// Local TypeScript resolver: keep the payroll UI independent of the .mjs declaration mapping.
function resolvePtAppTransportEligibility(placement: string | null | undefined, payType: string | null | undefined, isHeadOfProduction = false, distanceKm: number | null = null): { status: "DAILY" | "MONTHLY" | "NOT_APPLICABLE" | "PENDING"; reason: string } {
  const location = String(placement || "").trim().toUpperCase().replace(/\\s+/g, " ");
  const normalizedPayType = String(payType || "").trim().toUpperCase();
  const isPlant1 = location.includes("PLANT 1");
  if (isPlant1 && isHeadOfProduction) {
    if (normalizedPayType !== "MONTHLY") return { status: "NOT_APPLICABLE", reason: "Kepala Produksi Plant 1 tidak menggunakan transport harian; gunakan kompensasi Manajemen bulanan." };
    if (distanceKm !== null && (!Number.isFinite(Number(distanceKm)) || Number(distanceKm) < 0)) return { status: "PENDING", reason: "Nilai jarak tidak valid; periksa data jarak karyawan." };
    return { status: "MONTHLY", reason: "Kepala Produksi Plant 1 menggunakan tunjangan transport bulanan kategori Manajemen." };
  }
  if (isPlant1) return { status: "NOT_APPLICABLE", reason: "Tunjangan transport tidak berlaku untuk karyawan Plant 1 selain Kepala Produksi." };
  return { status: normalizedPayType === "MONTHLY" ? "MONTHLY" : normalizedPayType === "DAILY" ? "DAILY" : "PENDING", reason: "Mengikuti kebijakan transport lokasi dan kategori penggajian." };
}

import { Wallet, RefreshCw, Plus, AlertCircle, CheckCircle2, CalendarDays, Settings2, Users, Trash2, Pencil, Search, Download } from "lucide-react";

type PeriodStatus = "OPEN" | "PROCESSING" | "REVIEWED" | "APPROVED" | "PAID" | "CLOSED";
type Period = { id: string; period_code: string; period_label: string; start_date: string; end_date: string; payment_date: string; status: PeriodStatus; created_at: string };
type Employee = { id: string; npk: string; full_name: string; placement?: string|null; employment_type: string | null; transport_distance_km?: number|null; departments?: {name:string}|{name:string}[]|null; positions?: {name:string}|{name:string}[]|null };
type Compensation = { id: string; employee_id: string; pay_type: "DAILY" | "MONTHLY"; daily_rate: number | null; monthly_salary: number | null; monthly_prorata_days: 22 | 25 | null; effective_from: string; effective_to: string | null };
type Component = { id: string; code: string; name: string; component_type: "EARNING" | "DEDUCTION"; calculation_method: string; is_taxable: boolean; is_active: boolean };
type EmployeeComponent = { id: string; employee_id: string; salary_component_id: string; amount: number; effective_from: string; effective_to: string | null; assignment_source?: "INDIVIDUAL"|"MASSAL" };
type OtherDeduction = { id:string; employee_id:string; salary_component_id:string; amount:number; effective_from:string; effective_to:string|null; note:string|null; created_at:string };
type MealReimbursement = { id:string; employee_id:string; trip_date:string; destination:string; trip_description:string|null; amount:number; receipt_path:string; status:"PENDING"|"APPROVED"|"REJECTED"|"PAID"; payroll_component_id:string|null; submitted_at:string; review_note:string|null };
type PayrollPolicy = { pay_basis:string; period_start_day:number; period_end_day:number; payment_day:number; overtime_method_label:string; overtime_formula_status:string; pph21_mode:string; pph21_note:string };
type EffectivePolicySet = { bySection:Record<string,any>; missing:string[]; sourceVersions:any[]; pph21Mode:"EXCLUDED" };
const statusLabels: Record<PeriodStatus,string> = { OPEN:"Terbuka", PROCESSING:"Diproses", REVIEWED:"Ditinjau", APPROVED:"Disetujui", PAID:"Dibayar", CLOSED:"Ditutup" };
const dateLabel = (v:string) => new Date(v+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"});
const today = () => getJakartaDate();
const errorText = (e:unknown) => e && typeof e==="object" && "message" in e ? String((e as {message:unknown}).message) : "Terjadi kesalahan.";

function defaultPeriod(anchor:string) {
  const d = new Date(anchor+"T00:00:00");
  let y=d.getFullYear(),m=d.getMonth();
  if (d.getDate()>=29) m+=1;
  const endMonth = new Date(y,m,1);
  const startMonth = new Date(endMonth.getFullYear(),endMonth.getMonth()-1,1);
  const start = new Date(startMonth.getFullYear(),startMonth.getMonth(),29);
  const end = new Date(endMonth.getFullYear(),endMonth.getMonth(),28);
  const payment = new Date(endMonth.getFullYear(),endMonth.getMonth()+1,5);
  const fmt=(v:Date)=>[v.getFullYear(),String(v.getMonth()+1).padStart(2,"0"),String(v.getDate()).padStart(2,"0")].join("-");
  const monthLabel=endMonth.toLocaleDateString("id-ID",{month:"long",year:"numeric"});
  const paymentMonthLabel=payment.toLocaleDateString("id-ID",{month:"long",year:"numeric"});
  return { start:fmt(start),end:fmt(end),payment:fmt(payment),code:"PAY-"+endMonth.getFullYear()+String(endMonth.getMonth()+1).padStart(2,"0"),label:"Periode "+fmt(start)+" s.d. "+fmt(end)+" · Dibayar 5 "+paymentMonthLabel };
}
export function PayrollManagement() {
  const [periods,setPeriods]=useState<Period[]>([]);
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [compensations,setCompensations]=useState<Compensation[]>([]);
  const [components,setComponents]=useState<Component[]>([]);
  const [employeeComponents,setEmployeeComponents]=useState<EmployeeComponent[]>([]);
  const [employeeContractsForBpjs,setEmployeeContractsForBpjs]=useState<any[]>([]);
  const [otherDeductions,setOtherDeductions]=useState<OtherDeduction[]>([]);
  const [mealReimbursements,setMealReimbursements]=useState<MealReimbursement[]>([]);
  const [mealEmployeeSearch,setMealEmployeeSearch]=useState("");
  const [mealEmployeeId,setMealEmployeeId]=useState("");
  const [mealTripDate,setMealTripDate]=useState(today());
  const [mealDestination,setMealDestination]=useState("");
  const [mealDescription,setMealDescription]=useState("");
  const [mealAmount,setMealAmount]=useState("");
  const [mealReceipt,setMealReceipt]=useState<File|null>(null);
  const [deductionEmployeeSearch,setDeductionEmployeeSearch]=useState("");
  const [deductionEmployeeId,setDeductionEmployeeId]=useState("");
  const [deductionCategory,setDeductionCategory]=useState("POT_ABSEN");
  const [deductionAmount,setDeductionAmount]=useState("");
  const [deductionDate,setDeductionDate]=useState(today());
  const [deductionNote,setDeductionNote]=useState("");
  const [policy,setPolicy]=useState<PayrollPolicy|null>(null);
  const [policyNotice,setPolicyNotice]=useState("");
  const [policyVersions,setPolicyVersions]=useState<any[]>([]);
  const [policyEditOpen,setPolicyEditOpen]=useState(false);
  const [policyEffectiveFrom,setPolicyEffectiveFrom]=useState(today());
  const [policyNotes,setPolicyNotes]=useState("");
  const [policyCorrectionTarget,setPolicyCorrectionTarget]=useState<any|null>(null);
  const [policyCorrectionDate,setPolicyCorrectionDate]=useState("");
  const [policyCorrectionReason,setPolicyCorrectionReason]=useState("");
  const [policySection,setPolicySection]=useState<"salary"|"absence"|"leave"|"transport"|"overtime"|"bpjs"|"tax">("salary");
  const [salaryPolicyBasis,setSalaryPolicyBasis]=useState<"DAILY"|"MONTHLY"|"MIXED">("MIXED");
  const [salaryPolicyProrata,setSalaryPolicyProrata]=useState<"FIXED_22_25">("FIXED_22_25");
  const [salaryDefaultProrataDays,setSalaryDefaultProrataDays]=useState<"22"|"25">("22");

  const [policyAbsence,setPolicyAbsence]=useState<Record<string,string>>({ALPHA:"UNPAID",SICK:"PAID_ONCE_MONTHLY",WORK_ACCIDENT:"PAID",PERMISSION:"UNPAID",PAID_LEAVE:"PAID",UNPAID_LEAVE:"UNPAID",DAY_OFF:"EXCLUDED"});
  const [sicknessPaidSkdLimit,setSicknessPaidSkdLimit]=useState("1");
  const [sicknessSkdLinkToTimeManagement,setSicknessSkdLinkToTimeManagement]=useState(true);
  const [policyRounding,setPolicyRounding]=useState<"NONE"|"NEAREST_100"|"NEAREST_1000"|"UP_100"|"DOWN_100">("NONE");
  const [policyLeaveRules,setPolicyLeaveRules]=useState<Record<string,{days:number|string;paid:boolean;document:boolean;notes?:string}>>({
    annual:{days:12,paid:true,document:false},
    menstruation:{days:2,paid:true,document:false},
    marriage:{days:3,paid:true,document:true},
    child_event:{days:2,paid:true,document:true},
    family_death:{days:2,paid:true,document:true},
    wife_birth:{days:2,paid:true,document:true},
    maternity:{days:"3_months_plus_legal_extension",paid:true,document:true},
    miscarriage:{days:"1_5_months_or_medical_certificate",paid:true,document:true},
    other_special:{days:"according_to_law_or_company_policy",paid:true,document:true}
  });
  const [policyLeaveTransportDeduction,setPolicyLeaveTransportDeduction]=useState(true);
  const [overtimeDailyFactor,setOvertimeDailyFactor]=useState("0.2");
  const [overtimeMonthlyFactor,setOvertimeMonthlyFactor]=useState("1.2");
  const [overtimeMonthlyBase,setOvertimeMonthlyBase]=useState<"BASIC_ONLY"|"BASIC_PLUS_FIXED_POSITION">("BASIC_ONLY");
  const [overtimeDailyBase,setOvertimeDailyBase]=useState<"BASIC_X_25"|"BASIC_X_26">("BASIC_X_25");
  const [overtimeLegalValidation,setOvertimeLegalValidation]=useState(false);
  const [overtimePaidApprovedOnly,setOvertimePaidApprovedOnly]=useState(true);
  const [overtimeExcludedPeople,setOvertimeExcludedPeople]=useState([
    {name:"Dede",position:"Kepala Produksi"},
    {name:"Ahmad Rosadi",position:"SPV Delivery"},
    {name:"Dedy Mulyadi",position:"SPV Maintenance"},
    {name:"Suroto",position:"Factory Manager"},
    {name:"Aulia Ningrum",position:"Finance Manager"}
  ]);


  const [policyTransportLeave,setPolicyTransportLeave]=useState(true);
  const [policyTransportMonthly,setPolicyTransportMonthly]=useState(true);
  const [transportMonthlyEmployeeType,setTransportMonthlyEmployeeType]=useState<"SELECTED_EMPLOYEES"|"ALL_MONTHLY">("SELECTED_EMPLOYEES");
  const [transportMonthlyProrataDays,setTransportMonthlyProrataDays]=useState<"20"|"22">("22");
  const [transportDailyPolicy,setTransportDailyPolicy]=useState(true);
  const [transportDistanceMethod,setTransportDistanceMethod]=useState<"ONE_WAY"|"ROUND_TRIP">("ONE_WAY");
  const [transportNoAttendanceDeduction,setTransportNoAttendanceDeduction]=useState(true);
  const [transportHolidayWorkPaid,setTransportHolidayWorkPaid]=useState(true);

  const [policyPphMode,setPolicyPphMode]=useState<"EXCLUDED"|"EXTERNAL_INPUT">("EXCLUDED");

  const [loading,setLoading]=useState(true);
  const [authorized,setAuthorized]=useState<boolean|null>(null);
  const [currentRole,setCurrentRole]=useState<"SUPER_ADMIN"|"HRD"|null>(null);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [periodOpen,setPeriodOpen]=useState(false);
  const [anchor,setAnchor]=useState(today());
  const [selectedPeriod,setSelectedPeriod]=useState("");
  const [compOpen,setCompOpen]=useState(false);
  const [compEditTarget,setCompEditTarget]=useState<Compensation|null>(null);
  const [compEditReason,setCompEditReason]=useState("");
  const [salaryHistory,setSalaryHistory]=useState<any[]>([]);
  const [raiseOpen,setRaiseOpen]=useState(false);
  const [raiseEmployeeSearch,setRaiseEmployeeSearch]=useState("");
  const [raiseEmployeeId,setRaiseEmployeeId]=useState("");
  const [raiseAmount,setRaiseAmount]=useState("");
  const [raiseEffectiveFrom,setRaiseEffectiveFrom]=useState(today());
  const [raiseReason,setRaiseReason]=useState("");
  const [raisePreview,setRaisePreview]=useState<Array<{npk:string;employeeId:string|null;payType:"DAILY"|"MONTHLY";amount:number;effectiveFrom:string;reason:string;error:string}>>([]);
  const [raiseImportOpen,setRaiseImportOpen]=useState(false);
  const [compensationHistoryOpen,setCompensationHistoryOpen]=useState(false);
  const [compImportOpen,setCompImportOpen]=useState(false);
  const [compImportFileName,setCompImportFileName]=useState("");
  const [compPreview,setCompPreview]=useState<Array<{npk:string;name:string;employeeId:string|null;payType:"DAILY"|"MONTHLY";amount:number;prorataDays:22|25;transportAmount:number|null;effectiveFrom:string;error:string;rowNumber:number}>>([]);
  const [transportImportOpen,setTransportImportOpen]=useState(false);
  const [transportSubtab,setTransportSubtab]=useState<"DAILY"|"MONTHLY">("DAILY");
  const [compListDepartment,setCompListDepartment]=useState("ALL");
  const [compListPosition,setCompListPosition]=useState("ALL");
  const [compListSearch,setCompListSearch]=useState("");
  const [transportImportFileName,setTransportImportFileName]=useState("");
  const [transportPreview,setTransportPreview]=useState<Array<{npk:string;name:string;employeeId:string|null;amount:number;effectiveFrom:string;error:string;rowNumber:number}>>([]);

  const [compEmployeeSearch,setCompEmployeeSearch]=useState("");
  const [compEmployeeId,setCompEmployeeId]=useState("");
  const [payType,setPayType]=useState<"DAILY"|"MONTHLY">("DAILY");
  const [dailyRate,setDailyRate]=useState("");
  const [monthlySalary,setMonthlySalary]=useState("");
  const [monthlyProrataDays,setMonthlyProrataDays]=useState<"22"|"25">("22");
  const [roleAllowance,setRoleAllowance]=useState("");
  const [hasRoleAllowance,setHasRoleAllowance]=useState(false);
  const [effectiveFrom,setEffectiveFrom]=useState(today());
  const [componentOpen,setComponentOpen]=useState(false);
  const [componentCode,setComponentCode]=useState("");
  const [componentName,setComponentName]=useState("");
  const [componentType,setComponentType]=useState<"EARNING"|"DEDUCTION">("EARNING");
  const [componentMethod,setComponentMethod]=useState<"FIXED"|"PERCENTAGE">("FIXED");
  const [componentTaxable,setComponentTaxable]=useState(false);
  const [allowanceOpen,setAllowanceOpen]=useState(false);
  const [allowanceEmployeeSearch,setAllowanceEmployeeSearch]=useState("");
  const [allowanceEmployeeId,setAllowanceEmployeeId]=useState("");
  const [allowanceComponentId,setAllowanceComponentId]=useState("");
  const [allowanceAmount,setAllowanceAmount]=useState("");
  const [allowanceEffectiveFrom,setAllowanceEffectiveFrom]=useState(today());
  const [bpjsOpen,setBpjsOpen]=useState(false);
  const [bpjsEmployeeSearch,setBpjsEmployeeSearch]=useState("");
  const [bpjsEmployeeId,setBpjsEmployeeId]=useState("");
  const [bpjsHealthEnabled,setBpjsHealthEnabled]=useState(false);
  const [bpjsEmploymentEnabled,setBpjsEmploymentEnabled]=useState(false);
  const [bpjsHealthAmount,setBpjsHealthAmount]=useState("");
  const [bpjsEmploymentAmount,setBpjsEmploymentAmount]=useState("");
  const [bpjsHealthMethod,setBpjsHealthMethod]=useState<"FIXED"|"PERCENTAGE">("FIXED");
  const [bpjsEmploymentMethod,setBpjsEmploymentMethod]=useState<"FIXED"|"PERCENTAGE">("FIXED");
  const [bpjsEffectiveFrom,setBpjsEffectiveFrom]=useState(today());
  const [bpjsTableSearch,setBpjsTableSearch]=useState("");
  const [bpjsTableType,setBpjsTableType]=useState("ALL");
  const [bpjsTableStatus,setBpjsTableStatus]=useState("ALL");
  const [bpjsTableDepartment,setBpjsTableDepartment]=useState("ALL");
  const [bpjsEditingAssignmentId,setBpjsEditingAssignmentId]=useState("");
  const [bpjsBulkOpen,setBpjsBulkOpen]=useState(false);
  const [bpjsBulkLoading,setBpjsBulkLoading]=useState(false);
  const [bpjsBulkSaving,setBpjsBulkSaving]=useState(false);
  const [bpjsBulkSearch,setBpjsBulkSearch]=useState("");
  const [bpjsBulkDepartment,setBpjsBulkDepartment]=useState("ALL");
  const [bpjsBulkSelected,setBpjsBulkSelected]=useState<string[]>([]);
  const [bpjsBulkContracts,setBpjsBulkContracts]=useState<any[]>([]);
  const [bpjsBulkHealthEnabled,setBpjsBulkHealthEnabled]=useState(true);
  const [bpjsBulkEmploymentEnabled,setBpjsBulkEmploymentEnabled]=useState(true);
  const [bpjsBulkHealthAmount,setBpjsBulkHealthAmount]=useState("");
  const [bpjsBulkEmploymentAmount,setBpjsBulkEmploymentAmount]=useState("");
  const [bpjsBulkEffectiveFrom,setBpjsBulkEffectiveFrom]=useState(today());
  const [bpjsBulkReview,setBpjsBulkReview]=useState(false);
  const [bpjsBulkResult,setBpjsBulkResult]=useState<{created:number;updated:number;skipped:number;failed:number;details:string[]} | null>(null);
  const [bpjsBulkSchemaReady,setBpjsBulkSchemaReady]=useState(false);
  const [bpjsHealthEmployerRate,setBpjsHealthEmployerRate]=useState("4");
  const [bpjsHealthEmployeeRate,setBpjsHealthEmployeeRate]=useState("1");
  const [bpjsHealthWageBase,setBpjsHealthWageBase]=useState<"BASIC_PLUS_FIXED"|"BASIC_ONLY">("BASIC_PLUS_FIXED");
  const [bpjsEmploymentWageBase,setBpjsEmploymentWageBase]=useState<"BASIC_PLUS_FIXED"|"BASIC_ONLY">("BASIC_PLUS_FIXED");
  const [bpjsHealthWageCap,setBpjsHealthWageCap]=useState("12000000");
  const [bpjsJhtEmployerRate,setBpjsJhtEmployerRate]=useState("3.7");
  const [bpjsJhtEmployeeRate,setBpjsJhtEmployeeRate]=useState("2");
  const [bpjsJpEmployerRate,setBpjsJpEmployerRate]=useState("2");
  const [bpjsJpEmployeeRate,setBpjsJpEmployeeRate]=useState("1");
  const [bpjsJkkEmployerRate,setBpjsJkkEmployerRate]=useState("0.24");
  const [bpjsJkmEmployerRate,setBpjsJkmEmployerRate]=useState("0.3");
  const [bpjsJpWageCap,setBpjsJpWageCap]=useState("10547400");
  const [bpjsJkkRiskClass,setBpjsJkkRiskClass]=useState<"I"|"II"|"III"|"IV"|"V">("I");
  const [bpjsJhtEnabled,setBpjsJhtEnabled]=useState(true);
  const [bpjsJpEnabled,setBpjsJpEnabled]=useState(true);
  const [bpjsJkkEnabled,setBpjsJkkEnabled]=useState(true);
  const [bpjsJkmEnabled,setBpjsJkmEnabled]=useState(true);
  const [bpjsHealthEnabledCompany,setBpjsHealthEnabledCompany]=useState(true);

  const [previewDepartmentFilter,setPreviewDepartmentFilter]=useState("ALL");
  const [previewPositionFilter,setPreviewPositionFilter]=useState("ALL");
  const [previewSearch,setPreviewSearch]=useState("");
  const [previewAuditStatus,setPreviewAuditStatus]=useState("ALL");
  const [previewAuditEmployeeId,setPreviewAuditEmployeeId]=useState("");
  const [previewMainTab,setPreviewMainTab]=useState<"summary"|"audit"|"variance">("summary");
  const [previewSummaryDepartment,setPreviewSummaryDepartment]=useState("ALL");
  const [previewSummaryPosition,setPreviewSummaryPosition]=useState("ALL");
  const [previewSummarySearch,setPreviewSummarySearch]=useState("");
  const [selectedPreviewEmployeeId,setSelectedPreviewEmployeeId]=useState("");
  const [previewVarianceDepartment,setPreviewVarianceDepartment]=useState("ALL");
  const [previewVariancePosition,setPreviewVariancePosition]=useState("ALL");
  const [previewVarianceSearch,setPreviewVarianceSearch]=useState("");
  const [previewOpen,setPreviewOpen]=useState(false);
  const [previewEmployees,setPreviewEmployees]=useState<Array<{employee:Employee;compensation:Compensation|null;items:Array<{code:string;name:string;type:string;method:string;amount:number;note:string}>;offDays:number;scheduledDays:number;unpaidAbsenceDays:number;presentDays:number;lateMinutes:number;payableDays:number;unresolvedDays:number;paidSkdDays:number;workAccidentDays:number;unpaidSkdDays:number;basePay:number|null;fixedEarnings:number;fixedDeductions:number;transportAmount:number|null;transportStatus:"KNOWN"|"PENDING"|"NOT_APPLICABLE";transportDetail:string;holidayOvertimeTransportAmount:number;holidayOvertimeTransportDays:number;holidayOvertimeTransportDetail:string;overtimeMinutes:number;overtimeAmount:number|null;overtimeStatus:"KNOWN"|"PENDING"|"NOT_APPLICABLE";bpjsAmount:number;bpjsHealthAmount:number;bpjsEmploymentAmount:number;bpjsHealthAssigned:boolean;bpjsEmploymentAssigned:boolean;bpjsStatus:"KNOWN"|"PENDING";previousNet:number|null;netDelta:number|null;grossKnown:number|null;deductionKnown:number;netKnown:number|null;lateDispensation:{eligibleCount:number;unverifiedCount:number;pendingCount:number;approvedCount:number;rejectedCount:number;notSubmittedCount:number;deductionRequiredCount:number};issues:string[];blockers:string[]}>>([]);
  const [previewPolicySet,setPreviewPolicySet]=useState<EffectivePolicySet|null>(null);
  const [previewAudit,setPreviewAudit]=useState<Array<{employee:Employee;category:string;component:string;amount:number|null;status:"KNOWN"|"PENDING"|"EXCLUDED";detail:string}>>([]);
  const [previewLoading,setPreviewLoading]=useState(false);
  const [previousPayrollPeriodLabel,setPreviousPayrollPeriodLabel]=useState<string|null>(null);
  const [previousBaselineWarning,setPreviousBaselineWarning]=useState("");
  const [selectedVarianceEmployeeId,setSelectedVarianceEmployeeId]=useState("");
  const previousPayrollByEmployeeRef=useRef(new Map<string,{net:number;gross:number;deductions:number;lineItems:Array<{description:string;item_type:string;amount:number}>}>());
  const [previewReady,setPreviewReady]=useState(false);
  const [currentPayrollRun,setCurrentPayrollRun]=useState<any|null>(null);
  const [runApprovals,setRunApprovals]=useState<any[]>([]);
  const [paymentReference,setPaymentReference]=useState("");
  const [activeTab,setActiveTab]=useState<"settings"|"compensation"|"transport"|"meal"|"bpjs"|"deductions"|"preview"|"raises">("settings");
  const varianceRows=previewEmployees.map(row=>{
    const previous=previousPayrollByEmployeeRef.current.get(row.employee.id)||null;
    const delta=previous&&row.netKnown!==null?row.netKnown-previous.net:null;
    const status=!previous?"NO_BASELINE":row.netKnown===null?"PENDING":delta!>0?"UP":delta!<0?"DOWN":"UNCHANGED";
    return {row,previous,delta,status};
  });
  const varianceSummary={up:varianceRows.filter(x=>x.status==="UP").length,down:varianceRows.filter(x=>x.status==="DOWN").length,same:varianceRows.filter(x=>x.status==="UNCHANGED").length};
  const selectedVariance=varianceRows.find(x=>x.row.employee.id===selectedVarianceEmployeeId)||null;
  const auditVisibleRows=previewAudit.filter(item=>{
    const dep=item.employee.departments;const dn=Array.isArray(dep)?dep[0]?.name||"":dep?.name||"";
    const pos=item.employee.positions;const pn=Array.isArray(pos)?pos[0]?.name||"":pos?.name||"";
    const q=previewSearch.trim().toLocaleLowerCase("id-ID");
    return (previewDepartmentFilter==="ALL"||dn===previewDepartmentFilter)&&(previewPositionFilter==="ALL"||pn===previewPositionFilter)&&(previewAuditStatus==="ALL"||item.status===previewAuditStatus)&&(!q||[item.employee.full_name,item.employee.npk,item.component,item.category,item.detail,dn,pn].some(v=>String(v||"").toLocaleLowerCase("id-ID").includes(q)));
  });
  const auditReadyEmployees=previewEmployees.filter(row=>row.blockers.length===0&&row.unresolvedDays===0&&row.grossKnown!==null&&row.netKnown!==null).length;
  const auditInvalidEmployees=previewEmployees.length-auditReadyEmployees;
  const auditTotalGross=previewEmployees.every(row=>row.grossKnown!==null)?previewEmployees.reduce((sum,row)=>sum+(row.grossKnown||0),0):null;
  const auditTotalNet=previewEmployees.every(row=>row.netKnown!==null)?previewEmployees.reduce((sum,row)=>sum+(row.netKnown||0),0):null;





  async function load() {
    setLoading(true);setError("");
    try {
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user){setAuthorized(false);throw new Error("Silakan login sebagai Super Admin atau HRD.");}
      const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(pError)throw pError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role)){setAuthorized(false);throw new Error("Akun belum mendapat persetujuan akses HRM. Hubungi Super Admin.");}
      setAuthorized(true);setCurrentRole(profile.role as "SUPER_ADMIN"|"HRD");
      const [pp,ee,cc,ss,es,sh,mr,ec]=await Promise.all([
        db.from("payroll_periods").select("id,period_code,period_label,start_date,end_date,payment_date,status,created_at").order("start_date",{ascending:false}).limit(100),
        db.from("employees").select("id,npk,full_name,placement,employment_type,employment_status,transport_distance_km,departments(name),positions(name)").eq("employment_status","ACTIVE").order("full_name"),
        db.from("employee_compensation").select("id,employee_id,pay_type,daily_rate,monthly_salary,monthly_prorata_days,effective_from,effective_to").order("effective_from",{ascending:false}),
        db.from("salary_components").select("id,code,name,component_type,calculation_method,is_taxable,is_active").order("name"),
        db.from("employee_salary_components").select("id,employee_id,salary_component_id,amount,effective_from,effective_to,assignment_source").order("effective_from",{ascending:false}),
        db.from("employee_salary_history").select("id,employee_id,pay_type,old_amount,new_amount,effective_from,reason,source,created_at").order("effective_from",{ascending:false}).limit(2000),
        db.from("payroll_meal_reimbursements").select("id,employee_id,trip_date,destination,trip_description,amount,receipt_path,status,payroll_component_id,submitted_at,review_note").order("trip_date",{ascending:false}).limit(500),
        db.from("employee_contracts").select("id,employee_id,contract_type,start_date,end_date,status").eq("status","ACTIVE").limit(20000)
      ]);
      if(pp.error)throw pp.error;if(ee.error)throw ee.error;if(cc.error)throw cc.error;if(ss.error)throw ss.error;
      let employeeSalaryComponentRows:any[]=(es.data||[]) as any[];
      if(es.error&&/assignment_source|column .* does not exist|schema cache/i.test(es.error.message||"")){
        const legacyAssignments=await db.from("employee_salary_components").select("id,employee_id,salary_component_id,amount,effective_from,effective_to").order("effective_from",{ascending:false});
        if(legacyAssignments.error)throw new Error("Data tunjangan belum dapat dibaca. Jalankan migration 021_fix_employee_salary_component_rls.sql. Detail: "+legacyAssignments.error.message);
        employeeSalaryComponentRows=(legacyAssignments.data||[]).map((row:any)=>({...row,assignment_source:"INDIVIDUAL"}));
        setBpjsBulkSchemaReady(false);
      }else if(es.error){
        throw new Error("Data tunjangan belum dapat dibaca. Jalankan migration 021_fix_employee_salary_component_rls.sql pada Supabase SQL Editor. Detail: "+es.error.message);
      }else{
        setBpjsBulkSchemaReady(true);
      }
      if(sh.error)throw new Error("Riwayat kenaikan gaji belum tersedia. Jalankan migration 052_employee_salary_history.sql. Detail: "+sh.error.message);
      if(mr.error)throw new Error("Data penggantian uang makan dinas luar belum tersedia. Jalankan migration 070_payroll_transport_and_trip_meal_reimbursement.sql. Detail: "+mr.error.message);if(ec.error)throw new Error("Riwayat kontrak karyawan belum dapat dibaca untuk pengelompokan hubungan kerja. Detail: "+ec.error.message);
      const policyResult=await db.from("company_payroll_policies").select("pay_basis,period_start_day,period_end_day,payment_day,overtime_method_label,overtime_formula_status,pph21_mode,pph21_note").eq("policy_code","DEFAULT").maybeSingle();
      const versionResult=await db.from("payroll_calculation_policy_versions").select("id,version,effective_from,prorata_mode,absence_policy,pkwtt_paid_leave,pkwtt_leave_reduces_transport,transport_rules,overtime_policy,rounding_policy,taxable_components,pph21_mode,status,notes,created_at,approved_at,policy_section,salary_settings,bpjs_settings").order("effective_from",{ascending:false}).limit(50);
      if(versionResult.error)throw new Error("Versi kebijakan belum tersedia. Jalankan migration 054_payroll_calculation_policy_versions.sql. Detail: "+versionResult.error.message);
      setPolicyVersions(versionResult.data||[]);
      const latestApprovedBySection=new Map<string,any>();
      (versionResult.data||[]).filter((v:any)=>v.status==="APPROVED").sort((a:any,b:any)=>b.effective_from.localeCompare(a.effective_from)).forEach((v:any)=>{const key=v.policy_section||"general";if(!latestApprovedBySection.has(key))latestApprovedBySection.set(key,v);});
      const approvedTransport=latestApprovedBySection.get("transport");
      if(approvedTransport){const savedDays=Number(approvedTransport.transport_rules?.monthly_prorata_days||0);setTransportMonthlyProrataDays(savedDays===20?"20":"22");}
      const approvedSalary=latestApprovedBySection.get("salary");
      if(approvedSalary){const savedDefault=Number(approvedSalary.salary_settings?.monthly_prorata_days||22);setSalaryDefaultProrataDays(savedDefault===25?"25":"22");setSalaryPolicyBasis(approvedSalary.salary_settings?.pay_basis==="MONTHLY"?"MONTHLY":approvedSalary.salary_settings?.pay_basis==="DAILY"?"DAILY":"MIXED");}
      const activeVersion=[...latestApprovedBySection.values()].sort((a:any,b:any)=>b.effective_from.localeCompare(a.effective_from))[0];
      if(activeVersion){const activeAbsence=latestApprovedBySection.get("absence")?.absence_policy||{};const activeBpjs=latestApprovedBySection.get("bpjs")?.bpjs_settings||{};setPolicyAbsence(activeAbsence);setSicknessPaidSkdLimit(String(activeAbsence.SICK_PAID_DAYS_PER_MONTH||1));setSicknessSkdLinkToTimeManagement(activeAbsence.SICK_LINK_TIME_MANAGEMENT!==false);setPolicyRounding(latestApprovedBySection.get("salary")?.rounding_policy?.method||activeVersion.rounding_policy?.method||"NONE");setPolicyTransportLeave(!!(latestApprovedBySection.get("transport")||latestApprovedBySection.get("leave"))?.pkwtt_leave_reduces_transport);setPolicyTransportMonthly(latestApprovedBySection.get("transport")?.transport_rules?.monthly_prorata!==false);if(activeBpjs.health){setBpjsHealthEnabledCompany(activeBpjs.health.enabled!==false);setBpjsHealthWageBase(activeBpjs.health.wage_base||"BASIC_PLUS_FIXED");setBpjsHealthEmployerRate(String(activeBpjs.health.employer_rate??4));setBpjsHealthEmployeeRate(String(activeBpjs.health.employee_rate??1));setBpjsHealthWageCap(String(activeBpjs.health.monthly_wage_cap??12000000));}if(activeBpjs.employment){setBpjsEmploymentWageBase(activeBpjs.employment.wage_base||"BASIC_PLUS_FIXED");setBpjsJhtEnabled(activeBpjs.employment.jht?.enabled!==false);setBpjsJhtEmployerRate(String(activeBpjs.employment.jht?.employer_rate??3.7));setBpjsJhtEmployeeRate(String(activeBpjs.employment.jht?.employee_rate??2));setBpjsJpEnabled(activeBpjs.employment.jp?.enabled!==false);setBpjsJpEmployerRate(String(activeBpjs.employment.jp?.employer_rate??2));setBpjsJpEmployeeRate(String(activeBpjs.employment.jp?.employee_rate??1));setBpjsJpWageCap(String(activeBpjs.employment.jp?.monthly_wage_cap??10547400));setBpjsJkkEnabled(activeBpjs.employment.jkk?.enabled!==false);setBpjsJkkRiskClass(activeBpjs.employment.jkk?.risk_class||"I");setBpjsJkkEmployerRate(String(activeBpjs.employment.jkk?.employer_rate??0.24));setBpjsJkmEnabled(activeBpjs.employment.jkm?.enabled!==false);setBpjsJkmEmployerRate(String(activeBpjs.employment.jkm?.employer_rate??0.3));}setPolicyPphMode("EXCLUDED");}
      if(policyResult.error){setPolicy(null);setPolicyNotice("Kebijakan payroll belum tersedia di database. Jalankan migration 025_company_payroll_policy_baseline.sql dan 026_confirm_hourly_overtime_method.sql.");}
      else {setPolicy((policyResult.data||null) as PayrollPolicy|null);setPolicyNotice(policyResult.data?"":"Kebijakan payroll DEFAULT belum dibuat.");}
      setPeriods((pp.data||[]) as Period[]);setEmployees((ee.data||[]) as Employee[]);setCompensations((cc.data||[]) as Compensation[]);setComponents((ss.data||[]) as Component[]);setEmployeeComponents(employeeSalaryComponentRows as EmployeeComponent[]);setOtherDeductions(employeeSalaryComponentRows.filter(x=>["POT_ABSEN","POT_KASBON","POT_DENDA","POT_LAINNYA"].includes((ss.data||[]).find((c:any)=>c.id===x.salary_component_id)?.code||"")) as OtherDeduction[]);setMealReimbursements((mr.data||[]) as MealReimbursement[]);setEmployeeContractsForBpjs(ec.data||[]);setSalaryHistory(sh.data||[]);
      if(!selectedPeriod&&pp.data?.[0])setSelectedPeriod(pp.data[0].id);
    }catch(e){setError(errorText(e));}
    finally{setLoading(false);}
  }
  useEffect(()=>{
    let active=true;
    const db=createClient();
    const refresh=()=>{if(active)void load();};
    refresh();
    const {data:{subscription}}=db.auth.onAuthStateChange(()=>refresh());
    return ()=>{active=false;subscription.unsubscribe();};
  },[]);
  useEffect(()=>{if(selectedPeriod){void refreshPayrollRun().catch(e=>setError(errorText(e)));}else{setCurrentPayrollRun(null);setRunApprovals([]);}},[selectedPeriod]);
  const currentPeriod=periods.find(p=>p.id===selectedPeriod)||periods[0];
  const summaryFilteredEmployees=previewEmployees.filter(row=>{
    const dep=(Array.isArray(row.employee.departments)?row.employee.departments[0]?.name:row.employee.departments?.name)||"";
    const pos=(Array.isArray(row.employee.positions)?row.employee.positions[0]?.name:row.employee.positions?.name)||"";
    const q=previewSummarySearch.trim().toLocaleLowerCase("id-ID");
    return (previewSummaryDepartment==="ALL"||dep===previewSummaryDepartment)&&(previewSummaryPosition==="ALL"||pos===previewSummaryPosition)&&(!q||[row.employee.full_name,row.employee.npk,dep,pos].some(v=>String(v||"").toLocaleLowerCase("id-ID").includes(q)));
  });
  const selectedSummaryEmployee=summaryFilteredEmployees.find(row=>row.employee.id===selectedPreviewEmployeeId)||summaryFilteredEmployees[0]||null;
  const payrollMoney=(value:number|null|undefined)=>Number(value||0).toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0});

  const activeComp=new Map<string,Compensation>();
  if(currentPeriod){
    for(const c of [...compensations].sort((a,b)=>b.effective_from.localeCompare(a.effective_from))){
      if(c.effective_from<=currentPeriod.end_date&&(!c.effective_to||c.effective_to>=currentPeriod.start_date)&&!activeComp.has(c.employee_id))activeComp.set(c.employee_id,c);
    }
  }else{
    // When no payroll period exists yet, show each employee's latest saved compensation
    // in the management list. This is display-only; payroll calculations still require a period.
    for(const c of [...compensations].sort((a,b)=>b.effective_from.localeCompare(a.effective_from))){
      if(!activeComp.has(c.employee_id))activeComp.set(c.employee_id,c);
    }
  }
  const coverage=employees.filter(e=>activeComp.has(e.id)).length;
  const missing=employees.filter(e=>!activeComp.has(e.id));
  const overlappingCompensationEmployees=useMemo(()=>employees.filter(employee=>{
    const rows=compensations.filter(item=>item.employee_id===employee.id&&currentPeriod&&item.effective_from<=currentPeriod.end_date&&(!item.effective_to||item.effective_to>=currentPeriod.start_date)).sort((a,b)=>a.effective_from.localeCompare(b.effective_from));
    return rows.some((item,index)=>index<rows.length-1&&(item.effective_to===null||item.effective_to>=rows[index+1].effective_from));
  }),[employees,compensations,currentPeriod?.id]);

  const employeeDepartmentName=(employee:Employee)=>Array.isArray(employee.departments)?employee.departments[0]?.name||"":employee.departments?.name||"";
  const employeePositionName=(employee:Employee)=>Array.isArray(employee.positions)?employee.positions[0]?.name||"":employee.positions?.name||"";
  const compensationListEmployees=employees.filter(employee=>{
    const department=employeeDepartmentName(employee);
    const position=employeePositionName(employee);
    const q=compListSearch.trim().toLocaleLowerCase("id-ID");
    return (compListDepartment==="ALL"||department===compListDepartment)
      &&(compListPosition==="ALL"||position===compListPosition)
      &&(!q||(employee.npk+" "+employee.full_name).toLocaleLowerCase("id-ID").includes(q));
  });
  const filteredSalaryHistory=salaryHistory.filter(history=>{
    const employee=employees.find(item=>item.id===history.employee_id);
    if(!employee)return false;
    const department=employeeDepartmentName(employee);
    const position=employeePositionName(employee);
    const q=compListSearch.trim().toLocaleLowerCase("id-ID");
    return (compListDepartment==="ALL"||department===compListDepartment)
      &&(compListPosition==="ALL"||position===compListPosition)
      &&(!q||(employee.npk+" "+employee.full_name).toLocaleLowerCase("id-ID").includes(q));
  });
  const filteredAllowanceRows=employeeComponents.filter(item=>{
    const component=components.find(x=>x.id===item.salary_component_id);
    if(component?.code!==(activeTab==="transport"?"TUNJ_TRANSPORT":"TUNJ_MAKAN"))return false;
    const employee=employees.find(x=>x.id===item.employee_id);
    if(!employee)return false;
    const department=employeeDepartmentName(employee);
    const position=employeePositionName(employee);
    const normalizedPosition=String(position||"").trim().toUpperCase().replace(/\\s+/g," ");
    const isHeadOfProduction=normalizedPosition.includes("KEPALA PRODUKSI");
    const isPlant1Head=String(employee.placement||"").trim().toUpperCase().replace(/\\s+/g," ").includes("PLANT 1")&&isHeadOfProduction;
    const q=compListSearch.trim().toLocaleLowerCase("id-ID");
    const payType=compensations.filter(c=>c.employee_id===item.employee_id&&c.effective_from<=item.effective_from&&(!c.effective_to||c.effective_to>=item.effective_from)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0]?.pay_type;
    const tabMatches=activeTab!=="transport"||(isPlant1Head?transportSubtab==="MONTHLY":payType===transportSubtab);
    return tabMatches
      &&(compListDepartment==="ALL"||department===compListDepartment)
      &&(compListPosition==="ALL"||position===compListPosition)
      &&(!q||(employee.npk+" "+employee.full_name).toLocaleLowerCase("id-ID").includes(q));
  });
  const compensationDepartments=Array.from(new Set(employees.map(employeeDepartmentName).filter(Boolean))).sort((a,b)=>a.localeCompare(b,"id-ID"));
  const compensationPositions=Array.from(new Set(employees.map(employeePositionName).filter(Boolean))).sort((a,b)=>a.localeCompare(b,"id-ID"));
  const compEmployee=employees.find(e=>e.id===compEmployeeId);
  const compMatches=compEmployeeSearch.trim()?employees.filter(e=>(e.npk+" "+e.full_name).toLowerCase().includes(compEmployeeSearch.trim().toLowerCase())).slice(0,10):[];

  async function refreshPayrollRun(){
    if(!selectedPeriod){setCurrentPayrollRun(null);setRunApprovals([]);return;}
    const db=createClient();
    const {data:rows,error:runError}=await db.from("payroll_runs")
      .select("id,payroll_period_id,run_number,status,run_type,adjustment_of_run_id,processed_by,processed_at,reviewed_by,reviewed_at,review_note,approved_by,approved_at,rejected_by,rejected_at,rejection_note,payment_reference,payment_recorded_at,total_employees,total_earnings,total_deductions,total_net_pay")
      .eq("payroll_period_id",selectedPeriod).order("run_number",{ascending:false}).limit(1);
    if(runError)throw runError;
    const run=rows?.[0]||null;setCurrentPayrollRun(run);
    if(run){
      const {data:logs,error:logError}=await db.from("payroll_run_approvals")
        .select("id,action,actor_id,actor_role,note,before_status,after_status,created_at")
        .eq("payroll_run_id",run.id).order("created_at",{ascending:true});
      if(logError)throw logError;
      setRunApprovals(logs||[]);
    }else setRunApprovals([]);
  }

  async function processPayroll(){
    if(!currentPeriod){setError("Pilih periode payroll terlebih dahulu.");return;}
    if(currentPeriod.status!=="PROCESSING"){setError("Ubah periode menjadi Diproses terlebih dahulu.");return;}
    if(!previewOpen||!previewReady||previewEmployees.length!==employees.length||previewEmployees.some(row=>row.blockers.length>0||row.unresolvedDays>0)){
      setError("Payroll belum siap. Muat pratinjau terbaru dan selesaikan seluruh temuan sebelum diproses.");return;
    }
    if(currentRole!=="HRD"&&currentRole!=="SUPER_ADMIN"){setError("Hanya HRD atau Super Admin yang dapat memproses payroll.");return;}
    if(currentPayrollRun&&currentPayrollRun.status!=="REJECTED"){
      setError("Periode ini sudah memiliki payroll run aktif. Gunakan alur adjustment setelah payroll final.");return;
    }
    if(!window.confirm("Simpan hasil payroll sebagai snapshot CALCULATED? Payroll belum disetujui dan belum dibayar."))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const details=previewEmployees.map(row=>{
        const bpjsFixed=row.items.filter(item=>item.code.startsWith("BPJS_")&&item.method==="FIXED").reduce((sum,item)=>sum+item.amount,0);
        const bpjsPercentage=Math.max(0,row.bpjsAmount-bpjsFixed);
        const lineItems:Array<{salary_component_id:string|null;description:string;item_type:"EARNING"|"DEDUCTION";amount:number;source_reference:string;calculation_snapshot:Record<string,any>}> = row.items.filter(item=>item.code!=="TUNJ_TRANSPORT"&&item.method==="FIXED"&&Number(item.amount)!==0).map(item=>({
          salary_component_id:components.find(component=>component.code===item.code)?.id||null,
          description:item.name,
          item_type:item.type==="DEDUCTION"?"DEDUCTION":"EARNING",
          amount:item.amount,
          source_reference:item.code,
          calculation_snapshot:{method:item.method,component_code:item.code}
        }));
        if((row.basePay||0)!==0)lineItems.unshift({salary_component_id:null,description:"Gaji Pokok",item_type:"EARNING",amount:row.basePay||0,source_reference:"BASIC_PAY",calculation_snapshot:{pay_type:row.compensation?.pay_type||null,payable_days:row.payableDays}});
        if(bpjsPercentage>0)lineItems.push({salary_component_id:null,description:"BPJS persentase terhitung",item_type:"DEDUCTION",amount:bpjsPercentage,source_reference:"BPJS_PERCENTAGE",calculation_snapshot:{total_bpjs:row.bpjsAmount,fixed_bpjs:bpjsFixed}});
        if(row.transportStatus==="KNOWN"&&Number(row.transportAmount||0)>0){
          const transportComponent=components.find(component=>component.code==="TUNJ_TRANSPORT");
          lineItems.push({salary_component_id:transportComponent?.id||null,description:"Tunjangan Transport Reguler",item_type:"EARNING",amount:Number(row.transportAmount||0),source_reference:"TRANSPORT_POLICY",calculation_snapshot:{status:row.transportStatus,detail:row.transportDetail,policy_version:previewPolicySet?.bySection?.transport?.version||null}});
        }
        if(row.overtimeStatus==="KNOWN"&&Number(row.overtimeAmount||0)>0)lineItems.push({salary_component_id:null,description:"Lembur disetujui",item_type:"EARNING",amount:Number(row.overtimeAmount||0),source_reference:"OVERTIME_APPROVED",calculation_snapshot:{approved_minutes:row.overtimeMinutes,policy_version:previewPolicySet?.bySection?.overtime?.version||null}});if(row.holidayOvertimeTransportAmount>0){const transportComponent=components.find(component=>component.code==="TUNJ_TRANSPORT");lineItems.push({salary_component_id:transportComponent?.id||null,description:"Tunjangan Transport Lembur Hari Libur",item_type:"EARNING",amount:row.holidayOvertimeTransportAmount,source_reference:"TUNJANGAN_TRANSPORT_LEMBUR_LIBUR",calculation_snapshot:{eligible_days:row.holidayOvertimeTransportDays,detail:row.holidayOvertimeTransportDetail,policy_version:previewPolicySet?.bySection?.transport?.version||null}});}
        const department=Array.isArray(row.employee.departments)?row.employee.departments[0]?.name:(row.employee.departments as any)?.name||null;
        const position=Array.isArray(row.employee.positions)?row.employee.positions[0]?.name:(row.employee.positions as any)?.name||null;
        return {
          ready:row.blockers.length===0&&row.grossKnown!==null&&row.netKnown!==null,
          employee_id:row.employee.id,employee_name:row.employee.full_name,employee_npk:row.employee.npk,
          department,position,pay_type:row.compensation?.pay_type||"DAILY",
          daily_rate:row.compensation?.daily_rate,monthly_salary:row.compensation?.monthly_salary,
          payable_days:row.payableDays,paid_leave_days:0,sick_paid_days:row.paidSkdDays,
          transport_amount:(row.transportStatus==="KNOWN"?Number(row.transportAmount||0):0)+Number(row.holidayOvertimeTransportAmount||0),overtime_amount:row.overtimeStatus==="KNOWN"?row.overtimeAmount:null,total_earnings:row.grossKnown,total_deductions:row.deductionKnown,net_pay:row.netKnown,
          calculation_snapshot:{
            period:{id:currentPeriod.id,code:currentPeriod.period_code,start:currentPeriod.start_date,end:currentPeriod.end_date,payment_date:currentPeriod.payment_date},
            compensation:row.compensation,attendance:{scheduled_days:row.scheduledDays,payable_days:row.payableDays,present_days:row.presentDays,unpaid_absence_days:row.unpaidAbsenceDays,unresolved_days:row.unresolvedDays,late_minutes:row.lateMinutes},late_dispensation:row.lateDispensation,
            items:row.items,transport:{regular_amount:row.transportAmount,regular_status:row.transportStatus,regular_detail:row.transportDetail,holiday_overtime_amount:row.holidayOvertimeTransportAmount,holiday_overtime_days:row.holidayOvertimeTransportDays,holiday_overtime_detail:row.holidayOvertimeTransportDetail,total_amount:(row.transportStatus==="KNOWN"?Number(row.transportAmount||0):0)+Number(row.holidayOvertimeTransportAmount||0)},overtime:{minutes:row.overtimeMinutes,amount:row.overtimeAmount,status:row.overtimeStatus},
            bpjs:{amount:row.bpjsAmount,status:row.bpjsStatus},previous_net:row.previousNet,
            policy_versions:previewPolicySet?.sourceVersions||[],calculated_at:new Date().toISOString()
          },
          items:lineItems
        };
      });
      const sourceSnapshot={
        period:{id:currentPeriod.id,code:currentPeriod.period_code,start_date:currentPeriod.start_date,end_date:currentPeriod.end_date,payment_date:currentPeriod.payment_date},
        policy_versions:previewPolicySet?.sourceVersions||[],
        pph21_mode:"EXCLUDED",
        preview_audit:previewAudit.map(item=>({employee_id:item.employee.id,category:item.category,component:item.component,amount:item.amount,status:item.status,detail:item.detail})),late_dispensation:previewEmployees.map(row=>({employee_id:row.employee.id,employee_npk:row.employee.npk,...row.lateDispensation})),
        calculated_at:new Date().toISOString()
      };
      const hashInput=JSON.stringify({sourceSnapshot,details});
      const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(hashInput));
      const snapshotHash=Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");
      const {data:runId,error:processError}=await db.rpc("process_payroll_run",{
        p_payroll_period_id:currentPeriod.id,p_details:details,p_source_snapshot:sourceSnapshot,
        p_snapshot_hash:snapshotHash,p_run_type:"NORMAL",p_adjustment_of_run_id:null,p_adjustment_reason:null
      });
      if(processError)throw processError;
      if(!runId)throw new Error("Database tidak mengembalikan ID payroll run.");
      setNotice("Payroll berhasil disimpan sebagai snapshot CALCULATED. Lanjutkan pemeriksaan HRD; payroll belum disetujui atau dibayar.");
      setPreviewOpen(false);setPreviewReady(false);await load();await refreshPayrollRun();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  async function reviewPayroll(){
    if(!currentPayrollRun||currentRole!=="HRD")return;
    const note=window.prompt("Catatan pemeriksaan HRD (minimal 5 karakter):");
    if(!note||note.trim().length<5){setError("Catatan pemeriksaan HRD minimal 5 karakter.");return;}
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");if(currentPayrollRun.processed_by===user.id)throw new Error("Pemeriksa HRD harus berbeda akun dari pemroses payroll.");const {error:reviewError}=await db.rpc("review_payroll_run",{p_run_id:currentPayrollRun.id,p_note:note.trim()});
      if(reviewError)throw reviewError;
      setNotice("Pemeriksaan HRD tersimpan. Payroll menunggu persetujuan akhir Super Admin.");
      await load();await refreshPayrollRun();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  async function approvePayroll(){
    if(!currentPayrollRun||currentRole!=="SUPER_ADMIN")return;
    if(!window.confirm("Setujui payroll ini? Setelah disetujui, snapshot dikunci dan tidak boleh diedit langsung."))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {error:approveError}=await db.rpc("approve_payroll_run",{p_run_id:currentPayrollRun.id,p_note:"Disetujui Super Admin setelah pemeriksaan HRD."});
      if(approveError)throw approveError;
      setNotice("Payroll disetujui dan dikunci. Koreksi setelah persetujuan harus melalui adjustment.");
      await load();await refreshPayrollRun();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  async function rejectPayroll(){
    if(!currentPayrollRun||currentRole!=="SUPER_ADMIN")return;
    const reason=window.prompt("Alasan penolakan payroll (minimal 5 karakter):");
    if(!reason||reason.trim().length<5){setError("Alasan penolakan minimal 5 karakter.");return;}
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {error:rejectError}=await db.rpc("reject_payroll_run",{p_run_id:currentPayrollRun.id,p_reason:reason.trim()});
      if(rejectError)throw rejectError;
      setNotice("Payroll ditolak dan dikembalikan ke HRD. Snapshot sebelumnya tetap tersimpan sebagai riwayat.");
      await load();await refreshPayrollRun();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  async function markPayrollPaid(){
    if(!currentPayrollRun||currentRole!=="SUPER_ADMIN")return;
    if(paymentReference.trim().length<3){setError("Referensi pembayaran wajib diisi.");return;}
    if(!window.confirm("Catat sebagai dibayar? Pastikan pembayaran benar-benar sudah dilakukan."))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {error:paidError}=await db.rpc("mark_payroll_run_paid",{p_run_id:currentPayrollRun.id,p_payment_reference:paymentReference.trim()});
      if(paidError)throw paidError;
      setPaymentReference("");setNotice("Pembayaran payroll berhasil dicatat.");
      await load();await refreshPayrollRun();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  async function closePayroll(){
    if(!currentPayrollRun||currentRole!=="SUPER_ADMIN")return;
    if(!window.confirm("Tutup payroll yang sudah dibayar? Snapshot akan tetap terkunci."))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {error:closeError}=await db.rpc("close_payroll_run",{p_run_id:currentPayrollRun.id,p_note:"Payroll ditutup oleh Super Admin."});
      if(closeError)throw closeError;
      setNotice("Payroll berhasil ditutup.");
      await load();await refreshPayrollRun();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  async function buildPayrollPreview(){
    setPreviewReady(false);
    if(!currentPeriod){setError("Pilih periode payroll terlebih dahulu.");return;}
    setPreviewLoading(true);setError("");setNotice("");
    const previewCutoffDate=resolvePayrollPreviewCutoff(currentPeriod.start_date,currentPeriod.end_date,today());
    if(!previewCutoffDate){setPreviewEmployees([]);setPreviewOpen(true);setNotice("Periode payroll belum dimulai. Simulasi akan tersedia mulai "+dateLabel(currentPeriod.start_date)+".");setPreviewLoading(false);return;}
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const policyBySection=new Map<string,any>(Object.entries(effectivePoliciesForSelectedPeriod.bySection));
      const missingSections=[...effectivePoliciesForSelectedPeriod.missing];
      const effectivePolicySet:EffectivePolicySet={bySection:effectivePoliciesForSelectedPeriod.bySection,missing:missingSections,sourceVersions:Object.values(effectivePoliciesForSelectedPeriod.bySection),pph21Mode:"EXCLUDED"};
      const effectivePolicy=policyBySection.get("absence")||policyBySection.get("salary")||null;
      if(missingSections.length)throw new Error("Kebijakan belum lengkap dan berlaku sejak awal periode "+dateLabel(currentPeriod.start_date)+": "+missingSections.join(", ")+". Setujui versi setiap kategori yang tanggal efektifnya tidak melewati awal periode.");
      if(!effectivePolicy)throw new Error("Belum ada kebijakan payroll yang disetujui dan efektif untuk periode ini.");
      // PPh 21 is intentionally excluded by company decision and does not block payroll readiness.
      const [attendanceResult,overtimeResult,leaveResult,dayOffResult,sicknessResult,scheduledResult,lateExemptionResult]=await Promise.all([
        db.from("attendance_records").select("id,employee_id,attendance_date,status,verification_status,check_in,check_out,effective_work_minutes,late_minutes,work_schedule_id").gte("attendance_date",currentPeriod.start_date).lte("attendance_date",previewCutoffDate).limit(30000),
        db.from("overtime_records").select("id,employee_id,work_date,start_at,end_at,approved_minutes,status,source_type,source_work_schedule_id").lte("work_date",previewCutoffDate).gte("work_date",currentPeriod.start_date).eq("status","APPROVED").eq("source_type","HOLIDAY_FINGERPRINT").not("source_work_schedule_id","is",null).limit(20000),
        db.from("leave_requests").select("employee_id,start_date,end_date,requested_days,status,is_paid").lte("start_date",previewCutoffDate).gte("end_date",currentPeriod.start_date).eq("status","APPROVED").limit(10000),
        db.from("work_schedules").select("id,employee_id,work_date,schedule_status").in("schedule_status",["DAY_OFF","HOLIDAY"]).gte("work_date",currentPeriod.start_date).lte("work_date",previewCutoffDate).limit(30000),
        db.from("sickness_records").select("employee_id,sick_date,sick_category,days,payment_status,is_approved,payroll_treatment").gte("sick_date",currentPeriod.start_date).lte("sick_date",previewCutoffDate).eq("is_approved",true).limit(20000),
        db.from("work_schedules").select("employee_id,work_date").eq("schedule_status","SCHEDULED").gte("work_date",currentPeriod.start_date).lte("work_date",previewCutoffDate).limit(30000),
        db.from("attendance_late_exemptions").select("id,employee_id,attendance_record_id,attendance_date,status,payroll_resolution_status,reason_code,reason_detail,submitted_at,decided_at,decision_note").gte("attendance_date",currentPeriod.start_date).lte("attendance_date",previewCutoffDate).limit(20000)
      ]);
      if(attendanceResult.error)throw new Error("Data absensi: "+attendanceResult.error.message);
      if(overtimeResult.error)throw new Error("Data lembur: "+overtimeResult.error.message);
      if(leaveResult.error)throw new Error("Data cuti/izin: "+leaveResult.error.message);
      if(dayOffResult.error)throw new Error("Data jadwal OFF: "+dayOffResult.error.message);
      if(sicknessResult.error)throw new Error("Data sakit: "+sicknessResult.error.message);
      if(scheduledResult.error)throw new Error("Data jadwal kerja: "+scheduledResult.error.message);
      if(lateExemptionResult.error)throw new Error("Data dispensasi keterlambatan: "+lateExemptionResult.error.message);
      const previousPayrollByEmployee=new Map<string,{net:number;gross:number;deductions:number;lineItems:Array<{description:string;item_type:string;amount:number}>}>();
      let previousPayrollLabel:string|null=null;
      let previousWarning="";
      try{
        const {data:previousPeriods,error:previousPeriodError}=await db.from("payroll_periods")
          .select("id,period_label,end_date,status").lt("end_date",currentPeriod.start_date)
          .in("status",["APPROVED","PAID","CLOSED"]).order("end_date",{ascending:false}).limit(1);
        if(previousPeriodError)throw previousPeriodError;
        const previousPeriod=previousPeriods?.[0];
        if(previousPeriod){
          const {data:previousRuns,error:previousRunsError}=await db.from("payroll_runs")
            .select("id,run_number,status").eq("payroll_period_id",previousPeriod.id)
            .in("status",["APPROVED","PAID","CLOSED"]).order("run_number",{ascending:false}).limit(1);
          if(previousRunsError)throw previousRunsError;
          const previousRun=previousRuns?.[0];
          if(previousRun){
            const {data:previousDetails,error:previousDetailsError}=await db.from("payroll_details")
              .select("id,employee_id,employee_npk_snapshot,total_earnings,total_deductions,net_pay").eq("payroll_run_id",previousRun.id).limit(10000);
            if(previousDetailsError)throw previousDetailsError;
            const previousDetailIds=(previousDetails||[]).map((detail:any)=>detail.id);
            const previousLineItemsByDetail=new Map<string,Array<{description:string;item_type:string;amount:number}>>();
            if(previousDetailIds.length){
              const {data:previousItems,error:previousItemsError}=await db.from("payroll_line_items").select("payroll_detail_id,description,item_type,amount").in("payroll_detail_id",previousDetailIds).limit(50000);
              if(previousItemsError)throw previousItemsError;
              (previousItems||[]).forEach((item:any)=>{const current=previousLineItemsByDetail.get(item.payroll_detail_id)||[];current.push({description:item.description,item_type:item.item_type,amount:Number(item.amount||0)});previousLineItemsByDetail.set(item.payroll_detail_id,current);});
            }
            const previousEmployeeByNpk=new Map(employees.map(employee=>[employee.npk,employee.id]));
            (previousDetails||[]).forEach((detail:any)=>{
              const currentEmployeeId=detail.employee_id||previousEmployeeByNpk.get(detail.employee_npk_snapshot);
              if(currentEmployeeId)previousPayrollByEmployee.set(currentEmployeeId,{
                net:Number(detail.net_pay||0),gross:Number(detail.total_earnings||0),deductions:Number(detail.total_deductions||0),
                lineItems:previousLineItemsByDetail.get(detail.id)||[]
              });
            });
            previousPayrollLabel=previousPeriod.period_label||previousPeriod.end_date;
          }
        }
      }catch(previousError){
        previousWarning="Pembanding payroll final sebelumnya tidak dapat dibaca: "+errorText(previousError);
      }
      previousPayrollByEmployeeRef.current=previousPayrollByEmployee;
      setPreviousPayrollPeriodLabel(previousPayrollLabel);
      setPreviousBaselineWarning(previousWarning);
      // Load Plant 1 absence decisions once for the whole period instead of issuing
      // one Supabase request per employee during preview generation.
      const plantOneEmployeeIds=employees
        .filter(employee=>String(employee.placement||"").trim().toLowerCase().replace(/\\s+/g," ").includes("plant 1"))
        .map(employee=>employee.id);
      const plantOneDecisionsByEmployee=new Map<string,Map<string,string>>();
      if(plantOneEmployeeIds.length){
        const {data:plantDecisions,error:plantDecisionError}=await db
          .from("plant1_absence_decisions")
          .select("employee_id,work_date,decision")
          .in("employee_id",plantOneEmployeeIds)
          .gte("work_date",currentPeriod.start_date)
          .lte("work_date",previewCutoffDate)
          .limit(30000);
        if(plantDecisionError)throw new Error("Keputusan ketidakhadiran Plant 1: "+plantDecisionError.message);
        (plantDecisions||[]).forEach((decision:any)=>{
          const employeeDecisions=plantOneDecisionsByEmployee.get(decision.employee_id)||new Map<string,string>();
          employeeDecisions.set(String(decision.work_date),String(decision.decision));
          plantOneDecisionsByEmployee.set(decision.employee_id,employeeDecisions);
        });
      }
      const effectiveSalaryPolicy=effectivePolicySet.bySection.salary;
      const salaryPolicySettings=effectiveSalaryPolicy?.salary_settings||{};
      const salaryPolicyEffectiveFrom=String(effectiveSalaryPolicy?.effective_from||"9999-12-31");
      const salaryDefaultDays=Number(salaryPolicySettings.monthly_prorata_days||22)===25?25:22;
      const rows=await Promise.all(employees.map(async employee=>{
        const matchingCompensations=compensations.filter(c=>c.employee_id===employee.id&&c.effective_from<=previewCutoffDate&&(!c.effective_to||c.effective_to>=currentPeriod.start_date));
        const comp=matchingCompensations.length===1?matchingCompensations[0]:null;
        const assigned=employeeComponents.filter(x=>x.employee_id===employee.id&&x.effective_from<=previewCutoffDate&&(!x.effective_to||x.effective_to>=currentPeriod.start_date));
        const transportComponentId=components.find(c=>c.code==="TUNJ_TRANSPORT"&&c.component_type==="EARNING")?.id;
        const transportAssignmentRows=transportComponentId?assigned.filter(x=>x.salary_component_id===transportComponentId).sort((a,b)=>b.effective_from.localeCompare(a.effective_from)||a.id.localeCompare(b.id)):[];
        const latestTransportAssignmentDate=transportAssignmentRows[0]?.effective_from||null;
        const latestTransportAssignmentRows=latestTransportAssignmentDate?transportAssignmentRows.filter(x=>x.effective_from===latestTransportAssignmentDate):[];
        const transportAssignmentAmbiguous=latestTransportAssignmentRows.length>1;
        const selectedTransportAssignment=latestTransportAssignmentRows.length===1?latestTransportAssignmentRows[0]:null;
        const assignedWithoutTransport=assigned.filter(x=>x.salary_component_id!==transportComponentId);
        const assignedWithCanonicalTransport=[...assignedWithoutTransport,...(selectedTransportAssignment?[selectedTransportAssignment]:[])];
        const roleComponentId=components.find(c=>c.code==="TUNJ_JABATAN")?.id;
        const roleAllowanceRows=roleComponentId?assigned.filter(x=>x.salary_component_id===roleComponentId).sort((a,b)=>b.effective_from.localeCompare(a.effective_from)||a.id.localeCompare(b.id)):[];
        const latestRoleAllowanceDate=roleAllowanceRows[0]?.effective_from||null;
        const latestRoleAllowanceRows=latestRoleAllowanceDate?roleAllowanceRows.filter(x=>x.effective_from===latestRoleAllowanceDate):[];
        const roleAllowanceAmbiguous=latestRoleAllowanceRows.length>1;
        const selectedRoleAllowance=latestRoleAllowanceRows.length===1?latestRoleAllowanceRows[0]:null;
        const assignedForPayroll=[...assignedWithCanonicalTransport.filter(x=>x.salary_component_id!==roleComponentId),...(selectedRoleAllowance?[selectedRoleAllowance]:[])];
        const overlappingRoleAllowanceCount=Math.max(0,roleAllowanceRows.length-(selectedRoleAllowance?1:roleAllowanceAmbiguous?latestRoleAllowanceRows.length:0));
        const items=assignedForPayroll.map(x=>{
          const component=components.find(c=>c.id===x.salary_component_id);
          return {code:component?.code||"",name:component?.name||"Komponen tidak dikenal",type:component?.component_type||"UNKNOWN",method:component?.calculation_method||"FIXED",amount:Number(x.amount||0),note:component?.calculation_method==="PERCENTAGE"?"Persentase; dasar hitung harus tersedia":"Nominal tersimpan"};
        });
        const fixedEarnings=items.filter(x=>x.type==="EARNING"&&x.method==="FIXED"&&!["TUNJ_JABATAN","TUNJ_TRANSPORT"].includes(x.code)).reduce((sum,x)=>sum+x.amount,0);
        // Manual deductions are already included in employee_salary_components above.
        // Do not add them again to avoid double counting in payroll preview.
        const manualDeductionRows=otherDeductions.filter(x=>x.employee_id===employee.id&&x.effective_from<=previewCutoffDate&&(!x.effective_to||x.effective_to>=currentPeriod.start_date));
        const fixedDeductions=items.filter(x=>x.type==="DEDUCTION"&&x.method==="FIXED").reduce((sum,x)=>sum+x.amount,0);
        const attendanceRows=(attendanceResult.data||[]).filter(x=>x.employee_id===employee.id);
        const employeeLateExemptions=(lateExemptionResult.data||[]).filter(x=>x.employee_id===employee.id);
        const lateExemptionsByAttendance=new Map(employeeLateExemptions.map((x:any)=>[x.attendance_record_id,x]));
        const eligibleLateAttendance=attendanceRows.filter((x:any)=>{
          if(Number(x.late_minutes||0)<=0||!x.check_in||!["LATE","PRESENT"].includes(String(x.status||"").toUpperCase()))return false;
          const clock=new Date(x.check_in).toLocaleTimeString("en-GB",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",hour12:false});
          return clock>="09:00";
        });
        const unverifiedLateRows=eligibleLateAttendance.filter((x:any)=>x.verification_status==="UNVERIFIED");
        const verifiedLateRows=eligibleLateAttendance.filter((x:any)=>["VERIFIED","LOCKED"].includes(String(x.verification_status||"").toUpperCase()));
        const pendingLateRows=verifiedLateRows.filter((x:any)=>lateExemptionsByAttendance.get(x.id)?.status==="PENDING");
        const approvedLateRows=verifiedLateRows.filter((x:any)=>lateExemptionsByAttendance.get(x.id)?.status==="APPROVED");
        const rejectedLateRows=verifiedLateRows.filter((x:any)=>lateExemptionsByAttendance.get(x.id)?.status==="REJECTED");
        const noRequestLateRows=verifiedLateRows.filter((x:any)=>!lateExemptionsByAttendance.has(x.id));
        const deductionRequiredLateRows=[...rejectedLateRows,...noRequestLateRows];
        const lateDispensation={eligibleCount:eligibleLateAttendance.length,unverifiedCount:unverifiedLateRows.length,pendingCount:pendingLateRows.length,approvedCount:approvedLateRows.length,rejectedCount:rejectedLateRows.length,notSubmittedCount:noRequestLateRows.length,deductionRequiredCount:deductionRequiredLateRows.length};
        const verifiedAttendanceRows=attendanceRows.filter(x=>["VERIFIED","LOCKED"].includes(String(x.verification_status||"").toUpperCase()));
        const verifiedAttendanceByDate=new Map<string,any>();
        verifiedAttendanceRows.forEach(row=>{
          const date=String(row.attendance_date);
          const previous=verifiedAttendanceByDate.get(date);
          const isPresent=["PRESENT","LATE"].includes(String(row.status||"").toUpperCase());
          const previousIsPresent=previous&&["PRESENT","LATE"].includes(String(previous.status||"").toUpperCase());
          if(!previous||(isPresent&&!previousIsPresent))verifiedAttendanceByDate.set(date,row);
        });
        // For payroll resolution, keep only unique verified dates; invalid/incomplete
        // presence stays in audit data but cannot become payable.
        const verifiedAttendanceDates=new Set(verifiedAttendanceByDate.keys());
        const dayOffRows=(dayOffResult.data||[]).filter(x=>x.employee_id===employee.id&&x.schedule_status==="DAY_OFF");
        const holidayScheduleRows=(dayOffResult.data||[]).filter(x=>x.employee_id===employee.id&&(x.schedule_status==="DAY_OFF"||x.schedule_status==="HOLIDAY"));
        const holidaySchedulesByDate=new Map<string,any>(holidayScheduleRows.map((row:any)=>[String(row.work_date),row]));
        const scheduledRows=(scheduledResult.data||[]).filter(x=>x.employee_id===employee.id);
        const scheduledDates=new Set(scheduledRows.map(x=>x.work_date));
        const attendanceReconciliation=resolvePayrollAttendanceDays(attendanceRows,scheduledRows.map(x=>x.work_date));
        const scheduledDaysRaw=scheduledDates.size;
        const plantOneEmployee=String(employee.placement||"").trim().toLowerCase().replace(/\s+/g," ").includes("plant 1");
        const plantOneDecisionMap=plantOneDecisionsByEmployee.get(employee.id)||new Map<string,string>();
        const plantOneApprovedOffDates=new Set(Array.from(plantOneDecisionMap.entries()).filter(([,decision])=>decision==="APPROVED_OFF").map(([date])=>date));
        const plantOneUnpaidAbsenceDates=new Set(Array.from(plantOneDecisionMap.entries()).filter(([,decision])=>decision==="UNPAID_ABSENCE").map(([date])=>date));
        const plantOneResolvedDates=new Set(Array.from(plantOneDecisionMap.entries()).filter(([,decision])=>["APPROVED_OFF","UNPAID_ABSENCE","PAID_ABSENCE"].includes(decision)).map(([date])=>date));
        const plantOnePendingDates=plantOneEmployee?Array.from(scheduledDates).filter(date=>!verifiedAttendanceDates.has(date)&&!plantOneResolvedDates.has(date)):[];
        const scheduledDays=Math.max(0,scheduledDaysRaw-plantOneApprovedOffDates.size);
        const offDates=new Set(dayOffRows.map(x=>x.work_date));
        const attendanceDates=verifiedAttendanceDates;
        // DAY_OFF is a schedule exclusion, never a payable attendance day.
        // If a verified attendance exists on the same date, flag a schedule conflict instead of deducting twice.
        const offDays=dayOffRows.filter(x=>!attendanceDates.has(x.work_date)).length;
        const offScheduleConflicts=dayOffRows.filter(x=>attendanceDates.has(x.work_date)).length;
        const sicknessRows=(sicknessResult.data||[]).filter(x=>x.employee_id===employee.id);
        // Count approved categories separately; attendance day records take precedence to prevent double counting.
        const attendanceSickDates=new Set(verifiedAttendanceRows.filter(x=>["SICK","SICK_UNPAID","WORK_ACCIDENT"].includes(x.status)).map(x=>x.attendance_date));
        const monthlySicknessRows=sicknessRows.filter(x=>!attendanceSickDates.has(x.sick_date));
        const verifiedAccidentDates=new Set(sicknessRows.filter(x=>x.sick_category==="WORK_ACCIDENT"&&x.payroll_treatment==="PAID").map(x=>x.sick_date));
        const verifiedSickDates=new Set(sicknessRows.map(x=>x.sick_date));
        const accidentPaidDates=new Set([...verifiedAccidentDates].filter(date=>!attendanceSickDates.has(date)));
        const absenceVersion=effectivePolicySet.bySection.absence;
        const transportVersion=effectivePolicySet.bySection.transport;
        const overtimeVersion=effectivePolicySet.bySection.overtime;
        const bpjsVersion=effectivePolicySet.bySection.bpjs;
        const leaveVersion=effectivePolicySet.bySection.leave;
        const skdPaidEntitlement=Number(absenceVersion.absence_policy?.SICK_PAID_DAYS_PER_MONTH||1);
        const skdByCalendarMonth=new Map<string,any[]>();
        monthlySicknessRows.filter(x=>x.sick_category==="SKD").forEach(x=>{const key=String(x.sick_date).slice(0,7);skdByCalendarMonth.set(key,[...(skdByCalendarMonth.get(key)||[]),x]);});
        let paidSkdDays=0,unpaidSkdDays=0;
        skdByCalendarMonth.forEach(group=>{group.sort((a,b)=>String(a.sick_date).localeCompare(String(b.sick_date)));let remaining=skdPaidEntitlement;group.forEach(x=>{const days=Number(x.days||0);const paid=Math.min(days,remaining);paidSkdDays+=paid;unpaidSkdDays+=Math.max(0,days-paid);remaining=Math.max(0,remaining-paid);});});
        const workAccidentDays=monthlySicknessRows.filter(x=>x.sick_category==="WORK_ACCIDENT"&&x.payroll_treatment==="PAID").reduce((n,x)=>n+Number(x.days||0),0);
        const workAccidentDates=new Set(monthlySicknessRows.filter(x=>x.sick_category==="WORK_ACCIDENT"&&x.payroll_treatment==="PAID").map(x=>x.sick_date));
        const accidentAttendanceRows=verifiedAttendanceRows.filter(x=>workAccidentDates.has(x.attendance_date));
        const excludedAllowanceDates=new Set([...accidentAttendanceRows.map(x=>x.attendance_date),...workAccidentDates]);
        const overtimeRows=(overtimeResult.data||[]).filter(x=>x.employee_id===employee.id);
        const approvedHolidayOvertimeRows=overtimeRows.filter((row:any)=>row.status==="APPROVED"&&row.source_type==="HOLIDAY_FINGERPRINT"&&row.source_work_schedule_id&&holidaySchedulesByDate.has(String(row.work_date)));
        const holidayOvertimeDates=Array.from(new Set(approvedHolidayOvertimeRows.map((row:any)=>String(row.work_date)))).sort();
        const approvedLeaveRows=(leaveResult.data||[]).filter(x=>x.employee_id===employee.id);
        const approvedLeaveDates=new Set<string>();
        approvedLeaveRows.forEach(leave=>{
          const start=leave.start_date<currentPeriod.start_date?currentPeriod.start_date:leave.start_date;
          const end=leave.end_date>previewCutoffDate?previewCutoffDate:leave.end_date;
          const cursor=new Date(start+"T00:00:00");const finish=new Date(end+"T00:00:00");
          while(cursor<=finish){approvedLeaveDates.add([cursor.getFullYear(),String(cursor.getMonth()+1).padStart(2,"0"),String(cursor.getDate()).padStart(2,"0")].join("-"));cursor.setDate(cursor.getDate()+1);}
        });
        const approvedSickDates=new Set<string>([...sicknessRows.map(x=>String(x.sick_date)),...attendanceSickDates]);
        const resolvedExceptionDates=new Set<string>([...approvedLeaveDates,...approvedSickDates,...plantOneResolvedDates]);
        const unresolvedScheduleDates=plantOneEmployee?plantOnePendingDates:Array.from(scheduledDates).filter(date=>!verifiedAttendanceDates.has(date)&&!resolvedExceptionDates.has(date));
        const attendanceStatusForPayroll=(row:any)=>String(row?.status||"").toUpperCase();
        const isCompletePayrollPresence=(row:any)=>["PRESENT","LATE"].includes(attendanceStatusForPayroll(row))&&!!row?.check_in&&!!row?.check_out&&new Date(row.check_out).getTime()>new Date(row.check_in).getTime()&&Number.isFinite(Number(row.effective_work_minutes))&&Number(row.effective_work_minutes)>0;
        const verifiedPresentByDate=new Map<string,any>(Array.from(verifiedAttendanceByDate.entries()).filter(([,row])=>scheduledDates.has(String(row.attendance_date))&&isCompletePayrollPresence(row)));
        const incompleteVerifiedPresentDates=Array.from(verifiedAttendanceByDate.entries()).filter(([,row])=>["PRESENT","LATE"].includes(attendanceStatusForPayroll(row))&&!isCompletePayrollPresence(row)).map(([date])=>date);
        const conflictingAttendanceDates=Array.from(verifiedAttendanceByDate.entries()).filter(([,row])=>!scheduledDates.has(String(row.attendance_date))&&isCompletePayrollPresence(row)).map(([date])=>date);
        const overlappingLeaveDays=approvedLeaveRows.filter(x=>x.start_date<currentPeriod.start_date||x.end_date>currentPeriod.end_date).length;
         const approvedLeave=approvedLeaveRows.filter(x=>x.is_paid);

        const issues:string[]=[];
        if(attendanceReconciliation.incompletePresentDates.length)issues.push(attendanceReconciliation.incompletePresentDates.length+" absensi HADIR terverifikasi memiliki scan atau durasi efektif tidak lengkap; tidak dihitung sebagai hari hadir/transport dan harus dikoreksi HRD.");
        if(overlappingRoleAllowanceCount>0)issues.push(overlappingRoleAllowanceCount+" riwayat Tunjangan Jabatan lama bertumpang tindih. Sistem hanya menggunakan satu record terbaru; riwayat lama tidak dihapus.");
        if(roleAllowanceAmbiguous)issues.push("Ada lebih dari satu record Tunjangan Jabatan dengan tanggal efektif terbaru yang sama. Nominal tidak dijumlahkan; HRD harus memeriksa record sumber sebelum payroll dilanjutkan.");
        const absencePolicy=absenceVersion.absence_policy||{};
        const approvedPaidLeaveDates=new Set<string>(Array.from(approvedLeaveDates).filter(date=>approvedLeave.some(leave=>leave.is_paid&&leave.start_date<=date&&leave.end_date>=date)));
        const approvedPaidLeaveDays=approvedPaidLeaveDates.size;
        const employeeEmployment=(employee as any).employment_status||(employee as any).employment_type||"";
        const isPkwtt=["PKWTT","PERMANENT","TETAP"].includes(String(employeeEmployment).toUpperCase());
        if(approvedLeave.length&&isPkwtt&&effectivePolicy.pkwtt_paid_leave){
          if(leaveVersion.pkwtt_leave_reduces_transport)issues.push("Cuti PKWTT: gaji tetap dibayar; tunjangan transport dikurangi untuk "+approvedPaidLeaveDays+" hari. Nilai transport akan ditampilkan terpisah setelah skema transport karyawan dikonfigurasi.");
        }
        if(approvedLeave.length&&!isPkwtt)issues.push("Cuti disetujui untuk non-PKWTT: perlakuan pembayaran harus diperiksa sesuai kebijakan yang berlaku.");
        for(const category of ["ALPHA","SICK","PERMISSION","PAID_LEAVE","UNPAID_LEAVE"]){if(!absencePolicy[category]||absencePolicy[category]==="UNCONFIGURED")issues.push("Kebijakan ketidakhadiran "+category+" belum ditetapkan pada versi "+absenceVersion.version+".");}
        if(comp?.pay_type==="MONTHLY"&&!comp.monthly_prorata_days)issues.push("Basis prorata tidak tersimpan di record kompensasi; digunakan default "+salaryDefaultDays+" hari dari kebijakan yang efektif untuk periode ini.");

        if(matchingCompensations.length===0)issues.push("Kompensasi tidak ditemukan untuk periode.");
        if(matchingCompensations.length>1)issues.push("Terdapat "+matchingCompensations.length+" riwayat kompensasi yang bertumpang tindih; gaji pokok ditahan sampai interval diperbaiki.");
        if(comp?.pay_type==="DAILY"&&verifiedAttendanceRows.length===0&&paidSkdDays===0&&workAccidentDays===0)issues.push("Tidak ada hari hadir atau pengecualian berbayar yang terverifikasi pada periode ini.");
        if(comp?.pay_type==="DAILY"&&offDays>0)issues.push(offDays+" hari OFF pada periode ini dikecualikan dari upah PHL dan tidak dihitung sebagai alpha.");
        if(offScheduleConflicts>0)issues.push(offScheduleConflicts+" tanggal memiliki jadwal OFF sekaligus catatan absensi; periksa konflik sebelum payroll difinalisasi.");
        if(paidSkdDays>0)issues.push(paidSkdDays+" hari sakit dengan SKD dibayar sesuai batas "+skdPaidEntitlement+" hari per bulan kalender dari menu Time Management → Sakit.");
        if(unpaidSkdDays>0)issues.push(unpaidSkdDays+" hari sakit dengan SKD di luar batas pembayaran bulanan tidak dibayar.");
        if(workAccidentDays>0)issues.push(workAccidentDays+" hari kecelakaan kerja berstatus dibayar. Gaji pokok dan tunjangan tetap tidak dikurangi; tunjangan transport dan makan harian tidak dibayarkan pada tanggal tersebut; tidak dikenakan potongan alpha.");
        if(comp?.pay_type==="MONTHLY")issues.push("Gaji bulanan menggunakan gaji tetap; prorata 22/25 hanya diterapkan pada periode parsial setelah tanggal efektif kompensasi diverifikasi.");
        if(overlappingLeaveDays>0)issues.push(overlappingLeaveDays+" permohonan cuti/izin melewati batas periode; hari yang masuk periode perlu diperiksa sebelum pengurangan gaji.");
        if(verifiedAttendanceRows.length===0&&workAccidentDays===0)issues.push("Tidak ada absensi terverifikasi/terkunci dalam periode.");
        if(unresolvedScheduleDates.length)issues.push(unresolvedScheduleDates.length+" hari kerja terjadwal belum memiliki absensi terverifikasi atau keputusan pengecualian; nominal sementara hanya mencakup hari yang sudah terverifikasi.");
        if(plantOneApprovedOffDates.size)issues.push(plantOneApprovedOffDates.size+" hari kerja Plant 1 ditetapkan OFF oleh HRD dan dikeluarkan dari hari kerja dibayar.");
        if(plantOneUnpaidAbsenceDates.size)issues.push(plantOneUnpaidAbsenceDates.size+" hari kerja Plant 1 ditetapkan tidak dibayar oleh HRD.");
        if(workAccidentDays>0)issues.push("Hari kecelakaan kerja yang diverifikasi HRD dihitung sebagai hari dibayar untuk gaji pokok dan tunjangan tetap; tunjangan transport dan makan harian tidak dibayarkan pada tanggal tidak hadir; tidak ada potongan alpha.");
        if(workAccidentDates.size>0&&verifiedAttendanceRows.some(x=>workAccidentDates.has(x.attendance_date)&&!["SICK","WORK_ACCIDENT"].includes(x.status)))issues.push("Terdapat catatan absensi lain pada tanggal kecelakaan kerja; periksa agar tidak ada pembayaran atau pengurangan ganda.");
        if(overtimeRows.length)issues.push("Lembur disetujui ada, tetapi tarif dan aturan lembur belum dikonfirmasi.");
        if(approvedLeave.length)issues.push("Cuti berbayar tercatat; perlakuan hari perlu direkonsiliasi.");
        if(items.some(x=>x.method==="PERCENTAGE"))issues.push("Ada komponen persentase yang dasar hitungnya belum tervalidasi.");
        if(effectivePolicySet.pph21Mode==="EXCLUDED")issues.push("PPh 21 dikecualikan sesuai keputusan perusahaan; tidak ada potongan PPh 21 pada payroll ini.");
        const monthlyTotal=comp?.pay_type==="MONTHLY"?Number(comp.monthly_salary||0):null;
        const roleAllowance=items.filter(x=>x.type==="EARNING"&&x.method==="FIXED"&&x.name.toLowerCase().includes("tunjangan jabatan")).reduce((sum,x)=>sum+x.amount,0);
        // Daily payroll follows scheduled workdays, less only explicitly unpaid absence days.
        // OFF/HOLIDAY are excluded because they are not SCHEDULED rows.
        const presentDays=attendanceReconciliation.presentDays;
        const lateMinutes=verifiedAttendanceRows.reduce((sum,x)=>sum+Math.max(0,Number(x.late_minutes||0)),0);
        const unpaidAlphaDates=new Set(verifiedAttendanceRows.filter(x=>scheduledDates.has(x.attendance_date)&&String(x.status).toUpperCase()==="ABSENT"&&absencePolicy.ALPHA==="UNPAID").map(x=>x.attendance_date));
        const unpaidPermissionDates=new Set(verifiedAttendanceRows.filter(x=>scheduledDates.has(x.attendance_date)&&String(x.status).toUpperCase()==="PERMISSION"&&absencePolicy.PERMISSION==="UNPAID").map(x=>x.attendance_date));
        const unpaidLeaveRows=approvedLeaveRows.filter(x=>!x.is_paid);
        const unpaidLeaveDays=unpaidLeaveRows.reduce((n,x)=>n+Number(x.requested_days||0),0);
        const unpaidAbsenceDates=new Set<string>([...unpaidAlphaDates,...unpaidPermissionDates,...Array.from(plantOneUnpaidAbsenceDates)]);
        const unpaidAbsenceDays=unpaidAbsenceDates.size;
        const approvedLeaveDays=approvedLeaveDates.size;
        
        const payrollHold=false;
        const unresolvedPayableDates=new Set<string>(unresolvedScheduleDates);
        const verifiedPresentDates=new Set<string>(attendanceReconciliation.payableDates);
        if(attendanceReconciliation.mismatchedPresentDates.length)issues.push(attendanceReconciliation.mismatchedPresentDates.length+" absensi HADIR terverifikasi tidak memiliki jadwal SCHEDULED yang cocok pada tanggalnya; tidak dibayar otomatis dan perlu audit jadwal/relasi tanggal.");
        if(incompleteVerifiedPresentDates.length)issues.push(incompleteVerifiedPresentDates.length+" absensi HADIR terverifikasi memiliki scan atau durasi efektif tidak valid; tidak dihitung sebagai hari hadir dan perlu koreksi HRD.");
        const paidExceptionDates=new Set<string>([...Array.from(plantOneDecisionMap.entries()).filter(([,v])=>v==="PAID_ABSENCE").map(([date])=>date)]);
        const payableDailyDates=new Set<string>([...Array.from(verifiedPresentDates),...Array.from(paidExceptionDates),...Array.from(verifiedAccidentDates)]);
        const payableDays=comp?.pay_type==="DAILY"?Math.max(0,payableDailyDates.size-unpaidAbsenceDays):0;
        if(unresolvedScheduleDates.length)issues.push(unresolvedScheduleDates.length+" hari kerja terjadwal belum terverifikasi/terselesaikan; nominal upah adalah sementara dan payroll final tetap diblokir sampai HRD menyelesaikannya.");
        const basePay=comp?.pay_type==="DAILY"&&scheduledDays>0&&Number(comp.daily_rate||0)>0?Number(comp.daily_rate||0)*payableDays:null;
        if(comp?.pay_type==="DAILY"&&scheduledDays===0)issues.push("Jadwal kerja SCHEDULED tidak ditemukan untuk periode ini; gaji harian ditahan sampai jadwal kerja dilengkapi.");
        if(comp?.pay_type==="DAILY"&&unpaidAbsenceDays>scheduledDays)issues.push("Jumlah hari tidak dibayar melebihi hari kerja terjadwal; periksa data absensi dan cuti.");
        const monthlySalary=comp?.pay_type==="MONTHLY"?Number(comp.monthly_salary||0):null;
        const prorataDays=comp?.pay_type==="MONTHLY"?Number(comp.monthly_prorata_days||salaryDefaultDays):0;
        const effectiveStart=comp&&comp.effective_from>currentPeriod.start_date?comp.effective_from:currentPeriod.start_date;
        const effectiveEnd=comp?.effective_to&&comp.effective_to<previewCutoffDate?comp.effective_to:previewCutoffDate;
        const periodStartDate=new Date(currentPeriod.start_date+"T00:00:00");
        const periodEndDate=new Date(currentPeriod.end_date+"T00:00:00");
        const activeStartDate=new Date(effectiveStart+"T00:00:00");
        const activeEndDate=new Date(effectiveEnd+"T00:00:00");
        const activeCalendarDays=Math.max(0,Math.round((activeEndDate.getTime()-activeStartDate.getTime())/86400000)+1);
        const periodCalendarDays=Math.max(1,Math.round((periodEndDate.getTime()-periodStartDate.getTime())/86400000)+1);
        const monthlyPartial=!!comp&&comp.pay_type==="MONTHLY"&&(effectiveStart>currentPeriod.start_date||!!comp.effective_to&&comp.effective_to<currentPeriod.end_date);
        const monthlyPay=monthlySalary===null?null:monthlyPartial&&prorataDays>0?monthlySalary/ prorataDays * Math.min(prorataDays,activeCalendarDays):monthlyPartial?null:monthlySalary;
        if(monthlyPartial&&prorataDays<=0)issues.push("Kompensasi bulanan berubah di tengah periode, tetapi dasar prorata 22/25 hari tidak tersedia.");
        if(monthlyPartial&&activeCalendarDays>prorataDays)issues.push("Hari kalender efektif melebihi basis prorata 22/25; prorata bulanan perlu pemeriksaan HRD.");
        const resolvedBasePay=basePay??monthlyPay;
        const overtimePolicy=overtimeVersion?.overtime_policy||{};
        const employeeOvertimeRows=(overtimeRows||[]).filter((row:any)=>row.employee_id===employee.id);
        const overlapsPayrollPeriod=(row:any)=> {
          const start=new Date(row.start_at).getTime();
          const end=new Date(row.end_at).getTime();
          const periodStart=new Date(currentPeriod.start_date+"T00:00:00+07:00").getTime();
          const periodEnd=new Date(previewCutoffDate+"T23:59:59+07:00").getTime();
          return start<=periodEnd&&end>=periodStart;
        };
        const employeePeriodOvertime=employeeOvertimeRows.filter(overlapsPayrollPeriod);
        const overtimeCrossesPayrollBoundary=employeePeriodOvertime.some((row:any)=>{
          const startDate=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(row.start_at));
          const endDate=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(row.end_at));
          return startDate<currentPeriod.start_date||endDate>currentPeriod.end_date;
        });
        const overtimeMinutes=resolveApprovedOvertimeMinutes(employeePeriodOvertime);
        const positionValue=employee.positions;
        const positionName=String(Array.isArray(positionValue)?positionValue[0]?.name||"":positionValue?.name||"").trim().toLowerCase();
        const isOvertimeExcluded=Array.isArray(overtimePolicy.excluded_positions)&&overtimePolicy.excluded_positions.some((item:any)=>
          (item.name&&String(item.name).trim().toLowerCase()===employee.full_name.trim().toLowerCase())||
          (item.position&&String(item.position).trim().toLowerCase()===positionName)
        );
        const overtimePolicyReady=overtimeVersion?.status==="APPROVED"&&overtimePolicy.method==="HOURLY"&&overtimePolicy.company_policy_confirmed===true;
        const transportItem=items.find(x=>x.code==="TUNJ_TRANSPORT"&&x.type==="EARNING"&&x.method==="FIXED");


        let overtimeAmount:number|null=0;
        let overtimeStatus:"KNOWN"|"PENDING"|"NOT_APPLICABLE"=overtimeMinutes>0?"PENDING":"NOT_APPLICABLE";
        if(overtimeMinutes>0){
          if(overtimeCrossesPayrollBoundary){overtimeAmount=null;overtimeStatus="PENDING";issues.push("Terdapat lembur yang melewati batas periode payroll. HRD harus menetapkan periode pembebanan sebelum nominal dapat difinalisasi; sistem tidak membagi atau membayar lembur dua kali.");}
          else if(isOvertimeExcluded){overtimeAmount=null;overtimeStatus="PENDING";issues.push("Karyawan tercantum dalam daftar kandidat pengecualian lembur; HRD perlu memvalidasi kelayakan dan dasar penerapannya.");}
          else if(overtimePolicyReady&&comp){
            const settings=comp.pay_type==="DAILY"?overtimePolicy.daily:overtimePolicy.monthly;
            const divisor=Number(settings?.divisor||overtimePolicy.divisor||0);
            const factor=Number(settings?.factor||0);
            const dailyBase=settings?.base;
            const basicWage=comp.pay_type==="DAILY"?(dailyBase==="BASIC_X_25"?Number(comp.daily_rate||0)*25:dailyBase==="BASIC_X_26"?Number(comp.daily_rate||0)*26:0):Number(comp.monthly_salary||0);
            if(divisor>0&&factor>0&&basicWage>0&&Number.isFinite(overtimeMinutes)){overtimeAmount=(overtimeMinutes/60)*(basicWage/divisor)*factor;overtimeStatus="KNOWN";}
            else{overtimeAmount=null;overtimeStatus="PENDING";issues.push("Kebijakan lembur APPROVED belum menyediakan divisor, faktor, atau dasar upah yang valid; nominal tidak direka.");}
          }else{overtimeAmount=null;overtimeStatus="PENDING";issues.push("Ada lembur APPROVED, tetapi kebijakan tarif per jam belum APPROVED/terkonfirmasi dengan parameter lengkap.");}
        }

        const transportAssignmentDetail=transportAssignmentAmbiguous
          ?"Terdapat lebih dari satu penetapan tunjangan transport pada tanggal efektif yang sama; periksa penetapan HRD."
          :selectedTransportAssignment?"Penetapan transport aktif sejak "+selectedTransportAssignment.effective_from+".":"Tidak ada penetapan transport aktif untuk periode ini.";
        const transportDistance=employee.transport_distance_km===null||employee.transport_distance_km===undefined?null:Number(employee.transport_distance_km);
        const departmentValue=Array.isArray(employee.departments)?employee.departments[0]?.name:employee.departments?.name;
        const normalizedPosition=String(Array.isArray(employee.positions)?employee.positions[0]?.name||"":employee.positions?.name||"").trim().toUpperCase().replace(/\\s+/g," ");
        const normalizedDepartment=String(departmentValue||"").trim().toUpperCase().replace(/\\s+/g," ");
        const normalizedPlacement=String(employee.placement||"").trim().toUpperCase().replace(/\\s+/g," ");
        const isHeadOfProduction=normalizedPosition.includes("KEPALA PRODUKSI");
        const isPlant1HeadOfProduction=normalizedPlacement.includes("PLANT 1")
          && isHeadOfProduction
          && (normalizedDepartment.includes("MANAJEMEN") || normalizedDepartment.includes("MANAGEMENT"));
        const transportEligibility=resolvePtAppTransportEligibility(employee.placement,comp?.pay_type,isPlant1HeadOfProduction,transportDistance);
        const isDailyPayroll=comp?.pay_type==="DAILY";
        const isMonthlyPayroll=comp?.pay_type==="MONTHLY";
        let transportAmount:number|null=0;
        let transportStatus:"KNOWN"|"PENDING"|"NOT_APPLICABLE"=transportItem?"PENDING":"NOT_APPLICABLE";
        let transportDetail=transportAssignmentAmbiguous?transportAssignmentDetail:transportItem?"Penetapan nominal transport tersedia.":transportAssignmentDetail;
        if(transportAssignmentAmbiguous){
          transportAmount=null;transportStatus="PENDING";transportDetail=transportAssignmentDetail;
        }else if(transportEligibility.status==="NOT_APPLICABLE"){
          transportAmount=0;transportStatus="NOT_APPLICABLE";transportDetail=transportEligibility.reason;
        }else if(transportEligibility.status==="PENDING"){
          transportAmount=null;transportStatus="PENDING";transportDetail="Kategori penggajian belum tersedia untuk menentukan transport.";
        }else if(transportEligibility.status==="DAILY"&&isDailyPayroll){
          const distanceRate=resolvePtAppDailyTransportRate(transportDistance);
          if(distanceRate.status!=="KNOWN"){
            transportAmount=null;transportStatus="PENDING";transportDetail=distanceRate.reason||"Jarak rumah karyawan belum tersedia atau tidak valid.";
          }else{
            const eligibleDays=Math.max(0,presentDays-(Array.from(verifiedAccidentDates).filter(date=>verifiedPresentDates.has(date)).length));
            const dailyTransportRate=distanceRate.rate!;
            transportAmount=calculateDailyTransport(dailyTransportRate,eligibleDays).amount;
            transportStatus="KNOWN";
            transportDetail="Transport harian: "+eligibleDays+" hari masuk terverifikasi × Rp "+dailyTransportRate.toLocaleString("id-ID")+"/hari (jarak "+transportDistance+" km). Tidak menggunakan prorata bulanan.";
          }
        }else if(transportEligibility.status==="MONTHLY"&&isMonthlyPayroll&&transportItem){
          // The Plant 1 Head of Production exception follows the confirmed company rule:
          // monthly transport uses a 25-day denominator. Other employees keep the existing
          // policy denominator so this exception does not alter general payroll settings.
          const transportPolicySettings=effectivePolicySet.bySection.transport?.transport_settings||effectivePolicySet.bySection.transport?.settings||{};
          const configuredBasis=Number(transportPolicySettings.monthly_prorata_days||transportPolicySettings.monthly_prorata_basis_days||22);
          const basis=isPlant1HeadOfProduction?25:([20,22,25].includes(configuredBasis)?configuredBasis:22);
          const eligibleDays=Math.max(0,presentDays-approvedPaidLeaveDays);
          if(!Number.isFinite(Number(transportItem.amount))||Number(transportItem.amount)<0){
            transportAmount=null;transportStatus="PENDING";transportDetail="Nominal transport bulanan tidak valid.";
          }else{
            transportAmount=calculateMonthlyProrata(Number(transportItem.amount),basis,eligibleDays).amount;
            transportStatus="KNOWN";
            transportDetail="Transport bulanan: Rp "+Number(transportItem.amount).toLocaleString("id-ID")+" ÷ "+basis+" × "+eligibleDays+" hari eligible terverifikasi.";
          }
        }else if(transportEligibility.status==="MONTHLY"&&isMonthlyPayroll&&!transportItem){
          transportAmount=null;transportStatus="PENDING";transportDetail=transportAssignmentDetail;
        }else if(transportEligibility.status==="DAILY"&&!isDailyPayroll){
          transportAmount=0;transportStatus="NOT_APPLICABLE";transportDetail="Transport harian tidak berlaku untuk kategori penggajian bulanan.";
        }else{
          transportAmount=null;transportStatus="PENDING";transportDetail="Kategori transport dan penggajian tidak konsisten; perlu pemeriksaan HRD.";
        }
        if(transportStatus==="PENDING")issues.push("Tunjangan transport: "+transportDetail);


        const holidayTransportEnabled=transportPolicySettings.transport_holiday_work_paid!==false&&transportPolicySettings.holiday_work_transport_enabled!==false;
        const holidayOvertimeEligible=holidayTransportEnabled?holidayOvertimeDates.filter(date=>!excludedAllowanceDates.has(date)):[];
        let holidayOvertimeTransportAmount=0;
        let holidayOvertimeTransportDetail="Tidak ada lembur hari libur APPROVED yang memenuhi syarat transport.";
        if(holidayOvertimeEligible.length){
          if(transportEligibility.status==="NOT_APPLICABLE"){
            holidayOvertimeTransportDetail="Dikecualikan oleh kebijakan penempatan: "+transportEligibility.reason;
          }else if(transportEligibility.status==="PENDING"){
            holidayOvertimeTransportDetail="Penempatan atau kategori penggajian belum cukup untuk menentukan transport lembur hari libur.";
            issues.push(holidayOvertimeTransportDetail);
          }else if(transportEligibility.status==="DAILY"&&isDailyPayroll){
            const distanceRate=resolvePtAppDailyTransportRate(transportDistance);
            if(distanceRate.status!=="KNOWN"){
              holidayOvertimeTransportDetail=distanceRate.reason||"Jarak karyawan belum valid untuk tarif transport lembur.";
              issues.push("Transport lembur hari libur: "+holidayOvertimeTransportDetail);
            }else{
              holidayOvertimeTransportAmount=calculateDailyTransport(distanceRate.rate!,holidayOvertimeEligible.length).amount;
              holidayOvertimeTransportDetail=holidayOvertimeEligible.length+" tanggal lembur hari libur APPROVED × Rp "+distanceRate.rate!.toLocaleString("id-ID")+"/hari berdasarkan jarak "+transportDistance+" km.";
            }
          }else if(transportEligibility.status==="MONTHLY"&&isMonthlyPayroll&&transportItem){
            const employeeTransportBasis=Number(comp?.monthly_prorata_days||0);
            const configuredBasis=Number(transportPolicySettings.monthly_prorata_days||transportPolicySettings.monthly_prorata_basis_days||transportPolicySettings.monthly_prorata?.replace?.(/\\D/g,"")||0);
            const basis=isPlant1HeadOfProduction?25:[20,22,25].includes(employeeTransportBasis)?employeeTransportBasis:[20,22,25].includes(configuredBasis)?configuredBasis:NaN;
            if(!Number.isFinite(Number(transportItem.amount))||Number(transportItem.amount)<0){
              holidayOvertimeTransportDetail="Nominal transport bulanan tidak valid untuk hitungan tambahan lembur.";
              issues.push(holidayOvertimeTransportDetail);
            }else if(![20,22,25].includes(basis)){
              holidayOvertimeTransportDetail="Basis prorata transport Manajemen tidak ditemukan pada kompensasi atau kebijakan efektif. Tambahan transport hari libur ditahan agar tidak menggunakan basis default yang salah.";
              issues.push(holidayOvertimeTransportDetail);
            }else{
              holidayOvertimeTransportAmount=calculateMonthlyProrata(Number(transportItem.amount),basis,holidayOvertimeEligible.length).amount;
              holidayOvertimeTransportDetail="Transport bulanan Rp "+Number(transportItem.amount).toLocaleString("id-ID")+" ÷ "+basis+" × "+holidayOvertimeEligible.length+" tanggal lembur hari libur APPROVED.";
            }
          }else{
            holidayOvertimeTransportDetail="Jenis penggajian tidak sesuai dengan kebijakan transport lembur hari libur.";
            issues.push(holidayOvertimeTransportDetail);
          }
        }


        const transportAssignmentDetail=transportAssignmentAmbiguous
          ?"Terdapat lebih dari satu penetapan tunjangan transport pada tanggal efektif yang sama; periksa penetapan HRD."
          :selectedTransportAssignment?"Penetapan transport aktif sejak "+selectedTransportAssignment.effective_from+".":"Tidak ada penetapan transport aktif untuk periode ini.";
        const transportDistance=employee.transport_distance_km===null||employee.transport_distance_km===undefined?null:Number(employee.transport_distance_km);
        const departmentValue=Array.isArray(employee.departments)?employee.departments[0]?.name:employee.departments?.name;
        const normalizedPosition=String(Array.isArray(employee.positions)?employee.positions[0]?.name||"":employee.positions?.name||"").trim().toUpperCase().replace(/\\s+/g," ");
        const normalizedDepartment=String(departmentValue||"").trim().toUpperCase().replace(/\\s+/g," ");
        const normalizedPlacement=String(employee.placement||"").trim().toUpperCase().replace(/\\s+/g," ");
        const isHeadOfProduction=normalizedPosition.includes("KEPALA PRODUKSI");
        const isPlant1HeadOfProduction=normalizedPlacement.includes("PLANT 1")
          && isHeadOfProduction
          && (normalizedDepartment.includes("MANAJEMEN") || normalizedDepartment.includes("MANAGEMENT"));
        const transportEligibility=resolvePtAppTransportEligibility(employee.placement,comp?.pay_type,isPlant1HeadOfProduction,transportDistance);
        const isDailyPayroll=comp?.pay_type==="DAILY";
        const isMonthlyPayroll=comp?.pay_type==="MONTHLY";
        let transportAmount:number|null=0;
        let transportStatus:"KNOWN"|"PENDING"|"NOT_APPLICABLE"=transportItem?"PENDING":"NOT_APPLICABLE";
        let transportDetail=transportAssignmentAmbiguous?transportAssignmentDetail:transportItem?"Penetapan nominal transport tersedia.":transportAssignmentDetail;
        if(transportAssignmentAmbiguous){
          transportAmount=null;transportStatus="PENDING";transportDetail=transportAssignmentDetail;
        }else if(transportEligibility.status==="NOT_APPLICABLE"){
          transportAmount=0;transportStatus="NOT_APPLICABLE";transportDetail=transportEligibility.reason;
        }else if(transportEligibility.status==="PENDING"){
          transportAmount=null;transportStatus="PENDING";transportDetail="Kategori penggajian belum tersedia untuk menentukan transport.";
        }else if(transportEligibility.status==="DAILY"&&isDailyPayroll){
          const distanceRate=resolvePtAppDailyTransportRate(transportDistance);
          if(distanceRate.status!=="KNOWN"){
            transportAmount=null;transportStatus="PENDING";transportDetail=distanceRate.reason||"Jarak rumah karyawan belum tersedia atau tidak valid.";
          }else{
            const eligibleDays=Math.max(0,presentDays-(Array.from(verifiedAccidentDates).filter(date=>verifiedPresentDates.has(date)).length));
            const dailyTransportRate=distanceRate.rate!;
            transportAmount=calculateDailyTransport(dailyTransportRate,eligibleDays).amount;
            transportStatus="KNOWN";
            transportDetail="Transport harian: "+eligibleDays+" hari masuk terverifikasi × Rp "+dailyTransportRate.toLocaleString("id-ID")+"/hari (jarak "+transportDistance+" km). Tidak menggunakan prorata bulanan.";
          }
        }else if(transportEligibility.status==="MONTHLY"&&isMonthlyPayroll&&transportItem){
          // The Plant 1 Head of Production exception follows the confirmed company rule:
          // monthly transport uses a 25-day denominator. Other employees keep the existing
          // policy denominator so this exception does not alter general payroll settings.
          const transportPolicySettings=effectivePolicySet.bySection.transport?.transport_settings||effectivePolicySet.bySection.transport?.settings||{};
          const configuredBasis=Number(transportPolicySettings.monthly_prorata_days||transportPolicySettings.monthly_prorata_basis_days||22);
          const basis=isPlant1HeadOfProduction?25:([20,22,25].includes(configuredBasis)?configuredBasis:22);
          const eligibleDays=Math.max(0,presentDays-approvedPaidLeaveDays);
          if(!Number.isFinite(Number(transportItem.amount))||Number(transportItem.amount)<0){
            transportAmount=null;transportStatus="PENDING";transportDetail="Nominal transport bulanan tidak valid.";
          }else{
            transportAmount=calculateMonthlyProrata(Number(transportItem.amount),basis,eligibleDays).amount;
            transportStatus="KNOWN";
            transportDetail="Transport bulanan: Rp "+Number(transportItem.amount).toLocaleString("id-ID")+" ÷ "+basis+" × "+eligibleDays+" hari eligible terverifikasi.";
          }
        }else if(transportEligibility.status==="MONTHLY"&&isMonthlyPayroll&&!transportItem){
          transportAmount=null;transportStatus="PENDING";transportDetail=transportAssignmentDetail;
        }else if(transportEligibility.status==="DAILY"&&!isDailyPayroll){
          transportAmount=0;transportStatus="NOT_APPLICABLE";transportDetail="Transport harian tidak berlaku untuk kategori penggajian bulanan.";
        }else{
          transportAmount=null;transportStatus="PENDING";transportDetail="Kategori transport dan penggajian tidak konsisten; perlu pemeriksaan HRD.";
        }
        if(transportStatus==="PENDING")issues.push("Tunjangan transport: "+transportDetail);
        const bpjsSettings=bpjsVersion?.bpjs_settings||{};
        const bpjsAssignmentsForEmployee=assigned.filter(x=>{
          const component=components.find(c=>c.id===x.salary_component_id);
          return component?.component_type==="DEDUCTION"&&component.code.startsWith("BPJS_");
        });
        const bpjsFixedItems=items.filter(x=>x.type==="DEDUCTION"&&x.code.startsWith("BPJS_")&&x.method==="FIXED");
        const bpjsEffectiveAssignments=bpjsAssignmentsForEmployee.map(assignment=>{
          const component=components.find(c=>c.id===assignment.salary_component_id);
          return {assignment,component};
        }).filter((entry):entry is {assignment:EmployeeComponent;component:Component}=>!!entry.component);
        const bpjsDuplicateCodes=new Set<string>();
        const bpjsUniqueAssignments=bpjsEffectiveAssignments.filter(entry=>{
          const duplicates=bpjsEffectiveAssignments.filter(other=>other.component.id===entry.component.id);
          if(duplicates.length>1)bpjsDuplicateCodes.add(entry.component.code);
          return duplicates.length===1;
        });
        let bpjsHealthAmount=0;
        let bpjsEmploymentAmount=0;
        let bpjsStatus:"KNOWN"|"PENDING"="KNOWN";
        const fixedBpjsAssignments=bpjsUniqueAssignments.filter(entry=>entry.component.calculation_method==="FIXED");
        const fixedHealthResult=calculateBpjsFixedAssignment(fixedBpjsAssignments.filter(entry=>entry.component.code==="BPJS_KESEHATAN").map(({assignment,component})=>({
          component_code:component.code,amount:assignment.amount,calculation_method:component.calculation_method,effective_from:assignment.effective_from
        })));
        const fixedEmploymentResult=calculateBpjsFixedAssignment(fixedBpjsAssignments.filter(entry=>entry.component.code==="BPJS_KETENAGAKERJAAN").map(({assignment,component})=>({
          component_code:component.code,amount:assignment.amount,calculation_method:component.calculation_method,effective_from:assignment.effective_from
        })));
        if(fixedHealthResult.status==="KNOWN")bpjsHealthAmount=Number(fixedHealthResult.amount||0);
        else if(fixedBpjsAssignments.some(entry=>entry.component.code==="BPJS_KESEHATAN")){bpjsStatus="PENDING";issues.push("BPJS Kesehatan: "+fixedHealthResult.reason);}
        if(fixedEmploymentResult.status==="KNOWN")bpjsEmploymentAmount=Number(fixedEmploymentResult.amount||0);
        else if(fixedBpjsAssignments.some(entry=>entry.component.code==="BPJS_KETENAGAKERJAAN")){bpjsStatus="PENDING";issues.push("BPJS Ketenagakerjaan: "+fixedEmploymentResult.reason);}
        for(const {assignment,component} of bpjsUniqueAssignments){
          if(component.calculation_method==="FIXED")continue;
          if(component.calculation_method==="PERCENTAGE"){
            const basisSetting=component.code==="BPJS_KESEHATAN"?bpjsSettings.health:bpjsSettings.employment;
            const policyIsApproved=bpjsVersion?.status==="APPROVED";
            if(!policyIsApproved||!basisSetting?.wage_base||resolvedBasePay===null){
              bpjsStatus="PENDING";
              issues.push(component.name+": persentase tersimpan, tetapi dasar upah atau kebijakan BPJS APPROVED belum tersedia.");
              continue;
            }
            const wageBase=basisSetting.wage_base==="BASIC_PLUS_FIXED"?resolvedBasePay+roleAllowance:resolvedBasePay;
            if(component.code==="BPJS_KESEHATAN"){
              const cap=Number(basisSetting.monthly_wage_cap||0);
              bpjsHealthAmount+=(cap>0?Math.min(wageBase,cap):wageBase)*Number(assignment.amount||0)/100;
            }else{
              bpjsEmploymentAmount+=wageBase*Number(assignment.amount||0)/100;
            }
            continue;
          }
          bpjsStatus="PENDING";
          issues.push(component.name+": metode perhitungan tidak dikenal.");
        }
        if(bpjsDuplicateCodes.size){
          bpjsStatus="PENDING";
          issues.push("Terdapat penetapan BPJS ganda: "+Array.from(bpjsDuplicateCodes).join(", ")+". Rekonsiliasi tanggal efektif terlebih dahulu.");
        }
        const bpjsAmount=bpjsHealthAmount+bpjsEmploymentAmount;
        const bpjsHealthAssigned=bpjsAssignmentsForEmployee.some(entry=>components.find(c=>c.id===entry.salary_component_id)?.code==="BPJS_KESEHATAN");
        const bpjsEmploymentAssigned=bpjsAssignmentsForEmployee.some(entry=>components.find(c=>c.id===entry.salary_component_id)?.code==="BPJS_KETENAGAKERJAAN");
        const unresolvedPercentageItems=items.filter(x=>x.method==="PERCENTAGE"&&!x.code.startsWith("BPJS_"));
        const fixedNonBpjsDeductions=fixedDeductions-bpjsFixedItems.reduce((sum,x)=>sum+x.amount,0);
        const unresolvedPercentage=unresolvedPercentageItems.length>0||bpjsStatus==="PENDING";
        const transportInGross=transportStatus==="KNOWN"?Number(transportAmount||0):0;
        const totalTransportInGross=transportInGross+holidayOvertimeTransportAmount;
        const grossKnown=basePay===null&&monthlyPay===null?null:(basePay??monthlyPay??0)+fixedEarnings+roleAllowance+totalTransportInGross+(overtimeStatus==="KNOWN"?Number(overtimeAmount||0):0);
        const netKnown=grossKnown===null||unresolvedPercentage||overtimeStatus==="PENDING"||transportStatus==="PENDING"?null:grossKnown-fixedDeductions-(bpjsAmount-bpjsFixedItems.reduce((sum,x)=>sum+x.amount,0));
        if(manualDeductionRows.length)issues.push(manualDeductionRows.length+" catatan potongan manual termasuk dalam komponen potongan tetap.");
        if(transportStatus==="PENDING")issues.push("Komponen transport belum dapat difinalisasi; lihat rincian transport dan alasan validasi.");
        const previousPayroll=previousPayrollByEmployee.get(employee.id);
        const currentNet=netKnown;
        const blockers:string[]=[];
        if(lateDispensation.unverifiedCount>0)blockers.push(lateDispensation.unverifiedCount+" keterlambatan setelah pukul 09.00 belum diverifikasi HRD.");
        if(lateDispensation.pendingCount>0)blockers.push(lateDispensation.pendingCount+" pengajuan dispensasi keterlambatan masih menunggu keputusan HRD.");
        if(lateDispensation.deductionRequiredCount>0)blockers.push(lateDispensation.deductionRequiredCount+" keterlambatan setelah pukul 09.00 memerlukan potongan 1 jam, tetapi formula nominal resmi belum tersedia. Payroll ditahan sampai kebijakan nominal potongan ditetapkan dan dicatat.");
        if(roleAllowanceAmbiguous)blockers.push("Record Tunjangan Jabatan pada tanggal efektif terbaru tidak unik; periksa ID record sumber.");
        if(matchingCompensations.length!==1)blockers.push(matchingCompensations.length===0?"Kompensasi tidak ditemukan pada periode.":"Riwayat kompensasi bertumpang tindih.");

        if(scheduledDaysRaw===0)blockers.push("Jadwal kerja SCHEDULED tidak ditemukan pada periode.");
        if(unresolvedScheduleDates.length)issues.push(unresolvedScheduleDates.length+" hari kerja belum memiliki absensi terverifikasi atau keputusan pengecualian.");
        if(offScheduleConflicts>0)blockers.push(offScheduleConflicts+" konflik jadwal OFF dan absensi.");
        if(comp?.pay_type==="DAILY"&&verifiedAttendanceRows.length===0&&paidSkdDays===0&&workAccidentDays===0)blockers.push("Tidak ada hari hadir/pengecualian berbayar terverifikasi.");
        if(comp?.pay_type==="DAILY"&&unpaidAbsenceDays>scheduledDays)blockers.push("Hari tidak dibayar melebihi hari kerja terjadwal.");
        if(overlappingLeaveDays>0)blockers.push("Cuti/izin melintasi batas periode dan perlu rekonsiliasi.");
        for(const category of ["ALPHA","SICK","PERMISSION","PAID_LEAVE","UNPAID_LEAVE"]){if(!absencePolicy[category]||absencePolicy[category]==="UNCONFIGURED")blockers.push("Kebijakan ketidakhadiran "+category+" belum ditetapkan.");}
        if(approvedLeave.length&&!isPkwtt)blockers.push("Perlakuan cuti berbayar non-PKWTT belum dikonfirmasi.");
        if(overtimeStatus==="PENDING")blockers.push("Perhitungan lembur belum tervalidasi.");
        if(bpjsStatus==="PENDING")blockers.push("Perhitungan BPJS belum tervalidasi.");
        if(unresolvedPercentage)blockers.push("Ada komponen persentase tanpa dasar perhitungan tervalidasi.");
        if(transportStatus==="PENDING")blockers.push("Tunjangan transport belum tervalidasi: "+transportDetail);
        if(monthlyPartial&&prorataDays<=0)blockers.push("Dasar prorata periode parsial tidak tersedia.");
        if(monthlyPartial&&activeCalendarDays>prorataDays)blockers.push("Hari kalender efektif melebihi dasar prorata 22/25.");
        if(grossKnown===null||currentNet===null)blockers.push("Bruto atau netto belum dapat dihitung.");
        return {employee,compensation:comp,items,offDays,scheduledDays,unpaidAbsenceDays,presentDays,lateMinutes,payableDays,unresolvedDays:unresolvedScheduleDates.length,paidSkdDays,workAccidentDays,unpaidSkdDays,workAccidentDates:Array.from(workAccidentDates),excludedAllowanceDates:Array.from(excludedAllowanceDates),basePay:resolvedBasePay,fixedEarnings,fixedDeductions,transportAmount,transportStatus,transportDetail,holidayOvertimeTransportAmount,holidayOvertimeTransportDays:holidayOvertimeEligible.length,holidayOvertimeTransportDetail,overtimeMinutes,overtimeAmount,overtimeStatus,bpjsHealthAmount,bpjsEmploymentAmount,bpjsHealthAssigned,bpjsEmploymentAssigned,bpjsAmount,bpjsStatus,previousNet:previousPayroll?previousPayroll.net:null,netDelta:previousPayroll&&currentNet!==null?currentNet-previousPayroll.net:null,grossKnown,deductionKnown:fixedDeductions+(bpjsAmount-bpjsFixedItems.reduce((sum,x)=>sum+x.amount,0)),netKnown:currentNet,lateDispensation,issues,blockers};
      }));
      setPreviewEmployees(rows);setPreviewOpen(true);setPreviewPolicySet(effectivePolicySet);
      const auditRows=rows.flatMap(row=>[
        {employee:row.employee,category:"Gaji pokok",component:row.compensation?.pay_type==="DAILY"?"Tarif harian × hari dibayar":"Gaji bulanan/prorata",amount:row.basePay,status:row.unresolvedDays>0?"PENDING" as const:row.basePay!==null?"KNOWN" as const:"PENDING" as const,detail:row.compensation?.pay_type==="DAILY"?row.scheduledDays+" hari kerja terjadwal; "+row.payableDays+" hari dibayar dari absensi/pengecualian valid. "+(row.unresolvedDays?row.unresolvedDays+" hari belum terverifikasi; nominal sementara.":""):row.compensation?.pay_type==="MONTHLY"?"Gaji bulanan dan prorata parsial berdasarkan tanggal efektif serta basis 22/25 hari.":"Kalkulasi gaji belum tersedia."},
        {employee:row.employee,category:"Absensi",component:"Hadir "+row.presentDays+" hari · Terlambat "+row.lateMinutes+" menit",amount:null,status:row.unresolvedDays===0?"KNOWN" as const:"PENDING" as const,detail:row.unresolvedDays===0?"Data jadwal dan absensi terverifikasi/pengecualian terselesaikan.":row.unresolvedDays+" hari jadwal belum terverifikasi; hanya nominal hari terverifikasi yang ditampilkan dan proses final tetap ditahan."},
        ...row.items.filter(item=>item.code!=="TUNJ_TRANSPORT").map(item=>({employee:row.employee,category:item.type==="EARNING"?"Tunjangan/penghasilan":"Potongan",component:item.name,amount:item.method==="FIXED"?item.amount:null,status:item.method==="FIXED"?"KNOWN" as const:"PENDING" as const,detail:item.method==="FIXED"?"Nominal konfigurasi tersedia; perlu rekonsiliasi tanggal efektif.":"Komponen persentase memerlukan dasar hitung."})),

        [{employee:row.employee,category:"Transport",component:"Transport Reguler",amount:row.transportStatus==="NOT_APPLICABLE"?0:row.transportStatus==="KNOWN"?row.transportAmount:null,status:row.transportStatus==="NOT_APPLICABLE"?"EXCLUDED" as const:row.transportStatus==="KNOWN"?"KNOWN" as const:"PENDING" as const,detail:row.transportDetail},{employee:row.employee,category:"Transport",component:"Transport Lembur Hari Libur",amount:row.holidayOvertimeTransportAmount,status:"KNOWN" as const,detail:row.holidayOvertimeTransportDetail+" Eligible: "+row.holidayOvertimeTransportDays+" hari."}],
         {employee:row.employee,category:"Lembur",component:"Lembur disetujui ("+(row.overtimeMinutes/60).toLocaleString("id-ID",{maximumFractionDigits:2})+" jam)",amount:row.overtimeStatus==="KNOWN"?row.overtimeAmount:null,status:row.overtimeStatus==="NOT_APPLICABLE"?"EXCLUDED" as const:row.overtimeStatus,detail:row.overtimeStatus==="KNOWN"?"Jam disetujui × tarif dasar per jam × faktor pada kebijakan lembur APPROVED.":"Kebijakan lembur belum siap/terkonfirmasi atau daftar kandidat pengecualian perlu diperiksa HRD."},
         ...(row.bpjsHealthAssigned?[{employee:row.employee,category:"BPJS",component:"Potongan BPJS Kesehatan",amount:row.bpjsStatus==="KNOWN"?row.bpjsHealthAmount:null,status:row.bpjsStatus,detail:row.bpjsStatus==="KNOWN"?"Bagian iuran karyawan sesuai penetapan BPJS Kesehatan.":"Penetapan BPJS Kesehatan perlu validasi."}]:[]),
         ...(row.bpjsEmploymentAssigned?[{employee:row.employee,category:"BPJS",component:"Potongan BPJS Ketenagakerjaan",amount:row.bpjsStatus==="KNOWN"?row.bpjsEmploymentAmount:null,status:row.bpjsStatus,detail:row.bpjsStatus==="KNOWN"?"Bagian iuran karyawan sesuai penetapan BPJS Ketenagakerjaan.":"Penetapan BPJS Ketenagakerjaan perlu validasi."}]:[]),
        {employee:row.employee,category:"Pajak",component:"PPh 21",amount:0,status:"EXCLUDED" as const,detail:"Dikecualikan sesuai kebijakan perusahaan."},
        {employee:row.employee,category:"Potongan",component:"Potongan selain BPJS",amount:row.fixedDeductions,status:"KNOWN" as const,detail:"Nominal tetap yang tersimpan; perlu pemeriksaan periode efektif."},
        {employee:row.employee,category:"Dispensasi keterlambatan",component:row.lateDispensation.approvedCount+" disetujui · "+row.lateDispensation.pendingCount+" menunggu · "+row.lateDispensation.deductionRequiredCount+" potongan perlu rekonsiliasi",amount:null,status:row.lateDispensation.pendingCount>0||row.lateDispensation.unverifiedCount>0||row.lateDispensation.deductionRequiredCount>0?"PENDING" as const:"KNOWN" as const,detail:"Disetujui: bebas potongan 1 jam. Ditolak/tidak diajukan: potongan 1 jam berlaku. Nominal tidak dihitung otomatis karena formula resmi belum tersedia; payroll ditahan jika masih ada yang perlu direkonsiliasi."}
      ]);
      setPreviewAudit(auditRows);
      setPreviewReady(rows.length>0&&rows.length===employees.length&&rows.every(row=>row.blockers.length===0&&row.grossKnown!==null&&row.netKnown!==null)&&payrollReadiness);
      setNotice("Pratinjau memakai snapshot kebijakan APPROVED. PPh 21 tetap dikecualikan."+ (previousPayrollLabel?" Perbandingan selisih menggunakan "+previousPayrollLabel+".":" Belum ada payroll final sebelumnya sebagai pembanding.")+(previousWarning?" "+previousWarning:""));
    }catch(e){setError(errorText(e));}
    finally{setPreviewLoading(false);}
  }

  async function savePolicyDraft(){
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const version=policyVersions.reduce((n,v)=>Math.max(n,Number(v.version||0)),0)+1;
      const absenceSnapshot=policySection==="absence"?{...policyAbsence,SICK_PAID_DAYS_PER_MONTH:Number(sicknessPaidSkdLimit),SICK_LINK_TIME_MANAGEMENT:sicknessSkdLinkToTimeManagement,SICK_SOURCE:"sickness_records",WORK_ACCIDENT_TREATMENT:"PAID"}:policySection==="leave"?{leave_rules:policyLeaveRules,transport_deduction_pkwtt:policyLeaveTransportDeduction}:{};
      const transportSnapshot=policySection==="transport"?{monthly_enabled:policyTransportMonthly,monthly_employee_scope:transportMonthlyEmployeeType,monthly_prorata_basis:transportMonthlyProrataDays==="20"?"FIXED_20_DAYS":"FIXED_22_DAYS",monthly_prorata:"FIXED_"+transportMonthlyProrataDays,monthly_prorata_days:Number(transportMonthlyProrataDays),prorata_formula:"monthly_transport_amount / "+transportMonthlyProrataDays+" * eligible_days",prorata_component:"TUNJ_TRANSPORT",eligible_day_source:"VERIFIED_SCHEDULED_ATTENDANCE",exclude_no_attendance:true,exclude_sickness:true,exclude_leave:true,exclude_day_off:true,exclude_work_accident:true,daily_distance_enabled:transportDailyPolicy,distance_method:transportDistanceMethod,distance_tiers:[{min_km:0,max_km:9.9999,daily_amount:10000},{min_km:10,max_km:20,daily_amount:15000},{min_km:20.0001,max_km:null,daily_amount:20000}],no_attendance_pay:transportNoAttendanceDeduction,pkwtt_leave_reduces_transport:policyLeaveTransportDeduction,holiday_work_transport_paid:transportHolidayWorkPaid}:{monthly_prorata:true,distance_tiers:[{max_km:9.9999,daily_amount:10000},{max_km:20,daily_amount:15000},{max_km:null,daily_amount:20000}]};
      const bpjsSnapshot=policySection==="bpjs"?{health:{enabled:bpjsHealthEnabledCompany,wage_base:bpjsHealthWageBase,employer_rate:Number(bpjsHealthEmployerRate),employee_rate:Number(bpjsHealthEmployeeRate),monthly_wage_cap:Number(bpjsHealthWageCap)},employment:{wage_base:bpjsEmploymentWageBase,jht:{enabled:bpjsJhtEnabled,employer_rate:Number(bpjsJhtEmployerRate),employee_rate:Number(bpjsJhtEmployeeRate)},jp:{enabled:bpjsJpEnabled,employer_rate:Number(bpjsJpEmployerRate),employee_rate:Number(bpjsJpEmployeeRate),monthly_wage_cap:Number(bpjsJpWageCap)},jkk:{enabled:bpjsJkkEnabled,risk_class:bpjsJkkRiskClass,employer_rate:Number(bpjsJkkEmployerRate)},jkm:{enabled:bpjsJkmEnabled,employer_rate:Number(bpjsJkmEmployerRate)}}}:{status:"NOT_CONFIGURED"};
      const salarySnapshot=policySection==="salary"?{pay_basis:salaryPolicyBasis,period_start_day:29,period_end_day:28,payment_day:5,monthly_prorata:salaryPolicyProrata,monthly_prorata_days:Number(salaryDefaultProrataDays),monthly_prorata_scope:"EMPLOYEE_OVERRIDE_ALLOWED",default_effective_from:"2027-01-01"}:{pay_basis:salaryPolicyBasis,period_start_day:29,period_end_day:28,payment_day:5,monthly_prorata:salaryPolicyProrata};
      const notes=[policySection.toUpperCase(),policyNotes].filter(Boolean).join(" — ");
      const {error:e}=await db.from("payroll_calculation_policy_versions").insert({
        effective_from:policyEffectiveFrom,
        prorata_mode:"FIXED",
        absence_policy:absenceSnapshot,
        pkwtt_paid_leave:true,
        pkwtt_leave_reduces_transport:policySection==="leave"?policyLeaveTransportDeduction:policyTransportLeave,
        transport_rules:transportSnapshot,
        overtime_policy:policySection==="overtime"?{method:"HOURLY",formula_version:"APP_INTERNAL_BASE_PLUS_20_PERCENT",daily:{base:overtimeDailyBase,divisor:173,factor:1.2,formula:"((basic_pay * 25) / 173) + (0.2 * ((basic_pay * 25) / 173))"},monthly:{base:overtimeMonthlyBase,divisor:173,factor:1.2,formula:"(basic_pay / 173) + (0.2 * (basic_pay / 173))"},excluded_positions:overtimeExcludedPeople,approved_only:overtimePaidApprovedOnly,company_policy_confirmed:true,status:"PENDING_COMPANY_APPROVAL",formula_basis:"PT APP internal overtime calculation policy as provided by company"}:{method:"HOURLY",status:"NEEDS_APPROVAL"},
        rounding_policy:{method:policyRounding,unit:policyRounding==="NEAREST_1000"?1000:policyRounding==="NEAREST_100"||policyRounding==="UP_100"||policyRounding==="DOWN_100"?100:1},
        taxable_components:[],
        pph21_mode:"EXCLUDED",
        policy_section:policySection,
        salary_settings:salarySnapshot,
        bpjs_settings:bpjsSnapshot,
        status:"DRAFT",
        version,
        notes:notes||null,
        created_by:user.id
      });
      if(e)throw e;
      setNotice("Draft kebijakan "+policySection.toUpperCase()+" v"+version+" berhasil disimpan. Draft belum memengaruhi kalkulasi sebelum disetujui.");
      setPolicyEditOpen(false);
      await load();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  function openPolicyCorrection(v:any){
    setPolicyCorrectionTarget(v);
    setPolicyCorrectionDate(v.effective_from||"");
    setPolicyCorrectionReason("");
    setError("");setNotice("");
  }

  async function correctPolicyEffectiveDate(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!policyCorrectionTarget)return;
    if(!policyCorrectionDate||!policyCorrectionReason.trim()){setError("Tanggal efektif dan alasan koreksi wajib diisi.");return;}
    if(policyCorrectionDate===policyCorrectionTarget.effective_from){setError("Tanggal baru sama dengan tanggal efektif saat ini.");return;}
    if(!window.confirm("Koreksi tanggal efektif kebijakan "+String(policyCorrectionTarget.policy_section||"general").toUpperCase()+" v"+policyCorrectionTarget.version+" dari "+dateLabel(policyCorrectionTarget.effective_from)+" menjadi "+dateLabel(policyCorrectionDate)+"? Riwayat koreksi akan disimpan."))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const {error:correctionError}=await db.rpc("correct_payroll_policy_effective_date",{
        p_policy_version_id:policyCorrectionTarget.id,
        p_new_effective_from:policyCorrectionDate,
        p_reason:policyCorrectionReason.trim()
      });
      if(correctionError)throw correctionError;
      setPolicyCorrectionTarget(null);
      setPolicyCorrectionDate("");
      setPolicyCorrectionReason("");
      setNotice("Tanggal efektif kebijakan "+String(policyCorrectionTarget.policy_section||"general").toUpperCase()+" v"+policyCorrectionTarget.version+" berhasil dikoreksi. Riwayat koreksi tersimpan.");
      setPreviewOpen(false);setPreviewEmployees([]);setPreviewAudit([]);
      await load();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  async function approvePolicyVersion(v:any){
    if(!window.confirm("Setujui kebijakan versi "+v.version+" mulai "+dateLabel(v.effective_from)+"?"))return;
    setSaving(true);setError("");setNotice("");
    try{const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const {error:e}=await db.from("payroll_calculation_policy_versions").update({status:"APPROVED",approved_by:user.id,approved_at:new Date().toISOString()}).eq("id",v.id);if(e)throw e;setNotice("Versi kebijakan disetujui.");await load();
    }catch(e){setError(errorText(e));}finally{setSaving(false);}
  }

  async function deletePolicyDraft(v:any){
    if(v.status!=="DRAFT"){setError("Hanya versi kebijakan berstatus DRAFT yang boleh dihapus.");return;}
    if(!window.confirm("Hapus draft kebijakan payroll versi v"+v.version+"? Tindakan ini tidak dapat dibatalkan."))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;
      const role=String(profile?.role||"").toUpperCase();
      if(!profile?.is_active||!["SUPER_ADMIN","HRD","HR_ADMIN"].includes(role))
        throw new Error("Akun Anda tidak memiliki hak untuk menghapus draft kebijakan payroll.");
      const {data,error:deleteError}=await db.from("payroll_calculation_policy_versions")
        .delete().eq("id",v.id).eq("status","DRAFT").select("id").maybeSingle();
      if(deleteError)throw deleteError;
      if(!data)throw new Error("Draft tidak terhapus. Periksa hak DELETE pada RLS dan pastikan statusnya masih DRAFT.");
      setPolicyVersions(current=>current.filter(item=>item.id!==v.id));
      setNotice("Draft kebijakan v"+v.version+" berhasil dihapus.");
      await load();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }

  async function createPeriod(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setSaving(true);setError("");setNotice("");
    try {
      const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
      const p=defaultPeriod(anchor);
      const {error:e}=await db.from("payroll_periods").insert({period_code:p.code,period_label:p.label,start_date:p.start,end_date:p.end,payment_date:p.payment,status:"OPEN"});
      if(e)throw e;
      setNotice("Periode penggajian "+p.code+" berhasil dibuat.");setPeriodOpen(false);await load();
    }catch(e){setError(errorText(e));}finally{setSaving(false);}
  }
  async function saveCompensation(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setSaving(true);setError("");setNotice("");
    if(!compEmployee) {setError("Pilih karyawan terlebih dahulu.");setSaving(false);return;}
    const amount=Number(payType==="DAILY"?dailyRate:monthlySalary);
    const roleAmount=hasRoleAllowance?Number(roleAllowance||0):0;
    if(hasRoleAllowance&&(!Number.isFinite(roleAmount)||roleAmount<=0)){setError("Isi nominal tunjangan jabatan jika opsi ini dicentang.");setSaving(false);return;}
    if(!Number.isFinite(amount)||amount<=0){setError("Nominal gaji harus lebih dari nol.");setSaving(false);return;}
    if(compEditTarget&&!compEditReason.trim()){setError("Alasan revisi wajib diisi.");setSaving(false);return;}
    try{
      const db=createClient();
      if(compEditTarget){
        if(compEditTarget.employee_id!==compEmployee.id)throw new Error("Karyawan pada data revisi tidak sesuai.");
        const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
        const {data:lockedPeriods,error:periodError}=await db.from("payroll_periods").select("id,status").lte("start_date",compEditTarget.effective_from).gte("end_date",compEditTarget.effective_from).in("status",["APPROVED","PAID","CLOSED"]);
        if(periodError)throw periodError;
        if((lockedPeriods||[]).length)throw new Error("Kompensasi ini terkait periode payroll yang sudah disetujui/dibayar/ditutup. Jangan mengubah histori; gunakan prosedur payroll adjustment untuk koreksi.");
        const before={pay_type:compEditTarget.pay_type,daily_rate:compEditTarget.daily_rate,monthly_salary:compEditTarget.monthly_salary,monthly_prorata_days:compEditTarget.monthly_prorata_days,effective_from:compEditTarget.effective_from,effective_to:compEditTarget.effective_to};
        const after={pay_type:payType,daily_rate:payType==="DAILY"?amount:null,monthly_salary:payType==="MONTHLY"?amount:null,monthly_prorata_days:payType==="MONTHLY"?Number(monthlyProrataDays):null};
        const {error:updateError}=await db.from("employee_compensation").update(after).eq("id",compEditTarget.id);
        if(updateError)throw updateError;
        const roleComponent=components.find(c=>c.code==="TUNJ_JABATAN");
        if(roleAmount>0&&!roleComponent)throw new Error("Komponen TUNJ_JABATAN belum tersedia. Data gaji tersimpan, tetapi tunjangan jabatan belum direvisi.");
        if(roleComponent){
          const roleRows=employeeComponents.filter(x=>x.employee_id===compEmployee.id&&x.salary_component_id===roleComponent.id&&x.effective_from<=compEditTarget.effective_from&&(!x.effective_to||x.effective_to>=compEditTarget.effective_from)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from));
          const latestRoleDate=roleRows[0]?.effective_from;
          const activeRoleRows=latestRoleDate?roleRows.filter(x=>x.effective_from===latestRoleDate):[];
          if(activeRoleRows.length>1)throw new Error("Terdapat lebih dari satu catatan tunjangan jabatan aktif pada tanggal efektif ini. Periksa riwayat sebelum melanjutkan.");
          if(activeRoleRows.length===1){
            const {error:roleUpdateError}=await db.from("employee_salary_components").update({amount:roleAmount}).eq("id",activeRoleRows[0].id);
            if(roleUpdateError)throw roleUpdateError;
          }else if(roleAmount>0){
            const {error:roleInsertError}=await db.from("employee_salary_components").insert({employee_id:compEmployee.id,salary_component_id:roleComponent.id,amount:roleAmount,effective_from:compEditTarget.effective_from,effective_to:compEditTarget.effective_to});
            if(roleInsertError)throw roleInsertError;
          }
        }
        const {error:auditError}=await db.from("audit_logs").insert({actor_id:user.id,action:"UPDATE_EMPLOYEE_COMPENSATION",entity_table:"employee_compensation",entity_id:compEditTarget.id,before_data:before,after_data:{...after,role_allowance:roleAmount,has_role_allowance:hasRoleAllowance,reason:compEditReason.trim()}});
        if(auditError)throw new Error("Revisi kompensasi tersimpan, tetapi audit log gagal. Hubungi administrator: "+auditError.message);
        setNotice("Revisi kompensasi "+compEmployee.full_name+" berhasil disimpan. Tanggal efektif dan akhir riwayat tetap dipertahankan.");
        setCompOpen(false);setCompEditTarget(null);setCompEditReason("");setCompEmployeeSearch("");setCompEmployeeId("");setDailyRate("");setMonthlySalary("");setMonthlyProrataDays("22");setRoleAllowance("");setHasRoleAllowance(false);await load();return;
      }
      const records=compensations.filter(c=>c.employee_id===compEmployee.id).sort((a,b)=>a.effective_from.localeCompare(b.effective_from));
      if(records.some(c=>c.effective_from===effectiveFrom))throw new Error("Catatan kompensasi sudah ada pada tanggal tersebut.");
      const previous=records.filter(c=>c.effective_from<effectiveFrom).pop();
      if(previous&&previous.pay_type!==payType)throw new Error("Jenis gaji berbeda dari riwayat sebelumnya.");
      const nextRecord=records.find(c=>c.effective_from>effectiveFrom);
      const endDate=nextRecord?(()=>{const d=new Date(nextRecord.effective_from+"T00:00:00");d.setDate(d.getDate()-1);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");})():null;
      const {error:e}=await db.from("employee_compensation").insert({employee_id:compEmployee.id,pay_type:payType,daily_rate:payType==="DAILY"?amount:null,monthly_salary:payType==="MONTHLY"?amount:null,monthly_prorata_days:payType==="MONTHLY"?Number(monthlyProrataDays):null,effective_from:effectiveFrom,effective_to:endDate});
      if(e)throw e;
      if(previous){const d=new Date(effectiveFrom+"T00:00:00");d.setDate(d.getDate()-1);const end=[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");const {error:u}=await db.from("employee_compensation").update({effective_to:end}).eq("id",previous.id);if(u)throw u;}
      const roleComponent=components.find(c=>c.code==="TUNJ_JABATAN");
      if(roleAmount>0&&!roleComponent)throw new Error("Komponen TUNJ_JABATAN belum tersedia. Tambahkan melalui Tambah Komponen terlebih dahulu.");
      if(roleComponent&&roleAmount>0){
        const roleRows=employeeComponents.filter(x=>x.employee_id===compEmployee.id&&x.salary_component_id===roleComponent.id).sort((a,b)=>a.effective_from.localeCompare(b.effective_from));
        if(roleRows.some(x=>x.effective_from===effectiveFrom))throw new Error("Tunjangan jabatan sudah memiliki catatan pada tanggal berlaku tersebut.");
        const previousRoleRows=roleRows.filter(x=>x.effective_from<effectiveFrom&&(!x.effective_to||x.effective_to>=effectiveFrom));
        const nextRoleRow=roleRows.find(x=>x.effective_from>effectiveFrom);
        const roleEndDate=nextRoleRow?shiftISODate(nextRoleRow.effective_from,-1):null;
        const closedRoleEnd=shiftISODate(effectiveFrom,-1);
        for(const previousRole of previousRoleRows){
          const {error:closeRoleError}=await db.from("employee_salary_components").update({effective_to:closedRoleEnd}).eq("id",previousRole.id);
          if(closeRoleError)throw new Error("Gagal menutup riwayat Tunjangan Jabatan sebelumnya ("+previousRole.id+"): "+closeRoleError.message);
        }
        const {error:roleError}=await db.from("employee_salary_components").insert({employee_id:compEmployee.id,salary_component_id:roleComponent.id,amount:roleAmount,effective_from:effectiveFrom,effective_to:roleEndDate});
        if(roleError)throw roleError;
      }
      setNotice("Riwayat kompensasi berhasil disimpan.");setCompOpen(false);setCompEmployeeSearch("");setCompEmployeeId("");setDailyRate("");setMonthlySalary("");setMonthlyProrataDays("25");setRoleAllowance("");setHasRoleAllowance(false);await load();
    }catch(e){setError(errorText(e));}finally{setSaving(false);}
  }
  function downloadCompTemplate(){const XLSX=require("xlsx");const ws=XLSX.utils.aoa_to_sheet([["NPK","NAMA","JENIS_GAJI","NOMINAL_GAJI_POKOK","DASAR_PRORATA_HARI","TUNJANGAN_TRANSPORT","BERLAKU_MULAI"],["P001234","Nama Karyawan 1","MONTHLY",6000000,25,500000,"2027-01-01"],["P001235","Nama Karyawan 2","DAILY",175000,"",20000,"2027-01-01"]]);ws["!cols"]=[{wch:16},{wch:30},{wch:18},{wch:22},{wch:24},{wch:24},{wch:18}];const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Kompensasi");XLSX.writeFile(wb,"Template_Import_Kompensasi.xlsx");}
  function formatISODate(value:Date){
    return [value.getFullYear(),String(value.getMonth()+1).padStart(2,"0"),String(value.getDate()).padStart(2,"0")].join("-");
  }
  function shiftISODate(value:string,days:number){
    const date=new Date(value+"T00:00:00");date.setDate(date.getDate()+days);return formatISODate(date);
  }
  async function parseCompFile(file:File){
    try{
      const XLSX=require("xlsx");
      const workbook=XLSX.read(await file.arrayBuffer(),{type:"array"});
      const sheet=workbook.Sheets[workbook.SheetNames[0]];
      if(!sheet)throw new Error("Lembar Excel pertama tidak ditemukan.");
      const data=XLSX.utils.sheet_to_json(sheet,{defval:""}) as Record<string,unknown>[];
      if(!data.length)throw new Error("File tidak berisi baris kompensasi.");
      const seen=new Set<string>();
      const preview=data.map(row=>{
        const npk=String(row.NPK||row.npk||"").trim();
        const name=String(row.NAMA||row.Nama||row.nama||"").trim();
        const employee=employees.find(e=>e.npk.toLowerCase()===npk.toLowerCase())||null;
        const rawType=String(row.JENIS_GAJI||row.jenis_gaji||"").trim().toUpperCase();
        const payType:"DAILY"|"MONTHLY"=rawType==="DAILY"||rawType==="HARIAN"?"DAILY":"MONTHLY";
        const amount=Number(String(row.NOMINAL_GAJI_POKOK??row.NOMINAL??row.nominal??"").replace(/[^0-9.-]/g,""));
        const rawTransport=row.TUNJANGAN_TRANSPORT??row.TRANSPORT??row.tunjangan_transport??"";
        const transportText=String(rawTransport??"").trim();
        const transportAmount=transportText===""?null:Number(transportText.replace(/[^0-9.-]/g,""));
        const rawDate=row.BERLAKU_MULAI??row.berlaku_mulai??"";
        const date=typeof rawDate==="number"
          ?new Date(Date.UTC(1899,11,30)+rawDate*86400000).toISOString().slice(0,10)
          :String(rawDate).trim().slice(0,10);
        const rawProrata=String(row.DASAR_PRORATA_HARI??row.dasar_prorata_hari??"").trim();
        const prorataDays:22|25=rawProrata==="25"?25:22;
        const key=npk.toLowerCase()+"|"+date;
        let error="";
        if(!npk)error="NPK kosong";
        else if(!employee)error="NPK tidak ditemukan pada karyawan aktif";
        else if(!name)error="Nama karyawan kosong";
        else if(name.toLocaleLowerCase("id-ID")!==employee.full_name.trim().toLocaleLowerCase("id-ID"))error="Nama tidak sesuai dengan NPK. Master: "+employee.full_name;
        else if(!["DAILY","HARIAN","MONTHLY","BULANAN"].includes(rawType))error="Jenis gaji harus DAILY/HARIAN atau MONTHLY/BULANAN";
        else if(seen.has(key))error="NPK dan tanggal efektif duplikat dalam file";
        else if(compensations.some(item=>item.employee_id===employee.id&&item.effective_from===date))error="Tanggal efektif sudah ada pada riwayat kompensasi";
        else if(!Number.isFinite(amount)||amount<=0)error="Nominal gaji pokok harus lebih besar dari nol";
        else if(transportAmount!==null&&(!Number.isFinite(transportAmount)||transportAmount<0))error="Tunjangan transport harus berupa angka nol atau lebih";
        else if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(new Date(date+"T00:00:00").getTime())||formatISODate(new Date(date+"T00:00:00"))!==date)error="Tanggal berlaku tidak valid (gunakan YYYY-MM-DD)";
        else if(payType==="MONTHLY"&&!["22","25"].includes(rawProrata))error="Dasar prorata gaji bulanan wajib diisi 22 atau 25 hari";
        else if(compensations.some(item=>item.employee_id===employee.id&&item.pay_type!==payType))error="Jenis gaji tidak konsisten dengan riwayat sebelumnya";
        if(!error)seen.add(key);
        return {npk,name,employeeId:employee?.id||null,payType,amount,prorataDays,transportAmount,effectiveFrom:date,error,rowNumber:data.indexOf(row)+2};
      });
      setCompPreview(preview);setCompImportFileName(file.name);setCompImportOpen(true);setError("");
    }catch(e){setError("File kompensasi gagal dibaca: "+errorText(e));}
  }
  function downloadTransportTemplate(){
    const XLSX=require("xlsx");
    const ws=XLSX.utils.aoa_to_sheet([["NPK","NAMA","NOMINAL_TRANSPORT","BERLAKU_MULAI"],["P001234","Nama Karyawan 1",500000,"2027-01-01"],["P001235","Nama Karyawan 2",20000,"2027-01-01"]]);
    ws["!cols"]=[{wch:16},{wch:30},{wch:24},{wch:18}];
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Tunjangan Transport");XLSX.writeFile(wb,"Template_Import_Tunjangan_Transport.xlsx");
  }
  async function parseTransportFile(file:File){
    try{
      const XLSX=require("xlsx");
      const workbook=XLSX.read(await file.arrayBuffer(),{type:"array"});
      const sheet=workbook.Sheets[workbook.SheetNames[0]];
      if(!sheet)throw new Error("Lembar Excel pertama tidak ditemukan.");
      const data=XLSX.utils.sheet_to_json(sheet,{defval:""}) as Record<string,unknown>[];
      if(!data.length)throw new Error("File tidak berisi baris tunjangan transport.");
      const seen=new Set<string>();
      const transportComponent=components.find(c=>c.code==="TUNJ_TRANSPORT"&&c.is_active);
      if(!transportComponent)throw new Error("Komponen TUNJ_TRANSPORT belum tersedia atau belum aktif.");
      const preview=data.map((row,index)=>{
        const npk=String(row.NPK??row.npk??"").trim();
        const name=String(row.NAMA??row.Nama??row.nama??"").trim();
        const employee=employees.find(e=>e.npk.toLowerCase()===npk.toLowerCase())||null;
        const rawAmount=String(row.NOMINAL_TRANSPORT??row.TUNJANGAN_TRANSPORT??row.TRANSPORT??row.nominal_transport??"").trim();
        const amount=Number(rawAmount.replace(/[^0-9.-]/g,""));
        const rawDate=row.BERLAKU_MULAI??row.berlaku_mulai??"";
        const date=typeof rawDate==="number"?new Date(Date.UTC(1899,11,30)+rawDate*86400000).toISOString().slice(0,10):String(rawDate).trim().slice(0,10);
        const key=npk.toLowerCase()+"|"+date;let error="";
        const comp=employee?compensations.filter(x=>x.employee_id===employee.id&&x.effective_from<=date&&(!x.effective_to||x.effective_to>=date)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0]:null;
        if(!npk)error="NPK kosong";
        else if(!employee)error="NPK tidak ditemukan pada daftar karyawan aktif";
        else if(!name)error="Nama karyawan kosong";
        else if(name.toLocaleLowerCase("id-ID")!==employee.full_name.trim().toLocaleLowerCase("id-ID"))error="Nama tidak sesuai dengan NPK. Master: "+employee.full_name;
        else if(!Number.isFinite(amount)||amount<0)error="Nominal transport harus angka nol atau lebih";
        else if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)||Number.isNaN(new Date(date+"T00:00:00").getTime())||formatISODate(new Date(date+"T00:00:00"))!==date)error="Tanggal berlaku tidak valid (gunakan YYYY-MM-DD)";
        else if(!comp)error="Tidak ada kompensasi aktif pada tanggal berlaku";
        else if(seen.has(key))error="NPK dan tanggal efektif duplikat dalam file";
        else if(employeeComponents.some(x=>x.employee_id===employee.id&&x.salary_component_id===transportComponent.id&&x.effective_from===date))error="Tanggal efektif tunjangan transport sudah ada";
        if(!error)seen.add(key);
        return {npk,name,employeeId:employee?.id||null,amount,effectiveFrom:date,error,rowNumber:index+2};
      });
      setTransportPreview(preview);setTransportImportFileName(file.name);setTransportImportOpen(true);setError("");
    }catch(e){setError("File tunjangan transport gagal dibaca: "+errorText(e));}
  }
  async function importTransportRows(){
    const valid=transportPreview.filter(r=>!r.error&&r.employeeId);
    if(!valid.length){setError("Tidak ada baris transport yang valid.");return;}
    setSaving(true);setError("");setNotice("");
    const db=createClient();const inserted:string[]=[];const changed:Array<{id:string;oldEnd:string|null}>=[];
    try{
      const component=components.find(c=>c.code==="TUNJ_TRANSPORT"&&c.is_active);
      if(!component)throw new Error("Komponen TUNJ_TRANSPORT tidak aktif.");
      const sorted=[...valid].sort((a,b)=>(a.employeeId||"").localeCompare(b.employeeId||"")||a.effectiveFrom.localeCompare(b.effectiveFrom));
      for(const row of sorted){
        const employee=employees.find(e=>e.id===row.employeeId);if(!employee)throw new Error("Karyawan "+row.npk+" tidak ditemukan.");
        const rows=employeeComponents.filter(x=>x.employee_id===employee.id&&x.salary_component_id===component.id).sort((a,b)=>a.effective_from.localeCompare(b.effective_from));
        const previous=rows.filter(x=>x.effective_from<row.effectiveFrom).pop();
        const next=rows.find(x=>x.effective_from>row.effectiveFrom);
        const end=next?shiftISODate(next.effective_from,-1):null;
        const {data,error:insertError}=await db.from("employee_salary_components").insert({employee_id:employee.id,salary_component_id:component.id,amount:row.amount,effective_from:row.effectiveFrom,effective_to:end}).select("id").single();
        if(insertError)throw new Error(employee.npk+": "+insertError.message);
        inserted.push(data.id);
        if(previous){
          changed.push({id:previous.id,oldEnd:previous.effective_to});
          const {error:updateError}=await db.from("employee_salary_components").update({effective_to:shiftISODate(row.effectiveFrom,-1)}).eq("id",previous.id);
          if(updateError)throw new Error(employee.npk+": gagal menutup periode transport sebelumnya: "+updateError.message);
        }
      }
      setNotice(valid.length+" data tunjangan transport berhasil diimpor. Riwayat sebelumnya tetap tersimpan.");
      setTransportImportOpen(false);setTransportPreview([]);setTransportImportFileName("");await load();
    }catch(e){
      for(const id of inserted)await db.from("employee_salary_components").delete().eq("id",id);
      for(const item of changed)await db.from("employee_salary_components").update({effective_to:item.oldEnd}).eq("id",item.id);
      setError("Import transport dibatalkan dan perubahan dikembalikan: "+errorText(e));
    }finally{setSaving(false);}
  }
  async function importCompensations(){
    const valid=compPreview.filter(row=>!row.error&&row.employeeId);
    if(!valid.length){setError("Tidak ada baris valid.");return;}
    if(!window.confirm("Impor "+valid.length+" catatan gaji dan tunjangan transport yang diisi? Riwayat sebelumnya akan ditutup sehari sebelum tanggal efektif baru."))return;
    setSaving(true);setError("");setNotice("");
    const db=createClient();
    const insertedIds:string[]=[];
    const insertedTransportIds:string[]=[];
    const changedTransportIntervals:Array<{id:string;oldEnd:string|null}>=[];
    const changedIntervals:Array<{id:string;oldEnd:string|null}>=[];
    const recordsByEmployee=new Map<string,Compensation[]>();
    compensations.forEach(item=>recordsByEmployee.set(item.employee_id,[...(recordsByEmployee.get(item.employee_id)||[]),{...item}]));
    try{
      const sorted=[...valid].sort((a,b)=>(a.employeeId||"").localeCompare(b.employeeId||"")||a.effectiveFrom.localeCompare(b.effectiveFrom));
      const transportComponent=components.find(c=>c.code==="TUNJ_TRANSPORT"&&c.is_active);
      if(valid.some(row=>row.transportAmount!==null)&&!transportComponent)throw new Error("Komponen TUNJ_TRANSPORT belum tersedia. Tambahkan komponen Tunjangan Transport terlebih dahulu.");
      for(const row of sorted){
        const employee=employees.find(e=>e.id===row.employeeId);
        if(!employee)throw new Error("Karyawan "+row.npk+" tidak lagi tersedia sebagai karyawan aktif.");
        const records=recordsByEmployee.get(employee.id)||[];
        const previous=records.filter(item=>item.effective_from<row.effectiveFrom).pop();
        const next=records.find(item=>item.effective_from>row.effectiveFrom);
        const newEnd=next?shiftISODate(next.effective_from,-1):null;
        const {data:inserted,error:insertError}=await db.from("employee_compensation").insert({
          employee_id:employee.id,pay_type:row.payType,daily_rate:row.payType==="DAILY"?row.amount:null,
          monthly_salary:row.payType==="MONTHLY"?row.amount:null,
          monthly_prorata_days:row.payType==="MONTHLY"?row.prorataDays:null,
          effective_from:row.effectiveFrom,effective_to:newEnd
        }).select("id").single();
        if(insertError)throw new Error(employee.npk+": "+insertError.message);
        insertedIds.push(inserted.id);
        if(previous){
          changedIntervals.push({id:previous.id,oldEnd:previous.effective_to});
          const closedEnd=shiftISODate(row.effectiveFrom,-1);
          const {error:updateError}=await db.from("employee_compensation").update({effective_to:closedEnd}).eq("id",previous.id);
          if(updateError)throw new Error(employee.npk+": gagal menutup periode kompensasi sebelumnya: "+updateError.message);
          previous.effective_to=closedEnd;
        }
        // Keep a local chronological copy; React state is refreshed once the entire import succeeds.
        records.push({id:inserted.id,employee_id:employee.id,pay_type:row.payType,daily_rate:row.payType==="DAILY"?row.amount:null,monthly_salary:row.payType==="MONTHLY"?row.amount:null,monthly_prorata_days:row.payType==="MONTHLY"?row.prorataDays:null,effective_from:row.effectiveFrom,effective_to:newEnd});
        recordsByEmployee.set(employee.id,records);
        if(row.transportAmount!==null&&transportComponent){
          const transportRows=employeeComponents.filter(item=>item.employee_id===employee.id&&item.salary_component_id===transportComponent.id).sort((a,b)=>a.effective_from.localeCompare(b.effective_from));
          if(transportRows.some(item=>item.effective_from===row.effectiveFrom))throw new Error(employee.npk+": tanggal efektif tunjangan transport sudah ada.");
          const prevTransport=transportRows.filter(item=>item.effective_from<row.effectiveFrom).pop();
          const nextTransport=transportRows.find(item=>item.effective_from>row.effectiveFrom);
          const transportEnd=nextTransport?shiftISODate(nextTransport.effective_from,-1):null;
          if(prevTransport){
            changedTransportIntervals.push({id:prevTransport.id,oldEnd:prevTransport.effective_to});
            const {error:closeTransportError}=await db.from("employee_salary_components").update({effective_to:shiftISODate(row.effectiveFrom,-1)}).eq("id",prevTransport.id);
            if(closeTransportError)throw new Error(employee.npk+": gagal menutup riwayat transport sebelumnya: "+closeTransportError.message);
          }
          const {data:insertedTransport,error:insertTransportError}=await db.from("employee_salary_components").insert({
            employee_id:employee.id,salary_component_id:transportComponent.id,amount:row.transportAmount,effective_from:row.effectiveFrom,effective_to:transportEnd
          }).select("id").single();
          if(insertTransportError)throw new Error(employee.npk+": gagal menyimpan tunjangan transport: "+insertTransportError.message);
          insertedTransportIds.push(insertedTransport.id);
        }
      }
      setNotice(sorted.length+" catatan kompensasi berhasil diimpor dan rentang riwayat diperbarui.");
      setCompImportOpen(false);setCompPreview([]);await load();
    }catch(e){
      // Best-effort rollback keeps a failed multi-row import from leaving inserted rows behind.
      for(const changed of [...changedIntervals].reverse())await db.from("employee_compensation").update({effective_to:changed.oldEnd}).eq("id",changed.id);
      for(const changed of [...changedTransportIntervals].reverse())await db.from("employee_salary_components").update({effective_to:changed.oldEnd}).eq("id",changed.id);
      if(insertedTransportIds.length)await db.from("employee_salary_components").delete().in("id",insertedTransportIds);
      if(insertedIds.length)await db.from("employee_compensation").delete().in("id",insertedIds);
      setError("Impor dibatalkan dan perubahan yang sudah dibuat dicoba dipulihkan: "+errorText(e));
      await load();
    }finally{setSaving(false);}
  }

  const raiseEmployee=employees.find(e=>e.id===raiseEmployeeId);
  const raiseMatches=raiseEmployeeSearch.trim()?employees.filter(e=>(e.npk+" "+e.full_name).toLowerCase().includes(raiseEmployeeSearch.trim().toLowerCase())).slice(0,10):[];

  async function applySalaryChange(employee:Employee,payTypeValue:"DAILY"|"MONTHLY",amount:number,effectiveDate:string,reason:string,source:"MANUAL"|"IMPORT"){
    const db=createClient();
    const records=[...compensations].filter(c=>c.employee_id===employee.id).sort((a,b)=>a.effective_from.localeCompare(b.effective_from));
    if(records.some(c=>c.effective_from===effectiveDate))throw new Error(employee.npk+": tanggal efektif sudah memiliki riwayat gaji.");
    const prior=records.filter(c=>c.effective_from<effectiveDate);
    const current=prior[prior.length-1];
    if(!current)throw new Error(employee.npk+": tidak ditemukan gaji sebelumnya sebelum tanggal efektif.");
    if(current.effective_to&&current.effective_to<effectiveDate)throw new Error(employee.npk+": tanggal efektif berada di celah antar riwayat gaji; periksa data kompensasi.");
    if(current.pay_type!==payTypeValue)throw new Error(employee.npk+": jenis gaji berbeda dari kompensasi sebelumnya.");
    const oldAmount=Number(current.pay_type==="DAILY"?current.daily_rate:current.monthly_salary||0);
    if(amount<=oldAmount)throw new Error(employee.npk+": nominal baru harus lebih besar dari gaji sebelumnya.");
    const next=records.find(c=>c.effective_from>effectiveDate);
    const endBeforeNext=next?(()=>{const d=new Date(next.effective_from+"T00:00:00");d.setDate(d.getDate()-1);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");})():null;
    if(current.effective_from>=effectiveDate)throw new Error(employee.npk+": tanggal efektif harus setelah tanggal mulai kompensasi sebelumnya.");
    const {data:{user}}=await db.auth.getUser();
    if(!user)throw new Error("Sesi login berakhir.");
    const {data:history,error:historyError}=await db.from("employee_salary_history").insert({
      employee_id:employee.id,pay_type:payTypeValue,old_amount:oldAmount,new_amount:amount,
      effective_from:effectiveDate,reason:reason||null,source,created_by:user.id
    }).select("id").single();
    if(historyError)throw historyError;
    const {error:insertError}=await db.from("employee_compensation").insert({
      employee_id:employee.id,pay_type:payTypeValue,daily_rate:payTypeValue==="DAILY"?amount:null,
      monthly_salary:payTypeValue==="MONTHLY"?amount:null,monthly_prorata_days:payTypeValue==="MONTHLY"?current.monthly_prorata_days:null,effective_from:effectiveDate,effective_to:endBeforeNext
    });
    if(insertError){await db.from("employee_salary_history").delete().eq("id",history.id);throw insertError;}
    const oldEnd=(()=>{const d=new Date(effectiveDate+"T00:00:00");d.setDate(d.getDate()-1);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");})();
    const {error:updateError}=await db.from("employee_compensation").update({effective_to:oldEnd}).eq("id",current.id);
    if(updateError)throw updateError;
  }

  async function saveRaise(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!raiseEmployee){setError("Pilih karyawan terlebih dahulu.");return;}
    const current=compensations.filter(c=>c.employee_id===raiseEmployee.id&&!c.effective_to).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0];
    if(!current){setError("Karyawan belum memiliki kompensasi aktif. Atur gaji awal terlebih dahulu.");return;}
    const amount=Number(raiseAmount);
    if(!Number.isFinite(amount)||amount<=0){setError("Nominal baru tidak valid.");return;}
    setSaving(true);setError("");setNotice("");
    try{
      await applySalaryChange(raiseEmployee,current.pay_type,amount,raiseEffectiveFrom,raiseReason,"MANUAL");
      setNotice("Kenaikan gaji berhasil dicatat; riwayat sebelumnya tetap tersimpan.");
      setRaiseOpen(false);setRaiseEmployeeId("");setRaiseEmployeeSearch("");setRaiseAmount("");setRaiseReason("");
      await load();
    }catch(e){setError(errorText(e));}finally{setSaving(false);}
  }

  function downloadRaiseTemplate(){
    const XLSX=require("xlsx");
    const ws=XLSX.utils.aoa_to_sheet([["NPK","JENIS_GAJI","NOMINAL_BARU","BERLAKU_MULAI","ALASAN"],["P001234","MONTHLY",6500000,today(),"Penyesuaian tahunan"],["P001235","DAILY",180000,today(),"Evaluasi kinerja"]]);
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Kenaikan Gaji");XLSX.writeFile(wb,"Template_Import_Kenaikan_Gaji.xlsx");
  }

  async function parseRaiseFile(file:File){
    try{
      const XLSX=require("xlsx");const wb=XLSX.read(await file.arrayBuffer(),{type:"array"});
      const data=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:""}) as Record<string,unknown>[];
      const latestByEmployee=new Map<string,{date:string;amount:number;payType:"DAILY"|"MONTHLY"}>();
      employees.forEach(employee=>{
        const latest=compensations.filter(c=>c.employee_id===employee.id).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0];
        if(latest)latestByEmployee.set(employee.id,{date:latest.effective_from,amount:Number(latest.pay_type==="DAILY"?latest.daily_rate:latest.monthly_salary||0),payType:latest.pay_type});
      });
      const seen=new Set<string>();
      const preview=data.map(row=>{
        const npk=String(row.NPK||row.npk||"").trim();
        const employee=employees.find(e=>e.npk.toLowerCase()===npk.toLowerCase())||null;
        const typeRaw=String(row.JENIS_GAJI||row.jenis_gaji||"MONTHLY").trim().toUpperCase();
        const payTypeValue:"DAILY"|"MONTHLY"=typeRaw==="DAILY"||typeRaw==="HARIAN"?"DAILY":"MONTHLY";
        const amount=Number(String(row.NOMINAL_BARU||row.nominal_baru||"").replace(/[^0-9.-]/g,""));
        const rawDate=row.BERLAKU_MULAI||row.berlaku_mulai||"";
        const effectiveDate=typeof rawDate==="number"?new Date(Date.UTC(1899,11,30)+rawDate*86400000).toISOString().slice(0,10):String(rawDate).slice(0,10);
        const key=npk.toLowerCase()+"|"+effectiveDate;
        let rowError="";
        const latest=employee?latestByEmployee.get(employee.id):undefined;
        if(!npk)rowError="NPK kosong";
        else if(!employee)rowError="NPK tidak ditemukan";
        else if(seen.has(key))rowError="NPK dan tanggal efektif duplikat";
        else if(!Number.isFinite(amount)||amount<=0)rowError="Nominal tidak valid";
        else if(!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate))rowError="Tanggal wajib YYYY-MM-DD";
        else if(!latest)rowError="Belum memiliki gaji awal";
        else if(payTypeValue!==latest.payType)rowError="Jenis gaji berbeda dari data terakhir";
        else if(effectiveDate<=latest.date)rowError="Tanggal efektif harus setelah riwayat gaji terakhir";
        else if(amount<=latest.amount)rowError="Nominal baru tidak lebih tinggi";
        if(!rowError&&employee){seen.add(key);latestByEmployee.set(employee.id,{date:effectiveDate,amount,payType:payTypeValue});}
        return {npk,employeeId:employee?.id||null,payType:payTypeValue,amount,effectiveFrom:effectiveDate,reason:String(row.ALASAN||row.alasan||"").trim(),error:rowError};
      });
      setRaisePreview(preview);setRaiseImportOpen(true);setError("");
    }catch(e){setError("File Excel gagal dibaca: "+errorText(e));}
  }

  async function importRaises(){
    const valid=raisePreview.filter(r=>!r.error&&r.employeeId);
    if(!valid.length){setError("Tidak ada baris valid.");return;}
    if(!window.confirm("Impor "+valid.length+" kenaikan gaji yang valid? Baris bermasalah akan dilewati."))return;
    setSaving(true);setError("");setNotice("");
    try{
      for(const row of valid){const employee=employees.find(e=>e.id===row.employeeId);if(employee)await applySalaryChange(employee,row.payType,row.amount,row.effectiveFrom,row.reason,"IMPORT");}
      setNotice(valid.length+" kenaikan gaji berhasil diimpor.");setRaisePreview([]);setRaiseImportOpen(false);await load();
    }catch(e){setError("Impor dihentikan: "+errorText(e)+". Data yang sudah tersimpan tidak dibatalkan.");await load();}
    finally{setSaving(false);}
  }

  async function saveComponent(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
      const {error:e}=await db.from("salary_components").insert({code:componentCode.trim().toUpperCase(),name:componentName.trim(),component_type:componentType,calculation_method:componentMethod,is_taxable:componentTaxable,is_active:true});
      if(e)throw e;
      setNotice("Komponen gaji berhasil ditambahkan.");setComponentOpen(false);setComponentCode("");setComponentName("");await load();
    }catch(e){setError(errorText(e));}finally{setSaving(false);}
  }
  const bpjsEmployee=employees.find(e=>e.id===bpjsEmployeeId);
  const bpjsMatches=bpjsEmployeeSearch.trim()?employees.filter(e=>(e.npk+" "+e.full_name).toLowerCase().includes(bpjsEmployeeSearch.trim().toLowerCase())).slice(0,10):[];
  const bpjsHealthComponent=components.find(c=>c.code==="BPJS_KESEHATAN");
  const bpjsEmploymentComponent=components.find(c=>c.code==="BPJS_KETENAGAKERJAAN");
  const bpjsAssignments=employeeComponents.filter(item=>[bpjsHealthComponent?.id,bpjsEmploymentComponent?.id].includes(item.salary_component_id));
  async function ensureBpjsComponents(db:ReturnType<typeof createClient>){
    const definitions=[
      {code:"BPJS_KESEHATAN",name:"Potongan BPJS Kesehatan"},
      {code:"BPJS_KETENAGAKERJAAN",name:"Potongan BPJS Ketenagakerjaan"}
    ];
    for(const item of definitions){
      const existing=components.find(c=>c.code===item.code);
      if(existing)continue;
      const {error:e}=await db.from("salary_components").insert({code:item.code,name:item.name,component_type:"DEDUCTION",calculation_method:"FIXED",is_taxable:false,is_active:true});
      if(e&&e.code!=="23505")throw e;
    }
  }

  const activePkwttEmployees=employees.filter(employee=>{
    const contracts=bpjsBulkContracts.filter(contract=>contract.employee_id===employee.id&&contract.status==="ACTIVE"&&contract.contract_type==="PKWTT"&&contract.start_date<=bpjsBulkEffectiveFrom&&(!contract.end_date||contract.end_date>=bpjsBulkEffectiveFrom));
    return contracts.length===1;
  });
  const bulkDepartmentName=(employee:Employee)=>Array.isArray(employee.departments)?employee.departments[0]?.name||"":employee.departments?.name||"";
  const bulkFilteredEmployees=activePkwttEmployees.filter(employee=>(bpjsBulkDepartment==="ALL"||bulkDepartmentName(employee)===bpjsBulkDepartment)&&(!bpjsBulkSearch.trim()||[employee.npk,employee.full_name,bulkDepartmentName(employee)].some(value=>String(value||"").toLocaleLowerCase("id-ID").includes(bpjsBulkSearch.trim().toLocaleLowerCase("id-ID")))));
  const bulkDefinitions=[
    {enabled:bpjsBulkHealthEnabled,code:"BPJS_KESEHATAN",amount:bpjsBulkHealthAmount,method:components.find(item=>item.code==="BPJS_KESEHATAN")?.calculation_method==="PERCENTAGE"?"PERCENTAGE" as const:"FIXED" as const},
    {enabled:bpjsBulkEmploymentEnabled,code:"BPJS_KETENAGAKERJAAN",amount:bpjsBulkEmploymentAmount,method:components.find(item=>item.code==="BPJS_KETENAGAKERJAAN")?.calculation_method==="PERCENTAGE"?"PERCENTAGE" as const:"FIXED" as const}
  ];
  const bulkPreview=bpjsBulkSelected.map(employeeId=>{
    const employee=activePkwttEmployees.find(item=>item.id===employeeId);
    const activeContract=bpjsBulkContracts.filter(contract=>contract.employee_id===employeeId&&contract.status==="ACTIVE"&&contract.contract_type==="PKWTT"&&contract.start_date<=bpjsBulkEffectiveFrom&&(!contract.end_date||contract.end_date>=bpjsBulkEffectiveFrom));
    const changes=bulkDefinitions.filter(definition=>definition.enabled).map(definition=>{
      const component=components.find(item=>item.code===definition.code);
      const existing=component?employeeComponents.filter(item=>item.employee_id===employeeId&&item.salary_component_id===component.id&&item.effective_from<=bpjsBulkEffectiveFrom&&(!item.effective_to||item.effective_to>=bpjsBulkEffectiveFrom)):[];
      return {code:definition.code,label:definition.code==="BPJS_KESEHATAN"?"BPJS Kesehatan":"BPJS Ketenagakerjaan",action:existing.length>1?"REVIEW":existing.length===1?"UPDATE":"CREATE",existing:existing.length,existingAmount:existing.length===1?Number(existing[0].amount):null,existingSource:existing.length===1?(existing[0].assignment_source||"INDIVIDUAL"):"—",amount:definition.amount,method:definition.method};
    });
    return {employee,contract:activeContract[0]||null,contractCount:activeContract.length,changes};
  }).filter(row=>row.employee);
  async function openBpjsBulk(){
    setBpjsBulkLoading(true);setError("");setNotice("");setBpjsBulkResult(null);setBpjsBulkReview(false);
    try{
      const db=createClient();
      const {data,error:contractError}=await db.from("employee_contracts").select("id,employee_id,contract_type,start_date,end_date,status").eq("contract_type","PKWTT").eq("status","ACTIVE").lte("start_date",bpjsBulkEffectiveFrom).or("end_date.is.null,end_date.gte."+bpjsBulkEffectiveFrom).limit(20000);
      if(contractError)throw contractError;
      setBpjsBulkContracts(data||[]);
      const ids=new Set((data||[]).map((contract:any)=>contract.employee_id));
      const countByEmployee=new Map<string,number>();for(const contract of (data||[]) as any[])countByEmployee.set(contract.employee_id,(countByEmployee.get(contract.employee_id)||0)+1);
      setBpjsBulkSelected(employees.filter(employee=>ids.has(employee.id)&&countByEmployee.get(employee.id)===1).map(employee=>employee.id));
      setBpjsBulkOpen(true);
    }catch(e){setError("Daftar kontrak PKWTT tidak dapat dibaca: "+errorText(e));}
    finally{setBpjsBulkLoading(false);}
  }
  function toggleBulkEmployee(id:string,checked:boolean){
    setBpjsBulkSelected(current=>checked?[...new Set([...current,id])]:current.filter(value=>value!==id));
  }
  async function saveBpjsBulk(){
    if(!bpjsBulkSelected.length){setError("Pilih minimal satu karyawan PKWTT.");return;}
    if(!bulkDefinitions.some(definition=>definition.enabled)){setError("Aktifkan minimal satu komponen BPJS.");return;}
    for(const definition of bulkDefinitions.filter(item=>item.enabled)){
      const amount=Number(definition.amount);
      if(!Number.isFinite(amount)||amount<=0||definition.method==="PERCENTAGE"&&amount>100){setError("Nominal/persentase komponen BPJS tidak valid.");return;}
      if(!components.some(component=>component.code===definition.code)){setError("Komponen "+definition.code+" belum tersedia. Buka pengaturan BPJS individual satu kali agar komponen master dibuat, lalu muat ulang.");return;}
    }
    const payload=bpjsBulkSelected.flatMap(employeeId=>bulkDefinitions.filter(definition=>definition.enabled).map(definition=>{
      const component=components.find(item=>item.code===definition.code)!;
      return {employee_id:employeeId,salary_component_id:component.id,amount:Number(definition.amount),effective_from:bpjsBulkEffectiveFrom};
    }));
    setBpjsBulkSaving(true);setError("");setBpjsBulkResult(null);
    try{
      const db=createClient();
      const {data,error:rpcError}=await db.rpc("apply_bpjs_bulk_assignments",{p_assignments:payload});
      if(rpcError)throw rpcError;
      const result=data||{};
      setBpjsBulkResult({created:Number(result.created||0),updated:Number(result.updated||0),skipped:Number(result.skipped||0),failed:Number(result.failed||0),details:[]});
      setNotice("Pengaturan BPJS massal berhasil disimpan secara transaksional. Dibuat: "+Number(result.created||0)+", diperbarui: "+Number(result.updated||0)+".");
      setBpjsBulkReview(false);
      await load();
    }catch(e){setError("Pengaturan BPJS massal dibatalkan seluruhnya karena validasi atau penyimpanan gagal: "+errorText(e));}
    finally{setBpjsBulkSaving(false);}
  }
  async function openBpjsSetup(){
    setSaving(true);setError("");setNotice("");
    try{const db=createClient();await ensureBpjsComponents(db);await load();setBpjsOpen(true);}
    catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }
  function startEditBpjs(item:EmployeeComponent){
    const component=components.find(c=>c.id===item.salary_component_id);
    const employee=employees.find(e=>e.id===item.employee_id);
    if(!component||!employee){setError("Data komponen atau karyawan BPJS tidak ditemukan.");return;}
    setBpjsEditingAssignmentId(item.id);
    setBpjsEmployeeId(employee.id);
    setBpjsEmployeeSearch(employee.npk+" — "+employee.full_name);
    setBpjsEffectiveFrom(item.effective_from);
    if(component.code==="BPJS_KESEHATAN"){
      setBpjsHealthEnabled(true);setBpjsEmploymentEnabled(false);
      setBpjsHealthAmount(String(item.amount));setBpjsHealthMethod(component.calculation_method==="PERCENTAGE"?"PERCENTAGE":"FIXED");
    }else{
      setBpjsHealthEnabled(false);setBpjsEmploymentEnabled(true);
      setBpjsEmploymentAmount(String(item.amount));setBpjsEmploymentMethod(component.calculation_method==="PERCENTAGE"?"PERCENTAGE":"FIXED");
    }
    setError("");setNotice("");setBpjsOpen(true);
  }
  async function saveBpjs(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setSaving(true);setError("");setNotice("");
    if(!bpjsEmployee){setError("Pilih karyawan terlebih dahulu.");setSaving(false);return;}
    if(!bpjsHealthEnabled&&!bpjsEmploymentEnabled){setError("Aktifkan minimal satu jenis BPJS untuk karyawan ini.");setSaving(false);return;}
    const db=createClient();
    try{
      if(bpjsEditingAssignmentId){
        const existing=employeeComponents.find(item=>item.id===bpjsEditingAssignmentId);
        const existingComponent=existing?components.find(component=>component.id===existing.salary_component_id):null;
        if(!existing||!existingComponent)throw new Error("Penetapan BPJS yang akan diedit tidak ditemukan.");
        const amount=Number(existingComponent.code==="BPJS_KESEHATAN"?bpjsHealthAmount:bpjsEmploymentAmount);
        if(!Number.isFinite(amount)||amount<=0)throw new Error("Nominal/persentase potongan BPJS harus lebih dari nol.");
        if(existingComponent.calculation_method==="PERCENTAGE"&&amount>100)throw new Error("Persentase potongan tidak boleh melebihi 100%.");
        const {error:updateError}=await db.from("employee_salary_components").update({amount,effective_from:bpjsEffectiveFrom}).eq("id",bpjsEditingAssignmentId);
        if(updateError)throw updateError;
        setNotice("Nominal dan tanggal efektif penetapan BPJS berhasil diperbarui. Metode perhitungan bersama tidak diubah.");
        setBpjsOpen(false);setBpjsEditingAssignmentId("");setBpjsEmployeeSearch("");setBpjsEmployeeId("");
        setBpjsHealthEnabled(false);setBpjsEmploymentEnabled(false);setBpjsHealthAmount("");setBpjsEmploymentAmount("");
        await load();return;
      }
      const definitions=[
        {enabled:bpjsHealthEnabled,code:"BPJS_KESEHATAN",amount:bpjsHealthAmount,method:bpjsHealthMethod},
        {enabled:bpjsEmploymentEnabled,code:"BPJS_KETENAGAKERJAAN",amount:bpjsEmploymentAmount,method:bpjsEmploymentMethod}
      ];
      for(const item of definitions){
        if(!item.enabled)continue;
        const amount=Number(item.amount);
        if(!Number.isFinite(amount)||amount<=0)throw new Error("Nominal persentase/nominal potongan BPJS harus lebih dari nol.");
        const component=components.find(c=>c.code===item.code);
        if(!component)throw new Error("Komponen "+item.code+" belum tersedia. Tutup formulir, lalu buka kembali.");
        if(item.method==="PERCENTAGE"&&amount>100)throw new Error("Persentase potongan tidak boleh melebihi 100%.");
        // Persist the method on the component master so the payroll engine can distinguish percent from fixed amount.
        const {error:componentError}=await db.from("salary_components").update({calculation_method:item.method}).eq("id",component.id);
        if(componentError)throw componentError;
        const {error:e}=await db.from("employee_salary_components").insert({
          employee_id:bpjsEmployee.id,salary_component_id:component.id,amount,effective_from:bpjsEffectiveFrom,assignment_source:"INDIVIDUAL"
        });
        if(e)throw e;
      }
      setNotice("Pengaturan potongan BPJS tersimpan untuk "+bpjsEmployee.full_name+". Potongan tidak diterapkan kepada karyawan lain.");
      setBpjsOpen(false);setBpjsEmployeeSearch("");setBpjsEmployeeId("");setBpjsHealthEnabled(false);setBpjsEmploymentEnabled(false);setBpjsHealthAmount("");setBpjsEmploymentAmount("");setBpjsHealthMethod("FIXED");setBpjsEmploymentMethod("FIXED");
      await load();
    }catch(e){setError(errorText(e));}
    finally{setSaving(false);}
  }
  const allowanceEmployee=employees.find(e=>e.id===allowanceEmployeeId);
  const allowanceEmployeeCompensation=allowanceEmployee?compensations.filter(c=>c.employee_id===allowanceEmployee.id&&c.effective_from<=allowanceEffectiveFrom&&(!c.effective_to||c.effective_to>=allowanceEffectiveFrom)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0]||compensations.filter(c=>c.employee_id===allowanceEmployee.id).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0]:undefined;
  const allowanceMatches=allowanceEmployeeSearch.trim()?employees.filter(e=>(e.npk+" "+e.full_name).toLowerCase().includes(allowanceEmployeeSearch.trim().toLowerCase())).slice(0,10):[];
  const allowanceComponents=components.filter(c=>c.is_active&&c.component_type==="EARNING"&&c.code===(activeTab==="meal"?"TUNJ_MAKAN":"TUNJ_TRANSPORT"));
  const allowanceFrequency=(_code:string)=>"Terpisah · Ditampilkan sebagai komponen tersendiri";
  async function saveAllowance(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setSaving(true);setError("");setNotice("");
    if(!allowanceEmployee){setError("Pilih karyawan terlebih dahulu.");setSaving(false);return;}
    if(!allowanceEmployeeCompensation){setError("Karyawan belum memiliki jenis penggajian. Atur gaji pokok terlebih dahulu pada tab Kompensasi Karyawan.");setSaving(false);return;}
    const allowancePosition=allowanceEmployee?employeePositionName(allowanceEmployee):"";
    const normalizedAllowancePosition=String(allowancePosition||"").trim().toUpperCase().replace(/\\s+/g," ");
    const isPlant1HeadOfProduction=activeTab==="transport"
      &&String(allowanceEmployee?.placement||"").trim().toUpperCase().replace(/\\s+/g," ").includes("PLANT 1")
      &&normalizedAllowancePosition.includes("KEPALA PRODUKSI");
    if(activeTab==="transport"&&isPlant1HeadOfProduction&&transportSubtab!=="MONTHLY"){
      setError("Kepala Produksi Plant 1 hanya dapat menerima tunjangan transport bulanan.");
      setSaving(false);return;
    }
    if(activeTab==="transport"&&!isPlant1HeadOfProduction&&allowanceEmployeeCompensation.pay_type!==transportSubtab){
      setError("Jenis penggajian karyawan tidak sesuai tab transport yang dipilih.");
      setSaving(false);return;
    }
    if(activeTab==="transport"&&isPlant1HeadOfProduction&&allowanceEmployeeCompensation.pay_type!=="MONTHLY"){
      setError("Kepala Produksi Plant 1 harus memiliki kompensasi Manajemen bulanan sebelum penetapan transport bulanan. Periksa data Kompensasi Karyawan; sistem tidak akan mengubah jenis gaji secara otomatis.");
      setSaving(false);return;
    }
    const component=allowanceComponents[0];
    const amount=Number(allowanceAmount);
    if(!component){setError("Komponen "+(activeTab==="meal"?"uang makan":"transport")+" belum tersedia. Tambahkan komponen melalui Tambah Komponen terlebih dahulu.");setSaving(false);return;}
    if(!Number.isFinite(amount)||amount<0){setError("Nominal tunjangan tidak valid.");setSaving(false);return;}
    try{
      const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
      const {error:e}=await db.from("employee_salary_components").insert({employee_id:allowanceEmployee.id,salary_component_id:component.id,amount,effective_from:allowanceEffectiveFrom});
      if(e)throw e;
      setNotice(component.name+" berhasil diatur untuk "+allowanceEmployee.full_name+".");
      setAllowanceOpen(false);setAllowanceEmployeeSearch("");setAllowanceEmployeeId("");setAllowanceComponentId("");setAllowanceAmount("");await load();
    }catch(e){setError(errorText(e));}finally{setSaving(false);}
  }

  async function deletePeriod(period:Period) {
    if (!["OPEN","PROCESSING"].includes(period.status)) { setError("Periode yang sudah ditinjau, disetujui, dibayar, atau ditutup tidak boleh dihapus."); return; }
    if (!window.confirm("Hapus periode "+period.period_code+"? Hanya periode tanpa payroll run yang dapat dihapus.")) return;
    setSaving(true);setError("");setNotice("");
    try {
      const db=createClient();
      const {count,error:runError}=await db.from("payroll_runs").select("id",{count:"exact",head:true}).eq("payroll_period_id",period.id);
      if(runError)throw runError;
      if((count||0)>0)throw new Error("Periode ini sudah memiliki payroll run dan tidak dapat dihapus.");
      const {error:delError}=await db.from("payroll_periods").delete().eq("id",period.id);
      if(delError)throw delError;
      if(selectedPeriod===period.id)setSelectedPeriod("");
      setNotice("Periode "+period.period_code+" berhasil dihapus.");await load();
    } catch(e){setError(errorText(e));} finally{setSaving(false);}
  }
  async function deleteCompensation(item:Compensation) {
    const employee=employees.find(e=>e.id===item.employee_id);
    if(!window.confirm("Hapus data gaji "+(employee?.full_name||"karyawan")+" yang berlaku mulai "+dateLabel(item.effective_from)+"?"))return;
    setSaving(true);setError("");setNotice("");
    try {
      const db=createClient();const {error:delError}=await db.from("employee_compensation").delete().eq("id",item.id);
      if(delError)throw delError;
      setNotice("Data kompensasi berhasil dihapus.");await load();
    } catch(e){setError(errorText(e));} finally{setSaving(false);}
  }
  async function deleteEmployeeComponent(item:EmployeeComponent) {
    const employee=employees.find(e=>e.id===item.employee_id);
    const component=components.find(x=>x.id===item.salary_component_id);
    if(!window.confirm("Hapus "+(component?.name||"komponen")+" untuk "+(employee?.full_name||"karyawan")+"?"))return;
    setSaving(true);setError("");setNotice("");
    try {
      const db=createClient();const {error:delError}=await db.from("employee_salary_components").delete().eq("id",item.id);
      if(delError)throw delError;
      setNotice("Pengaturan tunjangan karyawan berhasil dihapus.");await load();
    } catch(e){setError(errorText(e));} finally{setSaving(false);}
  }
  async function deleteComponent(item:Component) {
    setSaving(true);setError("");setNotice("");
    try {
      const db=createClient();
      const [assigned,lineItems]=await Promise.all([
        db.from("employee_salary_components").select("id",{count:"exact",head:true}).eq("salary_component_id",item.id),
        db.from("payroll_line_items").select("id",{count:"exact",head:true}).eq("salary_component_id",item.id)
      ]);
      if(assigned.error)throw assigned.error;if(lineItems.error)throw lineItems.error;
      if((assigned.count||0)>0||(lineItems.count||0)>0) {
        if(!window.confirm("Komponen "+item.name+" sudah pernah digunakan. Nonaktifkan saja agar riwayat lama tetap tersimpan?"))return;
        const {error:updateError}=await db.from("salary_components").update({is_active:false}).eq("id",item.id);
        if(updateError)throw updateError;
        setNotice("Komponen digunakan sebelumnya, sehingga dinonaktifkan dan tidak dihapus permanen.");
      } else {
        if(!window.confirm("Hapus komponen "+item.name+" ("+item.code+") secara permanen?"))return;
        const {error:delError}=await db.from("salary_components").delete().eq("id",item.id);
        if(delError)throw delError;
        setNotice("Komponen gaji berhasil dihapus.");
      }
      await load();
    } catch(e){setError(errorText(e));} finally{setSaving(false);}
  }
  async function restoreComponent(item:Component) {
    setSaving(true);setError("");setNotice("");
    try {
      const db=createClient();const {error:updateError}=await db.from("salary_components").update({is_active:true}).eq("id",item.id);
      if(updateError)throw updateError;setNotice("Komponen diaktifkan kembali.");await load();
    } catch(e){setError(errorText(e));} finally{setSaving(false);}
  }
  async function updatePeriodStatus(period:Period,next:PeriodStatus) {
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");
      const {error:e}=await db.from("payroll_periods").update({status:next}).eq("id",period.id);if(e)throw e;
      setNotice("Status periode diperbarui menjadi "+statusLabels[next]+".");await load();
    }catch(e){setError(errorText(e));}finally{setSaving(false);}
  }
  const input="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600";
  const fieldLabel="block text-xs font-medium text-slate-600";
  const selectedPeriodDetails=periods.find(p=>p.id===selectedPeriod);
  const previewCutoffForSelectedPeriod = selectedPeriodDetails
    ? resolvePayrollPreviewCutoff(selectedPeriodDetails.start_date, selectedPeriodDetails.end_date, today()) || selectedPeriodDetails.start_date
    : today();
  const requiredPolicySections=["salary","absence","leave","transport","overtime","bpjs"] as const;
  const effectivePoliciesForSelectedPeriod=useMemo(()=>{
    if(!selectedPeriodDetails)return {bySection:{} as Record<string,any>,missing:[...requiredPolicySections]};
    const bySection:Record<string,any>={};
    policyVersions
      .filter(v=>v.status==="APPROVED"&&v.effective_from<=selectedPeriodDetails.start_date)
      .sort((a,b)=>b.effective_from.localeCompare(a.effective_from))
      .forEach(v=>{const section=String(v.policy_section||"general");if(!bySection[section])bySection[section]=v;});
    return {bySection,missing:requiredPolicySections.filter(section=>!bySection[section])};
  },[policyVersions,selectedPeriodDetails?.id,selectedPeriodDetails?.start_date]);
  const readinessChecks=useMemo(()=>{
    const hasCompensation=!!selectedPeriodDetails&&employees.length>0&&employees.every(employee=>compensations.some(comp=>comp.employee_id===employee.id&&comp.effective_from<=selectedPeriodDetails.end_date&&(!comp.effective_to||comp.effective_to>=selectedPeriodDetails.start_date)));
    return [
      {key:"policy",label:"Kebijakan wajib",ok:effectivePoliciesForSelectedPeriod.missing.length===0,detail:effectivePoliciesForSelectedPeriod.missing.length?("Belum ada versi APPROVED yang efektif untuk: "+effectivePoliciesForSelectedPeriod.missing.join(", ")+"."):"Seluruh kebijakan wajib sudah APPROVED dan efektif pada awal periode."},
      {key:"overtime",label:"Kebijakan lembur",ok:!!effectivePoliciesForSelectedPeriod.bySection.overtime,detail:effectivePoliciesForSelectedPeriod.bySection.overtime?"Versi lembur APPROVED dan efektif tersedia.":"Belum ada kebijakan lembur efektif untuk periode ini."},
      {key:"absence",label:"Kebijakan ketidakhadiran",ok:!!effectivePoliciesForSelectedPeriod.bySection.absence,detail:effectivePoliciesForSelectedPeriod.bySection.absence?"Versi ketidakhadiran APPROVED dan efektif tersedia.":"Belum ada kebijakan ketidakhadiran efektif untuk periode ini."},
      {key:"compensation",label:"Kompensasi karyawan",ok:hasCompensation&&overlappingCompensationEmployees.length===0,detail:employees.length===0?"Data karyawan aktif belum tersedia.":(employees.filter(employee=>!compensations.some(comp=>comp.employee_id===employee.id&&comp.effective_from<=selectedPeriodDetails?.end_date!&&(!comp.effective_to||comp.effective_to>=selectedPeriodDetails?.start_date!))).length+" karyawan belum memiliki kompensasi pada periode ini.")+(overlappingCompensationEmployees.length?(" · "+overlappingCompensationEmployees.length+" karyawan memiliki riwayat kompensasi yang tumpang tindih."): "")},
      {key:"pph21",label:"PPh 21",ok:true,detail:"Dikecualikan (EXCLUDED) sesuai keputusan perusahaan; tidak mengunci payroll."}
    ];
  },[effectivePoliciesForSelectedPeriod,employees,compensations,selectedPeriodDetails?.start_date,selectedPeriodDetails?.end_date,overlappingCompensationEmployees.length]);
  const payrollReadiness=!!selectedPeriodDetails&&readinessChecks.every(check=>check.ok);
  const effectiveBpjsVersion=effectivePoliciesForSelectedPeriod.bySection.bpjs||null;
  const effectiveBpjsSettings=effectiveBpjsVersion?.bpjs_settings||{};
  const bpjsPeriodAssignments=bpjsAssignments.filter(item=>!!currentPeriod&&item.effective_from<=currentPeriod.end_date&&(!item.effective_to||item.effective_to>=currentPeriod.start_date));
  const bpjsTableRows=bpjsPeriodAssignments.map(item=>{
    const employee=employees.find(e=>e.id===item.employee_id)||null;
    const component=components.find(c=>c.id===item.salary_component_id)||null;
    const type=component?.code==="BPJS_KESEHATAN"?"HEALTH":component?.code==="BPJS_KETENAGAKERJAAN"?"EMPLOYMENT":"OTHER";
    const preview=previewEmployees.find(row=>row.employee.id===item.employee_id)||null;
    const comp=activeComp.get(item.employee_id)||null;
    const policyApproved=effectiveBpjsVersion?.status==="APPROVED";
    const sameComponentRows=bpjsPeriodAssignments.filter(other=>other.employee_id===item.employee_id&&other.salary_component_id===item.salary_component_id);
    const duplicate=sameComponentRows.length>1;
    let basis=component?.calculation_method==="PERCENTAGE"?"Dasar upah sesuai kebijakan BPJS":"Nominal tetap per periode";
    let amount:number|null=null;
    let amountNote="";
    if(duplicate){amountNote="Terdapat lebih dari satu penetapan aktif untuk komponen ini; perlu rekonsiliasi."; }
    else if(!policyApproved){amountNote="Menunggu versi kebijakan BPJS APPROVED yang efektif pada periode ini.";}
    else if(component?.calculation_method==="FIXED"){amount=Number(item.amount||0);amountNote="Nominal tetap dari penetapan karyawan.";}
    else if(component?.calculation_method==="PERCENTAGE"){
      const setting=type==="HEALTH"?effectiveBpjsSettings.health:type==="EMPLOYMENT"?effectiveBpjsSettings.employment:null;
      if(!preview||preview.bpjsStatus!=="KNOWN"||preview.basePay===null||!setting?.wage_base){
        amountNote="Nominal tersedia setelah Pratinjau Payroll berhasil menghitung dasar upah.";
      }else{
        const roleAllowance=preview.items.filter(row=>row.code==="TUNJ_JABATAN"&&row.method==="FIXED").reduce((sum,row)=>sum+Number(row.amount||0),0);
        const wageBase=setting.wage_base==="BASIC_PLUS_FIXED"?preview.basePay+roleAllowance:preview.basePay;
        if(type==="HEALTH"){
          const cap=Number(setting.monthly_wage_cap||0);
          const cappedBase=cap>0?Math.min(wageBase,cap):wageBase;
          amount=cappedBase*Number(item.amount||0)/100;
          basis=setting.wage_base==="BASIC_PLUS_FIXED"?"Gaji pokok + tunjangan tetap (dibatasi plafon kebijakan)":"Gaji pokok (dibatasi plafon kebijakan)";
        }else if(type==="EMPLOYMENT"){
          amount=wageBase*Number(item.amount||0)/100;
          basis=setting.wage_base==="BASIC_PLUS_FIXED"?"Gaji pokok + tunjangan tetap":"Gaji pokok";
        }
        amountNote=amount===null?"Dasar perhitungan tidak tersedia.":"Hasil memakai dasar upah pada Pratinjau Payroll dan kebijakan BPJS efektif.";
      }
    }else amountNote="Metode komponen belum dikenali.";
    const status=duplicate?"DUPLICATE":!policyApproved?"PENDING":amount===null?"PENDING":"ACTIVE";
    const contractRows=employeeContractsForBpjs.filter(contract=>contract.employee_id===item.employee_id&&contract.status==="ACTIVE"&&contract.start_date<=(currentPeriod?.start_date||item.effective_from)&&(!contract.end_date||contract.end_date>=(currentPeriod?.start_date||item.effective_from)));
    const employmentRelation=contractRows.length===1?contractRows[0].contract_type:contractRows.length>1?"Kontrak ganda":"Tidak ada kontrak aktif";
    return {id:item.id,employee,component,type,basis,rate:component?.calculation_method==="PERCENTAGE"?Number(item.amount||0):null,amount,amountNote,effectiveFrom:item.effective_from,effectiveTo:item.effective_to,status,comp,employmentRelation,assignmentSource:item.assignment_source||"INDIVIDUAL"};
  }).sort((a,b)=>(a.employee?.full_name||"").localeCompare(b.employee?.full_name||"")||a.type.localeCompare(b.type)||a.effectiveFrom.localeCompare(b.effectiveFrom));
  const bpjsFilteredRows=bpjsTableRows.filter(row=>{
    const department=row.employee?(Array.isArray(row.employee.departments)?row.employee.departments[0]?.name:row.employee.departments?.name)||"":"";
    const q=bpjsTableSearch.trim().toLocaleLowerCase("id-ID");
    const typeMatch=bpjsTableType==="ALL"||(bpjsTableType==="BPJS_KESEHATAN"&&row.type==="HEALTH")||(bpjsTableType==="BPJS_KETENAGAKERJAAN"&&row.type==="EMPLOYMENT");
    const statusMatch=bpjsTableStatus==="ALL"||(bpjsTableStatus==="ACTIVE"&&row.status==="ACTIVE")||(bpjsTableStatus==="PENDING"&&row.status!=="ACTIVE");
    return typeMatch&&statusMatch&&(bpjsTableDepartment==="ALL"||department===bpjsTableDepartment)&&(!q||[row.employee?.npk,row.employee?.full_name,row.component?.name,department].some(value=>String(value||"").toLocaleLowerCase("id-ID").includes(q)));
  });
  const bpjsHealthRows=bpjsTableRows.filter(row=>row.type==="HEALTH");
  const bpjsEmploymentRows=bpjsTableRows.filter(row=>row.type==="EMPLOYMENT");
  const bpjsSum=(rows:typeof bpjsTableRows)=>rows.every(row=>row.amount!==null)?rows.reduce((sum,row)=>sum+Number(row.amount||0),0):null;
  const bpjsHealthTotal=bpjsSum(bpjsHealthRows);
  const bpjsEmploymentTotal=bpjsSum(bpjsEmploymentRows);
  const bpjsGrandTotal=bpjsHealthTotal!==null&&bpjsEmploymentTotal!==null?bpjsHealthTotal+bpjsEmploymentTotal:null;
  const bpjsHealthParticipants=new Set(bpjsHealthRows.map(row=>row.employee?.id).filter(Boolean)).size;
  const bpjsEmploymentParticipants=new Set(bpjsEmploymentRows.map(row=>row.employee?.id).filter(Boolean)).size;
  function exportBpjsRows(){
    const XLSX=require("xlsx");
    const rows=bpjsFilteredRows.map((row,index)=>({
      No:index+1,
      NPK:row.employee?.npk||"",
      "Nama Karyawan":row.employee?.full_name||"",
      "Hubungan Kerja":row.employmentRelation,
      "Sumber Pengaturan":row.assignmentSource==="MASSAL"?"Massal":"Individual",
      "Jenis BPJS":row.type==="HEALTH"?"BPJS Kesehatan":row.type==="EMPLOYMENT"?"BPJS Ketenagakerjaan":"Lainnya",
      "Komponen Potongan":row.component?.name||"",
      "Dasar Perhitungan":row.basis,
      "Persentase":row.rate===null?"—":row.rate+"%",
      "Nominal Potongan":row.amount===null?"Belum dihitung":row.amount,
      "Berlaku Sejak":row.effectiveFrom,
      "Berlaku Sampai":row.effectiveTo||"Aktif",
      "Status":row.status==="ACTIVE"?"Aktif":row.status==="DUPLICATE"?"Duplikasi penetapan":"Perlu pemeriksaan",
      "Catatan":row.amountNote
    }));
    const sheet=XLSX.utils.json_to_sheet(rows);
    const book=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,sheet,"Potongan BPJS");
    XLSX.writeFile(book,"Laporan_Potongan_BPJS.xlsx");
  }

  const readinessBlockers=readinessChecks.filter(check=>!check.ok);
  if(authorized===null||loading&&authorized===null)return <div className="min-h-[60vh] grid place-items-center"><div className="flex flex-col items-center gap-3 text-slate-500"><span className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-700 border-t-transparent"/><p className="text-sm">Memverifikasi akses dan memuat data Payroll...</p></div></div>;
  if(authorized===false)return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"><b>Akses Payroll belum tersedia.</b><p className="mt-1">{error||"Akun belum mendapat persetujuan akses HRM. Hubungi Super Admin."}</p></div>;
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">COMPENSATION</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Payroll Management</h1><p className="mt-2 text-sm text-slate-500">Pengaturan periode, kompensasi karyawan, dan komponen penghasilan/potongan.</p></div><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></header>
    <nav className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2" aria-label="Navigasi Payroll"><button onClick={()=>setActiveTab("settings")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab==="settings"?"bg-[#176044] text-white shadow-sm":"text-slate-600 hover:bg-white hover:text-slate-900"}`}>Pengaturan Payroll</button><button onClick={()=>setActiveTab("compensation")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab==="compensation"?"bg-[#176044] text-white shadow-sm":"text-slate-600 hover:bg-white hover:text-slate-900"}`}>Kompensasi Karyawan</button><button onClick={()=>setActiveTab("raises")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab==="raises"?"bg-[#176044] text-white shadow-sm":"text-slate-600 hover:bg-white hover:text-slate-900"}`}>Kenaikan Gaji</button><button onClick={()=>setActiveTab("transport")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab==="transport"?"bg-[#176044] text-white shadow-sm":"text-slate-600 hover:bg-white hover:text-slate-900"}`}>Tunjangan Transport</button><button onClick={()=>setActiveTab("meal")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab==="meal"?"bg-[#176044] text-white shadow-sm":"text-slate-600 hover:bg-white hover:text-slate-900"}`}>Uang Makan</button><button onClick={()=>setActiveTab("bpjs")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab==="bpjs"?"bg-[#176044] text-white shadow-sm":"text-slate-600 hover:bg-white hover:text-slate-900"}`}>Potongan BPJS</button><button onClick={()=>setActiveTab("deductions")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab==="deductions"?"bg-[#176044] text-white shadow-sm":"text-slate-600 hover:bg-white hover:text-slate-900"}`}>Potongan Lainnya</button><button onClick={()=>setActiveTab("preview")} className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab==="preview"?"bg-[#176044] text-white shadow-sm":"text-slate-600 hover:bg-white hover:text-slate-900"}`}>Pratinjau Payroll</button></nav>
    {error&&<div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={17}/>{error}</div>}
    {notice&&<div role="status" className="flex gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17}/>{notice}</div>}
    {activeTab==="settings"&&<>
    {policyNotice&&<div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{policyNotice}</div>}
    {policy&&<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Kebijakan Payroll PT APP</h2><p className="mt-1 text-xs text-slate-500">Konfigurasi perusahaan yang menjadi dasar pengembangan payroll.</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">Tersimpan</span></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><PolicyItem label="Basis gaji" value={policy.pay_basis==="MIXED"?"Harian + Bulanan":policy.pay_basis}/><PolicyItem label="Periode" value={`Tanggal ${policy.period_start_day}–${policy.period_end_day}`}/><PolicyItem label="Pembayaran" value={`Tanggal ${policy.payment_day}`}/><PolicyItem label="Lembur" value={policy.overtime_method_label}/><PolicyItem label="PPh 21" value={policy.pph21_mode==="CALCULATED"?"Dihitung setelah penghasilan bruto":policy.pph21_mode}/></div><p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-700">Status kebijakan lembur dan ketidakhadiran mengikuti versi APPROVED yang efektif pada periode payroll terpilih. PPh 21 tetap dikecualikan (EXCLUDED) sesuai keputusan perusahaan dan tidak dihitung dalam potongan payroll.</p></section>}
    {selectedPeriodDetails&&<section className={`rounded-2xl border p-4 text-sm leading-6 ${payrollReadiness?"border-emerald-200 bg-emerald-50 text-emerald-900":"border-amber-200 bg-amber-50 text-amber-900"}`} aria-live="polite">
      <div className="flex items-start gap-2"><CheckCircle2 size={18} className="mt-0.5 shrink-0"/><div className="min-w-0">
        <strong>{payrollReadiness?"Kesiapan payroll: persyaratan kebijakan terpenuhi.":"Mode persiapan payroll: masih ada persyaratan yang perlu dilengkapi."}</strong>
        <p className="mt-1 text-xs">{payrollReadiness?"Seluruh kebijakan wajib telah disetujui dan efektif untuk periode terpilih. PPh 21 tetap dikecualikan sesuai keputusan perusahaan.":"Status dihitung dari versi kebijakan APPROVED yang efektif pada awal periode dan cakupan kompensasi karyawan."}</p>
        {readinessBlockers.length>0&&<ul className="mt-2 list-disc space-y-1 pl-4 text-xs">{readinessBlockers.map(item=><li key={item.key}><b>{item.label}:</b> {item.detail}</li>)}</ul>}
        <p className="mt-2 text-xs">PPh 21: dikecualikan (EXCLUDED), tidak menjadi pengunci payroll.</p>
      </div></div>
    </section>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Karyawan Aktif" value={loading?"Memuat":employees.length} icon={<Users size={17}/>}/><Stat label="Periode Penggajian" value={loading?"Memuat":periods.length} icon={<CalendarDays size={17}/>}/><Stat label="Kompensasi Tercatat" value={loading?"Memuat":activeComp.size} icon={<Wallet size={17}/>}/><Stat label="Komponen Gaji" value={loading?"Memuat":components.filter(c=>c.is_active).length} icon={<Settings2 size={17}/>}/>
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Periode Penggajian</h2><p className="mt-1 text-xs text-slate-500">Cut-off tanggal 29 bulan sebelumnya sampai tanggal 28 bulan berjalan; pembayaran tanggal 5.</p></div><button onClick={()=>setPeriodOpen(true)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white"><Plus size={15}/> Buat Periode</button></div>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-3">Kode</th><th className="px-3 py-3">Periode</th><th className="px-3 py-3">Pembayaran</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Karyawan belum diatur</th><th className="px-3 py-3">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={6} className="p-8 text-center text-slate-500">Memuat...</td></tr>:periods.length===0?<tr><td colSpan={6} className="p-8 text-center text-slate-500">Belum ada periode payroll.</td></tr>:periods.map(p=><tr key={p.id} aria-selected={selectedPeriod===p.id} className={selectedPeriod===p.id?"bg-emerald-50/70":"hover:bg-slate-50"}><td className="px-3 py-3 font-medium">{p.period_code}{selectedPeriod===p.id&&<span className="ml-2 inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">Aktif</span>}</td><td className="px-3 py-3">{dateLabel(p.start_date)} – {dateLabel(p.end_date)}</td><td className="px-3 py-3">{dateLabel(p.payment_date)}</td><td className="px-3 py-3">{statusLabels[p.status]}</td><td className="px-3 py-3">{employees.length-activeComp.size} karyawan</td><td className="px-3 py-3"><div className="flex gap-1"><button type="button" aria-pressed={selectedPeriod===p.id} onClick={()=>{if(selectedPeriod!==p.id){setSelectedPeriod(p.id);setPreviewOpen(false);setPreviewReady(false);setPreviewEmployees([]);setPreviewAudit([]);setCurrentPayrollRun(null);setError("");setNotice("Periode "+p.period_code+" dipilih.");}}} disabled={selectedPeriod===p.id} className={selectedPeriod===p.id?"rounded-lg border border-emerald-200 bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-800 cursor-default":"rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs hover:border-emerald-300 hover:bg-emerald-50"}>{selectedPeriod===p.id?"Terpilih":"Pilih"}</button><button onClick={()=>void deletePeriod(p)} title="Hapus periode" disabled={saving||!["OPEN","PROCESSING"].includes(p.status)} className="rounded-lg border border-rose-200 p-1.5 text-rose-700 disabled:opacity-30"><Trash2 size={14}/></button></div></td></tr>)}</tbody></table></div>
      {selectedPeriodDetails&&<div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/40 p-4"><div className="flex flex-col justify-between gap-2 sm:flex-row"><div><h3 className="font-semibold text-slate-900">{selectedPeriodDetails.period_label}</h3><p className="mt-1 text-xs text-slate-600">Cakupan kompensasi aktif: {coverage} dari {employees.length} karyawan.</p></div><span className="text-xs font-semibold text-emerald-800">{statusLabels[selectedPeriodDetails.status]}</span></div><div className="mt-3 flex flex-wrap gap-2"><button onClick={()=>void updatePeriodStatus(selectedPeriodDetails,"PROCESSING")} disabled={saving||selectedPeriodDetails.status!=="OPEN"} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium disabled:opacity-40">Mulai Persiapan Payroll</button><button onClick={()=>void buildPayrollPreview()} disabled={previewLoading||saving||selectedPeriodDetails.status!=="PROCESSING"||(!!currentPayrollRun&&currentPayrollRun.status!=="REJECTED")} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white disabled:opacity-50">{previewLoading?"Menyiapkan...":"Pratinjau Rincian Payroll"}</button><button onClick={()=>void refreshPayrollRun()} disabled={saving} className="h-9 rounded-lg border border-slate-200 px-3 text-xs">Muat Status Run</button></div>
      {currentPayrollRun&&<div className="mt-4 rounded-xl border border-slate-200 bg-white p-3"><div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-sm font-semibold">Payroll Run #{currentPayrollRun.run_number} · {currentPayrollRun.run_type==="ADJUSTMENT"?"Adjustment":"Normal"}</h4><p className="mt-1 text-xs text-slate-500">Status: {currentPayrollRun.status} · {currentPayrollRun.total_employees||0} karyawan</p><p className="mt-1 text-xs text-slate-600">Bruto Rp {Number(currentPayrollRun.total_earnings||0).toLocaleString("id-ID")} · Potongan Rp {Number(currentPayrollRun.total_deductions||0).toLocaleString("id-ID")} · Netto Rp {Number(currentPayrollRun.total_net_pay||0).toLocaleString("id-ID")}</p>{currentPayrollRun.review_note&&<p className="mt-2 text-xs text-slate-600">Catatan HRD: {currentPayrollRun.review_note}</p>}{currentPayrollRun.rejection_note&&<p className="mt-2 text-xs text-rose-700">Alasan penolakan: {currentPayrollRun.rejection_note}</p>}</div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">{currentPayrollRun.status}</span></div>
      <div className="mt-3 flex flex-wrap gap-2">{currentPayrollRun.status==="CALCULATED"&&currentRole==="HRD"&&<button onClick={()=>void reviewPayroll()} disabled={saving} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white">Review Payroll (HRD)</button>}{currentPayrollRun.status==="REVIEWED"&&currentRole==="SUPER_ADMIN"&&<><button onClick={()=>void approvePayroll()} disabled={saving} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white">Setujui Payroll</button><button onClick={()=>void rejectPayroll()} disabled={saving} className="h-9 rounded-lg border border-rose-200 px-3 text-xs text-rose-700">Tolak & Kembalikan</button></>}{currentPayrollRun.status==="APPROVED"&&currentRole==="SUPER_ADMIN"&&<><input value={paymentReference} onChange={e=>setPaymentReference(e.target.value)} placeholder="Referensi transfer / bukti bayar" className="h-9 min-w-60 rounded-lg border border-slate-200 px-3 text-xs"/><button onClick={()=>void markPayrollPaid()} disabled={saving||paymentReference.trim().length<3} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white">Catat Dibayar</button></>}{currentPayrollRun.status==="PAID"&&currentRole==="SUPER_ADMIN"&&<button onClick={()=>void closePayroll()} disabled={saving} className="h-9 rounded-lg border border-slate-200 px-3 text-xs">Tutup Payroll</button>}</div>
      <div className="mt-3 border-t border-slate-100 pt-3"><p className="text-xs font-semibold">Riwayat proses dan persetujuan</p>{runApprovals.map(log=><div key={log.id} className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-slate-500"><span>{log.action} · {log.actor_role}{log.note?" · "+log.note:""}</span><span>{new Date(log.created_at).toLocaleString("id-ID")}</span></div>)}</div></div>}</div>}
    </section>
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Kebijakan Perhitungan Payroll PT APP</h2><p className="mt-1 text-xs text-slate-500">Pengaturan dibagi per kategori. Setiap perubahan disimpan sebagai versi draft tersendiri.</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">{policyVersions.filter(v=>v.status==="APPROVED").length} versi disetujui</span></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[
            ["salary","01","Kebijakan Gaji Pokok","Basis harian/bulanan, periode 29–28, pembayaran tanggal 5, prorata 22/25 hari."],
            ["absence","02","Kebijakan Ketidakhadiran","Alpha, izin, sakit dengan SKD, kecelakaan kerja, dan jadwal OFF."],
            ["leave","03","Kebijakan Cuti","Hak upah cuti PKWTT dan klasifikasi cuti lainnya."],
            ["transport","04","Kebijakan Tunjangan Transport","Transport bulanan/per kilometer dan ketentuan saat tidak masuk."],
            ["overtime","05","Kebijakan Lembur","Lembur hari kerja, OFF, dan hari libur resmi."],
            ["bpjs","06","Kebijakan BPJS","BPJS Kesehatan dan Ketenagakerjaan serta dasar potongan."],
            ["tax","07","Kebijakan PPh 21","Status pajak; perhitungan otomatis tetap ditunda."]
          ].map(([key,no,title,desc])=><div key={key} className="rounded-xl border border-slate-200 p-4"><div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-400">{no}</span><span className="text-[11px] text-slate-500">{policyVersions.filter(v=>v.policy_section===key).length} versi</span></div><h3 className="mt-2 text-sm font-semibold">{title}</h3><p className="mt-1 min-h-10 text-xs leading-5 text-slate-500">{desc}</p><button onClick={()=>{setPolicySection(key as any);setPolicyEditOpen(true);}} className="mt-3 h-9 rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-emerald-800">Atur kebijakan</button></div>)}
        </div>
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">Kebijakan gaji pokok menjadi tahap pertama. Hanya versi yang disetujui dan sudah berlaku pada tanggal periode yang boleh digunakan. PPh 21 tetap nonaktif sesuai keputusan perusahaan.</p>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><h3 className="font-semibold">Riwayat versi kebijakan</h3><span className="text-xs text-slate-500">{policyVersions.length} versi</span></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[720px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-3">Versi</th><th className="p-3">Kategori</th><th className="p-3">Tanggal efektif</th><th className="p-3">Status</th><th className="p-3">Catatan</th><th className="p-3">Aksi</th></tr></thead><tbody>{policyVersions.map(v=><tr key={v.id} className="border-t"><td className="p-3">v{v.version}</td><td className="p-3">{v.policy_section||"general"}</td><td className="p-3">{dateLabel(v.effective_from)}</td><td className="p-3">{v.status}</td><td className="p-3">{v.notes||"—"}</td><td className="p-3"><div className="flex items-center gap-2">{v.status==="DRAFT"?<><button onClick={()=>void approvePolicyVersion(v)} disabled={saving} className="rounded-lg border border-emerald-200 px-3 py-1.5 text-emerald-800 disabled:opacity-40">Setujui</button><button onClick={()=>void deletePolicyDraft(v)} disabled={saving} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-rose-700 disabled:opacity-40"><Trash2 size={13}/> Hapus</button></>:v.status==="APPROVED"?<button onClick={()=>openPolicyCorrection(v)} disabled={saving} className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-2.5 py-1.5 text-amber-800 disabled:opacity-40"><Pencil size={13}/> Koreksi tanggal</button>:"—"}</div></td></tr>)}</tbody></table></div></div>
    </section>    </>}
    {activeTab==="compensation"&&<section className="flex min-h-[calc(100vh-150px)] flex-col">
      <div className="flex min-h-[calc(100vh-150px)] flex-1 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Kompensasi Karyawan</h2><p className="mt-1 text-xs text-slate-500">Penetapan gaji awal dan perubahan tarif berdasarkan periode terpilih.</p></div>
          <div className="flex flex-wrap gap-2">
            <button onClick={downloadCompTemplate} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold">Template Excel</button>
            <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-slate-200 px-3 text-xs font-semibold">Import Excel<input type="file" accept=".xlsx,.xls" className="hidden" onChange={e=>{const f=e.target.files?.[0];if(f)void parseCompFile(f);e.currentTarget.value="";}}/></label>
            <button onClick={()=>setCompOpen(true)} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white"><Plus size={14} className="mr-1 inline"/> Atur Gaji</button>
          </div>
        </div>
        <div className="mt-4 grid shrink-0 gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Total karyawan aktif</p><p className="mt-1 text-xl font-semibold text-slate-900">{employees.length}</p></div>
          <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Sudah memiliki kompensasi</p><p className="mt-1 text-xl font-semibold text-emerald-800">{coverage}</p></div>
          <div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-amber-700">Belum diatur pada periode ini</p><p className="mt-1 text-xl font-semibold text-amber-800">{missing.length}</p></div>
        </div>
        <div className="mt-4 flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div><h3 className="text-sm font-semibold text-slate-800">Daftar Kompensasi</h3><p className="mt-1 text-xs text-slate-500">{currentPeriod?currentPeriod.period_label:"Pilih periode payroll untuk melihat status kompensasi."}</p></div>
          <div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">Aktif: {coverage}</span><span className="rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-800">Belum diatur: {missing.length}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">Riwayat tersimpan: {compensations.length}</span></div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <select value={compListDepartment} onChange={e=>setCompListDepartment(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua departemen</option>{compensationDepartments.map(name=><option key={name} value={name}>{name}</option>)}</select>
          <select value={compListPosition} onChange={e=>setCompListPosition(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua jabatan</option>{compensationPositions.map(name=><option key={name} value={name}>{name}</option>)}</select>
          <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={compListSearch} onChange={e=>setCompListSearch(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-xs" placeholder="Cari nama karyawan atau NPK"/></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Menampilkan {compensationListEmployees.length} dari {employees.length} karyawan aktif.</p>
        <div className="mt-3 min-h-[320px] flex-1 overflow-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500"><tr><th className="p-3">Karyawan</th><th className="p-3">Jenis</th><th className="p-3">Gaji Pokok</th><th className="p-3">Tunjangan Jabatan</th><th className="p-3">Mulai berlaku</th><th className="p-3">Sampai</th><th className="p-3">Status</th><th className="p-3 text-right">Aksi</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {loading?<tr><td colSpan={8} className="p-8 text-center text-slate-500">Memuat data kompensasi...</td></tr>:compensationListEmployees.length===0?<tr><td colSpan={8} className="p-8 text-center text-slate-500">Tidak ada karyawan yang sesuai filter.</td></tr>:compensationListEmployees.map(employee=>{
                const comp=activeComp.get(employee.id)||null;
                const latest=compensations.filter(x=>x.employee_id===employee.id).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0]||null;
                const displayComp=comp||(!currentPeriod?latest:null);
                const roleComponent=components.find(x=>x.code==="TUNJ_JABATAN");
                const roleAllowanceRows=displayComp?employeeComponents.filter(x=>x.employee_id===employee.id&&x.salary_component_id===roleComponent?.id&&x.effective_from<=displayComp.effective_from&&(!x.effective_to||x.effective_to>=displayComp.effective_from)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from)||a.id.localeCompare(b.id)):[];
                const latestRoleDate=roleAllowanceRows[0]?.effective_from||null;
                const latestRoleRows=latestRoleDate?roleAllowanceRows.filter(x=>x.effective_from===latestRoleDate):[];
                const roleAllowance=latestRoleRows.length===1?Number(latestRoleRows[0].amount||0):0;
                const roleAllowanceHasConflict=latestRoleRows.length>1;
                const notYetEffective=!comp&&!!latest&&!!currentPeriod&&latest.effective_from>currentPeriod.end_date;
                return <tr key={employee.id} className="hover:bg-slate-50/70">
                  <td className="p-3 font-medium text-slate-800">{employee.full_name}<p className="font-normal text-slate-400">{employee.npk}</p></td>
                  <td className="p-3">{displayComp?(displayComp.pay_type==="DAILY"?"Harian":"Bulanan"):"—"}</td>
                  <td className="p-3">{displayComp?Number(displayComp.daily_rate??displayComp.monthly_salary??0).toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}):"—"}</td>
                  <td className="p-3">{roleAllowanceHasConflict?<span className="text-rose-700">Perlu diperiksa</span>:roleAllowance>0?roleAllowance.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}):"—"}</td>
                  <td className="p-3">{displayComp?dateLabel(displayComp.effective_from):latest?dateLabel(latest.effective_from):"—"}</td>
                  <td className="p-3">{displayComp?(displayComp.effective_to?dateLabel(displayComp.effective_to):"Aktif"):latest?.effective_to?dateLabel(latest.effective_to):"—"}</td>
                  <td className="p-3">{comp?<span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">Aktif pada periode</span>:!currentPeriod&&displayComp?<span className="rounded-full bg-sky-50 px-2.5 py-1 font-medium text-sky-800">Tersimpan · belum ada periode</span>:notYetEffective?<span className="rounded-full bg-sky-50 px-2.5 py-1 font-medium text-sky-800">Belum berlaku</span>:<span className="rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-800">Belum diatur</span>}</td>
                  <td className="p-3 text-right"><div className="flex justify-end gap-1">{displayComp&&<button type="button" onClick={()=>{const role=components.find(x=>x.code==="TUNJ_JABATAN");const rows=employeeComponents.filter(x=>x.employee_id===employee.id&&x.salary_component_id===role?.id&&x.effective_from<=displayComp.effective_from&&(!x.effective_to||x.effective_to>=displayComp.effective_from)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from));const date=rows[0]?.effective_from;const activeRows=date?rows.filter(x=>x.effective_from===date):[];setCompEditTarget(displayComp);setCompEditReason("");setCompEmployeeId(employee.id);setCompEmployeeSearch(employee.npk+" — "+employee.full_name);setPayType(displayComp.pay_type);setDailyRate(String(displayComp.daily_rate??""));setMonthlySalary(String(displayComp.monthly_salary??""));setMonthlyProrataDays(String(displayComp.monthly_prorata_days||22) as "22"|"25");setHasRoleAllowance(activeRows.length===1&&Number(activeRows[0].amount)>0);setRoleAllowance(activeRows.length===1?String(activeRows[0].amount):"");setEffectiveFrom(displayComp.effective_from);setCompOpen(true);}} disabled={saving} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"><Pencil size={13}/> Edit</button>}{comp?<button type="button" onClick={()=>void deleteCompensation(comp)} disabled={saving} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40"><Trash2 size={13}/> Hapus</button>:!displayComp&&<button type="button" onClick={()=>{setCompEditTarget(null);setCompEmployeeId(employee.id);setCompEmployeeSearch(employee.npk+" — "+employee.full_name);setPayType("DAILY");setDailyRate("");setMonthlySalary("");setEffectiveFrom(currentPeriod?.start_date||today());setCompOpen(true);}} className="inline-flex items-center gap-1 rounded-lg bg-[#176044] px-2.5 py-1.5 text-xs font-semibold text-white"><Plus size={13}/> Atur Gaji</button>}</div></td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        {missing.length>0&&<p className="mt-3 shrink-0 text-xs text-amber-700">{missing.length} karyawan belum memiliki kompensasi aktif pada periode terpilih. Lengkapi melalui tombol Atur Gaji pada baris karyawan.</p>}
        {overlappingCompensationEmployees.length>0&&<div className="mt-3 shrink-0 rounded-xl border border-rose-200 bg-rose-50 p-3"><p className="text-xs font-semibold text-rose-800">{overlappingCompensationEmployees.length} karyawan memiliki rentang kompensasi yang bertumpang tindih.</p><p className="mt-1 text-xs text-rose-700">Periksa riwayat gaji karyawan berikut sebelum payroll dilanjutkan: {overlappingCompensationEmployees.slice(0,12).map(e=>e.npk+" · "+e.full_name).join("; ")}{overlappingCompensationEmployees.length>12?" dan lainnya.":""}</p></div>}
      </div>
    </section>}
    {activeTab==="raises"&&<section className="space-y-4"><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Riwayat Kenaikan Gaji</h2><p className="mt-1 text-xs text-slate-500">Nominal lama, nominal baru, tanggal efektif, alasan dan sumber perubahan.</p></div><div className="flex flex-wrap gap-2"><button onClick={downloadRaiseTemplate} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold">Unduh Template Excel</button><label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-slate-200 px-3 text-xs font-semibold">Import Excel<input type="file" accept=".xlsx,.xls" className="hidden" onChange={e=>{const f=e.target.files?.[0];if(f)void parseRaiseFile(f);e.currentTarget.value="";}}/></label><button onClick={()=>setRaiseOpen(true)} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white"><Plus size={14} className="mr-1 inline"/> Catat Kenaikan</button></div></div><div className="mt-4 grid gap-3 sm:grid-cols-3">
      <select value={compListDepartment} onChange={e=>setCompListDepartment(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua departemen</option>{compensationDepartments.map(name=><option key={name} value={name}>{name}</option>)}</select>
      <select value={compListPosition} onChange={e=>setCompListPosition(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua jabatan</option>{compensationPositions.map(name=><option key={name} value={name}>{name}</option>)}</select>
      <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={compListSearch} onChange={e=>setCompListSearch(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-xs" placeholder="Cari nama karyawan atau NPK"/></div>
    </div><p className="mt-2 text-xs text-slate-500">Menampilkan {filteredSalaryHistory.length} dari {salaryHistory.length} riwayat.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[850px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-3">Karyawan</th><th className="p-3">Jenis</th><th className="p-3">Gaji lama</th><th className="p-3">Gaji baru</th><th className="p-3">Kenaikan</th><th className="p-3">Berlaku</th><th className="p-3">Alasan</th><th className="p-3">Sumber</th></tr></thead><tbody>{filteredSalaryHistory.map(h=>{const e=employees.find(x=>x.id===h.employee_id);const delta=Number(h.new_amount)-Number(h.old_amount);return <tr key={h.id} className="border-t border-slate-100"><td className="p-3 font-medium">{e?.full_name||"Karyawan"}<div className="text-slate-400">{e?.npk||"—"}</div></td><td className="p-3">{h.pay_type==="DAILY"?"Harian":"Bulanan"}</td><td className="p-3">Rp {Number(h.old_amount).toLocaleString("id-ID")}</td><td className="p-3 font-semibold">Rp {Number(h.new_amount).toLocaleString("id-ID")}</td><td className="p-3 text-emerald-700">+Rp {delta.toLocaleString("id-ID")} ({Number(h.old_amount)>0?(delta/Number(h.old_amount)*100).toFixed(1):"—"}%)</td><td className="p-3">{dateLabel(h.effective_from)}</td><td className="p-3">{h.reason||"—"}</td><td className="p-3">{h.source==="IMPORT"?"Impor":"Manual"}</td></tr>})}{!filteredSalaryHistory.length&&<tr><td colSpan={8} className="p-8 text-center text-slate-500">{salaryHistory.length?"Tidak ada riwayat yang sesuai filter.":"Belum ada riwayat kenaikan gaji."}</td></tr>}</tbody></table></div></div></section>}
    {(activeTab==="transport"||activeTab==="meal")&&<section className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">{activeTab==="transport"?"Tunjangan Transport Karyawan":"Uang Makan Reguler"}</h2><p className="mt-1 text-xs text-slate-500">{activeTab==="transport"?"Transport Harian berbasis kehadiran dan Transport Bulanan menggunakan prorata tetap 22 hari. Tunjangan jabatan dikelola pada Kompensasi Karyawan.":"Kelola uang makan reguler secara terpisah dari penggantian uang makan dinas luar."}</p></div><div className="flex flex-wrap gap-2">{activeTab==="transport"&&<><button onClick={downloadTransportTemplate} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold">Template Excel</button><label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-slate-200 px-3 text-xs font-semibold">Import Excel<input type="file" accept=".xlsx,.xls" className="hidden" onChange={e=>{const file=e.target.files?.[0];if(file)void parseTransportFile(file);e.currentTarget.value="";}}/></label></>}<button onClick={()=>setComponentOpen(true)} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold"><Plus size={14} className="mr-1 inline"/> Tambah Komponen</button><button onClick={()=>setAllowanceOpen(true)} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white"><Plus size={14} className="mr-1 inline"/>{activeTab==="transport"?(transportSubtab==="DAILY"?"Atur Transport Harian":"Atur Transport Bulanan"):"Atur Uang Makan Reguler"}</button></div></div>
        {activeTab==="transport"&&<div className="mt-4 flex flex-wrap gap-2 border-b border-slate-100 pb-3"><button type="button" onClick={()=>setTransportSubtab("DAILY")} className={`rounded-lg px-4 py-2 text-sm font-semibold ${transportSubtab==="DAILY"?"bg-emerald-700 text-white":"border border-slate-200 text-slate-600"}`}>Transport Harian</button><button type="button" onClick={()=>setTransportSubtab("MONTHLY")} className={`rounded-lg px-4 py-2 text-sm font-semibold ${transportSubtab==="MONTHLY"?"bg-emerald-700 text-white":"border border-slate-200 text-slate-600"}`}>Transport Bulanan (Prorata 22 Hari)</button></div>}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <select value={compListDepartment} onChange={e=>setCompListDepartment(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua departemen</option>{compensationDepartments.map(name=><option key={name} value={name}>{name}</option>)}</select>
          <select value={compListPosition} onChange={e=>setCompListPosition(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua jabatan</option>{compensationPositions.map(name=><option key={name} value={name}>{name}</option>)}</select>
          <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={compListSearch} onChange={e=>setCompListSearch(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-xs" placeholder="Cari nama karyawan atau NPK"/></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Menampilkan {filteredAllowanceRows.length} dari {employeeComponents.filter(item=>components.find(x=>x.id===item.salary_component_id)?.code===(activeTab==="transport"?"TUNJ_TRANSPORT":"TUNJ_MAKAN")).length} penetapan.</p>
        <div className="mt-4 space-y-2">{filteredAllowanceRows.length===0?<p className="text-xs text-slate-500">Belum ada pengaturan per karyawan.</p>:filteredAllowanceRows.map(item=>{const e=employees.find(x=>x.id===item.employee_id);const c=components.find(x=>x.id===item.salary_component_id);return <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-3"><div><p className="text-sm font-medium">{e?.full_name||"Karyawan"} <span className="text-xs text-slate-400">({e?.npk||"—"})</span></p><p className="text-xs text-slate-600">{c?.name} · Rp {Number(item.amount).toLocaleString("id-ID")} {activeTab==="transport"?(transportSubtab==="DAILY"?"per hari":"per bulan · prorata 22 hari"):""} · Berlaku {dateLabel(item.effective_from)}{item.effective_to?" · Sampai "+dateLabel(item.effective_to):""}</p></div><button onClick={()=>void deleteEmployeeComponent(item)} disabled={saving} className="rounded-lg border border-rose-200 p-1.5 text-rose-700"><Trash2 size={13}/></button></div>})}</div>
      </div>
      {activeTab==="meal"&&<div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Penggantian Uang Makan Dinas Luar</h2><p className="mt-1 text-xs leading-5 text-slate-500">Dihitung per satu kali perjalanan dinas dan wajib berdasarkan nota/bukti pengeluaran. Pengajuan yang disetujui HRD masuk payroll sebagai komponen satu kali.</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-800">{mealReimbursements.filter(x=>x.status==="PENDING").length} menunggu verifikasi</span></div>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={async e=>{e.preventDefault();setSaving(true);setError("");setNotice("");try{const emp=employees.find(x=>x.id===mealEmployeeId);if(!emp)throw new Error("Pilih karyawan terlebih dahulu.");if(!mealReceipt)throw new Error("Nota atau bukti pengeluaran wajib dilampirkan.");const amount=Number(mealAmount);if(!Number.isFinite(amount)||amount<=0)throw new Error("Nominal penggantian harus lebih dari nol.");if(!["image/jpeg","image/png","image/webp","application/pdf"].includes(mealReceipt.type))throw new Error("Format bukti harus JPG, PNG, WEBP, atau PDF.");if(mealReceipt.size>10*1024*1024)throw new Error("Ukuran bukti maksimal 10 MB.");const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");const safeName=mealReceipt.name.replace(/[^a-zA-Z0-9._-]/g,"_");const receiptPath=user.id+"/"+Date.now()+"-"+safeName;const {error:uploadError}=await db.storage.from("payroll-meal-receipts").upload(receiptPath,mealReceipt,{upsert:false,contentType:mealReceipt.type});if(uploadError)throw uploadError;const {error:insertError}=await db.from("payroll_meal_reimbursements").insert({employee_id:emp.id,trip_date:mealTripDate,destination:mealDestination.trim(),trip_description:mealDescription.trim()||null,amount,receipt_path:receiptPath,submitted_by:user.id,status:"PENDING"});if(insertError){await db.storage.from("payroll-meal-receipts").remove([receiptPath]);throw insertError;}setNotice("Pengajuan penggantian uang makan dinas luar berhasil dicatat dan menunggu verifikasi HRD.");setMealEmployeeSearch("");setMealEmployeeId("");setMealDestination("");setMealDescription("");setMealAmount("");setMealReceipt(null);await load();}catch(err){setError(errorText(err));}finally{setSaving(false);}}}>
          <div><label className={fieldLabel}>Cari karyawan (NPK / nama)<input required value={mealEmployeeSearch} onChange={e=>{setMealEmployeeSearch(e.target.value);setMealEmployeeId("");}} className={input} placeholder="Ketik NPK atau nama"/></label>{mealEmployeeSearch&&!mealEmployeeId&&<div className="max-h-36 overflow-auto rounded-lg border border-slate-200">{employees.filter(x=>(x.npk+" "+x.full_name).toLowerCase().includes(mealEmployeeSearch.toLowerCase())).slice(0,10).map(x=><button type="button" key={x.id} onClick={()=>{setMealEmployeeId(x.id);setMealEmployeeSearch(x.npk+" — "+x.full_name);}} className="flex w-full justify-between px-3 py-2 text-left text-xs hover:bg-emerald-50"><span>{x.full_name}</span><span>{x.npk}</span></button>)}</div>}</div>
          <label className={fieldLabel}>Tanggal perjalanan<input required type="date" value={mealTripDate} onChange={e=>setMealTripDate(e.target.value)} className={input}/></label>
          <label className={fieldLabel}>Tujuan dinas luar<input required value={mealDestination} onChange={e=>setMealDestination(e.target.value)} className={input} placeholder="Contoh: kunjungan customer"/></label>
          <label className={fieldLabel}>Nominal sesuai nota (Rp)<input required type="number" min="1" step="1" value={mealAmount} onChange={e=>setMealAmount(e.target.value)} className={input} placeholder="Total pengeluaran makan"/></label>
          <label className={fieldLabel}>Keterangan perjalanan (opsional)<input value={mealDescription} onChange={e=>setMealDescription(e.target.value)} className={input} placeholder="Nomor surat tugas / kegiatan"/></label>
          <label className={fieldLabel}>Nota / bukti pengeluaran (wajib)<input required type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={e=>setMealReceipt(e.target.files?.[0]||null)} className="block w-full rounded-lg border border-slate-200 p-2 text-xs"/><span className="text-xs font-normal text-slate-500">JPG, PNG, WEBP, PDF · Maksimal 10 MB.</span></label>
          <div className="sm:col-span-2"><button disabled={saving||!mealEmployeeId||!mealReceipt} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-40">{saving?"Menyimpan...":"Ajukan Penggantian"}</button></div>
        </form>
        <div className="mt-5 border-t border-slate-100 pt-4"><h3 className="text-sm font-semibold">Riwayat Penggantian Dinas Luar</h3><div className="mt-3 space-y-2">{mealReimbursements.length===0?<p className="text-xs text-slate-500">Belum ada pengajuan penggantian uang makan dinas luar.</p>:mealReimbursements.map(item=>{const emp=employees.find(x=>x.id===item.employee_id);return <div key={item.id} className="rounded-xl border border-slate-100 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold">{emp?.full_name||"Karyawan"} <span className="text-xs font-normal text-slate-400">({emp?.npk||"—"})</span></p><p className="mt-1 text-xs text-slate-600">{dateLabel(item.trip_date)} · {item.destination}</p><p className="mt-1 text-sm font-semibold">Rp {Number(item.amount).toLocaleString("id-ID")}</p><p className="text-xs text-slate-500">{item.trip_description||"Perjalanan dinas luar"} · {item.status==="PENDING"?"Menunggu verifikasi":item.status==="APPROVED"?"Disetujui":item.status==="PAID"?"Dibayar":"Ditolak"}</p>{item.review_note&&<p className="mt-1 text-xs text-rose-700">Catatan: {item.review_note}</p>}</div><div className="flex flex-wrap gap-2"><button type="button" onClick={async()=>{const db=createClient();const {data,error}=await db.storage.from("payroll-meal-receipts").createSignedUrl(item.receipt_path,300);if(error){setError(error.message);return;}if(data?.signedUrl)window.open(data.signedUrl,"_blank","noopener,noreferrer");}} className="h-8 rounded-lg border px-3 text-xs">Lihat Bukti</button>{item.status==="PENDING"&&<><button type="button" disabled={saving} onClick={async()=>{if(!window.confirm("Setujui penggantian Rp "+Number(item.amount).toLocaleString("id-ID")+" untuk "+(emp?.full_name||"karyawan")+"? Nilai akan masuk payroll satu kali pada tanggal perjalanan."))return;setSaving(true);setError("");setNotice("");try{const db=createClient();const component=components.find(x=>x.code==="TUNJ_MAKAN_DINAS"&&x.is_active);if(!component)throw new Error("Komponen TUNJ_MAKAN_DINAS belum tersedia. Jalankan migration 070.");const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");const {data:created,error:componentError}=await db.from("employee_salary_components").insert({employee_id:item.employee_id,salary_component_id:component.id,amount:item.amount,effective_from:item.trip_date,effective_to:item.trip_date}).select("id").single();if(componentError)throw componentError;const {error:updateError}=await db.from("payroll_meal_reimbursements").update({status:"APPROVED",payroll_component_id:created.id,reviewed_by:user.id,reviewed_at:new Date().toISOString(),review_note:null}).eq("id",item.id).eq("status","PENDING");if(updateError){await db.from("employee_salary_components").delete().eq("id",created.id);throw updateError;}setNotice("Penggantian uang makan disetujui dan dimasukkan ke komponen payroll satu kali.");await load();}catch(err){setError(errorText(err));}finally{setSaving(false);}}} className="h-8 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white">Setujui</button><button type="button" disabled={saving} onClick={async()=>{const note=window.prompt("Alasan penolakan penggantian uang makan:");if(!note||note.trim().length<5){setError("Alasan penolakan minimal 5 karakter.");return;}setSaving(true);setError("");try{const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");const {error:e}=await db.from("payroll_meal_reimbursements").update({status:"REJECTED",reviewed_by:user.id,reviewed_at:new Date().toISOString(),review_note:note.trim()}).eq("id",item.id).eq("status","PENDING");if(e)throw e;setNotice("Pengajuan penggantian uang makan ditolak dengan catatan.");await load();}catch(err){setError(errorText(err));}finally{setSaving(false);}}} className="h-8 rounded-lg border border-rose-200 px-3 text-xs text-rose-700">Tolak</button></>}</div></div></div>})}</div></div>
      </div>}
    </section>}
    {activeTab==="bpjs"&&<section className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Peserta BPJS Kesehatan" value={bpjsHealthParticipants} icon={<Users size={17}/>}/>
        <Stat label="Peserta BPJS Ketenagakerjaan" value={bpjsEmploymentParticipants} icon={<Users size={17}/>}/>
        <Stat label="Total Potongan Kesehatan" value={bpjsHealthTotal===null?"Perlu pratinjau":payrollMoney(bpjsHealthTotal)} icon={<Wallet size={17}/>}/>
        <Stat label="Total Potongan Ketenagakerjaan" value={bpjsEmploymentTotal===null?"Perlu pratinjau":payrollMoney(bpjsEmploymentTotal)} icon={<Wallet size={17}/>}/>
        <Stat label="Total Potongan BPJS" value={bpjsGrandTotal===null?"Belum lengkap":payrollMoney(bpjsGrandTotal)} icon={<Wallet size={17}/>}/>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-semibold text-slate-900">Daftar Potongan BPJS Karyawan</h2><p className="mt-1 text-xs text-slate-500">{currentPeriod?currentPeriod.period_label:"Pilih periode payroll untuk menentukan kepesertaan yang berlaku."} · Satu tabel untuk BPJS Kesehatan dan Ketenagakerjaan.</p></div>
          <div className="flex flex-wrap gap-2">
            <button onClick={exportBpjsRows} disabled={!bpjsFilteredRows.length} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold disabled:opacity-40"><Download size={14} className="mr-1 inline"/> Ekspor Excel</button>
            <button onClick={()=>void openBpjsBulk()} disabled={bpjsBulkLoading||!bpjsBulkSchemaReady} title={!bpjsBulkSchemaReady?"Jalankan migration 074 di Supabase terlebih dahulu":""} className="h-9 rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"><Users size={14} className="mr-1 inline"/>{bpjsBulkLoading?"Memuat PKWTT...":bpjsBulkSchemaReady?"Atur BPJS Massal":"BPJS Massal (Perlu Migrasi)"}</button><button onClick={()=>void openBpjsSetup()} disabled={saving} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white disabled:opacity-50"><Plus size={14} className="mr-1 inline"/> Atur Individual</button>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={bpjsTableSearch} onChange={e=>setBpjsTableSearch(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-xs" placeholder="Cari NPK atau nama karyawan"/></div>
          <select value={bpjsTableType} onChange={e=>setBpjsTableType(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua Jenis BPJS</option><option value="BPJS_KESEHATAN">BPJS Kesehatan</option><option value="BPJS_KETENAGAKERJAAN">BPJS Ketenagakerjaan</option></select>
          <select value={bpjsTableDepartment} onChange={e=>setBpjsTableDepartment(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua Departemen</option>{Array.from(new Set(employees.map(e=>(Array.isArray(e.departments)?e.departments[0]?.name:e.departments?.name)||"").filter(Boolean))).sort().map(name=><option key={name} value={name}>{name}</option>)}</select>
          <select value={bpjsTableStatus} onChange={e=>setBpjsTableStatus(e.target.value)} className="h-10 rounded-lg border border-slate-200 px-3 text-xs"><option value="ALL">Semua Status</option><option value="ACTIVE">Aktif / Dapat dihitung</option><option value="PENDING">Perlu pemeriksaan</option></select>
        </div>
        <p className="mt-3 text-xs text-slate-500">Menampilkan {bpjsFilteredRows.length} dari {bpjsTableRows.length} penetapan BPJS untuk periode terpilih. Nominal persentase memakai dasar upah hasil Pratinjau Payroll; nilai belum final ditandai perlu pratinjau atau validasi kebijakan.</p>{!bpjsBulkSchemaReady&&<p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Fitur pengaturan massal belum aktif. Jalankan file <b>supabase/migrations/074_bpjs_bulk_pkwtt_assignment.sql</b> pada Supabase SQL Editor, lalu klik Muat Ulang.</p>}
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[1250px] text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-3 py-3">No.</th><th className="px-3 py-3">NPK</th><th className="px-3 py-3">Nama Karyawan</th><th className="px-3 py-3">Hubungan Kerja</th><th className="px-3 py-3">Sumber</th><th className="px-3 py-3">Jenis BPJS</th><th className="px-3 py-3">Komponen Potongan</th><th className="px-3 py-3">Dasar Perhitungan</th><th className="px-3 py-3 text-right">Persentase</th><th className="px-3 py-3 text-right">Nominal Potongan</th><th className="px-3 py-3">Berlaku Sejak</th><th className="px-3 py-3">Status</th><th className="px-3 py-3 text-right">Aksi</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {loading?<tr><td colSpan={13} className="p-8 text-center text-slate-500">Memuat data BPJS...</td></tr>:!currentPeriod?<tr><td colSpan={13} className="p-8 text-center text-slate-500">Pilih periode payroll terlebih dahulu.</td></tr>:bpjsFilteredRows.length===0?<tr><td colSpan={13} className="p-8 text-center text-slate-500">Belum ada penetapan BPJS yang sesuai periode dan filter ini.</td></tr>:bpjsFilteredRows.map((row,index)=><tr key={row.id} className="hover:bg-slate-50/70">
                <td className="px-3 py-3">{index+1}</td><td className="px-3 py-3 font-medium">{row.employee?.npk||"—"}</td><td className="px-3 py-3"><b>{row.employee?.full_name||"Karyawan tidak ditemukan"}</b><div className="text-slate-400">{(Array.isArray(row.employee?.departments)?row.employee?.departments[0]?.name:row.employee?.departments?.name)||"—"}</div></td><td className="px-3 py-3">{row.employmentRelation}</td><td className="px-3 py-3">{row.assignmentSource==="MASSAL"?"Massal":"Individual"}</td><td className="px-3 py-3">{row.type==="HEALTH"?"BPJS Kesehatan":row.type==="EMPLOYMENT"?"BPJS Ketenagakerjaan":"BPJS lainnya"}</td><td className="px-3 py-3">{row.component?.name||"Potongan BPJS"}</td><td className="px-3 py-3">{row.basis}</td><td className="px-3 py-3 text-right">{row.rate===null?"—":row.rate.toLocaleString("id-ID")+"%"}</td><td className="px-3 py-3 text-right font-semibold">{row.amount===null?<span className="font-normal text-amber-700">Belum dihitung</span>:payrollMoney(row.amount)}{row.amountNote&&<div className="mt-1 max-w-[220px] text-[10px] font-normal text-slate-400">{row.amountNote}</div>}</td><td className="px-3 py-3 whitespace-nowrap">{dateLabel(row.effectiveFrom)}</td><td className="px-3 py-3">{row.status==="ACTIVE"?<span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-800">Aktif</span>:row.status==="DUPLICATE"?<span className="rounded-full bg-rose-50 px-2 py-1 text-rose-800">Duplikasi</span>:<span className="rounded-full bg-amber-50 px-2 py-1 text-amber-800">Perlu pemeriksaan</span>}</td><td className="px-3 py-3 text-right"><div className="inline-flex gap-1"><button onClick={()=>startEditBpjs(employeeComponents.find(item=>item.id===row.id)!)} disabled={saving} title="Edit nominal dan tanggal efektif" className="rounded-lg border border-slate-200 p-1.5 text-slate-700 disabled:opacity-40"><Pencil size={13}/></button><button onClick={()=>void deleteEmployeeComponent(employeeComponents.find(item=>item.id===row.id)!)} disabled={saving} title="Hapus penetapan BPJS" className="rounded-lg border border-rose-200 p-1.5 text-rose-700 disabled:opacity-40"><Trash2 size={13}/></button></div></td>
              </tr>)}
            </tbody>
            <tfoot className="bg-slate-50 font-semibold"><tr><td colSpan={9} className="px-3 py-3">Total potongan pada baris yang dapat dihitung</td><td className="px-3 py-3 text-right">{bpjsGrandTotal===null?"Belum lengkap":payrollMoney(bpjsGrandTotal)}</td><td colSpan={3} className="px-3 py-3 text-xs font-normal text-slate-500">Total hanya lengkap jika seluruh komponen memiliki nominal valid.</td></tr></tfoot>
          </table>
        </div>
        <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">Catatan: bagian iuran perusahaan tidak dimasukkan sebagai pengurang THP. Tabel ini menampilkan penetapan potongan karyawan yang tersimpan dan hasil nominal berdasarkan kebijakan BPJS yang efektif.</p>
      </div>
    </section>}
        {periodOpen&&<Modal title="Buat Periode Payroll" onClose={()=>setPeriodOpen(false)}><form onSubmit={createPeriod} className="space-y-4"><p className="text-sm text-slate-600">Pilih tanggal acuan. Sistem membuat periode 29–28 dan tanggal pembayaran 5 pada bulan setelah tanggal akhir periode.</p><label className={fieldLabel}>Tanggal acuan<input type="date" required value={anchor} onChange={e=>setAnchor(e.target.value)} className={input}/></label><div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{(()=>{const p=defaultPeriod(anchor);return <>{p.code}<br/>{dateLabel(p.start)} – {dateLabel(p.end)}<br/>Pembayaran: {dateLabel(p.payment)}</>;})()}</div><ModalButtons saving={saving} onCancel={()=>setPeriodOpen(false)}/></form></Modal>}
    {raiseOpen&&<Modal title="Catat Kenaikan Gaji" onClose={()=>setRaiseOpen(false)}><form onSubmit={saveRaise} className="space-y-4"><label className={fieldLabel}>Cari karyawan (NPK/Nama)<input value={raiseEmployeeSearch} onChange={e=>{setRaiseEmployeeSearch(e.target.value);setRaiseEmployeeId("");}} required={!raiseEmployee} className={input} placeholder="Ketik NPK atau nama"/></label>{raiseEmployeeSearch&&!raiseEmployee&&<div className="max-h-36 overflow-auto rounded-xl border border-slate-200">{raiseMatches.map(e=><button type="button" key={e.id} onClick={()=>{setRaiseEmployeeId(e.id);setRaiseEmployeeSearch(e.npk+" — "+e.full_name);}} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50"><span>{e.full_name}</span><span className="text-slate-500">{e.npk}</span></button>)}</div>}{raiseEmployee&&<div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{raiseEmployee.npk} · {raiseEmployee.full_name}</div>}<label className={fieldLabel}>Nominal gaji baru (Rp)<input required type="number" min="1" value={raiseAmount} onChange={e=>setRaiseAmount(e.target.value)} className={input}/></label><label className={fieldLabel}>Berlaku mulai<input required type="date" value={raiseEffectiveFrom} onChange={e=>setRaiseEffectiveFrom(e.target.value)} className={input}/></label><label className={fieldLabel}>Alasan kenaikan<input value={raiseReason} onChange={e=>setRaiseReason(e.target.value)} className={input} placeholder="Contoh: evaluasi kinerja / penyesuaian tahunan"/></label><p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">Kenaikan gaji disimpan sebagai riwayat baru. Perubahan ini tidak menerbitkan pembayaran dan harus sesuai tanggal efektif.</p><ModalButtons saving={saving} onCancel={()=>setRaiseOpen(false)}/></form></Modal>}
    {raiseImportOpen&&<Modal title="Pratinjau Import Kenaikan Gaji" onClose={()=>setRaiseImportOpen(false)}><p className="mb-3 text-xs text-slate-600">Valid: {raisePreview.filter(r=>!r.error).length} · Ditolak: {raisePreview.filter(r=>!!r.error).length}</p><div className="max-h-72 overflow-auto rounded-lg border border-slate-200"><table className="w-full text-xs"><thead className="sticky top-0 bg-slate-50"><tr><th className="p-2">NPK</th><th className="p-2">Jenis</th><th className="p-2">Nominal baru</th><th className="p-2">Efektif</th><th className="p-2">Status</th></tr></thead><tbody>{raisePreview.map((r,i)=><tr key={i} className="border-t"><td className="p-2">{r.npk}</td><td className="p-2">{r.payType}</td><td className="p-2">{r.amount.toLocaleString("id-ID")}</td><td className="p-2">{r.effectiveFrom}</td><td className="p-2">{r.error||"Valid"}</td></tr>)}</tbody></table></div><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={()=>setRaiseImportOpen(false)} className="h-9 rounded-lg border px-3 text-xs">Batal</button><button type="button" onClick={()=>void importRaises()} disabled={saving||!raisePreview.some(r=>!r.error)} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white disabled:opacity-40">{saving?"Mengimpor...":"Konfirmasi Import"}</button></div></Modal>}
    {policyEditOpen&&<Modal title={policySection==="salary"?"Kebijakan Gaji Pokok":policySection==="absence"?"Kebijakan Ketidakhadiran":policySection==="leave"?"Kebijakan Cuti":policySection==="transport"?"Kebijakan Tunjangan Transport":policySection==="overtime"?"Kebijakan Lembur":policySection==="bpjs"?"Kebijakan BPJS":"Kebijakan PPh 21"} onClose={()=>setPolicyEditOpen(false)}><div className="max-h-[72vh] space-y-4 overflow-auto pr-1">
      <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Perubahan kategori ini disimpan sebagai draft versi baru. Draft belum digunakan untuk kalkulasi sampai disetujui.</div>
      <label className={fieldLabel}>Tanggal mulai berlaku<input type="date" value={policyEffectiveFrom} onChange={e=>setPolicyEffectiveFrom(e.target.value)} className={input} required/></label>
      {policySection==="salary"&&<div className="space-y-3">
        <label className={fieldLabel}>Basis penggajian<select className={input} value={salaryPolicyBasis} onChange={e=>setSalaryPolicyBasis(e.target.value as any)}><option value="MIXED">Harian + Bulanan</option><option value="DAILY">Harian</option><option value="MONTHLY">Bulanan</option></select></label>
        <div className="rounded-xl border border-slate-200 p-3 text-sm"><b>Periode payroll</b><p className="mt-1 text-slate-600">Tanggal 29 bulan sebelumnya sampai tanggal 28 bulan berjalan.</p><b className="mt-3 block">Tanggal pembayaran</b><p className="mt-1 text-slate-600">Tanggal 5 setiap bulan.</p></div>
        <label className={fieldLabel}>Dasar prorata default karyawan terpilih<select className={input} value={salaryDefaultProrataDays} onChange={e=>setSalaryDefaultProrataDays(e.target.value as "22"|"25")}><option value="22">Fixed 22 hari</option><option value="25">Fixed 25 hari</option></select></label>
        <p className="text-xs text-slate-500">Angka ini adalah dasar standar kebijakan untuk penetapan HRD; angka ini tidak otomatis mengubah kompensasi semua karyawan. Setiap karyawan bulanan wajib ditetapkan 22 atau 25 hari secara eksplisit pada data kompensasi/Excel. Periode sebelum 1 Januari 2027 tetap memakai riwayat yang ada.</p>
      </div>}
      {policySection==="absence"&&<div className="space-y-3"><h3 className="text-sm font-semibold">Perlakuan ketidakhadiran</h3><div className="grid gap-2 sm:grid-cols-2">{[["ALPHA","Alpha / mangkir"],["PERMISSION","Izin pribadi"],["DAY_OFF","Jadwal OFF"]].map(([k,label])=><label key={k} className={fieldLabel}>{label}<select className={input} value={policyAbsence[k]||"UNCONFIGURED"} onChange={e=>setPolicyAbsence(v=>({...v,[k]:e.target.value}))}><option value="UNCONFIGURED">Belum ditetapkan</option><option value="UNPAID">Tidak dibayar</option><option value="PAID">Dibayar sesuai kebijakan</option><option value="EXCLUDED">Dikecualikan dari ketidakhadiran</option></select></label>)}</div><div className="rounded-xl border border-slate-200 p-3 space-y-3"><b className="text-sm">Sakit dengan Surat Keterangan Dokter (SKD)</b><label className={fieldLabel}>Hak pembayaran<select className={input} value={sicknessPaidSkdLimit} onChange={e=>setSicknessPaidSkdLimit(e.target.value)}><option value="1">1 hari dibayar per karyawan per bulan kalender; sisanya tidak dibayar</option></select></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sicknessSkdLinkToTimeManagement} onChange={e=>setSicknessSkdLinkToTimeManagement(e.target.checked)}/> Terintegrasi dengan Time Management → Sakit</label><p className="text-xs leading-5 text-slate-500">HRD mencatat tanggal, durasi, dan dokumen SKD pada menu Sakit. Payroll mengambil catatan yang sudah diverifikasi, menerapkan maksimal 1 hari berbayar per bulan kalender, dan menghindari penghitungan ganda dengan absensi.</p></div><div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-1"><b className="text-sm">Kecelakaan kerja</b><p className="text-sm">Dibayarkan sesuai kebijakan perusahaan.</p><p className="text-xs text-slate-600">Catatan kecelakaan kerja yang sudah diverifikasi menjadi hari dibayar pada pratinjau payroll.</p></div></div>}      {policySection==="leave"&&<div className="space-y-3">
        <div className="rounded-xl border border-slate-200 p-3"><b className="text-sm">Kriteria cuti PT APP (9 kategori)</b><p className="mt-1 text-xs text-slate-500">Atur hak, jumlah hari, status pembayaran, dan dokumen pendukung untuk masing-masing kategori. Hak minimum berdasarkan ketentuan hukum tidak boleh dikurangi oleh kebijakan internal.</p></div>
        <div className="grid gap-3">
          {[
            ["annual","1. Cuti tahunan","12 hari kerja setelah masa kerja 12 bulan"],
                        ["menstruation","2. Cuti haid","Hari pertama dan kedua sesuai ketentuan apabila pekerja mengalami sakit"],
            ["marriage","3. Cuti menikah","3 hari"],
            ["child_event","4. Peristiwa anak","Menikahkan, mengkhitankan, atau membaptiskan anak: masing-masing 2 hari"],
            ["family_death","5. Kematian keluarga","Pasangan/orang tua/mertua/anak/menantu: 2 hari; anggota keluarga serumah: 1 hari"],
            ["wife_birth","6. Istri melahirkan/keguguran","2 hari untuk pendampingan istri; aturan tambahan mengikuti ketentuan"],
            ["maternity","7. Cuti melahirkan","3 bulan; perpanjangan sesuai UU KIA bila ada kondisi khusus"],
            ["miscarriage","8. Istirahat keguguran","1,5 bulan atau sesuai keterangan dokter/bidan"],
            ["other_special","9. Izin khusus lainnya","Hak menurut undang-undang atau fasilitas perusahaan"]
          ].map(([key,title,summary])=><div key={key} className="rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><b className="text-sm">{title}</b><p className="mt-1 text-xs text-slate-500">{summary}</p></div><span className="text-[11px] text-slate-400">Kategori {key==="annual"?"01":key==="menstruation"?"02":key==="marriage"?"03":key==="child_event"?"04":key==="family_death"?"05":key==="wife_birth"?"06":key==="maternity"?"07":key==="miscarriage"?"08":"09"}</span></div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className={fieldLabel}>Durasi / hak<select className={input} value={String(policyLeaveRules[key].days)} onChange={e=>setPolicyLeaveRules(v=>({...v,[key]:{...v[key],days:e.target.value}}))}>
                {key==="annual"&&<><option value="12">12 hari kerja / tahun</option><option value="other">Sesuai kebijakan lebih baik</option></>}
                {key==="menstruation"&&<option value="2">Maksimal 2 hari bila sakit</option>}
                {key==="marriage"&&<option value="3">3 hari</option>}
                {key==="child_event"&&<option value="2">2 hari per peristiwa</option>}
                {key==="family_death"&&<><option value="2">2 hari (keluarga inti/mertua)</option><option value="1">1 hari (keluarga serumah)</option><option value="2_and_1">2 hari / 1 hari sesuai hubungan</option></>}
                {key==="wife_birth"&&<option value="2">2 hari (tambahan sesuai ketentuan/kesepakatan)</option>}
                {key==="maternity"&&<option value="3_months_plus_legal_extension">3 bulan + perpanjangan sesuai ketentuan</option>}
                {key==="miscarriage"&&<option value="1_5_months_or_medical_certificate">1,5 bulan atau keterangan dokter/bidan</option>}
                {key==="other_special"&&<option value="according_to_law_or_company_policy">Sesuai hak hukum / kebijakan perusahaan</option>}
              </select></label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={policyLeaveRules[key].document} onChange={e=>setPolicyLeaveRules(v=>({...v,[key]:{...v[key],document:e.target.checked}}))}/> Dokumen pendukung wajib</label>
            </div>
            <div className="mt-2 flex items-center gap-2"><input type="checkbox" checked={policyLeaveRules[key].paid} onChange={e=>setPolicyLeaveRules(v=>({...v,[key]:{...v[key],paid:e.target.checked}}))}/><span className="text-xs">Dibayar sesuai hak normatif / kebijakan yang lebih baik</span></div>
          </div>)}
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><b className="text-sm">Perlakuan cuti PKWTT</b><p className="mt-1 text-xs text-slate-600">Gaji pokok tetap dibayar untuk cuti berbayar. Tunjangan transport tidak dibayar pada hari tidak hadir sesuai aturan transport.</p><label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={policyLeaveTransportDeduction} onChange={e=>setPolicyLeaveTransportDeduction(e.target.checked)}/> Tidak membayar tunjangan transport pada hari cuti PKWTT</label></div>
      </div>}
      {policySection==="transport"&&<div className="space-y-3">
        <div className="rounded-xl border border-slate-200 p-3"><b className="text-sm">A. Jenis tunjangan transport</b><p className="mt-1 text-xs text-slate-500">Transport dapat ditetapkan per karyawan sebagai bulanan tetap atau harian berdasarkan jarak. Kedua skema tidak boleh aktif bersamaan untuk karyawan yang sama.</p>
          <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={transportDailyPolicy} onChange={e=>setTransportDailyPolicy(e.target.checked)}/> Aktifkan transport harian berdasarkan jarak</label>
          <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" checked={policyTransportMonthly} onChange={e=>setPolicyTransportMonthly(e.target.checked)}/> Aktifkan transport bulanan tetap untuk karyawan tertentu</label>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-2"><b className="text-sm">B. Transport bulanan</b>
          <label className={fieldLabel}>Penerima transport bulanan<select className={input} value={transportMonthlyEmployeeType} onChange={e=>setTransportMonthlyEmployeeType(e.target.value as any)}><option value="SELECTED_EMPLOYEES">Hanya karyawan yang ditetapkan HRD</option><option value="ALL_MONTHLY">Seluruh karyawan bulanan</option></select></label>
          <label className={fieldLabel}>Dasar prorata tunjangan transport<select className={input} value={transportMonthlyProrataDays} onChange={e=>setTransportMonthlyProrataDays(e.target.value as "20"|"22")}><option value="20">Fixed 20 hari (riwayat kebijakan lama)</option><option value="22">Fixed 22 hari (kebijakan baru)</option></select></label>
          <p className="text-xs text-slate-500">Dasar prorata ini hanya berlaku untuk TUNJ_TRANSPORT bulanan. Tidak mengubah prorata gaji pokok atau uang makan. Rumus: nominal transport bulanan ÷ {transportMonthlyProrataDays} × hari eligible. Perubahan tersimpan sebagai draft versi kebijakan baru dan mulai digunakan setelah disetujui.</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-2"><b className="text-sm">C. Transport harian berdasarkan jarak</b>
          <label className={fieldLabel}>Dasar pengukuran jarak<select className={input} value={transportDistanceMethod} onChange={e=>setTransportDistanceMethod(e.target.value as any)}><option value="ONE_WAY">Jarak satu arah (rumah ke tempat kerja)</option><option value="ROUND_TRIP">Jarak pulang-pergi</option></select></label>
          <div className="grid grid-cols-1 gap-2 text-sm"><div className="rounded-lg bg-slate-50 p-2">Kurang dari 10 km: <b>Rp10.000/hari</b></div><div className="rounded-lg bg-slate-50 p-2">10–20 km: <b>Rp15.000/hari</b></div><div className="rounded-lg bg-slate-50 p-2">Lebih dari 20 km: <b>Rp20.000/hari</b></div></div>
          <p className="text-xs text-slate-500">Jarak dan skema setiap karyawan harus tercatat pada data kompensasi/penempatan. HRD perlu mengonfirmasi apakah jarak yang digunakan satu arah atau pulang-pergi.</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-2"><b className="text-sm">D. Kondisi pembayaran transport</b>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={transportNoAttendanceDeduction} onChange={e=>setTransportNoAttendanceDeduction(e.target.checked)}/> Transport tidak dibayar pada hari tidak hadir, sakit, izin, cuti, atau OFF reguler</label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={policyLeaveTransportDeduction} onChange={e=>setPolicyLeaveTransportDeduction(e.target.checked)}/> Transport tidak dibayar saat cuti PKWTT</label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={transportHolidayWorkPaid} onChange={e=>setTransportHolidayWorkPaid(e.target.checked)}/> Transport dibayar jika karyawan benar-benar bekerja pada hari OFF/libur dan kehadirannya disetujui</label>
        </div>
        <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Catatan: Transport adalah komponen terpisah dari upah lembur. Kehadiran pada hari libur tidak otomatis menggantikan kewajiban pembayaran upah lembur. Jangan menerapkan potongan ganda untuk satu hari yang sama.</div>
      </div>}
      {policySection==="overtime"&&<div className="space-y-3">
        <div className="rounded-xl border border-slate-200 p-3">
          <b className="text-sm">A. Dasar perhitungan lembur PT APP</b>
          <p className="mt-1 text-xs text-slate-500">Gunakan rumus kebijakan internal PT APP persis seperti yang ditetapkan perusahaan: upah per jam ditambah 20% dari upah per jam (1,2 kali upah per jam). Formula ini disimpan sebagai dasar perhitungan internal.</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-3">
          <b className="text-sm">B. Karyawan harian</b>
          <div className="rounded-lg bg-slate-50 p-3 text-sm font-medium">((Gaji pokok × 25) ÷ 173) + 0,2 × ((Gaji pokok × 25) ÷ 173)</div>
          <p className="text-xs text-slate-500">Sederhana: ((Gaji pokok × 25) ÷ 173) + 0,2 × ((Gaji pokok × 25) ÷ 173).</p>
          <label className={fieldLabel}>Pengali kebijakan PT APP<input className={input} value="1,2 (100% + 20%)" readOnly/></label>
          <label className={fieldLabel}>Pembagi upah harian<input className={input} value="173 jam" readOnly/></label>
          <label className={fieldLabel}>Pengali konversi gaji pokok<select className={input} value={overtimeDailyBase} onChange={e=>setOvertimeDailyBase(e.target.value as any)}><option value="BASIC_X_25">Gaji pokok × 25</option><option value="BASIC_X_26">Gaji pokok × 26</option></select></label>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-3">
          <b className="text-sm">C. Karyawan bulanan</b>
          <div className="rounded-lg bg-slate-50 p-3 text-sm font-medium">(Gaji pokok ÷ 173) + 0,2 × (Gaji pokok ÷ 173)</div>
          <p className="text-xs text-slate-500">Sederhana: (Gaji pokok ÷ 173) + 0,2 × (Gaji pokok ÷ 173).</p>
          <label className={fieldLabel}>Pengali kebijakan PT APP<input className={input} value="1,2 (100% + 20%)" readOnly/></label>
          <label className={fieldLabel}>Dasar upah yang digunakan<select className={input} value={overtimeMonthlyBase} onChange={e=>setOvertimeMonthlyBase(e.target.value as any)}><option value="BASIC_ONLY">Gaji pokok saja</option><option value="BASIC_PLUS_FIXED_POSITION">Gaji pokok + tunjangan jabatan tetap</option></select></label>
          <label className={fieldLabel}>Pembagi upah bulanan<input className={input} value="173 jam" readOnly/></label>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
          <b className="text-sm">D. Persetujuan dan batas penerapan</b>
          <label className="flex gap-2 text-xs"><input type="checkbox" checked={overtimePaidApprovedOnly} onChange={e=>setOvertimePaidApprovedOnly(e.target.checked)}/> Hanya lembur yang tercatat dan disetujui atasan/HRD yang dapat dihitung.</label>
          <p className="text-xs text-slate-500">Rumus internal di atas mengikuti keputusan kebijakan perusahaan dan akan dipakai setelah kebijakan disetujui oleh pejabat berwenang.</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-3">
          <b className="text-sm">E. Kandidat jabatan yang dikecualikan dari pembayaran lembur</b>
          <p className="text-xs text-slate-500">Daftar ini belum otomatis mengecualikan hak lembur. Pengecualian hanya dapat diterapkan apabila tugas nyata memenuhi kriteria golongan jabatan tertentu serta diatur dalam Perjanjian Kerja, Peraturan Perusahaan, atau PKB.</p>
          <div className="space-y-2">{overtimeExcludedPeople.map((person,index)=><div key={index} className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <input className={input} aria-label="Nama kandidat pengecualian lembur" value={person.name} onChange={e=>setOvertimeExcludedPeople(list=>list.map((p,i)=>i===index?{...p,name:e.target.value}:p))}/>
            <input className={input} aria-label="Jabatan kandidat pengecualian lembur" value={person.position} onChange={e=>setOvertimeExcludedPeople(list=>list.map((p,i)=>i===index?{...p,position:e.target.value}:p))}/>
            <button type="button" className="rounded-lg border border-rose-200 px-2 text-xs text-rose-700" onClick={()=>setOvertimeExcludedPeople(list=>list.filter((_,i)=>i!==index))}>Hapus</button>
          </div>)}</div>
          <button type="button" className="rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800" onClick={()=>setOvertimeExcludedPeople(list=>[...list,{name:"",position:""}])}>+ Tambah</button>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          <b>Catatan kepatuhan:</b> Rumus 1,2 kali di atas adalah rumus internal yang Anda berikan. Ketentuan lembur di Indonesia membedakan pengali jam pertama, jam berikutnya, hari kerja, dan hari istirahat/libur. Karena itu, rumus 1,2 belum boleh dipakai sebagai satu-satunya rumus pembayaran lembur sebelum diverifikasi dan aturan faktor legal per hari/jam ditetapkan.
        </div>
      </div>}
      {policySection==="bpjs"&&<div className="space-y-3">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"><b>Draft kebijakan BPJS.</b> Tarif dan batas upah merupakan konfigurasi awal; validasi dengan ketentuan resmi dan data kepesertaan sebelum disetujui. Peserta aktual tetap ditetapkan per karyawan pada tab Potongan BPJS.</div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-2"><b className="text-sm">1. BPJS Kesehatan</b><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bpjsHealthEnabledCompany} onChange={e=>setBpjsHealthEnabledCompany(e.target.checked)}/> Program aktif</label><label className={fieldLabel}>Dasar upah<select className={input} value={bpjsHealthWageBase} onChange={e=>setBpjsHealthWageBase(e.target.value as any)}><option value="BASIC_PLUS_FIXED">Gaji pokok + tunjangan tetap</option><option value="BASIC_ONLY">Gaji pokok saja</option></select></label><div className="grid gap-2 sm:grid-cols-2"><label className={fieldLabel}>Porsi perusahaan (%)<input type="number" min="0" max="100" step="0.01" className={input} value={bpjsHealthEmployerRate} onChange={e=>setBpjsHealthEmployerRate(e.target.value)}/></label><label className={fieldLabel}>Porsi karyawan (%)<input type="number" min="0" max="100" step="0.01" className={input} value={bpjsHealthEmployeeRate} onChange={e=>setBpjsHealthEmployeeRate(e.target.value)}/></label></div><label className={fieldLabel}>Batas upah bulanan (Rp)<input type="number" min="0" className={input} value={bpjsHealthWageCap} onChange={e=>setBpjsHealthWageCap(e.target.value)}/></label></div>
        <div className="rounded-xl border border-slate-200 p-3 space-y-3"><b className="text-sm">2. BPJS Ketenagakerjaan</b>
          <label className={fieldLabel}>Dasar upah BPJS Ketenagakerjaan<select className={input} value={bpjsEmploymentWageBase} onChange={e=>setBpjsEmploymentWageBase(e.target.value as any)}><option value="BASIC_PLUS_FIXED">Gaji pokok + tunjangan tetap</option><option value="BASIC_ONLY">Gaji pokok saja</option></select></label>
          <div className="rounded-lg bg-slate-50 p-3 space-y-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bpjsJhtEnabled} onChange={e=>setBpjsJhtEnabled(e.target.checked)}/> JHT</label><div className="grid gap-2 sm:grid-cols-2"><label className={fieldLabel}>Perusahaan (%)<input type="number" min="0" max="100" step="0.01" className={input} value={bpjsJhtEmployerRate} onChange={e=>setBpjsJhtEmployerRate(e.target.value)}/></label><label className={fieldLabel}>Karyawan (%)<input type="number" min="0" max="100" step="0.01" className={input} value={bpjsJhtEmployeeRate} onChange={e=>setBpjsJhtEmployeeRate(e.target.value)}/></label></div></div>
          <div className="rounded-lg bg-slate-50 p-3 space-y-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bpjsJpEnabled} onChange={e=>setBpjsJpEnabled(e.target.checked)}/> JP</label><div className="grid gap-2 sm:grid-cols-2"><label className={fieldLabel}>Perusahaan (%)<input type="number" min="0" max="100" step="0.01" className={input} value={bpjsJpEmployerRate} onChange={e=>setBpjsJpEmployerRate(e.target.value)}/></label><label className={fieldLabel}>Karyawan (%)<input type="number" min="0" max="100" step="0.01" className={input} value={bpjsJpEmployeeRate} onChange={e=>setBpjsJpEmployeeRate(e.target.value)}/></label></div><label className={fieldLabel}>Batas upah JP (Rp/bulan)<input type="number" min="0" className={input} value={bpjsJpWageCap} onChange={e=>setBpjsJpWageCap(e.target.value)}/></label></div>
          <div className="rounded-lg bg-slate-50 p-3 space-y-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bpjsJkkEnabled} onChange={e=>setBpjsJkkEnabled(e.target.checked)}/> JKK</label><label className={fieldLabel}>Kelas risiko<select className={input} value={bpjsJkkRiskClass} onChange={e=>setBpjsJkkRiskClass(e.target.value as any)}><option value="I">I – Sangat rendah</option><option value="II">II – Rendah</option><option value="III">III – Sedang</option><option value="IV">IV – Tinggi</option><option value="V">V – Sangat tinggi</option></select></label><label className={fieldLabel}>Tarif perusahaan (%)<input type="number" min="0" max="100" step="0.01" className={input} value={bpjsJkkEmployerRate} onChange={e=>setBpjsJkkEmployerRate(e.target.value)}/></label></div>
          <div className="rounded-lg bg-slate-50 p-3 space-y-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bpjsJkmEnabled} onChange={e=>setBpjsJkmEnabled(e.target.checked)}/> JKM</label><label className={fieldLabel}>Tarif perusahaan (%)<input type="number" min="0" max="100" step="0.01" className={input} value={bpjsJkmEmployerRate} onChange={e=>setBpjsJkmEmployerRate(e.target.value)}/></label></div>
        </div>
        <div className="rounded-xl border border-slate-200 p-3"><b className="text-sm">3. Penerapan peserta</b><p className="mt-1 text-xs text-slate-500">Potongan aktual ditetapkan per karyawan. Porsi perusahaan dicatat sebagai beban perusahaan, bukan potongan gaji bersih.</p></div>
      </div>}
      {policySection==="tax"&&<div className="rounded-xl border border-slate-200 p-3"><b>PPh 21: ditunda</b><p className="mt-1 text-xs text-slate-500">Sesuai keputusan perusahaan, pajak belum dihitung otomatis pada tahap ini.</p></div>}
      <label className={fieldLabel}>Catatan perubahan<textarea className={input} rows={2} value={policyNotes} onChange={e=>setPolicyNotes(e.target.value)} placeholder="Alasan perubahan atau nomor keputusan"/></label>
      <div className="flex justify-end gap-2"><button type="button" onClick={()=>setPolicyEditOpen(false)} className="h-9 rounded-lg border px-3 text-xs">Batal</button><button type="button" onClick={()=>void savePolicyDraft()} disabled={saving} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white disabled:opacity-40">{saving?"Menyimpan...":"Simpan Draft Kategori"}</button></div>
    </div></Modal>}
    {compImportOpen&&<Modal title="Pratinjau Import Kompensasi" onClose={()=>setCompImportOpen(false)}><p className="mb-1 text-xs text-slate-600">File: <b>{compImportFileName}</b></p><div className="mb-4 grid grid-cols-3 gap-3 text-sm sm:gap-4"><div className="rounded-xl bg-emerald-50 p-3 text-emerald-800 sm:p-4">Valid <b className="block text-2xl">{compPreview.filter(r=>!r.error).length}</b></div><div className="rounded-xl bg-rose-50 p-3 text-rose-800 sm:p-4">Ditolak <b className="block text-2xl">{compPreview.filter(r=>!!r.error).length}</b></div><div className="rounded-xl bg-slate-50 p-3 text-slate-700 sm:p-4">Total baris <b className="block text-2xl">{compPreview.length}</b></div></div><p className="mb-2 text-xs text-slate-500">Baris valid akan diimpor saja. Baris ditolak ditampilkan beserta nomor dan alasan; belum ada data yang disimpan sampai Konfirmasi Import ditekan.</p><div className="max-h-[62vh] overflow-auto rounded-xl border border-slate-200"><table className="w-full min-w-[1050px] text-sm"><thead className="sticky top-0 z-10 bg-slate-50 text-left"><tr><th className="whitespace-nowrap p-3">Baris</th><th className="whitespace-nowrap p-3">NPK</th><th className="min-w-[220px] p-3">Nama</th><th className="whitespace-nowrap p-3">Jenis</th><th className="whitespace-nowrap p-3 text-right">Gaji Pokok</th><th className="whitespace-nowrap p-3 text-right">Transport</th><th className="whitespace-nowrap p-3">Efektif</th><th className="min-w-[280px] p-3">Status / Alasan</th></tr></thead><tbody>{compPreview.map((r,i)=><tr key={i} className="border-t"><td className="p-2">{r.rowNumber}</td><td className="p-2">{r.npk||"—"}</td><td className="p-2">{r.name||"—"}</td><td className="p-2">{r.payType}</td><td className="p-2">{r.amount.toLocaleString("id-ID")}</td><td className="p-2">{r.transportAmount===null?"—":r.transportAmount.toLocaleString("id-ID")}</td><td className="p-2">{r.effectiveFrom||"—"}</td><td className={"p-2 "+(r.error?"text-rose-700":"text-emerald-700")}>{r.error||"Valid"}</td></tr>)}</tbody></table></div><div className="mt-5 flex shrink-0 justify-end gap-3 border-t border-slate-200 pt-4"><button type="button" onClick={()=>setCompImportOpen(false)} className="h-10 rounded-lg border px-5 text-sm">Batal</button><button type="button" onClick={()=>void importCompensations()} disabled={saving||!compPreview.some(r=>!r.error)} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white disabled:opacity-40">{saving?"Mengimpor...":"Konfirmasi Import ("+compPreview.filter(r=>!r.error).length+")"}</button></div></Modal>}
    {transportImportOpen&&<Modal title="Pratinjau Import Tunjangan Transport" onClose={()=>setTransportImportOpen(false)}><p className="mb-1 text-xs text-slate-600">File: <b>{transportImportFileName}</b></p><div className="mb-4 grid grid-cols-3 gap-3 text-sm sm:gap-4"><div className="rounded-xl bg-emerald-50 p-3 text-emerald-800 sm:p-4">Valid <b className="block text-2xl">{transportPreview.filter(r=>!r.error).length}</b></div><div className="rounded-xl bg-rose-50 p-3 text-rose-800 sm:p-4">Ditolak <b className="block text-2xl">{transportPreview.filter(r=>!!r.error).length}</b></div><div className="rounded-xl bg-slate-50 p-3 text-slate-700 sm:p-4">Total baris <b className="block text-2xl">{transportPreview.length}</b></div></div><p className="mb-2 text-xs text-slate-500">Pratinjau hanya membaca file. Nominal belum disimpan sampai Anda mengonfirmasi import.</p><div className="max-h-[62vh] overflow-auto rounded-xl border border-slate-200"><table className="w-full min-w-[900px] text-sm"><thead className="sticky top-0 z-10 bg-slate-50 text-left"><tr><th className="whitespace-nowrap p-3">Baris</th><th className="whitespace-nowrap p-3">NPK</th><th className="min-w-[220px] p-3">Nama</th><th className="whitespace-nowrap p-3 text-right">Nominal Transport</th><th className="whitespace-nowrap p-3">Efektif</th><th className="min-w-[300px] p-3">Status / Alasan</th></tr></thead><tbody>{transportPreview.map((r,i)=><tr key={i} className="border-t"><td className="p-2">{r.rowNumber}</td><td className="p-2">{r.npk||"—"}</td><td className="p-2">{r.name||"—"}</td><td className="p-2">{r.amount.toLocaleString("id-ID")}</td><td className="p-2">{r.effectiveFrom||"—"}</td><td className={"p-2 "+(r.error?"text-rose-700":"text-emerald-700")}>{r.error||"Valid"}</td></tr>)}</tbody></table></div><div className="mt-5 flex shrink-0 justify-end gap-3 border-t border-slate-200 pt-4"><button type="button" onClick={()=>setTransportImportOpen(false)} className="h-10 rounded-lg border px-5 text-sm">Batal</button><button type="button" onClick={()=>void importTransportRows()} disabled={saving||!transportPreview.some(r=>!r.error)} className="h-9 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white disabled:opacity-40">{saving?"Mengimpor...":"Konfirmasi Import ("+transportPreview.filter(r=>!r.error).length+")"}</button></div></Modal>}
    {compOpen&&<Modal title={compEditTarget?"Edit/Revisi Kompensasi Karyawan":"Atur Kompensasi Karyawan"} onClose={()=>{setCompOpen(false);setCompEditTarget(null);setCompEditReason("");}}><form onSubmit={saveCompensation} className="space-y-4"><label className={fieldLabel}>Cari karyawan (NPK/Nama)<input value={compEmployeeSearch} readOnly={!!compEditTarget} onChange={e=>{setCompEmployeeSearch(e.target.value);setCompEmployeeId("");}} required={!compEmployee} className={input+(compEditTarget?" bg-slate-100":"")} placeholder="Ketik NPK atau nama"/></label>{compEmployeeSearch&&!compEmployee&&<div className="max-h-36 overflow-auto rounded-xl border border-slate-200">{compMatches.map(e=><button type="button" key={e.id} onClick={()=>{setCompEmployeeId(e.id);setCompEmployeeSearch(e.npk+" — "+e.full_name);setPayType(e.employment_type==="MONTHLY"?"MONTHLY":"DAILY");}} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50"><span>{e.full_name}</span><span className="text-slate-500">{e.npk}</span></button>)}</div>}{compEmployee&&<p className="text-xs text-emerald-700">Terpilih: {compEmployee.npk} · {compEmployee.full_name}</p>}<label className={fieldLabel}>Jenis penggajian<select value={payType} onChange={e=>setPayType(e.target.value as "DAILY"|"MONTHLY")} className={input}><option value="DAILY">Harian</option><option value="MONTHLY">Bulanan</option></select></label>{payType==="DAILY"?<label className={fieldLabel}>Tarif harian (Rp)<input type="number" min="1" value={dailyRate} onChange={e=>setDailyRate(e.target.value)} required className={input}/></label>:<label className={fieldLabel}>Gaji bulanan (Rp)<input type="number" min="1" value={monthlySalary} onChange={e=>setMonthlySalary(e.target.value)} required className={input}/></label>}{payType==="MONTHLY"&&<label className={fieldLabel}>Dasar prorata gaji bulanan<select value={monthlyProrataDays} onChange={e=>setMonthlyProrataDays(e.target.value as "22"|"25")} className={input}><option value="22">Fixed 22 hari</option><option value="25">Fixed 25 hari</option></select><span className="text-xs font-normal text-slate-500">Pilih sesuai kelompok/kebijakan karyawan.</span></label>}<div className="space-y-2 rounded-xl border border-slate-200 p-3"><label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={hasRoleAllowance} onChange={e=>{setHasRoleAllowance(e.target.checked);if(!e.target.checked)setRoleAllowance("");}} className="h-4 w-4 rounded border-slate-300"/> Mendapatkan Tunjangan Jabatan</label>{hasRoleAllowance&&<label className={fieldLabel}>Tunjangan Jabatan Tetap per bulan (Rp)<input type="number" min="0" step="1" inputMode="numeric" required value={roleAllowance} onChange={e=>setRoleAllowance(e.target.value)} className={input} placeholder="Masukkan nominal tunjangan jabatan"/><span className="text-xs font-normal text-slate-500">Dicatat terpisah dari gaji pokok, tetapi dikelola bersama kompensasi tetap dan mengikuti tanggal efektif.</span></label>}{!hasRoleAllowance&&<p className="text-xs text-slate-500">Tidak mendapatkan tunjangan jabatan. Nilai tunjangan akan dihitung Rp0.</p>}</div><label className={fieldLabel}>Berlaku mulai<input type="date" value={effectiveFrom} readOnly={!!compEditTarget} onChange={e=>setEffectiveFrom(e.target.value)} required className={input+(compEditTarget?" bg-slate-100":"")}/>{compEditTarget&&<span className="text-xs font-normal text-slate-500">Tanggal efektif dikunci agar riwayat payroll tidak bergeser. Untuk perubahan mulai tanggal lain, gunakan fitur Kenaikan Gaji.</span>}</label>{compEditTarget&&<label className={fieldLabel}>Alasan revisi<input value={compEditReason} onChange={e=>setCompEditReason(e.target.value)} required className={input} placeholder="Contoh: Koreksi jenis penggajian dan nominal kompensasi"/></label>}<ModalButtons saving={saving} onCancel={()=>{setCompOpen(false);setCompEditTarget(null);setCompEditReason("");}}/></form></Modal>}
    {allowanceOpen&&<Modal title={activeTab==="meal"?"Atur Uang Makan Reguler":transportSubtab==="DAILY"?"Atur Transport Harian":"Atur Transport Bulanan (Prorata 22 Hari)"} onClose={()=>setAllowanceOpen(false)}><form onSubmit={saveAllowance} className="space-y-4">
      <label className={fieldLabel}>Cari karyawan (NPK/Nama)<input value={allowanceEmployeeSearch} onChange={e=>{setAllowanceEmployeeSearch(e.target.value);setAllowanceEmployeeId("");}} required={!allowanceEmployee} className={input} placeholder="Ketik NPK atau nama"/></label>
      {allowanceEmployeeSearch&&!allowanceEmployee&&<div className="max-h-36 overflow-auto rounded-xl border border-slate-200">{allowanceMatches.map(e=><button type="button" key={e.id} onClick={()=>{setAllowanceEmployeeId(e.id);setAllowanceEmployeeSearch(e.npk+" — "+e.full_name);}} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50"><span>{e.full_name}</span><span className="text-slate-500">{e.npk}</span></button>)}</div>}
      {allowanceEmployee&&<div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{allowanceEmployee.npk} · {allowanceEmployee.full_name}</div>}
      <label className={fieldLabel}>Jenis penggajian<select value={allowanceEmployeeCompensation?.pay_type||""} disabled className={input+" bg-slate-50"}><option value="">Belum ada pengaturan gaji</option><option value="DAILY">Harian</option><option value="MONTHLY">Bulanan</option></select></label>
      <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{allowanceEmployeeCompensation?("Jenis penggajian mengikuti data kompensasi aktif karyawan: "+(allowanceEmployeeCompensation.pay_type==="DAILY"?"Harian":"Bulanan")+"."): "Karyawan belum memiliki data kompensasi. Atur gaji pokok terlebih dahulu pada tab Kompensasi Karyawan."}</p>
      <label className={fieldLabel}>{activeTab==="meal"?"Nominal uang makan":"Nominal tunjangan transport"} ({allowanceEmployeeCompensation?.pay_type==="DAILY"?"per hari":"per bulan"}) (Rp)<input required type="number" min="0" step="1000" value={allowanceAmount} onChange={e=>setAllowanceAmount(e.target.value)} className={input}/></label>
      <label className={fieldLabel}>Berlaku mulai<input required type="date" value={allowanceEffectiveFrom} onChange={e=>setAllowanceEffectiveFrom(e.target.value)} className={input}/></label>
      <p className="text-xs text-slate-500">Nominal disimpan sebagai komponen penghasilan karyawan. Nilai ini belum otomatis dihitung ke pembayaran sampai mesin payroll diaktifkan.</p>
      <ModalButtons saving={saving} onCancel={()=>setAllowanceOpen(false)}/>
    </form></Modal>}
    {activeTab==="deductions"&&<section className="space-y-4"><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Potongan Lainnya</h2><p className="mt-1 text-xs text-slate-500">Catat potongan absensi, kasbon, denda, dan potongan lain per karyawan. Berlaku sesuai tanggal efektif.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs">{otherDeductions.length} catatan</span></div>
<form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={async e=>{e.preventDefault();setSaving(true);setError("");setNotice("");try{const emp=employees.find(x=>x.id===deductionEmployeeId);if(!emp)throw new Error("Pilih karyawan.");const amount=Number(deductionAmount);if(!Number.isFinite(amount)||amount<=0)throw new Error("Nominal potongan harus lebih dari nol.");const db=createClient();const component=components.find(x=>x.code===deductionCategory);if(!component)throw new Error("Komponen potongan belum tersedia. Jalankan migration 060_payroll_other_deduction_components.sql terlebih dahulu.");const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login berakhir.");const {error:insertError}=await db.from("employee_salary_components").insert({employee_id:emp.id,salary_component_id:component.id,amount,effective_from:deductionDate,effective_to:null});if(insertError)throw insertError;setNotice("Potongan "+component.name+" berhasil dicatat untuk "+emp.full_name+".");setDeductionAmount("");setDeductionNote("");setDeductionEmployeeSearch("");setDeductionEmployeeId("");await load();}catch(e){setError(errorText(e));}finally{setSaving(false);}}}>
<label className={fieldLabel}>Cari karyawan (NPK / nama)<input required value={deductionEmployeeSearch} onChange={e=>{setDeductionEmployeeSearch(e.target.value);setDeductionEmployeeId("");}} className={input} placeholder="Ketik NPK atau nama"/></label><div className="sm:col-span-1">{deductionEmployeeSearch&&!employees.some(x=>x.id===deductionEmployeeId)&&<div className="max-h-36 overflow-auto rounded-xl border border-slate-200">{employees.filter(x=>(x.npk+" "+x.full_name).toLowerCase().includes(deductionEmployeeSearch.toLowerCase())).slice(0,12).map(x=><button type="button" key={x.id} onClick={()=>{setDeductionEmployeeId(x.id);setDeductionEmployeeSearch(x.npk+" — "+x.full_name);}} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50"><span>{x.full_name}</span><span className="text-slate-500">{x.npk}</span></button>)}</div>}{deductionEmployeeId&&<p className="mt-1 text-xs text-emerald-700">Karyawan dipilih.</p>}</div>
<label className={fieldLabel}>Jenis potongan<select value={deductionCategory} onChange={e=>setDeductionCategory(e.target.value)} className={input}><option value="POT_ABSEN">Potongan Absensi</option><option value="POT_KASBON">Potongan Kasbon</option><option value="POT_DENDA">Potongan Denda</option><option value="POT_LAINNYA">Potongan Lainnya</option></select></label><label className={fieldLabel}>Nominal potongan (Rp)<input required type="number" min="1" step="1" value={deductionAmount} onChange={e=>setDeductionAmount(e.target.value)} className={input} placeholder="Contoh: 100000"/></label><label className={fieldLabel}>Tanggal berlaku<input required type="date" value={deductionDate} onChange={e=>setDeductionDate(e.target.value)} className={input}/></label><label className={fieldLabel}>Keterangan (opsional)<input value={deductionNote} onChange={e=>setDeductionNote(e.target.value)} className={input} placeholder="Contoh: Kasbon bulan Desember"/></label><div className="sm:col-span-2"><button disabled={saving||!deductionEmployeeId} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-40">{saving?"Menyimpan...":"Simpan Potongan"}</button></div></form></div>
<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b p-4 font-semibold">Riwayat Potongan Karyawan</div><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">NPK</th><th className="p-3">Nama</th><th className="p-3">Jenis</th><th className="p-3">Nominal</th><th className="p-3">Berlaku</th><th className="p-3">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{otherDeductions.map(x=>{const emp=employees.find(e=>e.id===x.employee_id);const comp=components.find(v=>v.id===x.salary_component_id);return <tr key={x.id}><td className="p-3">{emp?.npk||"—"}</td><td className="p-3">{emp?.full_name||"—"}</td><td className="p-3">{comp?.name||"Potongan"}</td><td className="p-3">{Number(x.amount).toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td><td className="p-3">{dateLabel(x.effective_from)}</td><td className="p-3"><button type="button" disabled={saving} onClick={async()=>{if(!window.confirm("Hapus catatan potongan ini?"))return;setSaving(true);try{const db=createClient();const {error:delError}=await db.from("employee_salary_components").delete().eq("id",x.id);if(delError)throw delError;setNotice("Catatan potongan dihapus.");await load();}catch(e){setError(errorText(e));}finally{setSaving(false);}}} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs text-rose-700">Hapus</button></td></tr>;})}{otherDeductions.length===0&&<tr><td colSpan={6} className="p-6 text-center text-sm text-slate-500">Belum ada potongan lainnya.</td></tr>}</tbody></table></div></div></section>}
{activeTab==="preview"&&<section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Pratinjau Payroll</h2><p className="text-xs text-slate-500">Terhubung dengan periode penggajian yang dipilih.</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">{selectedPeriodDetails?.period_code||"Belum ada periode"}</span></div>{!selectedPeriodDetails?<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Pilih atau buat periode pada tab Pengaturan Payroll terlebih dahulu.</p>:<div className="flex flex-wrap items-end gap-2"><label className="text-xs font-medium text-slate-600">Periode aktif<select value={selectedPeriod} onChange={e=>{setSelectedPeriod(e.target.value);setPreviewOpen(false);setPreviewEmployees([]);}} className="mt-1.5 h-10 min-w-64 rounded-xl border border-slate-200 bg-white px-3 text-sm" >{periods.map(p=><option key={p.id} value={p.id}>{p.period_code} · {dateLabel(p.start_date)} – {dateLabel(p.end_date)}</option>)}</select></label><button onClick={()=>void buildPayrollPreview()} disabled={previewLoading||saving} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{previewLoading?"Memuat...":"Muat Pratinjau"}</button></div>}{previewOpen&&<div className="space-y-3">
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"><b>Pratinjau sementara sampai {dateLabel(previewCutoffForSelectedPeriod)} — bukan hasil gaji final.</b> Perhitungan hanya memakai absensi, jadwal, cuti, sakit, dan lembur sampai tanggal berjalan. Hari kerja setelah tanggal tersebut belum dihitung. Hari yang belum diverifikasi tetap menjadi temuan dan memblokir finalisasi, tetapi nominal sementara dari hari yang sudah terverifikasi tetap ditampilkan. PPh 21 tetap dikecualikan.</div>
      {previewPolicySet&&<section className="rounded-xl border border-slate-200 p-3"><h3 className="text-sm font-semibold">Kebijakan efektif untuk periode ini</h3><p className="mt-1 text-xs text-slate-500">Dipilih per kategori dari versi APPROVED yang tanggal efektifnya tidak melewati awal periode.</p><div className="mt-3 grid gap-2 sm:grid-cols-3">{["salary","absence","leave","transport","overtime","bpjs"].map(key=>{const v=previewPolicySet.bySection[key];return <div key={key} className="rounded-lg bg-slate-50 p-2 text-xs"><div className="font-medium">{({salary:"Gaji pokok",absence:"Ketidakhadiran",leave:"Cuti",transport:"Transport",overtime:"Lembur",bpjs:"BPJS"} as Record<string,string>)[key]}</div><div className="mt-1">v{v?.version||"—"} · {v?dateLabel(v.effective_from):"Tidak tersedia"}</div></div>})}</div><div className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><b>PPh 21: Dikecualikan (EXCLUDED).</b> Sistem tidak menambahkan pajak ke potongan payroll.</div></section>}
      <div className="space-y-4">
        <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-2" aria-label="Navigasi pratinjau payroll">
          {([{id:"summary",label:"Ringkasan Payroll"},{id:"audit",label:"Laporan Pemeriksaan"},{id:"variance",label:"Pemeriksaan Selisih Gaji"}] as const).map(tab=><button key={tab.id} type="button" onClick={()=>setPreviewMainTab(tab.id)} className={"rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors "+(previewMainTab===tab.id?"bg-[#176044] text-white shadow-sm":"bg-slate-50 text-slate-600 hover:bg-slate-100")}>{tab.label}</button>)}
        </nav>
        {previewMainTab==="summary"&&<section className="rounded-xl border border-slate-200 p-3"><h3 className="text-sm font-semibold">Ringkasan payroll karyawan</h3><p className="mt-1 text-xs text-slate-500">Rincian kompensasi dan pemeriksaan masing-masing karyawan.</p><div className="mt-3 grid gap-2 md:grid-cols-3">
  <label className="text-xs font-medium text-slate-600">Filter Departemen
    <select value={previewSummaryDepartment} onChange={e=>setPreviewSummaryDepartment(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
      <option value="ALL">Semua departemen</option>{Array.from(new Set(previewEmployees.filter(row=>{const dep=(Array.isArray(row.employee.departments)?row.employee.departments[0]?.name:row.employee.departments?.name)||"";const pos=(Array.isArray(row.employee.positions)?row.employee.positions[0]?.name:row.employee.positions?.name)||"";const q=previewSummarySearch.trim().toLocaleLowerCase("id-ID");return (previewSummaryDepartment==="ALL"||dep===previewSummaryDepartment)&&(previewSummaryPosition==="ALL"||pos===previewSummaryPosition)&&(!q||[row.employee.full_name,row.employee.npk,dep,pos].some(v=>String(v||"").toLocaleLowerCase("id-ID").includes(q)));}).map(row=>(Array.isArray(row.employee.departments)?row.employee.departments[0]?.name:row.employee.departments?.name)||"").filter(Boolean))).sort().map(name=><option key={name} value={name}>{name}</option>)}
    </select>
  </label>
  <label className="text-xs font-medium text-slate-600">Filter Jabatan
    <select value={previewSummaryPosition} onChange={e=>setPreviewSummaryPosition(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
      <option value="ALL">Semua jabatan</option>{Array.from(new Set(previewEmployees.map(row=>(Array.isArray(row.employee.positions)?row.employee.positions[0]?.name:row.employee.positions?.name)||"").filter(Boolean))).sort().map(name=><option key={name} value={name}>{name}</option>)}
    </select>
  </label>
  <label className="text-xs font-medium text-slate-600">Cari karyawan / NPK
    <input type="search" value={previewSummarySearch} onChange={e=>setPreviewSummarySearch(e.target.value)} placeholder="Ketik nama atau NPK..." className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm"/>
  </label>
</div>
<div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
  <span>Menampilkan {previewEmployees.filter(row=>{const dep=(Array.isArray(row.employee.departments)?row.employee.departments[0]?.name:row.employee.departments?.name)||"";const pos=(Array.isArray(row.employee.positions)?row.employee.positions[0]?.name:row.employee.positions?.name)||"";const q=previewSummarySearch.trim().toLocaleLowerCase("id-ID");return (previewSummaryDepartment==="ALL"||dep===previewSummaryDepartment)&&(previewSummaryPosition==="ALL"||pos===previewSummaryPosition)&&(!q||[row.employee.full_name,row.employee.npk,dep,pos].some(v=>String(v||"").toLocaleLowerCase("id-ID").includes(q)));}).length} dari {previewEmployees.length} karyawan.</span>
  <button type="button" onClick={()=>{setPreviewSummaryDepartment("ALL");setPreviewSummaryPosition("ALL");setPreviewSummarySearch("");}} className="rounded-lg border border-slate-200 px-3 py-1.5">Reset filter</button>
</div><div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
   <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
     <div><h4 className="text-sm font-semibold text-slate-800">Tabel Ringkasan Payroll Karyawan</h4><p className="mt-1 text-xs text-slate-500">Rekap seluruh karyawan dalam satu tabel, bukan tampilan slip gaji. Gulir horizontal untuk melihat seluruh kolom.</p></div>
     <span className="text-xs text-slate-500">{summaryFilteredEmployees.length} karyawan</span>
   </div>
   <div className="max-h-[70vh] overflow-auto">
     <table className="min-w-[1450px] w-full text-left text-xs">
       <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600"><tr>
         <th className="whitespace-nowrap px-3 py-3 font-semibold">NPK</th><th className="whitespace-nowrap px-3 py-3 font-semibold">Nama Karyawan</th><th className="whitespace-nowrap px-3 py-3 font-semibold">Departemen</th><th className="whitespace-nowrap px-3 py-3 font-semibold">Jenis Gaji</th><th className="whitespace-nowrap px-3 py-3 text-right font-semibold">Gaji Pokok</th><th className="whitespace-nowrap px-3 py-3 text-right font-semibold">Transport Reguler</th><th className="whitespace-nowrap px-3 py-3 text-right font-semibold">Transport Lembur Libur</th><th className="whitespace-nowrap px-3 py-3 text-right font-semibold">Total Transport</th><th className="whitespace-nowrap px-3 py-3 text-right font-semibold">Lembur</th><th className="whitespace-nowrap px-3 py-3 font-semibold">Dispensasi Keterlambatan</th><th className="whitespace-nowrap px-3 py-3 text-right font-semibold">Total Penghasilan</th><th className="whitespace-nowrap px-3 py-3 text-right font-semibold">Total Potongan</th><th className="whitespace-nowrap px-3 py-3 text-right font-semibold">THP</th><th className="whitespace-nowrap px-3 py-3 font-semibold">Status</th>
       </tr></thead>
       <tbody className="divide-y divide-slate-100">
         {summaryFilteredEmployees.map(row=>{
           const department=Array.isArray(row.employee.departments)?row.employee.departments[0]?.name:row.employee.departments?.name;
           const position=Array.isArray(row.employee.positions)?row.employee.positions[0]?.name:row.employee.positions?.name;
           const daily=row.compensation?.pay_type==="DAILY";
           return <tr key={row.employee.id} className="hover:bg-slate-50">
             <td className="whitespace-nowrap px-3 py-3 font-medium text-slate-700">{row.employee.npk}</td>
             <td className="min-w-48 px-3 py-3"><div className="font-semibold text-slate-800">{row.employee.full_name}</div><div className="mt-1 text-[10px] text-slate-500">{position||"—"}</div></td>
             <td className="whitespace-nowrap px-3 py-3">{department||"—"}</td>
             <td className="whitespace-nowrap px-3 py-3">{daily?"Harian":row.compensation?.pay_type==="MONTHLY"?"Bulanan":"Belum diatur"}</td>
             <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{payrollMoney(row.basePay)}</td>
             <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{row.transportStatus==="KNOWN"?payrollMoney(row.transportAmount):row.transportStatus==="PENDING"?"Perlu validasi":"—"}</td><td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{payrollMoney(row.holidayOvertimeTransportAmount)}</td><td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{payrollMoney((row.transportStatus==="KNOWN"?Number(row.transportAmount||0):0)+row.holidayOvertimeTransportAmount)}</td>
             <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{row.overtimeStatus==="KNOWN"?payrollMoney(row.overtimeAmount):row.overtimeStatus==="PENDING"?"Perlu validasi":"—"}</td>
             <td className="min-w-44 px-3 py-3"><div className="font-medium">{row.lateDispensation.approvedCount>0?row.lateDispensation.approvedCount+" bebas potongan":row.lateDispensation.pendingCount>0?row.lateDispensation.pendingCount+" menunggu HRD":row.lateDispensation.deductionRequiredCount>0?row.lateDispensation.deductionRequiredCount+" potongan perlu validasi":"—"}</div>{row.lateDispensation.deductionRequiredCount>0&&<p className="mt-1 text-[10px] text-amber-700">Formula nominal belum tersedia</p>}</td>
             <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">{payrollMoney(row.grossKnown)}</td>
             <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{payrollMoney(row.deductionKnown)}</td>
             <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-emerald-800 tabular-nums">{payrollMoney(row.netKnown)}</td>
             <td className="whitespace-nowrap px-3 py-3"><span className={"rounded-full px-2 py-1 text-[10px] font-semibold "+(row.blockers.length?"bg-amber-100 text-amber-800":"bg-emerald-100 text-emerald-800")}>{row.blockers.length?"Perlu validasi":"Siap diperiksa"}</span>{row.issues.length>0&&<p className="mt-1 max-w-48 whitespace-normal text-[10px] text-amber-700">{row.issues.length} catatan</p>}</td>
           </tr>;
         })}
         {summaryFilteredEmployees.length===0&&<tr><td colSpan={12} className="px-4 py-10 text-center text-slate-500">Tidak ada karyawan yang sesuai filter.</td></tr>}
       </tbody>
       <tfoot className="sticky bottom-0 bg-slate-50 font-semibold text-slate-700"><tr><td colSpan={8} className="px-3 py-3">Jumlah karyawan: {summaryFilteredEmployees.length}</td><td className="whitespace-nowrap px-3 py-3 text-right">{payrollMoney(summaryFilteredEmployees.every(row=>row.grossKnown!==null)?summaryFilteredEmployees.reduce((sum,row)=>sum+Number(row.grossKnown||0),0):null)}</td><td className="whitespace-nowrap px-3 py-3 text-right">{payrollMoney(summaryFilteredEmployees.reduce((sum,row)=>sum+Number(row.deductionKnown||0),0))}</td><td className="whitespace-nowrap px-3 py-3 text-right text-emerald-800">{payrollMoney(summaryFilteredEmployees.every(row=>row.netKnown!==null)?summaryFilteredEmployees.reduce((sum,row)=>sum+Number(row.netKnown||0),0):null)}</td><td className="px-3 py-3">—</td></tr></tfoot>
     </table>
   </div>
 </div></section>}
        {previewMainTab==="audit"&&<section className="space-y-4">
  <div className="rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-base font-semibold">Laporan Pemeriksaan Payroll</h3><p className="mt-1 text-xs text-slate-500">Rekonsiliasi komponen penggajian berdasarkan hasil payroll engine. Pilih baris untuk membuka slip karyawan.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{previewAudit.length} pemeriksaan</span></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3"><p className="text-xs font-medium text-emerald-800">Tersedia</p><b className="mt-1 block text-2xl text-emerald-900">{previewAudit.filter(x=>x.status==="KNOWN").length.toLocaleString("id-ID")}</b><p className="text-[11px] text-emerald-700">Komponen berhasil dihitung/tersedia</p></div>
      <div className="rounded-xl border border-amber-100 bg-amber-50 p-3"><p className="text-xs font-medium text-amber-800">Perlu Pemeriksaan</p><b className="mt-1 block text-2xl text-amber-900">{previewAudit.filter(x=>x.status==="PENDING").length.toLocaleString("id-ID")}</b><p className="text-[11px] text-amber-700">Data belum lengkap atau belum tervalidasi</p></div>
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-xs font-medium text-slate-600">Dikecualikan</p><b className="mt-1 block text-2xl text-slate-800">{previewAudit.filter(x=>x.status==="EXCLUDED").length.toLocaleString("id-ID")}</b><p className="text-[11px] text-slate-500">Tidak berlaku sesuai kebijakan</p></div>
    </div>
    <div className="mt-4 grid gap-3 md:grid-cols-4">
      <label className="text-xs font-medium text-slate-600">Filter Departemen<select value={previewDepartmentFilter} onChange={e=>setPreviewDepartmentFilter(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua departemen</option>{Array.from(new Set(previewAudit.map(x=>{const d=x.employee.departments;return Array.isArray(d)?d[0]?.name||"":d?.name||"";}).filter(Boolean))).sort().map(name=><option key={name} value={name}>{name}</option>)}</select></label>
      <label className="text-xs font-medium text-slate-600">Filter Jabatan<select value={previewPositionFilter} onChange={e=>setPreviewPositionFilter(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua jabatan</option>{Array.from(new Set(previewAudit.map(x=>{const p=x.employee.positions;return Array.isArray(p)?p[0]?.name||"":p?.name||"";}).filter(Boolean))).sort().map(name=><option key={name} value={name}>{name}</option>)}</select></label>
      <label className="text-xs font-medium text-slate-600">Status Pemeriksaan<select value={previewAuditStatus} onChange={e=>setPreviewAuditStatus(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua status</option><option value="KNOWN">Tersedia</option><option value="PENDING">Perlu pemeriksaan</option><option value="EXCLUDED">Dikecualikan</option></select></label>
      <label className="text-xs font-medium text-slate-600">Pencarian Nama / NPK / Komponen<input type="search" value={previewSearch} onChange={e=>setPreviewSearch(e.target.value)} placeholder="Ketik nama, NPK, komponen..." className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm"/></label>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span>Menampilkan {auditVisibleRows.length} dari {previewAudit.length} baris pemeriksaan.</span><button type="button" onClick={()=>{setPreviewDepartmentFilter("ALL");setPreviewPositionFilter("ALL");setPreviewAuditStatus("ALL");setPreviewSearch("");}} className="rounded-lg border border-slate-200 px-3 py-1.5">Reset filter</button></div>
    <div className="mt-3 max-h-[65vh] overflow-auto rounded-lg border border-slate-200"><table className="w-full min-w-[850px] text-left text-xs"><thead className="sticky top-0 bg-slate-100 text-slate-600"><tr><th className="p-3">Karyawan</th><th className="p-3">Kategori</th><th className="p-3">Komponen</th><th className="p-3 text-right">Nilai</th><th className="p-3">Status</th><th className="p-3">Catatan</th></tr></thead><tbody className="divide-y divide-slate-100">{auditVisibleRows.map((item,i)=><tr key={item.employee.id+"-"+item.category+"-"+item.component+"-"+i} onClick={()=>{setPreviewSummaryDepartment("ALL");setPreviewSummaryPosition("ALL");setPreviewSummarySearch(item.employee.npk);setSelectedPreviewEmployeeId(item.employee.id);setPreviewMainTab("summary");}} className="cursor-pointer hover:bg-emerald-50/60"><td className="p-3"><b className="text-slate-800">{item.employee.full_name}</b><span className="mt-0.5 block text-slate-500">{item.employee.npk}</span></td><td className="p-3">{item.category}</td><td className="p-3 font-medium text-slate-700">{item.component}</td><td className="p-3 text-right tabular-nums">{item.amount===null?"—":item.amount.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td><td className="p-3"><span className={"inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold "+(item.status==="KNOWN"?"bg-emerald-100 text-emerald-800":item.status==="PENDING"?"bg-amber-100 text-amber-800":"bg-slate-100 text-slate-600")}>{item.status==="KNOWN"?"Tersedia":item.status==="PENDING"?"Perlu pemeriksaan":"Dikecualikan"}</span></td><td className="max-w-[360px] p-3 text-slate-600">{item.detail}</td></tr>)}{auditVisibleRows.length===0&&<tr><td colSpan={6} className="p-8 text-center text-slate-500">Tidak ada pemeriksaan yang sesuai filter.</td></tr>}</tbody></table></div>
    <div className="mt-3 flex justify-end"><button type="button" onClick={()=>{const XLSX=require("xlsx");const data=previewAudit.map(x=>({NPK:x.employee.npk,Karyawan:x.employee.full_name,Kategori:x.category,Komponen:x.component,Nilai:x.amount??"",Status:x.status,Catatan:x.detail}));const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(data),"Audit Payroll");XLSX.writeFile(wb,"Laporan_Pemeriksaan_Payroll.xlsx");}} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Unduh Laporan Pemeriksaan Excel</button></div>
  </div>
</section>}
        {previewMainTab==="variance"&&<section className="space-y-4">
  <div className="rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">Pemeriksaan Selisih Gaji</h3><p className="mt-1 text-xs text-slate-500">Perbandingan berdasarkan snapshot payroll final sebelumnya dan NPK karyawan.</p></div><span className="text-xs text-slate-500">{previousPayrollPeriodLabel?"Pembanding: "+previousPayrollPeriodLabel:"Belum ada payroll final sebelumnya"}</span></div>
    {previousBaselineWarning&&<p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{previousBaselineWarning}</p>}
    {!previousPayrollPeriodLabel?<div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center"><p className="text-sm font-semibold text-slate-700">Belum tersedia data pembanding</p><p className="mt-1 text-xs text-slate-500">Perbandingan tersedia setelah terdapat payroll sebelumnya berstatus APPROVED, PAID, atau CLOSED. Ini bukan kesalahan payroll dan tidak menghambat finalisasi.</p></div>:<>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3"><p className="text-xs text-emerald-800">Gaji meningkat</p><b className="mt-1 block text-2xl text-emerald-900">{varianceSummary.up}</b></div>
        <div className="rounded-xl border border-rose-100 bg-rose-50 p-3"><p className="text-xs text-rose-800">Gaji menurun</p><b className="mt-1 block text-2xl text-rose-900">{varianceSummary.down}</b></div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-xs text-slate-600">Tidak berubah</p><b className="mt-1 block text-2xl text-slate-800">{varianceSummary.same}</b></div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <label className="text-xs font-medium text-slate-600">Filter Departemen<select value={previewVarianceDepartment} onChange={e=>setPreviewVarianceDepartment(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua departemen</option>{Array.from(new Set(varianceRows.map(x=>(Array.isArray(x.row.employee.departments)?x.row.employee.departments[0]?.name:x.row.employee.departments?.name)||"").filter(Boolean))).sort().map(name=><option key={name} value={name}>{name}</option>)}</select></label>
        <label className="text-xs font-medium text-slate-600">Filter Jabatan<select value={previewVariancePosition} onChange={e=>setPreviewVariancePosition(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="ALL">Semua jabatan</option>{Array.from(new Set(varianceRows.map(x=>(Array.isArray(x.row.employee.positions)?x.row.employee.positions[0]?.name:x.row.employee.positions?.name)||"").filter(Boolean))).sort().map(name=><option key={name} value={name}>{name}</option>)}</select></label>
        <label className="text-xs font-medium text-slate-600">Cari karyawan / NPK<input type="search" value={previewVarianceSearch} onChange={e=>setPreviewVarianceSearch(e.target.value)} placeholder="Ketik nama atau NPK..." className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm"/></label>
      </div>
      <div className="mt-3 max-h-[55vh] overflow-auto rounded-lg border border-slate-200"><table className="w-full min-w-[850px] text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-600"><tr><th className="p-3">Karyawan</th><th className="p-3 text-right">Netto sebelumnya</th><th className="p-3 text-right">Netto pratinjau</th><th className="p-3 text-right">Selisih</th><th className="p-3 text-right">Perubahan</th><th className="p-3">Status</th></tr></thead><tbody>{varianceRows.filter(x=>{const dep=(Array.isArray(x.row.employee.departments)?x.row.employee.departments[0]?.name:x.row.employee.departments?.name)||"";const pos=(Array.isArray(x.row.employee.positions)?x.row.employee.positions[0]?.name:x.row.employee.positions?.name)||"";const q=previewVarianceSearch.trim().toLocaleLowerCase("id-ID");return (previewVarianceDepartment==="ALL"||dep===previewVarianceDepartment)&&(previewVariancePosition==="ALL"||pos===previewVariancePosition)&&(!q||[x.row.employee.full_name,x.row.employee.npk].some(v=>String(v||"").toLocaleLowerCase("id-ID").includes(q)));}).map(x=>{const pct=x.previous&&x.delta!==null&&x.previous.net!==0?x.delta/Math.abs(x.previous.net)*100:null;const label=x.status==="UP"?"Naik":x.status==="DOWN"?"Turun":x.status==="UNCHANGED"?"Tetap":x.status==="PENDING"?"Pratinjau belum lengkap":"Tidak ada pembanding";const cls=x.status==="UP"?"bg-emerald-100 text-emerald-800":x.status==="DOWN"?"bg-rose-100 text-rose-800":"bg-slate-100 text-slate-600";return <tr key={x.row.employee.id} onClick={()=>setSelectedVarianceEmployeeId(x.row.employee.id)} className={"cursor-pointer border-t border-slate-100 hover:bg-slate-50 "+(selectedVarianceEmployeeId===x.row.employee.id?"bg-emerald-50":"")}><td className="p-3"><b>{x.row.employee.full_name}</b><span className="block text-slate-500">{x.row.employee.npk}</span></td><td className="p-3 text-right">{x.previous?x.previous.net.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}):"—"}</td><td className="p-3 text-right">{x.row.netKnown===null?"Belum lengkap":x.row.netKnown.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td><td className="p-3 text-right font-semibold">{x.delta===null?"—":x.delta.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td><td className="p-3 text-right">{pct===null?"—":pct.toLocaleString("id-ID",{maximumFractionDigits:2})+"%"}</td><td className="p-3"><span className={"rounded-full px-2 py-1 font-semibold "+cls}>{label}</span></td></tr>})}</tbody></table></div>
    </>}
  </div>
  {selectedVariance?.previous&&<div className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="font-semibold text-slate-800">Rincian perubahan komponen</h4><p className="text-xs text-slate-500">{selectedVariance.row.employee.full_name} · {selectedVariance.row.employee.npk}</p></div><span className="text-xs text-slate-500">Pembanding: {previousPayrollPeriodLabel}</span></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[650px] text-left text-xs"><thead className="bg-slate-50"><tr><th className="p-2">Komponen</th><th className="p-2 text-right">Sebelumnya</th><th className="p-2 text-right">Pratinjau</th><th className="p-2 text-right">Selisih</th></tr></thead><tbody>{(["Gaji Pokok","Tunjangan","Transport","Lembur","BPJS","Potongan lainnya"] as const).map(group=>{const matchPrevious=(item:{description:string;item_type:string;amount:number})=>{const n=item.description.toLocaleLowerCase("id-ID");return group==="Gaji Pokok"?n.includes("gaji pokok"):group==="Transport"?n.includes("transport"):group==="Lembur"?n.includes("lembur"):group==="BPJS"?n.includes("bpjs"):group==="Potongan lainnya"?item.item_type==="DEDUCTION"&&!n.includes("bpjs"):item.item_type==="EARNING"&&!n.includes("gaji pokok")&&!n.includes("transport")&&!n.includes("lembur");};const before=selectedVariance.previous!.lineItems.filter(matchPrevious).reduce((n,item)=>n+(item.item_type==="DEDUCTION"?-item.amount:item.amount),0);const matchCurrent=(item:{name:string;type:string})=>{const n=item.name.toLocaleLowerCase("id-ID");return group==="Gaji Pokok"?n.includes("gaji pokok"):group==="Transport"?n.includes("transport"):group==="Lembur"?n.includes("lembur"):group==="BPJS"?n.includes("bpjs"):group==="Potongan lainnya"?item.type==="DEDUCTION"&&!n.includes("bpjs"):item.type==="EARNING"&&!n.includes("gaji pokok")&&!n.includes("transport")&&!n.includes("lembur");};const now=selectedVariance.row.items.filter(matchCurrent).reduce((n:number,item:{type:string;amount:number})=>n+(item.type==="DEDUCTION"?-item.amount:item.amount),0)+(group==="Gaji Pokok"?(selectedVariance.row.basePay||0):group==="Transport"?(selectedVariance.row.transportAmount||0):group==="Lembur"?(selectedVariance.row.overtimeAmount||0):group==="BPJS"?-selectedVariance.row.bpjsAmount:0);const delta=now-before;return <tr key={group} className="border-t"><td className="p-2 font-medium">{group}</td><td className="p-2 text-right">{before.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td><td className="p-2 text-right">{now.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td><td className="p-2 text-right font-semibold">{delta.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td></tr>})}<tr className="border-t bg-slate-50 font-bold"><td className="p-2">THP</td><td className="p-2 text-right">{selectedVariance.previous.net.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td><td className="p-2 text-right">{selectedVariance.row.netKnown===null?"Belum lengkap":selectedVariance.row.netKnown.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td><td className="p-2 text-right">{selectedVariance.delta===null?"—":selectedVariance.delta.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</td></tr></tbody></table></div></div>}
</section>}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Ringkasan Payroll Keseluruhan</h3><span className="text-xs text-slate-500">{auditReadyEmployees} siap finalisasi · {auditInvalidEmployees} perlu validasi</span></div><div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Total bruto sementara</p><b className="mt-1 block text-sm">{auditTotalGross===null?"Belum lengkap":auditTotalGross.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</b></div><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Total potongan sementara</p><b className="mt-1 block text-sm">{previewEmployees.every(x=>x.deductionKnown!==null)?previewEmployees.reduce((n,x)=>n+x.deductionKnown,0).toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}):"Belum lengkap"}</b></div><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Total THP sementara</p><b className="mt-1 block text-sm">{auditTotalNet===null?"Belum dapat dihitung":auditTotalNet.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0})}</b></div><div className="rounded-lg bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Siap finalisasi</p><b className="mt-1 block text-lg text-emerald-800">{auditReadyEmployees}</b></div><div className="rounded-lg bg-amber-50 p-3"><p className="text-xs text-amber-700">Perlu validasi</p><b className="mt-1 block text-lg text-amber-800">{auditInvalidEmployees}</b></div></div><p className="mt-3 text-[11px] text-slate-500">Nilai hanya ditampilkan sebagai total jika seluruh karyawan memiliki nominal hasil hitung. Status pengecualian yang sah tidak dihitung sebagai temuan yang menghalangi.</p></div>
      <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={()=>setPreviewOpen(false)} className="h-9 rounded-lg border border-slate-200 px-4 text-sm">Tutup Pratinjau</button><button type="button" onClick={()=>void processPayroll()} disabled={saving||!previewReady||selectedPeriodDetails?.status!=="PROCESSING"||(!!currentPayrollRun&&currentPayrollRun.status!=="REJECTED")} className="h-9 rounded-lg bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-40">{saving?"Menyimpan...":"Proses & Simpan Payroll"}</button></div>{!previewReady&&<p className="text-right text-xs text-amber-700">Proses belum tersedia: selesaikan seluruh temuan dan pastikan semua karyawan memiliki hasil hitung yang valid.</p>}
    </div>}</section>}
    {policyCorrectionTarget&&<Modal title="Koreksi Tanggal Efektif Kebijakan" onClose={()=>{if(!saving)setPolicyCorrectionTarget(null);}}>
      <form onSubmit={correctPolicyEffectiveDate} className="space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          Koreksi hanya mengubah tanggal efektif versi yang sudah disetujui. Isi kebijakan, nomor versi, dan status APPROVED tetap dipertahankan. Perubahan dicatat dalam riwayat audit.
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg bg-slate-50 p-3"><span className="text-xs text-slate-500">Kategori / versi</span><p className="mt-1 font-semibold">{String(policyCorrectionTarget.policy_section||"general").toUpperCase()} · v{policyCorrectionTarget.version}</p></div>
          <div className="rounded-lg bg-slate-50 p-3"><span className="text-xs text-slate-500">Status</span><p className="mt-1 font-semibold text-emerald-700">{policyCorrectionTarget.status}</p></div>
        </div>
        <label className={fieldLabel}>Tanggal efektif saat ini<input type="text" readOnly value={policyCorrectionTarget.effective_from} className={input+" bg-slate-50"}/></label>
        <label className={fieldLabel}>Tanggal efektif yang benar<input type="date" required value={policyCorrectionDate} onChange={e=>setPolicyCorrectionDate(e.target.value)} className={input}/></label>
        <label className={fieldLabel}>Alasan koreksi<textarea required minLength={8} value={policyCorrectionReason} onChange={e=>setPolicyCorrectionReason(e.target.value)} className={input+" min-h-24"} placeholder="Contoh: Kesalahan input tanggal; tanggal efektif yang benar adalah 1 Januari 2024."/></label>
        <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={()=>setPolicyCorrectionTarget(null)} disabled={saving} className="h-10 rounded-xl border border-slate-200 px-4 text-sm">Batal</button><button type="submit" disabled={saving||!policyCorrectionDate||policyCorrectionReason.trim().length<8} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving?"Menyimpan...":"Simpan Koreksi"}</button></div>
      </form>
    </Modal>}

    {bpjsBulkOpen&&<Modal title="Pengaturan BPJS Massal – Karyawan PKWTT" onClose={()=>{setBpjsBulkOpen(false);setBpjsBulkReview(false);}}><div className="max-h-[78vh] space-y-4 overflow-y-auto pr-1">
      <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs leading-5 text-emerald-900">Daftar hanya memuat karyawan dengan kontrak <b>PKWTT</b> berstatus <b>ACTIVE</b> yang berlaku pada tanggal efektif. Status penggajian harian/bulanan tidak digunakan untuk menentukan PKWTT.</div>
      <div className="grid gap-3 sm:grid-cols-2"><label className={fieldLabel}>Berlaku mulai<input type="date" value={bpjsBulkEffectiveFrom} onChange={e=>setBpjsBulkEffectiveFrom(e.target.value)} disabled={bpjsBulkReview} className={input}/></label><label className={fieldLabel}>Departemen<select value={bpjsBulkDepartment} onChange={e=>setBpjsBulkDepartment(e.target.value)} disabled={bpjsBulkReview} className={input}><option value="ALL">Semua Departemen</option>{Array.from(new Set(activePkwttEmployees.map(bulkDepartmentName).filter(Boolean))).sort().map(name=><option key={name} value={name}>{name}</option>)}</select></label></div>
      {!bpjsBulkReview&&<><div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={bpjsBulkSearch} onChange={e=>setBpjsBulkSearch(e.target.value)} className={input+" pl-9"} placeholder="Cari NPK atau nama karyawan PKWTT"/></div>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{bulkFilteredEmployees.length} karyawan PKWTT ditemukan · {bpjsBulkSelected.length} dipilih</p><button type="button" onClick={()=>setBpjsBulkSelected(current=>current.length===bulkFilteredEmployees.length?current.filter(id=>!bulkFilteredEmployees.some(employee=>employee.id===id)):[...new Set([...current,...bulkFilteredEmployees.map(employee=>employee.id)])])} className="text-xs font-semibold text-emerald-800">{bulkFilteredEmployees.every(employee=>bpjsBulkSelected.includes(employee.id))?"Batalkan Pilihan Filter":"Pilih Semua Hasil Filter"}</button></div>
      <div className="max-h-56 overflow-auto rounded-xl border border-slate-200"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-50"><tr><th className="p-2">Pilih</th><th className="p-2">NPK</th><th className="p-2">Nama</th><th className="p-2">Departemen</th></tr></thead><tbody>{bulkFilteredEmployees.map(employee=><tr key={employee.id} className="border-t border-slate-100"><td className="p-2"><input type="checkbox" checked={bpjsBulkSelected.includes(employee.id)} onChange={e=>toggleBulkEmployee(employee.id,e.target.checked)}/></td><td className="p-2">{employee.npk}</td><td className="p-2 font-medium">{employee.full_name}</td><td className="p-2">{bulkDepartmentName(employee)||"—"}</td></tr>)}</tbody></table>{bulkFilteredEmployees.length===0&&<p className="p-6 text-center text-sm text-slate-500">Tidak ada kontrak PKWTT aktif yang sesuai tanggal.</p>}</div>
      <div className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2"><div className="space-y-2"><label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={bpjsBulkHealthEnabled} onChange={e=>setBpjsBulkHealthEnabled(e.target.checked)}/> BPJS Kesehatan</label>{bpjsBulkHealthEnabled&&<><div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">Metode mengikuti master komponen: <b>{components.find(item=>item.code==="BPJS_KESEHATAN")?.calculation_method==="PERCENTAGE"?"Persentase (%)":"Nominal (Rp)"}</b></div><input type="number" min="0.01" max={components.find(item=>item.code==="BPJS_KESEHATAN")?.calculation_method==="PERCENTAGE"?100:undefined} step="0.01" value={bpjsBulkHealthAmount} onChange={e=>setBpjsBulkHealthAmount(e.target.value)} className={input} placeholder={components.find(item=>item.code==="BPJS_KESEHATAN")?.calculation_method==="PERCENTAGE"?"Persentase potongan karyawan":"Nominal potongan (Rp)"}/></>}</div><div className="space-y-2"><label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={bpjsBulkEmploymentEnabled} onChange={e=>setBpjsBulkEmploymentEnabled(e.target.checked)}/> BPJS Ketenagakerjaan</label>{bpjsBulkEmploymentEnabled&&<><div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">Metode mengikuti master komponen: <b>{components.find(item=>item.code==="BPJS_KETENAGAKERJAAN")?.calculation_method==="PERCENTAGE"?"Persentase (%)":"Nominal (Rp)"}</b></div><input type="number" min="0.01" max={components.find(item=>item.code==="BPJS_KETENAGAKERJAAN")?.calculation_method==="PERCENTAGE"?100:undefined} step="0.01" value={bpjsBulkEmploymentAmount} onChange={e=>setBpjsBulkEmploymentAmount(e.target.value)} className={input} placeholder="Potongan karyawan"/></>}</div></div>
      <p className="text-xs text-slate-500">Hanya bagian iuran karyawan yang dimasukkan sebagai potongan. Tarif mengikuti nilai yang dimasukkan HRD dan metode master komponen yang sudah berlaku; fitur ini tidak mengubah master komponen atau aturan iuran perusahaan.</p>
      <div className="flex justify-end gap-2"><button type="button" onClick={()=>setBpjsBulkOpen(false)} className="h-10 rounded-xl border border-slate-200 px-4 text-sm">Batal</button><button type="button" disabled={!bpjsBulkSelected.length||(!bpjsBulkHealthEnabled&&!bpjsBulkEmploymentEnabled)} onClick={()=>setBpjsBulkReview(true)} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-40">Lanjut Pratinjau</button></div></>}
      {bpjsBulkReview&&<><div className="rounded-xl border border-slate-200 p-3"><h3 className="font-semibold text-sm">Konfirmasi Pengaturan BPJS Massal</h3><p className="mt-1 text-xs text-slate-500">{bulkPreview.length} karyawan PKWTT · Efektif {dateLabel(bpjsBulkEffectiveFrom)} · metode mengikuti master komponen</p><div className="mt-3 max-h-52 overflow-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b bg-slate-50"><th className="p-2">Karyawan</th><th className="p-2">Kontrak aktif</th><th className="p-2">Komponen</th><th className="p-2">Sebelumnya</th><th className="p-2">Tindakan/Nilai Baru</th></tr></thead><tbody>{bulkPreview.map(row=><tr key={row.employee!.id} className="border-b"><td className="p-2">{row.employee!.npk} · {row.employee!.full_name}</td><td className="p-2">{row.contractCount===1?"PKWTT aktif":"Perlu pemeriksaan"}</td><td className="p-2">{row.changes.map(change=><div key={change.code}>{change.label}</div>)}</td><td className="p-2">{row.changes.map(change=><div key={change.code}>{change.existing===1?payrollMoney(change.existingAmount||0)+" · "+(change.existingSource==="MASSAL"?"Massal":"Individual"):"Belum ada penetapan"}</div>)}</td><td className="p-2">{row.changes.map(change=><div key={change.code}>{(change.action==="CREATE"?"Tambah":change.action==="UPDATE"?"Perbarui": "Perlu rekonsiliasi")+" · "+(change.method==="PERCENTAGE"?change.amount+"%":payrollMoney(Number(change.amount)))}</div>)}</td></tr>)}</tbody></table></div><div className="mt-3 space-y-1 text-xs text-slate-600">{bulkDefinitions.filter(item=>item.enabled).map(item=><p key={item.code}>{item.code}: {item.method==="PERCENTAGE"?item.amount+"%":payrollMoney(Number(item.amount))}</p>)}</div></div>
      <div className="flex justify-between gap-2"><button type="button" onClick={()=>setBpjsBulkReview(false)} className="h-10 rounded-xl border border-slate-200 px-4 text-sm">Kembali</button><button type="button" onClick={()=>void saveBpjsBulk()} disabled={bpjsBulkSaving||bulkPreview.length===0} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-40">{bpjsBulkSaving?"Menyimpan...":"Konfirmasi & Simpan Massal"}</button></div></>}
      {bpjsBulkResult&&<div className="rounded-xl border border-slate-200 p-3 text-sm"><b>Hasil proses</b><p className="mt-1">Dibuat {bpjsBulkResult.created} · Diperbarui {bpjsBulkResult.updated} · Dilewati {bpjsBulkResult.skipped} · Gagal {bpjsBulkResult.failed}</p>{bpjsBulkResult.details.length>0&&<ul className="mt-2 max-h-32 list-disc overflow-auto pl-5 text-xs">{bpjsBulkResult.details.map((detail,index)=><li key={index}>{detail}</li>)}</ul>}</div>}
    </div></Modal>}
    {bpjsOpen&&<Modal title={bpjsEditingAssignmentId?"Edit Penetapan BPJS Karyawan":"Atur Potongan BPJS per Karyawan"} onClose={()=>{setBpjsOpen(false);setBpjsEditingAssignmentId("");}}><form onSubmit={saveBpjs} className="space-y-4">
      <label className={fieldLabel}>Cari karyawan (NPK/Nama)<input value={bpjsEmployeeSearch} onChange={e=>{setBpjsEmployeeSearch(e.target.value);setBpjsEmployeeId("");}} required={!bpjsEmployee} className={input} placeholder="Ketik NPK atau nama"/></label>
      {bpjsEmployeeSearch&&!bpjsEmployee&&<div className="max-h-36 overflow-auto rounded-xl border border-slate-200">{bpjsMatches.map(e=><button type="button" key={e.id} onClick={()=>{setBpjsEmployeeId(e.id);setBpjsEmployeeSearch(e.npk+" — "+e.full_name);}} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50"><span>{e.full_name}</span><span className="text-slate-500">{e.npk}</span></button>)}</div>}
      {bpjsEmployee&&<div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{bpjsEmployee.npk} · {bpjsEmployee.full_name}</div>}
      <div className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">{bpjsEditingAssignmentId?"Mode edit hanya mengubah nominal/persentase dan tanggal efektif pada penetapan karyawan ini. Metode komponen dikunci karena merupakan pengaturan master bersama yang dapat memengaruhi karyawan lain.":"Untuk masing-masing jenis BPJS, pilih salah satu metode: Nominal (Rp) atau Persentase (%). Persentase disimpan sebagai metode komponen; dasar upah dan tarif resminya harus dikonfirmasi sebelum digunakan oleh mesin hitung payroll. Pengaturan hanya berlaku bagi karyawan terpilih."}</div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bpjsHealthEnabled} onChange={e=>setBpjsHealthEnabled(e.target.checked)}/> Potongan BPJS Kesehatan</label>
      {bpjsHealthEnabled&&<div className="space-y-2"><label className={fieldLabel}>Metode potongan BPJS Kesehatan<select value={bpjsHealthMethod} disabled={!!bpjsEditingAssignmentId} onChange={e=>setBpjsHealthMethod(e.target.value as "FIXED"|"PERCENTAGE")} className={input+" disabled:bg-slate-100 disabled:text-slate-500"}><option value="FIXED">Nominal (Rp)</option><option value="PERCENTAGE">Persentase (%)</option></select></label><label className={fieldLabel}>{bpjsHealthMethod==="FIXED"?"Nominal potongan per periode (Rp)":"Persentase potongan (%)"}<input type="number" min="0.01" max={bpjsHealthMethod==="PERCENTAGE"?100:undefined} step="0.01" required value={bpjsHealthAmount} onChange={e=>setBpjsHealthAmount(e.target.value)} className={input}/></label></div>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bpjsEmploymentEnabled} onChange={e=>setBpjsEmploymentEnabled(e.target.checked)}/> Potongan BPJS Ketenagakerjaan</label>
      {bpjsEmploymentEnabled&&<div className="space-y-2"><label className={fieldLabel}>Metode potongan BPJS Ketenagakerjaan<select value={bpjsEmploymentMethod} disabled={!!bpjsEditingAssignmentId} onChange={e=>setBpjsEmploymentMethod(e.target.value as "FIXED"|"PERCENTAGE")} className={input+" disabled:bg-slate-100 disabled:text-slate-500"}><option value="FIXED">Nominal (Rp)</option><option value="PERCENTAGE">Persentase (%)</option></select></label><label className={fieldLabel}>{bpjsEmploymentMethod==="FIXED"?"Nominal potongan per periode (Rp)":"Persentase potongan (%)"}<input type="number" min="0.01" max={bpjsEmploymentMethod==="PERCENTAGE"?100:undefined} step="0.01" required value={bpjsEmploymentAmount} onChange={e=>setBpjsEmploymentAmount(e.target.value)} className={input}/></label></div>}
      <label className={fieldLabel}>Berlaku mulai<input type="date" required value={bpjsEffectiveFrom} onChange={e=>setBpjsEffectiveFrom(e.target.value)} className={input}/></label>
      <p className="text-xs text-slate-500">Pengaturan ini hanya disimpan pada karyawan terpilih. Belum memengaruhi perhitungan gaji karena payroll masih dalam mode persiapan.</p>
      <ModalButtons saving={saving} onCancel={()=>setBpjsOpen(false)}/>
    </form></Modal>}
    {componentOpen&&<Modal title="Tambah Komponen Gaji" onClose={()=>setComponentOpen(false)}><form onSubmit={saveComponent} className="space-y-4"><label className={fieldLabel}>Kode komponen<input required value={componentCode} onChange={e=>setComponentCode(e.target.value.toUpperCase())} className={input} placeholder="Contoh: TUNJ_MAKAN"/></label><label className={fieldLabel}>Nama komponen<input required value={componentName} onChange={e=>setComponentName(e.target.value)} className={input} placeholder="Contoh: Tunjangan Makan"/></label><label className={fieldLabel}>Jenis<select value={componentType} onChange={e=>setComponentType(e.target.value as "EARNING"|"DEDUCTION")} className={input}><option value="EARNING">Penghasilan</option><option value="DEDUCTION">Potongan</option></select></label><label className={fieldLabel}>Metode<select value={componentMethod} onChange={e=>setComponentMethod(e.target.value as "FIXED"|"PERCENTAGE")} className={input}><option value="FIXED">Nominal tetap</option><option value="PERCENTAGE">Persentase</option></select></label><label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={componentTaxable} onChange={e=>setComponentTaxable(e.target.checked)}/> Komponen kena pajak</label><ModalButtons saving={saving} onCancel={()=>setComponentOpen(false)}/></form></Modal>}
  </div>;
}
function Stat({label,value,icon}:{label:string;value:number|string;icon:React.ReactNode}){return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500">{icon}{label}</div><p className="mt-2 text-2xl font-semibold">{value}</p></div>;}
function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:React.ReactNode}){const isImportPreview=title.includes("Pratinjau Import");return <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-5"><div className={`my-3 flex max-h-[94vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${isImportPreview?"max-w-[min(96vw,1440px)]":"max-w-lg"}`}><div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7"><h2 className="text-base font-semibold text-slate-900 sm:text-lg">{title}</h2><button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100">Tutup</button></div><div className={`min-h-0 flex-1 overflow-y-auto ${isImportPreview?"p-5 sm:p-7":"p-5"}`}>{children}</div></div></div>;}
function ModalButtons({saving,onCancel}:{saving:boolean;onCancel:()=>void}){return <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={onCancel} className="h-10 rounded-xl border border-slate-200 px-4 text-sm">Batal</button><button disabled={saving} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving?"Menyimpan...":"Simpan"}</button></div>;}

function PolicyItem({label,value}:{label:string;value:string}){return <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-sm font-semibold text-slate-900">{value}</p></div>;}