"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard, Users, CalendarCheck, Clock3, CalendarDays, CalendarClock, HeartPulse, Wallet,
  FileText, ChartNoAxesCombined, Menu, X, Building2, LogOut, Settings,
  UserCircle2, ChevronUp, ShieldCheck, Shield, SlidersHorizontal, FileClock,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const groups = [
  { title: "WORKSPACE", items: [
    { label: "Dashboard", href: "/", icon: LayoutDashboard },
    { label: "Identitas Perusahaan", href: "/company", icon: Building2 },
    { label: "Organisasi", href: "/organization", icon: Building2 },
    { label: "Data Karyawan", href: "/employees", icon: Users },
    { label: "Kontrak Kerja", href: "/contracts", icon: FileClock },
  ]},
  { title: "DOCUMENT CONTROL", items: [
    { label: "Pembuatan Dokumen", href: "/documents", icon: FileText },
    { label: "Berkas & Nomor Dokumen", href: "/settings/contracts", icon: FileText }
  ]},
  { title: "TIME MANAGEMENT", items: [
    { label: "Shift & Jadwal", href: "/schedules", icon: Clock3 },
    { label: "Jadwal OFF / DAY OFF", href: "/day-off", icon: CalendarClock },
    { label: "Import Fingerprint", href: "/attendance/import", icon: FileText },
    { label: "Absensi Harian", href: "/attendance", icon: CalendarCheck },
    { label: "Sakit", href: "/sickness", icon: HeartPulse },
    { label: "Cuti & Izin", href: "/leave", icon: CalendarDays },
    { label: "Lembur", href: "/overtime", icon: Clock3 }
  ]},
  { title: "COMPENSATION", items: [
    { label: "Payroll", href: "/payroll", icon: Wallet },
    { label: "Slip Gaji", href: "/payslips", icon: FileText }
  ]},
  { title: "ANALYTICS", items: [
    { label: "Laporan HR", href: "/reports", icon: ChartNoAxesCombined },
    { label: "Laporan Absensi", href: "/reports/attendance", icon: CalendarCheck },
    { label: "Laporan Payroll", href: "/reports/payroll", icon: Wallet }
  ]}
];

const accessManagementItem = { label: "Manajemen Akses", href: "/access-management", icon: Shield };

type SidebarProps = { userName?: string; userRole?: string; authenticated?: boolean };

export function Sidebar({ userName, userRole, authenticated }: SidebarProps) {
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [displayName, setDisplayName] = useState(userName || "Pengguna HR");
  const [displayRole, setDisplayRole] = useState(userRole || "Akun HR");
  const [signedIn, setSignedIn] = useState(Boolean(authenticated));
  const [authorized, setAuthorized] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    async function loadAccount() {
      setAuthLoading(true);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!active) return;
        setSignedIn(Boolean(user));
        if (!user) {
          setAuthorized(false);
          setDisplayName("Masuk ke HR");
          setDisplayRole("Belum login");
          setAvatarUrl(null);
          return;
        }
        const { data: profile } = await supabase
          .from("user_profiles")
          .select("full_name,role,is_active,avatar_path")
          .eq("id", user.id)
          .maybeSingle();
        if (!active) return;
        const allowed = Boolean(profile && profile.is_active === true && ["SUPER_ADMIN", "HRD"].includes(profile.role));
        setAuthorized(allowed);
        setDisplayName(profile?.full_name || user.user_metadata?.full_name || user.email || "Pengguna HRM");
        setDisplayRole(profile?.role || "Menunggu persetujuan");
        if (profile?.avatar_path) {
          const { data: avatar } = await supabase.storage
            .from("profile-photos")
            .createSignedUrl(profile.avatar_path, 60 * 60);
          if (active) setAvatarUrl(avatar?.signedUrl || null);
        } else {
          setAvatarUrl(null);
        }
      } catch {
        if (active) {
          setAuthorized(false);
          setDisplayRole("Status akses belum tersedia");
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    }

    void loadAccount();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      void loadAccount();
    });
    const onProfileUpdated = () => { void loadAccount(); };
    window.addEventListener("hrm-profile-updated", onProfileUpdated);
    return () => {
      window.removeEventListener("hrm-profile-updated", onProfileUpdated);
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleLogout() {
    if (busy) return;
    setBusy(true);
    const { error } = await createClient().auth.signOut();
    if (error) {
      setBusy(false);
      return;
    }
    setSignedIn(false);
    setAccountOpen(false);
    window.location.assign("/hrm-management-system/login/");
  }

  const profileHref = "/profile/";

  return <>
    <button aria-label="Buka menu" onClick={() => setOpen(!open)} className="fixed left-4 top-4 z-50 rounded-xl bg-navy-900 p-2 text-white shadow-lg lg:hidden">{open ? <X size={20}/> : <Menu size={20}/>}</button>
    {open && <button aria-label="Tutup menu" onClick={() => setOpen(false)} className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"/>}
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col bg-navy-950 text-slate-200 transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="border-b border-white/10 px-6 py-6"><div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 text-lg font-bold text-white">H</div><div><p className="text-sm font-semibold leading-5 tracking-wide text-white">HUMAN RESOURCE<br/>MANAGEMENT SYSTEM</p><p className="mt-0.5 text-[10px] tracking-[0.2em] text-slate-400">PEOPLE & OPERATIONS</p></div></div></div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-6">
        {authLoading ? <div className="space-y-5 px-1 py-1"><div className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-400"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400"/><span>Menyiapkan menu HRM...</span></div>{[1,2,3,4,5,6].map(item => <div key={item} className="flex items-center gap-3 px-3 py-1"><span className="h-4 w-4 animate-pulse rounded-md bg-white/10"/><span className="h-3 w-2/3 animate-pulse rounded-full bg-white/10"/></div>)}</div> : authorized && groups.map(group => <section key={group.title}><p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.18em] text-slate-500">{group.title}</p><div className="space-y-1">{group.items.map(item => { const Icon = item.icon; const selected = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href); return <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${selected ? "bg-brand-600 font-medium text-white shadow" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}><Icon size={17}/><span>{item.label}</span></Link>; })}</div></section>)}
        {authorized && displayRole === "SUPER_ADMIN" && <section><p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.18em] text-slate-500">ADMINISTRATION</p><div className="space-y-1"><Link href={accessManagementItem.href} onClick={() => setOpen(false)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${pathname.startsWith(accessManagementItem.href) ? "bg-brand-600 font-medium text-white shadow" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}><Shield size={17}/><span>{accessManagementItem.label}</span></Link></div></section>}
        {!authLoading && signedIn && !authorized && <div className="mx-2 rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-xs leading-5 text-amber-100">Akun belum mendapat persetujuan akses HRM. Hubungi Super Admin.</div>}
      </nav>
      <div className="relative border-t border-white/10 p-3">
        {accountOpen && <div className="absolute bottom-[calc(100%-4px)] left-3 right-3 overflow-hidden rounded-xl border border-white/10 bg-[#1b2b40] p-1.5 shadow-2xl">
          {signedIn && authorized ? <>
            <Link href={profileHref} onClick={() => {setAccountOpen(false);setOpen(false);}} className={`flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition ${pathname.startsWith("/profile") ? "bg-brand-600 text-white" : "text-slate-200 hover:bg-white/10"}`}><UserCircle2 size={17}/> Profil</Link>
            {displayRole === "SUPER_ADMIN" && <Link href="/settings/" onClick={() => {setAccountOpen(false);setOpen(false);}} className={`flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition ${pathname.startsWith("/settings") ? "bg-brand-600 text-white" : "text-slate-200 hover:bg-white/10"}`}><Settings size={17}/> Pengaturan</Link>}
            <div className="my-1 border-t border-white/10"/>
            <button onClick={() => void handleLogout()} disabled={busy} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50"><LogOut size={17}/>{busy ? "Keluar..." : "Keluar"}</button>
          </> : signedIn ? <div className="px-3 py-3 text-xs leading-5 text-amber-100">Akses menunggu persetujuan Super Admin.</div> : <Link href="/login/" onClick={() => {setAccountOpen(false);setOpen(false);}} className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-emerald-300 hover:bg-white/10"><ShieldCheck size={17}/> Masuk ke HRM</Link>}
        </div>}
        <button type="button" aria-expanded={accountOpen} onClick={() => setAccountOpen(v => !v)} className="flex w-full items-center gap-3 rounded-xl bg-white/5 p-3 text-left transition hover:bg-white/10">
          <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-500 text-sm font-semibold text-white">{avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover"/> : <UserCircle2 size={18}/>}</div>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-white">{displayName}</p><p className="truncate text-xs text-slate-400">{displayRole}</p></div>
          <ChevronUp size={16} className={`shrink-0 text-slate-400 transition-transform ${accountOpen ? "rotate-180" : ""}`}/>
        </button>
      </div>
    </aside>
  </>;
}
