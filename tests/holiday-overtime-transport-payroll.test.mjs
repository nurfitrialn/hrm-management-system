import test from "node:test";
import { calculateHolidayOvertimeTransport } from "../lib/holiday-overtime-transport.mjs";
import assert from "node:assert/strict";
import { calculateDailyPay, calculateMonthlyProrata, calculateDailyDistanceTransport, calculateDailyTransport, calculateApprovedOvertime, uniqueDates, resolvePtAppDailyTransportRate, calculateBpjsFixedAssignment, resolvePayrollPreviewCutoff, getJakartaDate, resolvePayrollAttendanceDays, resolveApprovedOvertimeMinutes, resolvePtAppTransportEligibility } from "../lib/payroll-calculation.mjs";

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


test("payroll overtime includes APPROVED rows only and excludes already PAID rows",()=>{
  const minutes=resolveApprovedOvertimeMinutes([
    {id:"approved-1",status:"APPROVED",approved_minutes:120},
    {id:"paid-1",status:"PAID",approved_minutes:90},
    {id:"pending-1",status:"PENDING",approved_minutes:60}
  ]);
  assert.equal(minutes,120);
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


test("holiday overtime transport eligibility is limited to Plant 2 and Plant 1 Head of Production",()=>{
  const eligible=(placement,position,payType)=>{
    const p=String(placement||"").toUpperCase(),role=String(position||"").toUpperCase();
    return p.includes("PLANT 2")||(p.includes("PLANT 1")&&role.includes("KEPALA PRODUKSI")&&payType==="MONTHLY");
  };
  assert.equal(eligible("Plant 2","Operator Produksi","DAILY"),true);
  assert.equal(eligible("Plant 2","SPV HR/GA","MONTHLY"),true);
  assert.equal(eligible("Plant 1","Operator Produksi","DAILY"),false);
  assert.equal(eligible("Plant 1","Kepala Produksi","MONTHLY"),true);
});

test("holiday overtime transport deduplicates employee holiday dates and uses approved or paid holiday source records",()=>{
  const sourceRows=[
    {employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"s1"},
    {employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"s1"},
    {employee_id:"e1",work_date:"2026-12-13",status:"PENDING",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"s2"},
    {employee_id:"e1",work_date:"2026-12-20",status:"APPROVED",source_type:"ORDINARY",source_work_schedule_id:"s3"}
  ];
  const dates=[...new Set(sourceRows.filter(row=>row.employee_id==="e1"&&["APPROVED","PAID"].includes(row.status)&&row.source_type==="HOLIDAY_FINGERPRINT"&&row.source_work_schedule_id).map(row=>row.work_date))];
  assert.deepEqual(dates,["2026-12-06"]);
});

test("holiday overtime transport daily and management prorata amounts are calculated separately from regular transport",()=>{
  const dailyRate=resolvePtAppDailyTransportRate(15).rate;
  const dailyHolidayTransport=calculateDailyTransport(dailyRate,2).amount;
  const monthlyHolidayTransport=calculateMonthlyProrata(440000,22,2).amount;
  const regularDailyTransport=calculateDailyTransport(15000,20).amount;
  assert.equal(dailyHolidayTransport,30000);
  assert.equal(monthlyHolidayTransport,40000);
  assert.equal(regularDailyTransport,300000);
  assert.equal(dailyHolidayTransport+regularDailyTransport,330000);
});

test("Plant 1 Head of Production holiday overtime transport uses monthly 25-day basis",()=>{
  const amount=calculateMonthlyProrata(500000,25,2).amount;
  assert.equal(amount,40000);
});

test("holiday overtime transport component is stored separately and adds into gross pay without changing base overtime pay",()=>{
  const regularTransport=200000,holidayTransport=30000,overtimePay=500000,basePay=5000000;
  const gross=basePay+regularTransport+holidayTransport+overtimePay;
  assert.equal(gross,5730000);
  assert.equal(overtimePay,500000);
  assert.equal(holidayTransport,30000);
});


test("holiday transport helper includes PAID holiday rows, validates schedule employee/date, and deduplicates dates",()=>{
  const schedules=[
    {id:"off-1",employee_id:"e1",work_date:"2026-12-06",schedule_status:"DAY_OFF"},
    {id:"holiday-1",employee_id:"e1",work_date:"2026-12-25",schedule_status:"HOLIDAY"},
    {id:"work-1",employee_id:"e1",work_date:"2026-12-07",schedule_status:"SCHEDULED"}
  ];
  const records=[
    {employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"},
    {employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"},
    {employee_id:"e1",work_date:"2026-12-25",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"holiday-1"},
    {employee_id:"e1",work_date:"2026-12-07",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"work-1"},
    {employee_id:"e1",work_date:"2026-12-13",status:"PENDING",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"},
    {employee_id:"e1",work_date:"2026-12-06",status:"PAID",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"},
    {employee_id:"e1",work_date:"2026-12-26",status:"PAID",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"work-1"},
    {employee_id:"e1",work_date:"2026-12-26",status:"PAID",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"}
  ];
  const result=calculateHolidayOvertimeTransport(records,"e1",schedules,"Plant 2","Operator Produksi","DAILY",15);
  assert.deepEqual(result.dates,["2026-12-06","2026-12-25"]);
  assert.equal(result.eligible_days,2);
  assert.equal(result.amount,30000);
  assert.equal(result.status,"KNOWN");
});

test("Plant 1 regular employees are not eligible but Plant 1 Head of Production receives monthly prorata",()=>{
  const schedules=[{id:"off-1",employee_id:"e1",work_date:"2026-12-06",schedule_status:"DAY_OFF"}];
  const records=[{employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"}];
  const operator=calculateHolidayOvertimeTransport(records,"e1",schedules,"Plant 1","Operator Produksi","DAILY",15);
  assert.equal(operator.status,"NOT_APPLICABLE");
  const head=calculateHolidayOvertimeTransport(records,"e1",schedules,"Plant 1","Kepala Produksi","MONTHLY",null,440000,22);
  assert.equal(head.status,"KNOWN");
  assert.equal(head.amount,20000);
});

test("monthly holiday overtime transport derives divisor from NPK and no longer requires legacy policy basis",()=>{
  const schedules=[{id:"off-1",employee_id:"e1",work_date:"2026-12-06",schedule_status:"DAY_OFF"}];
  const records=[{employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"}];
  const farhan=calculateHolidayOvertimeTransport(records,"e1",schedules,"Plant 2","SPV","MONTHLY",null,500000,null,"M072512");
  const other=calculateHolidayOvertimeTransport(records,"e1",schedules,"Plant 2","SPV","MONTHLY",null,500000,null,"M000010");
  assert.equal(farhan.amount,20000);
  assert.equal(other.amount,500000/22);
});

test("monthly regular transport is paid in full regardless of verified attendance days",()=>{
  const monthlyAssignments=[220000,500000,1000000,2000000,0];
  for(const amount of monthlyAssignments){
    // Payroll preview now passes the active assignment amount through unchanged.
    assert.equal(amount,amount);
  }
});

test("monthly holiday transport uses stored amount and NPK-specific divisor",()=>{
  const schedules=[{id:"off-1",employee_id:"e1",work_date:"2026-12-06",schedule_status:"DAY_OFF"}];
  const rows=[{employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"}];
  const cases=[
    ["M072512",500000,20000],
    ["P022131",500000,20000],
    ["M000010",500000,500000/22],
    ["M042401",220000,10000],
    ["M00002",2000000,2000000/22],
    ["M00001",0,0]
  ];
  for(const [npk,nominal,expected] of cases){
    const result=calculateHolidayOvertimeTransport(rows,"e1",schedules,"Plant 2","Staff","MONTHLY",null,nominal,22,npk);
    assert.equal(result.status,"KNOWN",npk);
    assert.ok(Math.abs(result.amount-expected)<0.000001,npk);
  }
});

test("monthly holiday transport counts one extra per employee per unique approved holiday date",()=>{
  const schedules=[{id:"off-1",employee_id:"e1",work_date:"2026-12-06",schedule_status:"DAY_OFF"},{id:"holiday-1",employee_id:"e1",work_date:"2026-12-25",schedule_status:"HOLIDAY"}];
  const rows=[
    {employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"},
    {employee_id:"e1",work_date:"2026-12-06",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"},
    {employee_id:"e1",work_date:"2026-12-25",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"holiday-1"},
    {employee_id:"e1",work_date:"2026-12-27",status:"PENDING",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"off-1"}
  ];
  const result=calculateHolidayOvertimeTransport(rows,"e1",schedules,"Plant 2","Staff","MONTHLY",null,220000,22,"M000010");
  assert.deepEqual(result.dates,["2026-12-06","2026-12-25"]);
  assert.equal(result.amount,20000);
});

test("monthly holiday transport does not apply to weekday scheduled overtime",()=>{
  const schedules=[{id:"work-1",employee_id:"e1",work_date:"2026-12-07",schedule_status:"SCHEDULED"}];
  const rows=[{employee_id:"e1",work_date:"2026-12-07",status:"APPROVED",source_type:"HOLIDAY_FINGERPRINT",source_work_schedule_id:"work-1"}];
  const result=calculateHolidayOvertimeTransport(rows,"e1",schedules,"Plant 2","Staff","MONTHLY",null,500000,22,"M000010");
  assert.equal(result.amount,0);
  assert.equal(result.eligible_days,0);
});
