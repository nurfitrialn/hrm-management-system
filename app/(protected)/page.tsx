import { createClient } from "@/lib/supabase/server";
import { Users, UserCheck, UserX, Wallet, CalendarDays, Clock3, FileSpreadsheet, CalendarCheck, ArrowUpRight } from "lucide-react";

export default async function DashboardPage() {
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);

  const [
    { count: employeeCount },
    { count: presentCount },
    { count: absentCount },
    { data: profile }
  ] = await Promise.all([
    supabase.from("employees").select("*", { count: "exact", head: true }).eq("employment_status", "ACTIVE"),
    supabase.from("attendance_records").select("*", { count: "exact", head: true }).eq("attendance_date", today).in("status", ["PRESENT", "LATE"]),
    supabase.from("attendance_records").select("*", { count: "exact", head: true }).eq("attendance_date", today).eq("status", "ABSENT"),
    supabase.auth.getUser()
  ]);

  const metrics = [
    { label: "Total Karyawan Aktif", value: employeeCount ?? 0, note: "Status kepegawaian aktif", icon: Users },
    { label: "Hadir Hari Ini", value: presentCount ?? 0, note: "Hadir dan terlambat", icon: UserCheck },
    { label: "Tidak Hadir", value: absentCount ?? 0, note: "Berdasarkan absensi harian", icon: UserX },
    { label: "Payroll", value: "29–28", note: "Cut-off, pembayaran tanggal 5", icon: Wallet }
  ];

  const shortcuts = [
    { title: "Import Fingerprint", desc: "Unggah Excel mesin Solution", icon: FileSpreadsheet, href: "/attendance/import" },
    { title: "Atur Shift Harian", desc: "Jadwal shift per karyawan dan tanggal", icon: Clock3, href: "/schedules" },
    { title: "Proses Cuti & Izin", desc: "Verifikasi pengajuan dan dokumen", icon: CalendarDays, href: "/leave" },
    { title: "Proses Payroll", desc: "Upah harian dan gaji bulanan", icon: Wallet, href: "/payroll" }
  ];

  return (
    <main className="min-h-screen">
      <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-slate-200 bg-white/90 px-6 pl-16 backdrop-blur lg:px-9">
        <div><p className="text-xs text-slate-500">HRM / Workspace</p><h1 className="mt-1 text-lg font-semibold text-slate-900">Dashboard</h1></div>
        <div className="text-right"><p className="text-sm font-medium text-slate-700">{profile.user?.email}</p><p className="text-xs text-slate-400">Authenticated account</p></div>
      </header>
      <div className="mx-auto max-w-[1440px] space-y-8 p-5 md:p-9">
        <section className="overflow-hidden rounded-2xl bg-gradient-to-r from-navy-950 via-navy-900 to-[#285b50] p-7 text-white shadow-soft md:p-9">
          <p className="text-xs font-semibold tracking-[0.2em] text-emerald-300">HUMAN RESOURCES INFORMATION SYSTEM</p>
          <h2 className="mt-3 text-2xl font-semibold leading-tight md:text-3xl">People are the strength of every operation.</h2>
          <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Kelola data karyawan, absensi, jadwal shift, cuti, lembur, dan penggajian dalam satu sistem terintegrasi.</p>
          <div className="mt-6 inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs text-emerald-100"><CalendarCheck size={15}/> Periode payroll: tanggal 29–28 · Pembayaran tanggal 5</div>
        </section>

        <section>
          <div className="mb-4 flex items-end justify-between"><div><h3 className="font-semibold text-slate-900">Ringkasan HR</h3><p className="mt-1 text-sm text-slate-500">Data langsung dari database HRM</p></div><span className="text-xs text-slate-400">{new Date().toLocaleDateString("id-ID", { day:"numeric", month:"long", year:"numeric" })}</span></div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map(({label,value,note,icon:Icon}) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft"><div className="flex items-center justify-between"><span className="text-sm text-slate-500">{label}</span><span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-600"><Icon size={19}/></span></div><p className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">{value}</p><p className="mt-2 text-xs text-slate-400">{note}</p></div>)}
          </div>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft">
            <div className="flex items-center justify-between"><div><h3 className="font-semibold text-slate-900">Akses Cepat</h3><p className="mt-1 text-sm text-slate-500">Aktivitas yang sering dilakukan HRD</p></div><ArrowUpRight className="text-slate-400" size={19}/></div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {shortcuts.map(({title,desc,icon:Icon,href}) => <a key={title} href={href} className="group flex gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-brand-500 hover:bg-brand-50"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600 group-hover:bg-white group-hover:text-brand-600"><Icon size={19}/></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium text-slate-800">{title}</span><span className="mt-1 block text-xs leading-5 text-slate-500">{desc}</span></span></a>)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft">
            <h3 className="font-semibold text-slate-900">Aturan Sistem</h3><p className="mt-1 text-sm text-slate-500">Konfigurasi operasional</p>
            <div className="mt-5 space-y-4">
              {[
                ["Sumber absensi","Fingerprint Solution (Excel)"],["Shift 1","08.00–16.00"],["Shift 2","16.00–00.00"],["Istirahat","50 menit per shift"],["Toleransi terlambat","0 menit"],["Cut-off payroll","29–28"],["Tanggal pembayaran","Tanggal 5"]
              ].map(([label,value]) => <div key={label} className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3 last:border-0"><span className="text-xs text-slate-500">{label}</span><span className="text-right text-xs font-medium text-slate-700">{value}</span></div>)}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
