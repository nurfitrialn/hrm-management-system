"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";
import {
  Users, UserCheck, ClipboardCheck, Wallet, CalendarCheck,
  FileSpreadsheet, CalendarDays, Clock3, ArrowUpRight,
  ShieldCheck, BriefcaseBusiness, CheckCircle2
} from "lucide-react";

type Profile = { full_name: string | null; role: string; is_active: boolean };

const shortcuts = [
  { title: "Tambah karyawan", description: "Buka data karyawan", href: "/employees", icon: Users },
  { title: "Import fingerprint", description: "Unggah file mesin Solution", href: "/attendance/import", icon: FileSpreadsheet },
  { title: "Atur jadwal shift", description: "Kelola jadwal kerja", href: "/schedules", icon: CalendarDays },
  { title: "Proses payroll", description: "Buka penggajian", href: "/payroll", icon: Wallet }
];

export default function HomePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadUser() {
      try {
        const supabase = createClient();
        const { data: { user }, error } = await supabase.auth.getUser();
        if (error || !user) {
          router.replace("/login");
          return;
        }
        const { data } = await supabase.from("user_profiles")
          .select("full_name, role, is_active").eq("id", user.id).maybeSingle();
        if (!data || !data.is_active) {
          await supabase.auth.signOut();
          router.replace("/login?error=profile_not_provisioned");
          return;
        }
        if (active) {
          setProfile(data as Profile);
          setEmail(user.email || "");
          setLoading(false);
        }
      } catch {
        router.replace("/login?error=configuration");
      }
    }
    loadUser();
    return () => { active = false; };
  }, [router]);

  if (loading || !profile) {
    return <main className="grid min-h-screen place-items-center bg-slate-50 text-sm text-slate-500">Memeriksa sesi dan hak akses HRM...</main>;
  }

  const name = profile.full_name || email.split("@")[0] || "Pengguna HRM";
  const today = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta"
  }).format(new Date());

  const metrics = [
    { label: "Karyawan Aktif", value: "—", note: "Menunggu data karyawan", icon: Users },
    { label: "Hadir Hari Ini", value: "—", note: "Menunggu data absensi", icon: UserCheck },
    { label: "Pengajuan Menunggu", value: "—", note: "Cuti, izin, dan lembur", icon: ClipboardCheck },
    { label: "Payroll Periode Ini", value: "29–28", note: "Pembayaran tanggal 5", icon: Wallet }
  ];

  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <Sidebar userName={name} userRole={profile.role} />
      <main className="min-h-screen lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex min-h-[76px] items-center justify-between border-b border-slate-200/80 bg-white/95 px-5 pl-20 backdrop-blur sm:px-8 lg:px-10">
          <div><p className="text-xs text-slate-400">HRM / Workspace</p><p className="mt-1 text-sm font-semibold text-slate-800">Dashboard Overview</p></div>
          <div className="text-right"><p className="text-sm font-semibold text-slate-800">{name}</p><p className="text-xs text-slate-500">{profile.role.replaceAll("_", " ")}</p></div>
        </header>
        <div className="mx-auto max-w-[1600px] space-y-8 p-5 sm:p-8 lg:p-10">
          <section className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-emerald-800"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/> HUMAN RESOURCES MANAGEMENT</div>
              <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">People & Operations</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Pusat kendali pengelolaan sumber daya manusia, kehadiran, waktu kerja, dan penggajian PT Abdi Putra Pratama.</p>
            </div>
            <div className="flex w-fit items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm"><span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><CalendarCheck size={19}/></span><div><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Hari ini</p><p className="mt-0.5 text-sm font-semibold text-slate-700">{today}</p></div></div>
          </section>
          <section className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            {metrics.map(({label,value,note,icon:Icon}) => <article key={label} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">{label}</p><span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Icon size={19}/></span></div><p className="mt-5 text-3xl font-semibold text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-400">{note}</p></article>)}
          </section>
          <section className="grid gap-5 2xl:grid-cols-[1.55fr_0.85fr]">
            <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#101c2c] via-[#172f42] to-[#176044] p-6 text-white shadow-lg sm:p-8">
              <div className="flex items-start justify-between gap-5"><div className="max-w-2xl"><p className="text-[10px] font-bold tracking-[0.22em] text-emerald-300">HRM MANAGEMENT SYSTEM</p><h2 className="mt-4 text-2xl font-semibold leading-tight sm:text-3xl">Satu workspace untuk mengelola seluruh siklus SDM.</h2><p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Kelola data karyawan, kontrol kehadiran, administrasi waktu kerja, hingga proses payroll dalam satu sistem terintegrasi.</p></div><BriefcaseBusiness size={28} className="hidden text-emerald-200 sm:block"/></div>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">{[["PEOPLE","Employee records"],["TIME","Attendance control"],["PAYROLL","Compensation"]].map(([tag,label]) => <div key={tag} className="rounded-xl border border-white/10 bg-white/[0.06] p-3"><p className="text-[9px] font-bold tracking-[0.18em] text-emerald-300">{tag}</p><p className="mt-1.5 text-xs font-medium text-slate-100">{label}</p></div>)}</div>
            </div>
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><ShieldCheck size={20}/></span><div><h2 className="font-semibold text-slate-900">System health</h2><p className="text-xs text-slate-400">Fondasi aplikasi</p></div></div>
              <div className="mt-6 space-y-4 text-sm"><div className="flex items-center justify-between"><span className="text-slate-500">Authentication</span><span className="inline-flex items-center gap-1.5 font-medium text-emerald-700"><CheckCircle2 size={14}/> Supabase</span></div><div className="h-px bg-slate-100"/><div className="flex items-center justify-between"><span className="text-slate-500">Hosting</span><span className="font-medium text-slate-700">GitHub Pages</span></div><div className="h-px bg-slate-100"/><p className="text-xs leading-5 text-slate-400">Akses modul tetap diperiksa melalui sesi dan profil pengguna Supabase.</p></div>
            </div>
          </section>
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Akses Cepat</h2><p className="mt-1 text-sm text-slate-500">Menu operasional HRD</p></div><ArrowUpRight size={19} className="text-slate-400"/></div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{shortcuts.map(({title,description,href,icon:Icon}) => <Link key={href} href={href} className="group flex gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-emerald-500 hover:bg-emerald-50"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600 group-hover:bg-white group-hover:text-emerald-700"><Icon size={19}/></span><span><span className="block text-sm font-medium text-slate-800">{title}</span><span className="mt-1 block text-xs leading-5 text-slate-500">{description}</span></span></Link>)}</div>
          </section>
          <p className="text-center text-xs text-slate-400">PT Abdi Putra Pratama · Payroll cut-off 29–28 · Pembayaran tanggal 5</p>
        </div>
      </main>
    </div>
  );
}
