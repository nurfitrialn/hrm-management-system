import test from "node:test";
import assert from "node:assert/strict";
import { calculateDailyPay, calculateMonthlyProrata, calculateDailyDistanceTransport, calculateDailyTransport, calculateApprovedOvertime, uniqueDates, resolvePtAppDailyTransportRate, calculateBpjsFixedAssignment, calculateBpjsEmploymentEmployeeDeduction, resolveBpjsEmploymentEmployeeRates, resolveBpjsPayrollDisplayResult, resolveBpjsWageBaseSetting, resolvePayrollPreviewCutoff, getJakartaDate, resolvePayrollAttendanceDays, resolveApprovedOvertimeMinutes, resolvePtAppTransportEligibility } from "../lib/payroll-calculation.mjs";

test("daily pay counts unique verified payable dates and excludes unpaid dates",()=>{
  const result=calculateDailyPay(115000,["2026-11-30","2026-11-30","2026-12-01"],["2026-12-01"]);
  assert.equal(result.payableDays,1); assert.equal(result.amount,115000); assert.equal(result.status,"KNOWN");
});
test("daily pay returns pending when daily rate missing",()=>{
  assert.equal(calculateDailyPay(null,["2026-11-30"]).status,"PENDING");
});
test("monthly transport prorata uses configured 22-day denominator",()=>{
  const result=calculateMonthlyProrata(220000,22,18);
  assert.equal(result.amount,180000); assert.equal(result.status,"KNOWN");
});
test("monthly transport supports legacy 20 and 25 day bases",()=>{
  assert.equal(calculateMonthlyProrata(200000,20,10).amount,100000);
  assert.equal(calculateMonthlyProrata(250000,25,10).amount,100000);
});
test("daily distance transport resolves all three PT APP tiers",()=>{
  const tiers=[{min_km:0,max_km:9.9999,daily_amount:10000},{min_km:10,max_km:20,daily_amount:15000},{min_km:20.0001,max_km:null,daily_amount:20000}];
  assert.equal(calculateDailyDistanceTransport(8,20,tiers).amount,200000);
  assert.equal(calculateDailyDistanceTransport(10,20,tiers).amount,300000);
  assert.equal(calculateDailyDistanceTransport(22,20,tiers).amount,400000);
});
test("daily distance transport never invents amount without employee distance",()=>{
  const result=calculateDailyDistanceTransport(null,20,[{min_km:0,max_km:null,daily_amount:10000}]);
  assert.equal(result.status,"PENDING"); assert.equal(result.amount,null);
});
test("overtime calculation refuses unapproved or unconfirmed policy",()=>{
  const result=calculateApprovedOvertime(120,"MONTHLY",null,5000000,{status:"DRAFT",method:"HOURLY",company_policy_confirmed:false});
  assert.equal(result.status,"PENDING"); assert.equal(result.amount,null);
});
test("overtime calculation uses only complete approved parameters",()=>{
  const result=calculateApprovedOvertime(120,"MONTHLY",null,5000000,{status:"APPROVED",method:"HOURLY",company_policy_confirmed:true,monthly:{divisor:173,factor:1.2}});
  assert.equal(result.status,"KNOWN"); assert.ok(Math.abs(result.amount-(2*5000000/173*1.2))<0.00001);
});
test("overtime daily formula requires explicit 25 or 26 base",()=>{
  const policy={status:"APPROVED",method:"HOURLY",company_policy_confirmed:true,daily:{divisor:173,factor:0.2,base:"BASIC_X_25"}};
  assert.ok(Math.abs(calculateApprovedOvertime(60,"DAILY",115000,null,policy).amount-(115000*25/173*0.2))<0.00001);
});
test("same attendance scan date is only counted once",()=>{
  assert.deepEqual(uniqueDates(["2026-12-01","2026-12-01","2026-12-02"]),["2026-12-01","2026-12-02"]);
});

test("daily transport multiplies configured daily rate by 24 verified attendance days without monthly prorata",()=>{
  const result=calculateDailyTransport(15000,24);
  assert.equal(result.amount,360000);
  assert.equal(result.eligible_days,24);
  assert.equal(result.status,"KNOWN");
});
test("daily transport is zero when no verified attendance days exist",()=>{
  const result=calculateDailyTransport(15000,0);
  assert.equal(result.amount,0);
  assert.equal(result.status,"KNOWN");
});
test("daily transport returns pending when daily rate or verified day count is invalid",()=>{
  assert.equal(calculateDailyTransport(null,24).status,"PENDING");
  assert.equal(calculateDailyTransport(15000,-1).status,"PENDING");
});
test("monthly transport retains configured 22-day prorata independently from daily transport",()=>{
  const daily=calculateDailyTransport(15000,24);
  const monthly=calculateMonthlyProrata(330000,22,18);
  assert.equal(daily.amount,360000);
  assert.equal(monthly.amount,270000);
});

// UI attendance classification contract mirrored for regression testing:
// verification is deliberately not an input to attendance status derivation.
function classifyAttendance({status,checkIn,checkOut,lateMinutes=0}){
  if(["ABSENT","SICK","WORK_ACCIDENT","LEAVE","PERMISSION","HOLIDAY","MISSING_IN","MISSING_OUT"].includes(status))return status;
  if(!checkIn||!checkOut)return "PENDING";
  if(lateMinutes>0||status==="LATE")return "LATE";
  if(status==="PRESENT"||status==="PENDING")return "PRESENT";
  return status;
}
test("attendance with complete scans and zero lateness is PRESENT independently of verification",()=>{
  assert.equal(classifyAttendance({status:"PENDING",checkIn:"07:55",checkOut:"17:00",lateMinutes:0}),"PRESENT");
});
test("attendance with complete scans and late minutes is LATE independently of verification",()=>{
  assert.equal(classifyAttendance({status:"PENDING",checkIn:"08:15",checkOut:"17:00",lateMinutes:15}),"LATE");
});
test("attendance without checkout remains incomplete, not PRESENT",()=>{
  assert.equal(classifyAttendance({status:"PENDING",checkIn:"07:55",checkOut:null,lateMinutes:0}),"PENDING");
});
test("explicit sickness, leave, permission, holiday and single-scan statuses are preserved",()=>{
  for(const status of ["SICK","WORK_ACCIDENT","LEAVE","PERMISSION","HOLIDAY","MISSING_IN","MISSING_OUT","ABSENT"]){
    assert.equal(classifyAttendance({status,checkIn:"07:55",checkOut:"17:00",lateMinutes:0}),status);
  }
});

test("PT APP direct daily transport bands resolve from employee distance without policy tiers",()=>{
  assert.equal(resolvePtAppDailyTransportRate(9).rate,10000);
  assert.equal(resolvePtAppDailyTransportRate(10).rate,15000);
  assert.equal(resolvePtAppDailyTransportRate(20).rate,15000);
  assert.equal(resolvePtAppDailyTransportRate(20.1).rate,20000);
  assert.equal(resolvePtAppDailyTransportRate(null).status,"PENDING");
});
test("BPJS fixed assignments sum employee deductions without requiring general policy approval",()=>{
  const result=calculateBpjsFixedAssignment([
    {component_code:"BPJS_KESEHATAN",amount:60000,calculation_method:"FIXED",effective_from:"2026-11-29"},
    {component_code:"BPJS_KETENAGAKERJAAN",amount:120000,calculation_method:"FIXED",effective_from:"2026-11-29"}
  ]);
  assert.equal(result.amount,180000);
  assert.equal(result.status,"KNOWN");
});
test("BPJS percentage assignments remain pending without approved wage-base policy",()=>{
  const result=calculateBpjsFixedAssignment([
    {component_code:"BPJS_KESEHATAN",amount:1,calculation_method:"PERCENTAGE",effective_from:"2026-11-29"}
  ]);
  assert.equal(result.amount,null);
  assert.equal(result.status,"PENDING");
});
test("duplicate BPJS assignment for same active component is rejected",()=>{
  const result=calculateBpjsFixedAssignment([
    {component_code:"BPJS_KESEHATAN",amount:60000,calculation_method:"FIXED",effective_from:"2026-11-29"},
    {component_code:"BPJS_KESEHATAN",amount:60000,calculation_method:"FIXED",effective_from:"2026-11-29"}
  ]);
  assert.equal(result.amount,null);
  assert.equal(result.status,"PENDING");
});

test("PT APP daily transport uses exact stored-distance bands at 9, 10, 20 and above 20 km",()=>{
  assert.equal(resolvePtAppDailyTransportRate(9).rate,10000);
  assert.equal(resolvePtAppDailyTransportRate(10).rate,15000);
  assert.equal(resolvePtAppDailyTransportRate(20).rate,15000);
  assert.equal(resolvePtAppDailyTransportRate(21).rate,20000);
});
test("monthly transport of Rp500,000 uses Fixed 22-day prorata",()=>{
  const result=calculateMonthlyProrata(500000,22,10);
  assert.equal(result.status,"KNOWN");
  assert.ok(Math.abs(result.amount-(500000/22*10))<0.000001);
});
test("BPJS health and employment employee deductions are included as two separate assignments",()=>{
  const health=calculateBpjsFixedAssignment([{component_code:"BPJS_KESEHATAN",amount:60000,calculation_method:"FIXED",effective_from:"2026-11-29"}]);
  const employment=calculateBpjsFixedAssignment([{component_code:"BPJS_KETENAGAKERJAAN",amount:120000,calculation_method:"FIXED",effective_from:"2026-11-29"}]);
  assert.equal(health.amount,60000);
  assert.equal(employment.amount,120000);
  assert.equal(health.amount+employment.amount,180000);
});
test("employee without BPJS assignments has no employee BPJS deduction",()=>{
  const result=calculateBpjsFixedAssignment([]);
  assert.equal(result.amount,0);
  assert.equal(result.status,"KNOWN");
});


test("payroll preview cutoff uses today when the payroll period is still open",()=>{
  assert.equal(resolvePayrollPreviewCutoff("2026-11-29","2026-12-28","2026-12-21"),"2026-12-21");
});
test("payroll preview cutoff never goes beyond the payroll period end",()=>{
  assert.equal(resolvePayrollPreviewCutoff("2026-11-29","2026-12-28","2026-12-30"),"2026-12-28");
});
test("future payroll preview is not started and returns no cutoff date",()=>{
  assert.equal(resolvePayrollPreviewCutoff("2027-01-29","2027-02-28","2026-12-21"),null);
});
test("Jakarta date uses Asia/Jakarta rather than the runtime timezone",()=>{
  // 2026-12-20 17:30 UTC is already 2026-12-21 in Jakarta.
  assert.equal(getJakartaDate(new Date("2026-12-20T17:30:00.000Z")),"2026-12-21");
});
test("Jakarta date remains on prior day before midnight in Jakarta",()=>{
  assert.equal(getJakartaDate(new Date("2026-12-20T16:59:59.000Z")),"2026-12-20");
});
test("payroll preview cutoff rejects invalid date ranges",()=>{
  assert.throws(()=>resolvePayrollPreviewCutoff("2026-12-29","2026-11-28","2026-12-21"));
});


test("payroll attendance counts verified PRESENT dates only when matching SCHEDULED date exists", () => {
  const result = resolvePayrollAttendanceDays([
    { attendance_date: "2026-12-01", status: "PRESENT", verification_status: "VERIFIED", check_in: "2026-12-01T08:00:00Z", check_out: "2026-12-01T17:00:00Z", effective_work_minutes: 430 },
    { attendance_date: "2026-12-02", status: "LATE", verification_status: "LOCKED", check_in: "2026-12-02T08:10:00Z", check_out: "2026-12-02T17:00:00Z", effective_work_minutes: 420 },
    { attendance_date: "2026-12-03", status: "PRESENT", verification_status: "UNVERIFIED", check_in: "2026-12-03T08:00:00Z", check_out: "2026-12-03T17:00:00Z", effective_work_minutes: 430 },
    { attendance_date: "2026-12-04", status: "PRESENT", verification_status: "VERIFIED", check_in: "2026-12-04T08:00:00Z", check_out: "2026-12-04T17:00:00Z", effective_work_minutes: 430 }
  ], ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.equal(result.presentDays, 2);
  assert.deepEqual(result.payableDates, ["2026-12-01", "2026-12-02"]);
  assert.deepEqual(result.mismatchedPresentDates, ["2026-12-04"]);
});

test("payroll attendance does not double-count duplicate rows on the same date", () => {
  const result = resolvePayrollAttendanceDays([
    { attendance_date: "2026-12-01", status: "ABSENT", verification_status: "VERIFIED" },
    { attendance_date: "2026-12-01", status: "PRESENT", verification_status: "VERIFIED", check_in: "2026-12-01T08:00:00Z", check_out: "2026-12-01T17:00:00Z", effective_work_minutes: 430 },
    { attendance_date: "2026-12-01", status: "PRESENT", verification_status: "LOCKED", check_in: "2026-12-01T08:05:00Z", check_out: "2026-12-01T17:00:00Z", effective_work_minutes: 425 }
  ], ["2026-12-01"]);
  assert.equal(result.presentDays, 1);
});

test("payroll attendance does not promote unverified or incomplete rows into payable presence", () => {
  const result = resolvePayrollAttendanceDays([
    { attendance_date: "2026-12-01", status: "PRESENT", verification_status: "UNVERIFIED" },
    { attendance_date: "2026-12-02", status: "PENDING", verification_status: "VERIFIED" },
    { attendance_date: "2026-12-03", status: "MISSING_OUT", verification_status: "VERIFIED" },
    { attendance_date: "2026-12-04", status: "PRESENT", verification_status: "VERIFIED", check_in: "2026-12-04T08:00:00Z", check_out: "2026-12-04T17:00:00Z", effective_work_minutes: 430 }
  ], ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.equal(result.presentDays, 0);
  assert.deepEqual(result.mismatchedPresentDates, ["2026-12-04"]);
});


test("payroll does not count verified presence with a missing check-in or check-out", () => {
  const result = resolvePayrollAttendanceDays([
    { attendance_date: "2026-12-01", status: "PRESENT", verification_status: "VERIFIED", check_in: null, check_out: "2026-12-01T17:00:00Z", effective_work_minutes: 430 },
    { attendance_date: "2026-12-02", status: "LATE", verification_status: "LOCKED", check_in: "2026-12-02T08:10:00Z", check_out: null, effective_work_minutes: 430 }
  ], ["2026-12-01", "2026-12-02"]);
  assert.equal(result.presentDays, 0);
  assert.deepEqual(result.incompletePresentDates, ["2026-12-01", "2026-12-02"]);
});

test("payroll excludes verified presence with zero or invalid effective work duration", () => {
  const result = resolvePayrollAttendanceDays([
    { attendance_date: "2026-12-01", status: "PRESENT", verification_status: "VERIFIED", check_in: "2026-12-01T08:00:00Z", check_out: "2026-12-01T17:00:00Z", effective_work_minutes: 0 },
    { attendance_date: "2026-12-02", status: "PRESENT", verification_status: "VERIFIED", check_in: "2026-12-02T08:00:00Z", check_out: "2026-12-02T17:00:00Z", effective_work_minutes: "invalid" }
  ], ["2026-12-01", "2026-12-02"]);
  assert.equal(result.presentDays, 0);
  assert.deepEqual(result.incompletePresentDates, ["2026-12-01", "2026-12-02"]);
});

test("payroll counts verified and locked complete scans once per scheduled date", () => {
  const result = resolvePayrollAttendanceDays([
    { attendance_date: "2026-12-01", status: "PRESENT", verification_status: "VERIFIED", check_in: "2026-12-01T08:00:00Z", check_out: "2026-12-01T17:00:00Z", effective_work_minutes: 430 },
    { attendance_date: "2026-12-01", status: "LATE", verification_status: "LOCKED", check_in: "2026-12-01T08:10:00Z", check_out: "2026-12-01T17:00:00Z", effective_work_minutes: 420 }
  ], ["2026-12-01"]);
  assert.equal(result.presentDays, 1);
  assert.deepEqual(result.payableDates, ["2026-12-01"]);
  assert.deepEqual(result.incompletePresentDates, []);
});


test("payroll preview includes APPROVED and PAID overtime, excludes PENDING and deduplicates IDs",()=>{
  const minutes=resolveApprovedOvertimeMinutes([
    {id:"approved-1",status:"APPROVED",approved_minutes:120},
    {id:"paid-1",status:"PAID",approved_minutes:90},
    {id:"paid-1",status:"PAID",approved_minutes:90},
    {id:"pending-1",status:"PENDING",approved_minutes:60}
  ]);
  assert.equal(minutes,210);
});

test("payroll overtime deduplicates the same approved overtime record",()=>{
  const minutes=resolveApprovedOvertimeMinutes([
    {id:"overtime-1",status:"APPROVED",approved_minutes:120},
    {id:"overtime-1",status:"APPROVED",approved_minutes:120},
    {id:"overtime-2",status:"APPROVED",approved_minutes:30}
  ]);
  assert.equal(minutes,150);
});

test("payroll overtime ignores invalid or negative approved minutes",()=>{
  const minutes=resolveApprovedOvertimeMinutes([
    {id:"valid",status:"APPROVED",approved_minutes:45},
    {id:"negative",status:"APPROVED",approved_minutes:-10},
    {id:"invalid",status:"APPROVED",approved_minutes:"bad"}
  ]);
  assert.equal(minutes,45);
});


test("Plant 1 daily employees are excluded from transport regardless of distance",()=>{
  for(const distance of [null,5,15,25]){
    const result=resolvePtAppTransportEligibility("Plant 1","DAILY",false);
    assert.equal(result.status,"NOT_APPLICABLE");
  }
});
test("Plant 1 monthly Head of Production retains monthly transport",()=>{
  const result=resolvePtAppTransportEligibility("Plant 1","MONTHLY",true);
  assert.equal(result.status,"MONTHLY");
});

test("Plant 1 Head of Production must be assigned to the monthly transport tab even if master compensation is daily",()=>{
  const placement="Plant 1";
  const position="KEPALA PRODUKSI";
  const isPlant1Head=placement.toUpperCase().includes("PLANT 1")&&position.toUpperCase().includes("KEPALA PRODUKSI");
  const selectedTab="MONTHLY";
  const masterPayType="DAILY";
  const tabAllowed=isPlant1Head?selectedTab==="MONTHLY":masterPayType===selectedTab;
  assert.equal(tabAllowed,true);
  assert.equal(resolvePtAppTransportEligibility(placement,"MONTHLY",true).status,"MONTHLY");
});

test("Plant 1 Head of Production is rejected from the daily transport tab",()=>{
  const placement="Plant 1";
  const position="KEPALA PRODUKSI";
  const isPlant1Head=placement.toUpperCase().includes("PLANT 1")&&position.toUpperCase().includes("KEPALA PRODUKSI");
  const selectedTab="DAILY";
  assert.equal(isPlant1Head&&selectedTab==="MONTHLY",false);
  assert.equal(resolvePtAppTransportEligibility(placement,"DAILY",true).status,"NOT_APPLICABLE");
});
test("Plant 1 Head of Production is not treated as daily transport",()=>{
  const result=resolvePtAppTransportEligibility("Plant 1","DAILY",true);
  assert.equal(result.status,"NOT_APPLICABLE");
});
test("Plant 2 daily employees retain distance-based transport",()=>{
  assert.equal(resolvePtAppTransportEligibility("Plant 2","DAILY",false).status,"DAILY");
  assert.equal(resolvePtAppTransportEligibility("Plant 2","MONTHLY",false).status,"MONTHLY");
});
test("Unknown placement or pay type is not silently treated as excluded",()=>{
  assert.equal(resolvePtAppTransportEligibility("Unknown","",false).status,"PENDING");
});


test("Plant 1 non-management transport exclusion maps to EXCLUDED audit state with zero amount",()=>{
  const eligibility=resolvePtAppTransportEligibility("Plant 1","DAILY",false,null);
  const auditStatus=eligibility.status==="NOT_APPLICABLE"?"EXCLUDED":eligibility.status==="PENDING"?"PENDING":"KNOWN";
  const auditAmount=eligibility.status==="NOT_APPLICABLE"?0:null;
  assert.equal(auditStatus,"EXCLUDED");
  assert.equal(auditAmount,0);
});

test("Plant 1 exclusion remains scoped to transport and does not suppress other payroll findings",()=>{
  const transportEligibility=resolvePtAppTransportEligibility("Plant 1","DAILY",false,null);
  const transportAuditStatus=transportEligibility.status==="NOT_APPLICABLE"?"EXCLUDED":"PENDING";
  const unrelatedBpjsStatus="PENDING";
  const employeeHasPayrollFinding=transportAuditStatus==="PENDING"||unrelatedBpjsStatus==="PENDING";
  assert.equal(transportAuditStatus,"EXCLUDED");
  assert.equal(employeeHasPayrollFinding,true);
});

test("Plant 2 without distance remains a transport inspection finding",()=>{
  const eligibility=resolvePtAppTransportEligibility("Plant 2","DAILY",false,null);
  const distance=resolvePtAppDailyTransportRate(null);
  const auditStatus=eligibility.status==="DAILY"&&distance.status!=="KNOWN"?"PENDING":"KNOWN";
  assert.equal(auditStatus,"PENDING");
});

test("Plant 1 Head of Production monthly transport prorata uses Fixed 25 days",()=>{
  const eligibility=resolvePtAppTransportEligibility("Plant 1","MONTHLY",true);
  assert.equal(eligibility.status,"MONTHLY");
  const result=calculateMonthlyProrata(500000,25,21);
  assert.equal(result.amount,420000);
  assert.equal(result.status,"KNOWN");
});

test("Plant 1 non-management employees remain excluded from transport",()=>{
  assert.equal(resolvePtAppTransportEligibility("Plant 1","MONTHLY",false).status,"NOT_APPLICABLE");
  assert.equal(resolvePtAppTransportEligibility("Plant 1","DAILY",false).status,"NOT_APPLICABLE");
});

test("Plant 1 Head of Production is never eligible for daily transport",()=>{
  assert.equal(resolvePtAppTransportEligibility("Plant 1","DAILY",true).status,"NOT_APPLICABLE");
});

test("Plant 1 Head of Production monthly transport is eligible and prorated at 25 days",()=>{
  const eligibility=resolvePtAppTransportEligibility("Plant 1","MONTHLY",true);
  assert.equal(eligibility.status,"MONTHLY");
  assert.equal(calculateMonthlyProrata(500000,25,21).amount,420000);
  assert.equal(calculateMonthlyProrata(500000,25,25).amount,500000);
});

test("Plant 1 employees other than Head of Production remain excluded",()=>{
  assert.equal(resolvePtAppTransportEligibility("Plant 1","MONTHLY",false).status,"NOT_APPLICABLE");
  assert.equal(resolvePtAppTransportEligibility("Plant 1","DAILY",false).status,"NOT_APPLICABLE");
});

test("Plant 1 Head of Production cannot receive daily transport",()=>{
  assert.equal(resolvePtAppTransportEligibility("Plant 1","DAILY",true).status,"NOT_APPLICABLE");
});

test("BPJS Ketenagakerjaan employee deduction sums JHT and JP using their configured employee rates",()=>{
  const result=calculateBpjsEmploymentEmployeeDeduction(5000000,{
    jht:{enabled:true,employee_rate:2},
    jp:{enabled:true,employee_rate:1,monthly_wage_cap:10547400},
    jkk:{enabled:true,employer_rate:0.24},
    jkm:{enabled:true,employer_rate:0.3}
  });
  assert.equal(result.status,"KNOWN");
  assert.equal(result.jht_amount,100000);
  assert.equal(result.jp_amount,50000);
  assert.equal(result.amount,150000);
});
test("BPJS Ketenagakerjaan JP employee deduction applies the monthly wage cap",()=>{
  const result=calculateBpjsEmploymentEmployeeDeduction(15000000,{
    jht:{enabled:true,employee_rate:2},
    jp:{enabled:true,employee_rate:1,monthly_wage_cap:10547400}
  });
  assert.equal(result.jht_amount,300000);
  assert.equal(result.jp_amount,105474);
  assert.equal(result.amount,405474);
});
test("BPJS Ketenagakerjaan disabled JHT or JP is not deducted",()=>{
  const result=calculateBpjsEmploymentEmployeeDeduction(5000000,{
    jht:{enabled:false,employee_rate:2},
    jp:{enabled:true,employee_rate:1,monthly_wage_cap:10547400}
  });
  assert.equal(result.amount,50000);
});
test("BPJS Ketenagakerjaan missing rates remains pending rather than inventing a deduction",()=>{
  const result=calculateBpjsEmploymentEmployeeDeduction(5000000,{jht:{enabled:true},jp:{enabled:true,monthly_wage_cap:10547400}});
  assert.equal(result.status,"PENDING");
  assert.equal(result.amount,null);
});

test("daily-paid enrolled employee BPJS JHT and JP are calculated after daily rate is multiplied by payable workdays",()=>{
  const dailyRate=150000;
  const payableDays=20;
  const periodWage=dailyRate*payableDays;
  const result=calculateBpjsEmploymentEmployeeDeduction(periodWage,{
    jht:{enabled:true,employee_rate:2},
    jp:{enabled:true,employee_rate:1,monthly_wage_cap:10547400}
  });
  assert.equal(periodWage,3000000);
  assert.equal(result.jht_amount,60000);
  assert.equal(result.jp_amount,30000);
  assert.equal(result.amount,90000);
});

test("BPJS Ketenagakerjaan total assignment 3 percent resolves to JHT 2 percent plus JP 1 percent when policy employee rates are missing",()=>{
  const resolved=resolveBpjsEmploymentEmployeeRates(3,{
    jht:{enabled:true},
    jp:{enabled:true,monthly_wage_cap:10547400}
  });
  assert.equal(resolved.status,"KNOWN");
  assert.equal(resolved.settings.jht.employee_rate,2);
  assert.equal(resolved.settings.jp.employee_rate,1);
  const result=calculateBpjsEmploymentEmployeeDeduction(5000000,resolved.settings);
  assert.equal(result.jht_amount,100000);
  assert.equal(result.jp_amount,50000);
  assert.equal(result.amount,150000);
});
test("BPJS Ketenagakerjaan assignment and configured JHT plus JP rates must match",()=>{
  const resolved=resolveBpjsEmploymentEmployeeRates(3,{
    jht:{enabled:true,employee_rate:2},
    jp:{enabled:true,employee_rate:1}
  });
  assert.equal(resolved.status,"KNOWN");
  const mismatch=resolveBpjsEmploymentEmployeeRates(3,{
    jht:{enabled:true,employee_rate:2},
    jp:{enabled:true,employee_rate:2}
  });
  assert.equal(mismatch.status,"PENDING");
});

test("BPJS Ketenagakerjaan uses assigned combined employee percentage directly",()=>{
  const result=calculateBpjsEmploymentEmployeeDeduction(5000000,{},3);
  assert.equal(result.status,"KNOWN");
  assert.equal(result.amount,150000);
  assert.equal(result.employee_rate,3);
});
test("daily-paid BPJS combined 3 percent uses daily rate multiplied by payable workdays",()=>{
  const result=calculateBpjsEmploymentEmployeeDeduction(150000*20,{},3);
  assert.equal(result.amount,90000);
});
test("BPJS combined assignment rate rejects invalid percentage",()=>{
  const result=calculateBpjsEmploymentEmployeeDeduction(5000000,{},101);
  assert.equal(result.status,"PENDING");
  assert.equal(result.amount,null);
});

test("BPJS legacy approved employment policy defaults missing wage base to the form default",()=>{
  assert.equal(resolveBpjsWageBaseSetting({jht:{enabled:true},jp:{enabled:true}}),"BASIC_PLUS_FIXED");
  assert.equal(resolveBpjsWageBaseSetting({wage_base:"BASIC_ONLY"}),"BASIC_ONLY");
  assert.equal(resolveBpjsWageBaseSetting({wage_base:"INVALID"}),null);
  assert.equal(resolveBpjsWageBaseSetting(null),null);
});

test("BPJS menu reads the shared payroll result for health and employment independently",()=>{
  const calculation={healthStatus:"KNOWN",healthAmount:50000,healthReason:"Health ready",employmentStatus:"PENDING",employmentAmount:0,employmentReason:"Employment base missing"};
  assert.deepEqual(resolveBpjsPayrollDisplayResult(calculation,"HEALTH"),{amount:50000,status:"KNOWN",reason:"Health ready"});
  assert.deepEqual(resolveBpjsPayrollDisplayResult(calculation,"EMPLOYMENT"),{amount:null,status:"PENDING",reason:"Employment base missing"});
});
test("BPJS menu requires a fresh period calculation after page reload",()=>{
  const result=resolveBpjsPayrollDisplayResult(null,"EMPLOYMENT");
  assert.equal(result.status,"PENDING");
  assert.equal(result.amount,null);
  assert.match(result.reason,/hitung ulang dari sumber payroll/);
});
test("BPJS display resolver rejects negative or non-numeric calculation amounts",()=>{
  const result=resolveBpjsPayrollDisplayResult({healthStatus:"KNOWN",healthAmount:-1,healthReason:""}, "HEALTH");
  assert.equal(result.status,"PENDING");
  assert.equal(result.amount,null);
});
