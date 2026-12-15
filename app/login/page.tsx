"use client";

import { FormEvent, Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound,
  LockKeyhole, Mail, RefreshCw
} from "lucide-react";

type AuthMode = "login" | "verify" | "forgot";

const APP_BASE_PATH = "/hrm-management-system";

function LoginContent() {
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function changeMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError("");
    setNotice("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const supabase = createClient();
      const cleanEmail = email.trim();

      if (mode === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password
        });
        if (signInError) {
          if (signInError.message.toLowerCase().includes("email not confirmed")) {
            setError("Email Anda belum diverifikasi. Gunakan menu Kirim ulang verifikasi email.");
            setMode("verify");
            return;
          }
          throw signInError;
        }

        // A valid Supabase Auth account is not automatically authorized for HRM.
        // Only an active SUPER_ADMIN or HRD profile may proceed into the workspace.
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) throw new Error("Sesi login tidak dapat diverifikasi. Silakan coba kembali.");

        const { data: accessProfile, error: accessError } = await supabase
          .from("user_profiles")
          .select("role,is_active")
          .eq("id", user.id)
          .maybeSingle();

        if (accessError) {
          await supabase.auth.signOut();
          throw new Error("Akun berhasil diverifikasi, tetapi status akses HRM gagal diperiksa. Hubungi Super Admin.");
        }
        if (!accessProfile || !accessProfile.is_active || !["SUPER_ADMIN", "HRD"].includes(accessProfile.role)) {
          await supabase.auth.signOut();
          throw new Error("Akses HRM belum disetujui. Hanya akun aktif dengan peran SUPER_ADMIN atau HRD yang dapat masuk.");
        }

        // GitHub Pages serves this app below /hrm-management-system.
        // Use a full navigation after sign-in so the browser loads the exported
        // static route with the basePath and the persisted Supabase session.
        const requestedNext = searchParams.get("next") || "/";
        const safeNext = requestedNext.startsWith("/") && !requestedNext.startsWith("//")
          ? requestedNext
          : "/";
        const normalizedNext = safeNext.endsWith("/") ? safeNext : safeNext + "/";
        window.location.assign(`${APP_BASE_PATH}${normalizedNext}`);
        return;
      }

      if (mode === "verify") {
        const { error: resendError } = await supabase.auth.resend({
          type: "signup",
          email: cleanEmail,
          options: {
            emailRedirectTo: `${window.location.origin}${APP_BASE_PATH}/auth/callback/?next=/login`
          }
        });
        if (resendError) throw resendError;
        setNotice("Permintaan verifikasi diproses. Periksa kotak masuk atau folder spam Gmail Anda.");
        return;
      }

      const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${window.location.origin}${APP_BASE_PATH}/auth/callback/?next=/reset-password`
      });
      if (resetError) throw resetError;
      setNotice("Jika alamat email terdaftar, tautan untuk mengatur ulang password akan dikirim. Periksa kotak masuk atau folder spam.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Permintaan tidak dapat diproses. Silakan coba kembali.");
    } finally {
      setBusy(false);
    }
  }

  const heading = mode === "login" ? "Masuk ke akun" : mode === "verify" ? "Verifikasi email" : "Lupa password";
  const description = mode === "login"
    ? "Masuk menggunakan akun yang telah dibuat oleh administrator."
    : mode === "verify"
      ? "Kirim ulang tautan verifikasi ke alamat email akun Anda."
      : "Masukkan email akun HRM untuk menerima tautan pengaturan password baru.";

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#101c2c] px-4 py-10">
      <div className="login-ambient pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="login-office-vignette" />
        <svg className="login-office-art" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Ilustrasi karyawan bekerja bersama di kantor yang sibuk">
          <defs>
            <linearGradient id="officeWall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#18394a"/><stop offset="1" stopColor="#102536"/></linearGradient>
            <linearGradient id="officeWindow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5eead4" stopOpacity=".24"/><stop offset="1" stopColor="#0f766e" stopOpacity=".05"/></linearGradient>
            <linearGradient id="officeDesk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#416477"/><stop offset="1" stopColor="#18384a"/></linearGradient>
            <filter id="officeGlow"><feGaussianBlur stdDeviation="18"/></filter>
          </defs>
          <rect width="1440" height="900" fill="url(#officeWall)"/>
          <g opacity=".72">
            <rect x="90" y="95" width="1260" height="410" rx="18" fill="#102b3d" stroke="#5eead4" strokeOpacity=".16" strokeWidth="3"/>
            <g fill="url(#officeWindow)" stroke="#5eead4" strokeOpacity=".18" strokeWidth="2">
              <rect x="115" y="120" width="270" height="355" rx="8"/><rect x="405" y="120" width="270" height="355" rx="8"/><rect x="695" y="120" width="270" height="355" rx="8"/><rect x="985" y="120" width="335" height="355" rx="8"/>
            </g>
            <path d="M250 120v355M540 120v355M830 120v355M1150 120v355" stroke="#8be9d2" strokeOpacity=".16" strokeWidth="3"/>
            <g fill="#7dd3c7" opacity=".22"><circle cx="210" cy="250" r="65"/><circle cx="500" cy="205" r="48"/><circle cx="790" cy="270" r="72"/><circle cx="1110" cy="220" r="60"/></g>
            <g stroke="#9ce9d9" strokeOpacity=".22" strokeWidth="5"><path d="M150 405h190M440 405h190M730 405h190M1020 405h240"/></g>
          </g>
          <g opacity=".7" fill="#a7f3d0"><rect x="190" y="60" width="170" height="5" rx="3"/><rect x="625" y="60" width="190" height="5" rx="3"/><rect x="1050" y="60" width="150" height="5" rx="3"/></g>
          <g className="office-wall-chart" opacity=".8">
            <rect x="1110" y="150" width="150" height="110" rx="10" fill="#163d4b" stroke="#6ee7b7" strokeOpacity=".45"/>
            <path d="M1132 235l28-30 25 12 28-38 25 10" fill="none" stroke="#6ee7b7" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
            <circle cx="1160" cy="205" r="5" fill="#a7f3d0"/><circle cx="1213" cy="217" r="5" fill="#a7f3d0"/><circle cx="1238" cy="179" r="5" fill="#a7f3d0"/>
          </g>
          <ellipse cx="720" cy="730" rx="570" ry="90" fill="#071a29" opacity=".52" filter="url(#officeGlow)"/>
          <g className="office-worker office-worker-left">
            <path d="M235 650c12-95 50-142 112-142s101 47 112 142v90H235z" fill="#0f766e" stroke="#5eead4" strokeOpacity=".42" strokeWidth="3"/>
            <circle cx="347" cy="445" r="58" fill="#b98261"/><path d="M291 440c-3-67 34-92 73-84 39 8 57 39 46 83-18-18-40-28-71-27-14 0-31 9-48 28z" fill="#182b38"/>
            <path d="M310 510l-42 75 90 38 48-80-34-32z" fill="#e2e8f0" opacity=".92"/>
            <g className="office-arm office-arm-left"><path d="M277 570l-65 70 75 25 44-61" fill="none" stroke="#b98261" strokeWidth="24" strokeLinecap="round"/><circle cx="211" cy="643" r="13" fill="#b98261"/></g>
            <path d="M300 739v95M390 739v95" stroke="#142b3a" strokeWidth="30" strokeLinecap="round"/>
          </g>
          <g className="office-worker office-worker-center">
            <path d="M595 650c12-105 55-150 126-150s114 45 126 150v90H595z" fill="#176044" stroke="#6ee7b7" strokeOpacity=".5" strokeWidth="3"/>
            <circle cx="721" cy="430" r="62" fill="#d29a73"/><path d="M660 432c-8-60 20-103 70-105 50-2 74 40 58 105-21-28-45-42-74-39-20 2-37 16-54 39z" fill="#182b38"/>
            <path d="M674 505l-43 76 90 38 62-77-38-39z" fill="#f1f5f9" opacity=".95"/>
            <g className="office-arm office-arm-center"><path d="M636 572l-86 45 24 28 92-25" fill="none" stroke="#d29a73" strokeWidth="25" strokeLinecap="round"/><circle cx="550" cy="617" r="13" fill="#d29a73"/></g>
            <path d="M665 739v96M776 739v96" stroke="#142b3a" strokeWidth="32" strokeLinecap="round"/>
          </g>
          <g className="office-worker office-worker-right">
            <path d="M1000 655c10-91 48-139 110-139s100 48 110 139v85h-220z" fill="#365b86" stroke="#93c5fd" strokeOpacity=".42" strokeWidth="3"/>
            <circle cx="1110" cy="455" r="55" fill="#a96f52"/><path d="M1057 449c-5-54 26-85 68-81 42 4 58 35 48 81-16-20-39-30-63-28-21 2-37 12-53 28z" fill="#172b3b"/>
            <path d="M1070 520l-34 65 79 38 51-68-34-34z" fill="#dbeafe" opacity=".9"/>
            <g className="office-arm office-arm-right"><path d="M1042 572l-62 66 70 21 43-60" fill="none" stroke="#a96f52" strokeWidth="23" strokeLinecap="round"/><circle cx="980" cy="639" r="12" fill="#a96f52"/></g>
            <path d="M1065 739v96M1155 739v96" stroke="#142b3a" strokeWidth="30" strokeLinecap="round"/>
          </g>
          <g className="office-desks">
            <path d="M120 665h1200l-65 38H185z" fill="url(#officeDesk)" stroke="#8be9d2" strokeOpacity=".28" strokeWidth="3"/>
            <path d="M210 703v135M1225 703v135" stroke="#28495a" strokeWidth="18"/>
            <rect x="445" y="570" width="170" height="105" rx="9" fill="#10202e" stroke="#6ee7b7" strokeOpacity=".55" strokeWidth="4"/>
            <rect x="460" y="585" width="140" height="76" rx="4" fill="#1d5660"/><path d="M475 642l30-22 24 9 32-28 24 12" fill="none" stroke="#6ee7b7" strokeWidth="4"/>
            <rect x="845" y="570" width="165" height="105" rx="9" fill="#10202e" stroke="#6ee7b7" strokeOpacity=".55" strokeWidth="4"/>
            <rect x="860" y="585" width="135" height="76" rx="4" fill="#1d5660"/><path d="M875 642l28-30 25 15 28-20 28 4" fill="none" stroke="#93c5fd" strokeWidth="4"/>
            <rect x="680" y="620" width="80" height="42" rx="6" fill="#d1fae5" opacity=".8"/><path d="M692 633h55M692 644h36" stroke="#176044" strokeWidth="4" strokeLinecap="round"/>
          </g>
          <g className="office-floating-ui" fill="none" stroke="#a7f3d0" strokeWidth="3" opacity=".75">
            <rect x="165" y="300" width="95" height="55" rx="10"/><path d="M182 337l17-17 15 9 30-22"/>
            <rect x="1190" y="320" width="95" height="55" rx="10"/><circle cx="1218" cy="347" r="10"/><path d="M1240 339h28m-28 15h18"/>
          </g>
          <g fill="#a7f3d0" opacity=".65"><circle cx="440" cy="300" r="5"/><circle cx="970" cy="280" r="4"/><circle cx="720" cy="180" r="5"/><circle cx="1330" cy="550" r="4"/></g>
        </svg>
      </div>
      <section className="relative grid w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-white shadow-2xl lg:grid-cols-[1.05fr_0.95fr]">
        <div className="hidden flex-col justify-between bg-gradient-to-br from-[#17263a] via-[#1e3b4a] to-[#176044] p-12 text-white lg:flex">
          <div>
            <div className="mb-12 flex flex-col items-center text-center">
              <div className="relative mb-4 grid h-16 w-16 place-items-center rounded-[1.35rem] border border-emerald-300/35 bg-gradient-to-br from-emerald-400 via-emerald-500 to-teal-700 shadow-xl shadow-emerald-950/30">
                <span className="text-2xl font-extrabold tracking-[-0.12em] text-white">HR</span>
                <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-[3px] border-[#1e3b4a] bg-emerald-200" />
              </div>
              <p className="max-w-sm text-base font-semibold leading-6 tracking-wide">HUMAN RESOURCE MANAGEMENT SYSTEM</p>
            </div>
            <p className="text-xs font-semibold tracking-[0.2em] text-emerald-300">PEOPLE · ATTENDANCE · PAYROLL</p>
            <h1 className="mt-5 text-4xl font-semibold leading-tight">Manage your people. Empower your operations.</h1>
            <p className="mt-5 max-w-md text-base leading-7 text-white/95">Satu workspace terintegrasi untuk mengelola seluruh siklus SDM—mulai dari data karyawan, kehadiran, jadwal kerja, cuti, hingga penggajian.</p>

            <div className="mt-9 grid max-w-md grid-cols-3 gap-3">
              <div className="login-feature-tile rounded-2xl border border-emerald-100/25 bg-white/[0.10] p-4">
                <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-emerald-300/20 text-emerald-100"><svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.4-3 2.2-4.5 5.5-4.5s5.1 1.5 5.5 4.5M16 11a2.5 2.5 0 1 0 0-5M16 15c2.5.2 3.8 1.5 4.2 4"/></svg></div>
                <p className="text-sm font-bold tracking-wide text-white">PEOPLE</p>
                <p className="mt-1 text-xs leading-5 text-emerald-50/90">Kelola data dan organisasi karyawan</p>
              </div>
              <div className="login-feature-tile rounded-2xl border border-emerald-100/25 bg-white/[0.10] p-4">
                <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-emerald-300/20 text-emerald-100"><svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16m-11 4h2m2 0h2m-6 3h2"/></svg></div>
                <p className="text-sm font-bold tracking-wide text-white">ATTENDANCE</p>
                <p className="mt-1 text-xs leading-5 text-emerald-50/90">Kelola absensi, shift, dan jadwal kerja</p>
              </div>
              <div className="login-feature-tile rounded-2xl border border-emerald-100/25 bg-white/[0.10] p-4">
                <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-emerald-300/20 text-emerald-100"><svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3.5" y="6" width="17" height="13" rx="2"/><path d="M3.5 10h17m-12 5h4"/></svg></div>
                <p className="text-sm font-bold tracking-wide text-white">PAYROLL</p>
                <p className="mt-1 text-xs leading-5 text-emerald-50/90">Kelola gaji, tunjangan, lembur, dan slip gaji</p>
              </div>
            </div>

            <div className="mt-7 flex max-w-md items-center gap-3 rounded-2xl border border-emerald-200/15 bg-emerald-100/[0.06] px-4 py-3">
              <div className="flex -space-x-2">
                <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-[#1e3b4a] bg-emerald-300/25 text-[9px] font-bold text-emerald-100">HR</span>
                <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-[#1e3b4a] bg-teal-300/25 text-[9px] font-bold text-teal-100">IT</span>
                <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-[#1e3b4a] bg-sky-300/25 text-[9px] font-bold text-sky-100">OP</span>
              </div>
              <p className="text-sm font-medium leading-6 text-white">Terhubung dalam satu sistem. Sederhana, rapi, aman, dan terintegrasi.</p>
            </div>
          </div>
          <p className="text-xs text-white/50">Secure workspace · Authorized access only</p>
        </div>

        <div className="p-7 sm:p-12">
          <div className="mb-10 flex flex-col items-center text-center lg:hidden">
            <div className="relative mb-3 grid h-16 w-16 place-items-center rounded-[1.35rem] border border-emerald-300/25 bg-gradient-to-br from-[#176044] via-[#124d3b] to-[#102c36] text-white shadow-lg shadow-emerald-950/15">
              <span className="text-2xl font-extrabold tracking-[-0.12em]">HR</span>
              <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-[3px] border-white bg-emerald-400" />
            </div>
            <p className="max-w-sm text-base font-semibold leading-6 tracking-wide text-slate-900">HUMAN RESOURCE MANAGEMENT SYSTEM</p>
          </div>

          <div className="mb-8">
            <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">ACCOUNT ACCESS</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{heading}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{description}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-medium text-slate-700">Email</label>
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 focus-within:border-emerald-600 focus-within:bg-white">
                <Mail size={18} className="text-slate-400" />
                <input id="email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="nama@gmail.com" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
              </div>
            </div>

            {mode === "login" && (
              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-medium text-slate-700">Password</label>
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 focus-within:border-emerald-600 focus-within:bg-white">
                  <LockKeyhole size={18} className="text-slate-400" />
                  <input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="Masukkan password" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
                  <button type="button" aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"} onClick={() => setShowPassword(!showPassword)} className="text-slate-400 hover:text-slate-700">{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
                </div>
                <div className="mt-2 text-right">
                  <button type="button" onClick={() => changeMode("forgot")} className="text-xs font-semibold text-emerald-700 hover:text-emerald-900">Lupa password?</button>
                </div>
              </div>
            )}

            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            {notice && <div role="status" className="flex gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800"><CheckCircle2 size={18} className="mt-0.5 shrink-0"/><span>{notice}</span></div>}

            <button disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white shadow-lg shadow-emerald-900/10 transition hover:bg-[#124d37] disabled:cursor-not-allowed disabled:opacity-60">
              {busy ? "Memproses..." : mode === "login" ? "Masuk ke sistem" : mode === "verify" ? "Kirim ulang verifikasi" : "Kirim tautan reset password"}
              {!busy && (mode === "verify" ? <RefreshCw size={16}/> : mode === "forgot" ? <KeyRound size={16}/> : <ArrowRight size={17}/>)}
            </button>
          </form>

          <div className="mt-6 flex flex-col items-center gap-3 text-center">
            {mode !== "login" ? (
              <button type="button" onClick={() => changeMode("login")} className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:text-emerald-900"><ArrowLeft size={15}/> Kembali ke login</button>
            ) : (
              <>
                <button type="button" onClick={() => changeMode("verify")} className="text-sm font-semibold text-emerald-700 hover:text-emerald-900">Kirim ulang verifikasi email</button>
                <p className="text-sm text-slate-500">Belum punya akun? <a href="/hrm-management-system/signup/" className="font-semibold text-emerald-700 hover:text-emerald-900">Sign up</a></p>
              </>
            )}
          </div>

          <p className="mt-8 text-center text-xs leading-5 text-slate-400">Akses terbatas untuk pengguna yang telah diotorisasi. Hubungi administrator jika Anda belum memiliki akun.</p>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-[#101c2c] text-sm text-white">Menyiapkan Human Resource Management System...</div>}>
      <LoginContent />
    </Suspense>
  );
}
