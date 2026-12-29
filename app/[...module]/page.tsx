import { notFound } from "next/navigation";
import { DayOffRouteRedirect } from "@/components/day-off-route-redirect";
import { hrmModules } from "@/lib/hrm/navigation";
import { ModulePageClient } from "@/components/module-page-client";
import { EmployeeMaster } from "@/components/employee-master";
import { Sidebar } from "@/components/sidebar";
import { AccessManagement } from "@/components/access-management";
import { OrganizationMaster } from "@/components/organization-master";
import { AttendanceDaily } from "@/components/attendance-daily";
import { FingerprintImport } from "@/components/fingerprint-import";
import { ShiftSchedule } from "@/components/shift-schedule";
import { DayOffManagement } from "@/components/day-off-management";
import { LeaveManagement } from "@/components/leave-management";
import { SicknessManagement } from "@/components/sickness-management";
import { OvertimeManagement } from "@/components/overtime-management";
import { PayrollManagement } from "@/components/payroll-management";
import { AttendanceAnalysis } from "@/components/attendance-analysis";
import { PayrollAnalysis } from "@/components/payroll-analysis";
import { PayslipManagement } from "@/components/payslip-management";
import { HRReport } from "@/components/hr-report";
import { EmployeeContracts } from "@/components/employee-contracts";
import ContractDocumentSettingsPage from "@/app/settings/contracts/page";

export const dynamicParams = false;

export function generateStaticParams() {
  return [...hrmModules.map((item) => ({ module: item.href.slice(1).split("/") })), { module: ["day-off"] }];
}

export default async function ModulePage({ params }: { params: Promise<{ module: string[] }> }) {
  const { module } = await params;
  const path = "/" + module.join("/");
  const entry = hrmModules.find((item) => item.href === path);
  if (path === "/day-off") return <DayOffRouteRedirect/>;
  if (!entry) notFound();
  if (path === "/settings/contracts") {
    return <ContractDocumentSettingsPage/>;
  }
  if (path === "/employees") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><EmployeeMaster/></div></main></div>;
  }
  if (path === "/contracts") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><EmployeeContracts/></div></main></div>;
  }
  if (path === "/organization") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><OrganizationMaster/></div></main></div>;
  }
  if (path === "/access-management") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><AccessManagement/></div></main></div>;
  }
  if (path === "/attendance") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><AttendanceDaily/></div></main></div>;
  }
  if (path === "/schedules") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><ShiftSchedule/></div></main></div>;
  }
  if (path === "/day-off") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><DayOffManagement/></div></main></div>;
  }
  if (path === "/attendance/import") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><FingerprintImport/></div></main></div>;
  }
  if (path === "/sickness") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><SicknessManagement/></div></main></div>;
  }
  if (path === "/leave") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><LeaveManagement/></div></main></div>;
  }
  if (path === "/overtime") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><OvertimeManagement/></div></main></div>;
  }
  if (path === "/payroll") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><PayrollManagement/></div></main></div>;
  }
  if (path === "/payslips") {
    return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Akses HRM" userRole="Verifikasi akun" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-[1500px]"><PayslipManagement/></div></main></div>;
  }
  if (path === "/reports") {
    return <HRReport/>;
  }
  if (path === "/reports/attendance") {
    return <AttendanceAnalysis/>;
  }
  if (path === "/reports/payroll") {
    return <PayrollAnalysis/>;
  }
  return <ModulePageClient title={entry.title} description={entry.description}/>;
}
