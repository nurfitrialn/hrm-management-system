import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { hrmModules } from "@/lib/hrm/navigation";
import {
  Users, UserCheck, CalendarClock, Wallet, ArrowUpRight, Clock3,
  CalendarCheck, FileSpreadsheet, ShieldCheck, Activity
} from "lucide-react";

export const dynamic = "force-dynamic";

const quickStats = [
  { label: "Karyawan Aktif", value: "—", note: "Menunggu data karyawan", icon: Users },
  { label: "Hadir Hari Ini", value: "—", note: "Menunggu data absensi", icon: UserCheck },
  { label: "Pengajuan Cuti", value: "—", note: "Perlu verifikasi", icon: CalendarClock },
  { label: "Payroll Berjalan", value: "—", note: "Periode 29–28", icon: Wallet }
];

export default async function HomePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  let profile: { full_name?: string; role?: string } | null = null;
  if (user) {
    const { data } = await supabase
      .from("user_profiles")
      .select("full_name, role")
      .eq("id", user.id)
      .maybeSingle();
    profile = data;
  }

  const displayName = profile?.full_name || user?.email?.split("@")[0] || "Pengguna HRM";
  const displayRole = profile?.role || "USER";
  const today = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
    timeZone: "Asia/Jakarta"
  }).format(new Date());

  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar userName={displayName} userRole={displayRole} />
      <main className="min-h-screen lg:pl-[264px]">
        <header className="flex min-h-[76px] items-center justify-between border-b border-slate-200 bg-white px-6 pl-20 sm:px-8 sm:pl-20 lg:px-10">
          <div>
            <p className="text-xs text-slate-400">HRM / Workspace</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">Dashboard</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-slate-800">{displayName}</p>
              <p className="text-xs text-slate-500">{displayRole}</p>
            </div>
            <div className="grid h-10 w-10 place-items-center rounded-full bg-brand-100 text-sm font-bold text-brand-800">{displayName.slice(0,1).toUpperCase()}</div>
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] p-5 sm:p-8 lg:p-10">
          <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-bold tracking-[0.2em] text-brand-700">HUMAN RESOURCES MANAGEMENT</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">People & Operations</h1>
              <p className="mt-2 text-sm text-slate-500">Pusat pengelolaan karyawan, kehadiran, dan payroll perusahaan.</p>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 shadow-sm">
              <CalendarCheck size={17} className="text-brand-700" /> {today}
            </div>
          </div>

          <section className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {quickStats.map((stat) => {
              const Icon = stat.icon;
              return <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon size={19}/></span>
                </div>
                <p className="mt-5 text-3xl font-semibold tracking-tight text-slate-900">{stat.value}</p>
                <p className="mt-1 text-xs text-slate-400">{stat.note}</p>
              </div>;
            })}
          </section>

          <section className="mb-8 grid gap-5 xl:grid-cols-[1.5fr_0.9fr]">
            <div className="rounded-2xl bg-gradient-to-br from-navy-950 via-navy-900 to-brand-900 p-6 text-white shadow-sm sm:p-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold tracking-[0.18em] text-emerald-300">HRM WORKSPACE</p>
                  <h2 className="mt-3 max-w-xl text-2xl font-semibold leading-tight sm:text-3xl">Satu sistem untuk people, attendance & payroll.</h2>
                  <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Bangun proses administrasi SDM yang terstruktur, mudah ditelusuri, dan berbasis data.</p>
                </div>
                <div className="hidden rounded-2xl border border-white/10 bg-white/10 p-3 sm:block"><Activity size={25}/></div>
              </div>
              <div className="mt-7 flex flex-wrap gap-3 text-xs text-slate-300">
                <span className="rounded-full border border-white/15 px-3 py-1.5">Employee lifecycle</span>
                <span className="rounded-full border border-white/15 px-3 py-1.5">Attendance control</span>
                <span className="rounded-full border border-white/15 px-3 py-1.5">Payroll governance</span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><ShieldCheck size={20}/></span>
                <div><h2 className="font-semibold text-slate-900">System status</h2><p className="text-xs text-slate-500">Application foundation</p></div>
              </div>
              <div className="mt-6 space-y-4">
                <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Authentication</span><span className="font-medium text-emerald-700">Connected</span></div>
                <div className="h-px bg-slate-100"/>
                <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Database</span><span className="font-medium text-emerald-700">Supabase</span></div>
                <div className="h-px bg-slate-100"/>
                <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Employee records</span><span className="font-medium text-slate-500">Not loaded</span></div>
                <div className="h-px bg-slate-100"/>
                <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Payroll</span><span className="font-medium text-slate-500">Not active</span></div>
              </div>
            </div>
          </section>

          <section>
            <div className="mb-4 flex items-end justify-between gap-3">
              <div><h2 className="text-lg font-semibold text-slate-900">HRM Modules</h2><p className="mt-1 text-sm text-slate-500">Pilih area kerja yang ingin dibuka.</p></div>
              <span className="text-xs text-slate-400">{hrmModules.length} modul direncanakan</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {hrmModules.map((module) => <Link key={module.href} href={module.href} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand-700">{module.group}</p>
                <div className="mt-3 flex items-start justify-between gap-3">
                  <div><h3 className="font-semibold text-slate-900">{module.title}</h3><p className="mt-1.5 text-sm leading-6 text-slate-500">{module.description}</p></div>
                  <ArrowUpRight size={18} className="shrink-0 text-slate-300 transition group-hover:text-brand-700"/>
                </div>
              </Link>)}
            </div>
          </section>

          <footer className="mt-10 flex flex-col gap-2 border-t border-slate-200 pt-5 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
            <span>HRM MANAGEMENT SYSTEM · PT ABDI PUTRA PRATAMA</span>
            <span className="inline-flex items-center gap-2"><Clock3 size={13}/> Payroll cut-off: 29–28 · Payment: day 5</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
