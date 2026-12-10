"use client";

import Link from "next/link";
import { Sidebar } from "@/components/sidebar";
import { useEffect, useState } from "react";
import {
  Users, UserCheck, ClipboardCheck, Wallet, CalendarCheck,
  FileSpreadsheet, CalendarDays, Clock3, ArrowUpRight,
  ShieldCheck, BriefcaseBusiness, CheckCircle2,
  Building2, ClipboardList, ChartNoAxesCombined
} from "lucide-react";

const modules = [
  { title: "Data Karyawan", description: "Master data, status kerja, dan riwayat karyawan.", href: "/employees", icon: Users, group: "People" },
  { title: "Organisasi", description: "Departemen, jabatan, dan kelompok karyawan.", href: "/organization", icon: Building2, group: "People" },
  { title: "Absensi Harian", description: "Pantau kehadiran dan status verifikasi absensi.", href: "/attendance", icon: UserCheck, group: "Time Management" },
  { title: "Import Fingerprint", description: "Unggah dan validasi file dari mesin Solution.", href: "/attendance/import", icon: FileSpreadsheet, group: "Time Management" },
  { title: "Shift & Jadwal", description: "Kelola shift dan jadwal kerja setiap karyawan.", href: "/schedules", icon: Clock3, group: "Time Management" },
  { title: "Cuti & Izin", description: "Permohonan, persetujuan, dan saldo cuti.", href: "/leave", icon: CalendarDays, group: "Time Management" },
  { title: "Lembur", description: "Pengajuan dan persetujuan jam lembur.", href: "/overtime", icon: ClipboardCheck, group: "Time Management" },
  { title: "Payroll", description: "Proses penggajian harian dan bulanan.", href: "/payroll", icon: Wallet, group: "Compensation" },
  { title: "Slip Gaji", description: "Dokumen slip gaji yang dipublikasikan.", href: "/payslips", icon: ClipboardList, group: "Compensation" },
  { title: "Laporan HR", description: "Rekap SDM, absensi, cuti, lembur, dan payroll.", href: "/reports", icon: ChartNoAxesCombined, group: "Analytics" }
];

export default function HomePage() {
  const [companyName, setCompanyName] = useState("HRM Management System");
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem("hrm-company-list-v1") || "[]");
      const active = localStorage.getItem("hrm-active-company-v1");
      const company = Array.isArray(list) ? list.find((item: {id:string;name:string}) => item.id === active) : null;
      if (company?.name) setCompanyName(company.name);
    } catch { /* Keep the product-neutral default identity. */ }
  }, []);
  const [systemSettings, setSystemSettings] = useState({attendanceSource:"Fingerprint Solution",shift1Start:"08:00",shift1End:"16:00",shift2Start:"16:00",shift2End:"00:00",breakMinutes:50,payrollCutoffStart:29,payrollCutoffEnd:28,paymentDay:5});
  useEffect(() => {
    const load = () => { try { const saved = localStorage.getItem("hrm-system-settings-v1"); if (saved) setSystemSettings(current => ({...current,...JSON.parse(saved)})); } catch { /* Keep defaults. */ } };
    load(); window.addEventListener("hrm-system-settings-changed", load); return () => window.removeEventListener("hrm-system-settings-changed", load);
  }, []);
  const today = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta"
  }).format(new Date());

  const groups = ["People", "Time Management", "Compensation", "Analytics"];

  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <Sidebar userName="Akses umum" userRole="HRM Workspace" authenticated={false}/>
      <main className="min-h-screen lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex min-h-[76px] items-center justify-between border-b border-slate-200/80 bg-white/95 px-5 pl-20 backdrop-blur sm:px-8 lg:px-10">
          <div><p className="text-xs text-slate-400">HRM / Workspace</p><p className="mt-1 text-sm font-semibold text-slate-800">Dashboard Overview</p></div>
          <div className="text-right"><p className="text-sm font-semibold text-slate-800">{companyName}</p><p className="text-xs text-slate-500">{today}</p></div>
        </header>

        <div className="mx-auto max-w-[1600px] space-y-8 p-5 sm:p-8 lg:p-10">
          <section className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-emerald-800"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/> HUMAN RESOURCES MANAGEMENT</div>
              <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">People & Operations</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Pusat informasi dan workspace untuk pengelolaan SDM, absensi, jadwal kerja, cuti, lembur, dan penggajian.</p>
            </div>

          </section>

          <section className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            {[
              { label: "Karyawan Aktif", value: "—", note: "Tersedia setelah login", icon: Users },
              { label: "Hadir Hari Ini", value: "—", note: "Menunggu data absensi", icon: UserCheck },
              { label: "Pengajuan Menunggu", value: "—", note: "Cuti, izin, dan lembur", icon: ClipboardCheck },
              { label: "Payroll", value: "29–28", note: "Pembayaran tanggal 5", icon: Wallet }
            ].map(({label,value,note,icon:Icon}) => <article key={label} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">{label}</p><span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Icon size={19}/></span></div><p className="mt-5 text-3xl font-semibold text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-400">{note}</p></article>)}
          </section>

          <section className="grid gap-5 2xl:grid-cols-[1.55fr_0.85fr]">
            <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#101c2c] via-[#172f42] to-[#176044] p-6 text-white shadow-lg sm:p-8">
              <div className="flex items-start justify-between gap-5"><div className="max-w-2xl"><p className="text-[10px] font-bold tracking-[0.22em] text-emerald-300">HRM MANAGEMENT SYSTEM</p><h2 className="mt-4 text-2xl font-semibold leading-tight sm:text-3xl">Satu workspace untuk mengelola seluruh siklus SDM.</h2><p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Pilih modul pada menu untuk melihat ruang kerja dan proses yang disiapkan untuk tim HRD.</p></div><BriefcaseBusiness size={28} className="hidden text-emerald-200 sm:block"/></div>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">{[["PEOPLE","Employee records"],["TIME","Attendance control"],["PAYROLL","Compensation"]].map(([tag,label]) => <div key={tag} className="rounded-xl border border-white/10 bg-white/[0.06] p-3"><p className="text-[9px] font-bold tracking-[0.18em] text-emerald-300">{tag}</p><p className="mt-1.5 text-xs font-medium text-slate-100">{label}</p></div>)}</div>
            </div>
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><ShieldCheck size={20}/></span><div><h2 className="font-semibold text-slate-900">Informasi Sistem</h2><p className="text-xs text-slate-400">Konfigurasi operasional</p></div></div>
              <div className="mt-6 space-y-4 text-sm">
                {[["Hosting","GitHub Pages"],["Database","Supabase"],["Sumber absensi",systemSettings.attendanceSource],["Shift 1",systemSettings.shift1Start+"–"+systemSettings.shift1End],["Shift 2",systemSettings.shift2Start+"–"+systemSettings.shift2End],["Istirahat",systemSettings.breakMinutes+" menit"],["Cut-off payroll","Tanggal "+systemSettings.payrollCutoffStart+"–"+systemSettings.payrollCutoffEnd],["Pembayaran","Tanggal "+systemSettings.paymentDay]].map(([label,value])=><div key={label} className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3 last:border-0"><span className="text-slate-500">{label}</span><span className="text-right text-xs font-medium text-slate-700">{value}</span></div>)}
              </div>
            </div>
          </section>

          <section className="space-y-5">
            <div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Modul HRM</h2><p className="mt-1 text-sm text-slate-500">Pilih menu untuk membuka halaman modul.</p></div><span className="inline-flex items-center gap-1 text-xs text-slate-400"><CheckCircle2 size={14}/> Navigasi tersedia</span></div>
            {groups.map(group=><div key={group} className="space-y-3"><h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{group}</h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{modules.filter(m=>m.group===group).map(({title,description,href,icon:Icon})=><Link key={href} href={href} className="group flex gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Icon size={20}/></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-800">{title}</span><span className="mt-1 block text-xs leading-5 text-slate-500">{description}</span><span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">Buka modul <ArrowUpRight size={13}/></span></span></Link>)}</div></div>)}
          </section>
          <p className="text-center text-xs text-slate-400">{companyName} · HRM Management System</p>
        </div>
      </main>
    </div>
  );
}
