import {
  Users, UserCheck, UserX, Wallet, CalendarDays, ArrowUpRight,
  Clock3, CalendarCheck, FileSpreadsheet, ChevronRight
} from "lucide-react";
import { Sidebar } from "@/components/sidebar";

const metrics = [
  { label: "Total Karyawan", value: "—", note: "Data belum dihubungkan", icon: Users, tone: "blue" },
  { label: "Hadir Hari Ini", value: "—", note: "Menunggu data fingerprint", icon: UserCheck, tone: "green" },
  { label: "Tidak Hadir", value: "—", note: "Menunggu verifikasi", icon: UserX, tone: "amber" },
  { label: "Payroll Periode Ini", value: "—", note: "Periode cut-off 29–28", icon: Wallet, tone: "violet" }
];

const shortcuts = [
  { title: "Import Fingerprint", desc: "Unggah file Excel dari mesin Solution", icon: FileSpreadsheet },
  { title: "Atur Shift Harian", desc: "Tetapkan Shift 1 atau Shift 2 per karyawan", icon: Clock3 },
  { title: "Proses Cuti & Izin", desc: "Periksa pengajuan dan dokumen pendukung", icon: CalendarDays },
  { title: "Proses Payroll", desc: "Siapkan perhitungan upah dan gaji bulanan", icon: Wallet }
];

export default function Home() {
  return <div className="min-h-screen">
    <Sidebar/>
    <main className="min-h-screen lg:pl-[264px]">
      <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-slate-200 bg-white/90 px-6 pl-16 backdrop-blur lg:px-9">
        <div><p className="text-xs text-slate-500">HRM / Workspace</p><h1 className="mt-1 text-lg font-semibold text-slate-900">Dashboard</h1></div>
        <div className="flex items-center gap-3"><div className="hidden text-right sm:block"><p className="text-sm font-medium text-slate-700">Administrator</p><p className="text-xs text-slate-400">HR Department</p></div><div className="grid h-10 w-10 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700">HR</div></div>
      </header>
      <div className="mx-auto max-w-[1440px] space-y-8 p-5 md:p-9">
        <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-navy-950 via-navy-900 to-[#285b50] p-7 text-white shadow-soft md:p-9">
          <div className="relative z-10 max-w-2xl">
            <p className="text-xs font-semibold tracking-[0.2em] text-emerald-300">HUMAN RESOURCES INFORMATION SYSTEM</p>
            <h2 className="mt-3 text-2xl font-semibold leading-tight md:text-3xl">People are the strength<br className="hidden md:block"/> of every operation.</h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Kelola data karyawan, absensi, jadwal shift, cuti, lembur, dan penggajian dalam satu sistem terintegrasi.</p>
            <div className="mt-6 inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs text-emerald-100"><CalendarCheck size={15}/> Periode payroll menggunakan cut-off tanggal 29–28</div>
          </div>
        </section>

        <section>
          <div className="mb-4 flex items-end justify-between"><div><h3 className="font-semibold text-slate-900">Ringkasan HR</h3><p className="mt-1 text-sm text-slate-500">Ikhtisar operasional SDM perusahaan</p></div><span className="text-xs text-slate-400">Data akan aktif setelah Supabase terhubung</span></div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map((metric) => { const Icon = metric.icon; return <div key={metric.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft"><div className="flex items-center justify-between"><span className="text-sm text-slate-500">{metric.label}</span><span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-600"><Icon size={19}/></span></div><p className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">{metric.value}</p><p className="mt-2 text-xs text-slate-400">{metric.note}</p></div>; })}
          </div>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft">
            <div className="flex items-center justify-between"><div><h3 className="font-semibold text-slate-900">Akses Cepat</h3><p className="mt-1 text-sm text-slate-500">Aktivitas yang sering dilakukan HRD</p></div><ArrowUpRight className="text-slate-400" size={19}/></div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {shortcuts.map((item) => { const Icon = item.icon; return <button key={item.title} className="group flex gap-3 rounded-xl border border-slate-200 p-4 text-left transition hover:border-brand-500 hover:bg-brand-50"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600 group-hover:bg-white group-hover:text-brand-600"><Icon size={19}/></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium text-slate-800">{item.title}</span><span className="mt-1 block text-xs leading-5 text-slate-500">{item.desc}</span></span><ChevronRight className="mt-1 shrink-0 text-slate-300" size={16}/></button>; })}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft">
            <h3 className="font-semibold text-slate-900">Informasi Sistem</h3><p className="mt-1 text-sm text-slate-500">Konfigurasi awal aplikasi</p>
            <div className="mt-5 space-y-4">
              {[["Sistem absensi","Fingerprint Solution (Excel)"],["Shift kerja","Shift 1: 08.00–16.00"],["Shift kerja","Shift 2: 16.00–00.00"],["Waktu istirahat","50 menit per shift"],["Toleransi terlambat","0 menit"],["Siklus payroll","Tanggal 29–28"],["Pembayaran gaji","Tanggal 5"]].map(([label,value],i)=><div key={i} className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3 last:border-0"><span className="text-xs text-slate-500">{label}</span><span className="text-right text-xs font-medium text-slate-700">{value}</span></div>)}
            </div>
          </div>
        </section>
        <footer className="flex flex-col justify-between gap-2 border-t border-slate-200 py-5 text-xs text-slate-400 sm:flex-row"><span>HRM Management System · Initial Development</span><span>Secure access for authorized Admin & HRD</span></footer>
      </div>
    </main>
  </div>;
}