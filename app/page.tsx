import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { hrmModules } from "@/lib/hrm/navigation";
import {
  Users, UserCheck, CalendarClock, Wallet, ArrowUpRight, Clock3,
  CalendarCheck, ShieldCheck, Activity, UserMinus,
  ClipboardCheck, CalendarDays, FileSpreadsheet, CircleAlert,
  CheckCircle2, Timer, BriefcaseBusiness, ChevronRight,
  Building2, Factory, ClipboardList, CalendarRange, Settings2,
  ArrowRight, Info, BadgeCheck, UserCog, ChartNoAxesCombined
} from "lucide-react";

export const dynamic = "force-dynamic";

const quickLinks = [
  { title: "Tambah karyawan", description: "Buat data karyawan baru", href: "/employees", icon: Users },
  { title: "Import fingerprint", description: "Unggah data mesin Solution", href: "/attendance/import", icon: FileSpreadsheet },
  { title: "Atur jadwal shift", description: "Kelola jadwal kerja", href: "/schedules", icon: CalendarDays },
  { title: "Proses payroll", description: "Buka penggajian", href: "/payroll", icon: Wallet }
];

const attendanceLegend = [
  { label: "Hadir", color: "bg-emerald-500" },
  { label: "Terlambat", color: "bg-amber-400" },
  { label: "Izin / Sakit", color: "bg-sky-400" },
  { label: "Belum tercatat", color: "bg-slate-300" }
];

function MetricCard({
  label, value, note, icon: Icon, tone = "emerald"
}: {
  label: string; value: string; note: string; icon: typeof Users; tone?: "emerald" | "blue" | "amber" | "violet";
}) {
  const tones = {
    emerald: "bg-emerald-50 text-emerald-700",
    blue: "bg-blue-50 text-blue-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-violet-50 text-violet-700"
  };
  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className={`grid h-10 w-10 place-items-center rounded-xl ${tones[tone]}`}><Icon size={19}/></span>
      </div>
      <p className="mt-5 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-400">{note}</p>
    </article>
  );
}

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

  // These are deliberately neutral placeholders until the corresponding
  // verified HR and attendance queries are connected.
  const metrics = [
    { label: "Karyawan Aktif", value: "—", note: "Data karyawan belum dimuat", icon: Users, tone: "emerald" as const },
    { label: "Hadir Hari Ini", value: "—", note: "Menunggu pencatatan absensi", icon: UserCheck, tone: "blue" as const },
    { label: "Pengajuan Menunggu", value: "—", note: "Cuti, izin, dan lembur", icon: ClipboardCheck, tone: "amber" as const },
    { label: "Payroll Periode Ini", value: "—", note: "Cut-off tanggal 29–28", icon: Wallet, tone: "violet" as const }
  ];

  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <Sidebar userName={displayName} userRole={displayRole} />
      <main className="min-h-screen lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex min-h-[76px] items-center justify-between border-b border-slate-200/80 bg-white/95 px-5 pl-20 backdrop-blur sm:px-8 sm:pl-20 lg:px-10">
          <div>
            <p className="text-xs text-slate-400">HRM / Workspace</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">Dashboard Overview</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-slate-800">{displayName}</p>
              <p className="text-xs text-slate-500">{displayRole.replaceAll("_", " ")}</p>
            </div>
            <div className="grid h-10 w-10 place-items-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">{displayName.slice(0,1).toUpperCase()}</div>
          </div>
        </header>

        <div className="mx-auto max-w-[1600px] space-y-8 p-5 sm:p-8 lg:p-10">
          <section className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-emerald-800">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/> HUMAN RESOURCES MANAGEMENT
              </div>
              <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">People & Operations</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Pusat kendali pengelolaan sumber daya manusia, kehadiran, waktu kerja, dan penggajian PT Abdi Putra Pratama.</p>
            </div>
            <div className="flex w-fit items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><CalendarCheck size={19}/></span>
              <div><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Hari ini</p><p className="mt-0.5 text-sm font-semibold text-slate-700">{today}</p></div>
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            {metrics.map(metric => <MetricCard key={metric.label} {...metric}/>)}
          </section>

          <section className="grid gap-5 2xl:grid-cols-[1.55fr_0.85fr]">
            <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#101c2c] via-[#172f42] to-[#176044] p-6 text-white shadow-lg shadow-slate-900/10 sm:p-8">
              <div className="flex items-start justify-between gap-5">
                <div className="max-w-2xl">
                  <p className="text-[10px] font-bold tracking-[0.22em] text-emerald-300">HRM MANAGEMENT SYSTEM</p>
                  <h2 className="mt-4 text-2xl font-semibold leading-tight sm:text-3xl">Satu workspace untuk mengelola seluruh siklus SDM.</h2>
                  <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Kelola data karyawan, kontrol kehadiran, administrasi waktu kerja, hingga proses payroll dalam satu sistem terintegrasi.</p>
                </div>
                <div className="hidden rounded-2xl border border-white/10 bg-white/10 p-4 sm:block"><BriefcaseBusiness size={28} className="text-emerald-200"/></div>
              </div>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                {[["PEOPLE","Employee records"],["TIME","Attendance control"],["PAYROLL","Compensation"]].map(([tag,label]) =>
                  <div key={tag} className="rounded-xl border border-white/10 bg-white/[0.06] p-3">
                    <p className="text-[9px] font-bold tracking-[0.18em] text-emerald-300">{tag}</p>
                    <p className="mt-1.5 text-xs font-medium text-slate-100">{label}</p>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><ShieldCheck size={20}/></span>
                  <div><h2 className="font-semibold text-slate-900">System health</h2><p className="text-xs text-slate-400">Fondasi aplikasi</p></div>
                </div>
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-700">Perlu validasi</span>
              </div>
              <div className="mt-6 space-y-4">
                <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Authentication</span><span className="inline-flex items-center gap-1.5 font-medium text-emerald-700"><CheckCircle2 size={14}/> Supabase</span></div>
                <div className="h-px bg-slate-100"/>
                <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Database</span><span className="font-medium text-emerald-700">Connected service</span></div>
                <div className="h-px bg-slate-100"/>
                <div className="flex items-center justify-between text-sm"><span className="text-slate-500">HR data</span><span className="font-medium text-amber-700">Belum tervalidasi</span></div>
                <div className="h-px bg-slate-100"/>
                <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Payroll</span><span className="font-medium text-slate-500">Belum diproses</span></div>
              </div>
              <p className="mt-5 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">Status operasional dan angka KPI akan mengikuti data yang sudah masuk serta diverifikasi di database.</p>
            </div>
          </section>

          <section>
            <div className="mb-4 flex items-end justify-between gap-3">
              <div><h2 className="text-lg font-semibold text-slate-900">Akses cepat</h2><p className="mt-1 text-sm text-slate-500">Tindakan yang sering digunakan oleh tim HR dan operasional.</p></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              {quickLinks.map(item => {
                const Icon = item.icon;
                return <Link key={item.href} href={item.href} className="group flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-slate-50 text-slate-600 transition group-hover:bg-emerald-50 group-hover:text-emerald-700"><Icon size={19}/></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-800">{item.title}</span><span className="mt-1 block text-xs text-slate-400">{item.description}</span></span>
                  <ChevronRight size={17} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-700"/>
                </Link>;
              })}
            </div>
          </section>

          <section className="grid gap-5 xl:grid-cols-2">
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex items-start justify-between">
                <div><h2 className="text-base font-semibold text-slate-900">Monitoring kehadiran</h2><p className="mt-1 text-xs text-slate-400">Ringkasan status absensi harian</p></div>
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-50 text-blue-700"><Activity size={18}/></span>
              </div>
              <div className="mt-7 rounded-2xl border border-dashed border-slate-200 bg-slate-50/80 px-5 py-8 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-white text-slate-400 shadow-sm"><UserCheck size={22}/></div>
                <p className="mt-3 text-sm font-semibold text-slate-700">Data kehadiran belum tersedia</p>
                <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-400">Setelah data fingerprint diimpor dan diproses, ringkasan hadir, terlambat, izin, serta belum tercatat akan muncul di sini.</p>
                <Link href="/attendance/import" className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 hover:text-emerald-900">Buka import fingerprint <ArrowUpRight size={14}/></Link>
              </div>
              <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2">
                {attendanceLegend.map(item => <span key={item.label} className="inline-flex items-center gap-2 text-[10px] text-slate-500"><span className={`h-2 w-2 rounded-full ${item.color}`}/>{item.label}</span>)}
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex items-start justify-between">
                <div><h2 className="text-base font-semibold text-slate-900">Administrasi & persetujuan</h2><p className="mt-1 text-xs text-slate-400">Aktivitas yang membutuhkan tindak lanjut</p></div>
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-700"><CircleAlert size={18}/></span>
              </div>
              <div className="mt-6 space-y-3">
                {[
                  { icon: CalendarClock, title: "Cuti & izin", note: "Permohonan menunggu pemeriksaan", href: "/leave", color: "text-sky-700 bg-sky-50" },
                  { icon: Timer, title: "Lembur", note: "Pengajuan menunggu persetujuan", href: "/overtime", color: "text-amber-700 bg-amber-50" },
                  { icon: Wallet, title: "Payroll", note: "Periode penggajian dan verifikasi", href: "/payroll", color: "text-violet-700 bg-violet-50" },
                  { icon: UserMinus, title: "Data karyawan", note: "Pembaruan data dan status kerja", href: "/employees", color: "text-emerald-700 bg-emerald-50" }
                ].map(item => {
                  const Icon = item.icon;
                  return <Link key={item.href} href={item.href} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 transition hover:border-slate-200 hover:bg-slate-50">
                    <span className={`grid h-10 w-10 place-items-center rounded-xl ${item.color}`}><Icon size={18}/></span>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-700">{item.title}</span><span className="mt-0.5 block text-xs text-slate-400">{item.note}</span></span>
                    <ArrowUpRight size={16} className="text-slate-300"/>
                  </Link>;
                })}
              </div>
            </div>
          </section>

          <section>
            <div className="mb-4 flex items-end justify-between gap-3">
              <div><h2 className="text-lg font-semibold text-slate-900">HRM Modules</h2><p className="mt-1 text-sm text-slate-500">Seluruh area kerja dalam sistem pengelolaan SDM.</p></div>
              <span className="text-xs text-slate-400">{hrmModules.length} modul</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {hrmModules.map(module => <Link key={module.href} href={module.href} className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-700">{module.group}</p>
                <div className="mt-3 flex items-start justify-between gap-3">
                  <div><h3 className="font-semibold text-slate-900">{module.title}</h3><p className="mt-1.5 text-sm leading-6 text-slate-500">{module.description}</p></div>
                  <ArrowUpRight size={18} className="shrink-0 text-slate-300 transition group-hover:text-emerald-700"/>
                </div>
              </Link>)}
            </div>
          </section>

          <footer className="flex flex-col gap-2 border-t border-slate-200 pt-5 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
            <span>HRM MANAGEMENT SYSTEM · PT ABDI PUTRA PRATAMA</span>
            <span className="inline-flex items-center gap-2"><Clock3 size={13}/> Payroll cut-off: 29–28 · Payment: tanggal 5</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
