"use client";

import Link from "next/link";
import { Sidebar } from "@/components/sidebar";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Users, UserCheck, ClipboardCheck, Wallet, CalendarCheck,
  FileSpreadsheet, CalendarDays, Clock3, ArrowUpRight,
  ShieldCheck, BriefcaseBusiness, CheckCircle2,
  Building2, ClipboardList, ChartNoAxesCombined
} from "lucide-react";


type DashboardEmployee = {
  id: string;
  employment_status: string;
  departments: { name: string } | null;
  positions: { name: string } | null;
};

const modules = [
  { title: "Data Karyawan", description: "Master data, status kerja, dan riwayat karyawan.", href: "/employees", icon: Users, group: "People" },
  { title: "Organisasi", description: "Departemen, jabatan, dan kelompok karyawan.", href: "/organization", icon: Building2, group: "People" },
  { title: "Import Fingerprint", description: "Unggah dan validasi file dari mesin Solution.", href: "/attendance/import", icon: FileSpreadsheet, group: "Time Management" },
  { title: "Absensi Harian", description: "Pantau kehadiran dan status verifikasi absensi.", href: "/attendance", icon: UserCheck, group: "Time Management" },
  { title: "Shift & Jadwal", description: "Kelola shift dan jadwal kerja setiap karyawan.", href: "/schedules", icon: Clock3, group: "Time Management" },
  { title: "Cuti & Izin", description: "Permohonan, persetujuan, dan saldo cuti.", href: "/leave", icon: CalendarDays, group: "Time Management" },
  { title: "Lembur", description: "Pengajuan dan persetujuan jam lembur.", href: "/overtime", icon: ClipboardCheck, group: "Time Management" },
  { title: "Payroll", description: "Proses penggajian harian dan bulanan.", href: "/payroll", icon: Wallet, group: "Compensation" },
  { title: "Slip Gaji", description: "Dokumen slip gaji yang dipublikasikan.", href: "/payslips", icon: ClipboardList, group: "Compensation" },
  { title: "Laporan HR", description: "Rekap SDM, absensi, cuti, lembur, dan payroll.", href: "/reports", icon: ChartNoAxesCombined, group: "Analytics" }
];

export default function HomePage() {
  const [companyName, setCompanyName] = useState("Human Resource Management System");
  const [accessState, setAccessState] = useState<"checking"|"allowed"|"denied">("checking");
  const [employees, setEmployees] = useState<DashboardEmployee[]>([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartError, setChartError] = useState("");
  const [todayAttendance,setTodayAttendance] = useState<number|null>(null);
  const [pendingRequests,setPendingRequests] = useState<number|null>(null);
  const [metricsError,setMetricsError] = useState("");

  useEffect(() => {
    let active = true;
    async function checkAccess() {
      try {
        const supabase = createClient();
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) { if(active) window.location.replace("/hrm-management-system/login/"); return; }
        const { data: profile, error: profileError } = await supabase.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
        if (profileError || !profile?.is_active || !["SUPER_ADMIN","HRD"].includes(profile.role)) {
          await supabase.auth.signOut();
          if(active) window.location.replace("/hrm-management-system/login/");
          return;
        }
        if(active) setAccessState("allowed");
        const todayKey = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
        const [employeeResult,attendanceResult,leaveResult,overtimeResult] = await Promise.all([
          supabase.from("employees").select("id,employment_status,departments(name),positions(name)").limit(10000),
          supabase.from("attendance_records").select("id,status").eq("attendance_date",todayKey),
          supabase.from("leave_requests").select("id").eq("status","SUBMITTED"),
          supabase.from("overtime_records").select("id").eq("status","SUBMITTED")
        ]);
        if(employeeResult.error) throw employeeResult.error;
        if(active) setEmployees((employeeResult.data||[]) as unknown as DashboardEmployee[]);
        const metricErrors=[attendanceResult.error,leaveResult.error,overtimeResult.error].filter(Boolean);
        if(metricErrors.length) {
          if(active) setMetricsError(metricErrors.map(e=>e?.message||"Query gagal").join(" · "));
        } else if(active) {
          setTodayAttendance((attendanceResult.data||[]).filter((row:any)=>["PRESENT","LATE","PENDING","MISSING_IN","MISSING_OUT"].includes(row.status)).length);
          setPendingRequests((leaveResult.data||[]).length+(overtimeResult.data||[]).length);
        }
        if(active) setChartLoading(false);
      } catch (error) {
        if(active) {
          setAccessState("denied");
          setChartError(error instanceof Error ? error.message : "Grafik laporan HR gagal dimuat.");
          setChartLoading(false);
        }
      }
    }
    void checkAccess();
    try {
      const list = JSON.parse(localStorage.getItem("hrm-company-list-v1") || "[]");
      const active = localStorage.getItem("hrm-active-company-v1");
      const company = Array.isArray(list) ? list.find((item: {id:string;name:string}) => item.id === active) : null;
      if (company?.name) setCompanyName(company.name);
    } catch { /* Keep the product-neutral default identity. */ }
  }, []);
  const today = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta"
  }).format(new Date());

  const groups = ["People", "Time Management", "Compensation", "Analytics"];
  const departmentChart = useMemo(() => {
    const names = Array.from(new Set(employees.map((employee) => employee.departments?.name).filter(Boolean) as string[])).sort();
    return names.map((name) => ({
      name,
      aktif: employees.filter((employee) => employee.departments?.name === name && employee.employment_status === "ACTIVE").length,
      nonaktif: employees.filter((employee) => employee.departments?.name === name && employee.employment_status !== "ACTIVE").length
    }));
  }, [employees]);
  const positionChart = useMemo(() => {
    const totals = new Map<string, number>();
    employees.filter((employee) => employee.employment_status === "ACTIVE").forEach((employee) => {
      const position = employee.positions?.name || "Belum ditentukan";
      totals.set(position, (totals.get(position) || 0) + 1);
    });
    return Array.from(totals.entries()).map(([name, jumlah]) => ({name, jumlah}))
      .sort((a, b) => b.jumlah - a.jumlah).slice(0, 10);
  }, [employees]);


  if (accessState !== "allowed") return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f4f7fb] px-5 py-12">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-28 -top-28 h-80 w-80 rounded-full bg-emerald-200/35 blur-3xl" />
        <div className="absolute -bottom-36 -right-20 h-96 w-96 rounded-full bg-cyan-200/35 blur-3xl" />
        <div className="absolute inset-0 opacity-[0.28]" style={{ backgroundImage: "radial-gradient(#94a3b8 0.7px, transparent 0.7px)", backgroundSize: "22px 22px" }} />
      </div>

      <section className="relative w-full max-w-md">
        <div className="mb-7 flex items-center justify-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-600 text-lg font-bold text-white shadow-lg shadow-emerald-900/15">H</div>
          <div>
            <p className="text-sm font-bold tracking-wide text-slate-900">HR MANAGEMENT SYSTEM</p>
            <p className="mt-0.5 text-[10px] font-semibold tracking-[0.22em] text-slate-400">PEOPLE &amp; OPERATIONS</p>
          </div>
        </div>

        <div className="overflow-hidden rounded-[28px] border border-white/80 bg-white/90 p-7 shadow-[0_24px_80px_-35px_rgba(15,23,42,0.28)] backdrop-blur-xl sm:p-9">
          <div className="flex justify-center">
            <div className="relative grid h-24 w-24 place-items-center">
              <div className="absolute inset-1 rounded-full border-[3px] border-emerald-100" />
              <div className="absolute inset-1 rounded-full border-[3px] border-transparent border-t-emerald-600 border-r-emerald-500 animate-spin" style={{ animationDuration: "1.6s" }} />
              <div className="absolute inset-3 rounded-full bg-emerald-50" />
              <ShieldCheck size={34} strokeWidth={1.8} className="relative z-10 text-emerald-700" />
              <span className="absolute right-1 top-2 h-3 w-3 rounded-full border-2 border-white bg-emerald-500 shadow-sm animate-pulse" />
            </div>
          </div>

          <div className="mt-6 text-center" aria-live="polite">
            <p className="text-[10px] font-bold tracking-[0.2em] text-emerald-700">SECURE WORKSPACE</p>
            <h1 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
              {accessState === "checking" ? "Menyiapkan ruang kerja" : "Akses belum tersedia"}
            </h1>
            <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-slate-500">
              {accessState === "checking"
                ? "Kami sedang memverifikasi sesi dan hak akses akun Anda. Mohon tunggu sebentar."
                : "Verifikasi akses belum dapat diselesaikan. Silakan kembali ke halaman login."}
            </p>
          </div>

          <div className="mt-7 rounded-2xl bg-slate-50 p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Status sistem</span>
              <span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold ${accessState === "checking" ? "text-emerald-700" : "text-amber-700"}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${accessState === "checking" ? "bg-emerald-500 animate-pulse" : "bg-amber-500"}`} />
                {accessState === "checking" ? "Memeriksa akses" : "Perlu login"}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
              {accessState === "checking" ? (
                <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 animate-[loadingbar_1.8s_ease-in-out_infinite]" />
              ) : (
                <div className="h-full w-full rounded-full bg-amber-400" />
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] text-slate-500">
              <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Koneksi aplikasi</span>
              <span className="inline-flex items-center gap-1.5"><span className={`h-1.5 w-1.5 rounded-full ${accessState === "checking" ? "bg-amber-400 animate-pulse" : "bg-slate-300"}`} />Validasi pengguna</span>
            </div>
          </div>

          {accessState === "denied" && (
            <a href="/hrm-management-system/login/" className="mt-5 flex w-full items-center justify-center rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-100">
              Kembali ke halaman login
            </a>
          )}
          <p className="mt-6 text-center text-xs text-slate-400">Akses terlindungi · Human Resource Management System</p>
        </div>
        <p className="mt-5 text-center text-[10px] font-medium tracking-wide text-slate-400">{companyName}</p>
      </section>
      <style jsx global>{`
        @keyframes loadingbar {
          0% { transform: translateX(-110%); }
          55% { transform: translateX(120%); }
          100% { transform: translateX(260%); }
        }
        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important; }
        }
      `}</style>
    </main>
  );

  return (
    <div className="dashboard-page relative isolate min-h-screen overflow-hidden bg-[#f5f7fb]">
      <Sidebar userName="HRM User" userRole="HRM" authenticated={true}/>
      <main className="relative z-10 min-h-screen lg:pl-[264px]">
        <div aria-hidden="true" className="dashboard-ambient pointer-events-none fixed inset-0 -z-10 overflow-hidden">
          <div className="dashboard-orb dashboard-orb-one" />
          <div className="dashboard-orb dashboard-orb-two" />
          <div className="dashboard-orb dashboard-orb-three" />
          <div className="dashboard-grid" />
          <div className="dashboard-glow-line dashboard-glow-line-one" />
          <div className="dashboard-glow-line dashboard-glow-line-two" />
        </div>
        <header className="dashboard-header-ambient sticky top-0 z-20 flex min-h-[82px] items-center justify-between border-b border-white/70 px-5 pl-20 backdrop-blur-xl sm:px-8 lg:px-10">
          <div className="flex items-center gap-3">
            <span className="hidden h-10 w-1 rounded-full bg-gradient-to-b from-emerald-500 to-teal-400 sm:block"/>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">Workspace Overview</p>
              <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Dashboard</h2>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold text-slate-700 sm:text-sm">Human Resource Management System</p>
            <p className="mt-1 text-xs text-slate-500">{today}</p>
          </div>
        </header>

        <div className="mx-auto max-w-[1600px] space-y-8 p-5 sm:p-8 lg:p-10">
          <section className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-emerald-800"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/> HUMAN RESOURCES MANAGEMENT</div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">People &amp; Operations</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Pusat informasi dan workspace untuk pengelolaan SDM, absensi, jadwal kerja, cuti, lembur, dan penggajian.</p>
            </div>

          </section>
<section className="grid w-full grid-cols-1">
            <div className="relative isolate w-full overflow-hidden rounded-[28px] bg-gradient-to-br from-[#101c2c] via-[#18394a] to-[#176044] p-6 text-white shadow-[0_18px_50px_-25px_rgba(16,28,44,0.6)] sm:p-9">
              <div aria-hidden="true" className="pointer-events-none absolute -right-14 -top-24 h-72 w-72 rounded-full border border-emerald-100/10 bg-emerald-200/[0.04]"/>
              <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 right-24 h-64 w-64 rounded-full bg-emerald-300/10 blur-3xl"/>
              <div className="relative flex flex-col justify-between gap-8 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-3xl">
                  <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200/20 bg-emerald-100/10 px-3 py-1.5 text-[11px] font-semibold tracking-[0.12em] text-emerald-100"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300"/> HUMAN RESOURCE MANAGEMENT SYSTEM</div>
                  <h2 className="mt-5 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">People first.<br/><span className="text-emerald-200">Operations in sync.</span></h2>
                  <p className="mt-4 max-w-xl text-sm leading-7 text-slate-200 sm:text-base">Kelola data karyawan, kehadiran, jadwal kerja, cuti, lembur, dan penggajian dalam satu ruang kerja yang terintegrasi.</p>
                  <div className="mt-7 flex flex-wrap gap-3">
                    <Link href="/employees" className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-bold text-[#102a34] shadow-lg shadow-emerald-950/20 transition hover:bg-emerald-300">Lihat data karyawan <ArrowUpRight size={16}/></Link>
                    <span className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-sm font-medium text-white/90"><ShieldCheck size={16} className="text-emerald-200"/> Workspace terotorisasi</span>
                  </div>
                </div>
                <div className="relative hidden min-w-[220px] grid-cols-2 gap-3 lg:grid">
                  <div className="col-span-2 rounded-2xl border border-white/15 bg-white/[0.08] p-4 backdrop-blur-sm">
                    <div className="flex items-center justify-between"><span className="text-xs font-semibold text-emerald-100">PEOPLE OPERATIONS</span><BriefcaseBusiness size={20} className="text-emerald-200"/></div>
                    <div className="mt-5 flex items-end gap-2"><span className="text-4xl font-bold">HR</span><span className="pb-1 text-xs text-slate-300">Management workspace</span></div>
                    <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full w-4/5 rounded-full bg-gradient-to-r from-emerald-300 to-teal-200"/></div>
                  </div>
                  <div className="rounded-2xl border border-white/15 bg-white/[0.08] p-3"><Users size={18} className="text-emerald-200"/><p className="mt-2 text-xs font-semibold">PEOPLE</p><p className="mt-1 text-[11px] text-slate-300">Data & organisasi</p></div>
                  <div className="rounded-2xl border border-white/15 bg-white/[0.08] p-3"><CalendarCheck size={18} className="text-emerald-200"/><p className="mt-2 text-xs font-semibold">TIME</p><p className="mt-1 text-[11px] text-slate-300">Absensi & jadwal</p></div>
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">HR Analytics</p>
                <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">Ringkasan Laporan HR</h2>
                <p className="mt-1 text-sm text-slate-500">Grafik langsung dari Master Data Karyawan, mengikuti sumber pada halaman Laporan HR.</p>
              </div>
              <Link href="/reports" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:text-emerald-900">Buka Laporan HR <ArrowUpRight size={15}/></Link>
            </div>
            {chartError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{chartError}</div>}
            <div className="grid gap-4 xl:grid-cols-2">
              <article className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm backdrop-blur-sm">
                <div className="flex items-start justify-between gap-3">
                  <div><h3 className="font-semibold text-slate-900">Komposisi Karyawan per Departemen</h3><p className="mt-1 text-xs text-slate-500">Jumlah karyawan aktif dan tidak aktif berdasarkan Master Data.</p></div>
                  <span className="rounded-xl bg-emerald-50 p-2 text-emerald-700"><Building2 size={18}/></span>
                </div>
                <div className="mt-4 h-72">
                  {chartLoading ? <div className="grid h-full place-items-center text-sm text-slate-400">Memuat data laporan...</div> :
                    departmentChart.length ? <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={departmentChart} margin={{top:8,right:12,left:-18,bottom:34}}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8eef2"/>
                        <XAxis dataKey="name" angle={-22} textAnchor="end" height={70} interval={0} tick={{fontSize:11,fill:"#64748b"}} axisLine={false} tickLine={false}/>
                        <YAxis allowDecimals={false} tick={{fontSize:11,fill:"#64748b"}} axisLine={false} tickLine={false}/>
                        <Tooltip contentStyle={{borderRadius:12,border:"1px solid #e2e8f0",fontSize:12}}/>
                        <Bar dataKey="aktif" name="Aktif" fill="#0f9f6e" radius={[5,5,0,0]}/>
                        <Bar dataKey="nonaktif" name="Tidak Aktif" fill="#94a3b8" radius={[5,5,0,0]}/>
                      </BarChart>
                    </ResponsiveContainer> : <div className="grid h-full place-items-center text-center text-sm text-slate-400">{employees.length ? "Belum ada data departemen." : "Belum ada data karyawan pada Master Data."}</div>}
                </div>
                <div className="mt-1 flex flex-wrap gap-4 text-xs text-slate-500"><span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-emerald-600"/>Aktif</span><span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-slate-400"/>Tidak Aktif</span></div>
              </article>
              <article className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm backdrop-blur-sm">
                <div className="flex items-start justify-between gap-3">
                  <div><h3 className="font-semibold text-slate-900">10 Jabatan dengan Karyawan Aktif Terbanyak</h3><p className="mt-1 text-xs text-slate-500">Berdasarkan posisi pada Master Data Karyawan.</p></div>
                  <span className="rounded-xl bg-sky-50 p-2 text-sky-700"><ChartNoAxesCombined size={18}/></span>
                </div>
                <div className="mt-4 h-72">
                  {chartLoading ? <div className="grid h-full place-items-center text-sm text-slate-400">Memuat data laporan...</div> :
                    positionChart.length ? <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={positionChart} layout="vertical" margin={{top:4,right:18,left:8,bottom:4}}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e8eef2"/>
                        <XAxis type="number" allowDecimals={false} tick={{fontSize:11,fill:"#64748b"}} axisLine={false} tickLine={false}/>
                        <YAxis type="category" dataKey="name" width={135} tick={{fontSize:11,fill:"#64748b"}} axisLine={false} tickLine={false}/>
                        <Tooltip contentStyle={{borderRadius:12,border:"1px solid #e2e8f0",fontSize:12}}/>
                        <Bar dataKey="jumlah" name="Karyawan Aktif" fill="#0d9488" radius={[0,5,5,0]}/>
                      </BarChart>
                    </ResponsiveContainer> : <div className="grid h-full place-items-center text-center text-sm text-slate-400">{employees.length ? "Belum ada data jabatan." : "Belum ada data karyawan pada Master Data."}</div>}
                </div>
              </article>
            </div>
          </section>

          {metricsError && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">Sebagian ringkasan belum dapat dimuat dari database: {metricsError}</div>}
          <section className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            {[
              { label: "Karyawan Aktif", value: String(employees.filter(e=>e.employment_status==="ACTIVE").length), note: "Total tenaga kerja aktif dari Master Data", icon: Users, tone: "emerald", index: "01" },
              { label: "Hadir Hari Ini", value: todayAttendance===null ? "—" : String(todayAttendance), note: "Absensi hari ini · Asia/Jakarta", icon: UserCheck, tone: "sky", index: "02" },
              { label: "Pengajuan Menunggu", value: pendingRequests===null ? "—" : String(pendingRequests), note: "Cuti/izin dan lembur berstatus menunggu", icon: ClipboardCheck, tone: "amber", index: "03" },
              { label: "Periode Payroll", value: "29–28", note: "Pembayaran setiap tanggal 5", icon: Wallet, tone: "violet", index: "04" }
            ].map(({label,value,note,icon:Icon,tone,index}) => <article key={label} className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_4px_18px_-12px_rgba(15,23,42,0.22)] transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-lg">
              <div className="absolute -right-6 -top-8 h-24 w-24 rounded-full bg-slate-50 transition group-hover:scale-125"/>
              <div className="relative flex items-start justify-between gap-3">
                <div><p className="text-sm font-semibold text-slate-600">{label}</p><p className="mt-4 text-3xl font-bold tracking-tight text-slate-900">{value}</p></div>
                <span className={`grid h-12 w-12 place-items-center rounded-2xl ${tone === "emerald" ? "bg-emerald-50 text-emerald-700" : tone === "sky" ? "bg-sky-50 text-sky-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-violet-50 text-violet-700"}`}><Icon size={21}/></span>
              </div>
              <div className="relative mt-4 flex items-center justify-between border-t border-slate-100 pt-3"><p className="text-xs text-slate-500">{note}</p><span className="text-[10px] font-bold tracking-wider text-slate-300">{index}</span></div>
            </article>)}
          </section>




        </div>
      </main>
    </div>
  );
}
