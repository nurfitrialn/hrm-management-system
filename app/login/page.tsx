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
        <div className="login-orbit login-orbit-one" />
        <div className="login-orbit login-orbit-two" />
        <div className="login-orbit login-orbit-three" />
        <div className="login-glow login-glow-one" />
        <div className="login-glow login-glow-two" />
        <div className="login-flow login-flow-one">
          <span className="login-flow-dot" /><span className="login-flow-line" /><span className="login-flow-node"><span>HR</span></span>
        </div>
        <div className="login-flow login-flow-two">
          <span className="login-flow-dot" /><span className="login-flow-line" /><span className="login-flow-node"><span>•</span></span>
        </div>
        <div className="login-people-scene login-people-scene-one">
          <span className="login-people-connector" />
          <span className="login-people-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="3.1" /><path d="M5.8 19.2c.6-3.1 2.8-4.8 6.2-4.8s5.6 1.7 6.2 4.8" /><path d="M3.5 11.5a8.5 8.5 0 1 0 17 0 8.5 8.5 0 0 0-17 0Z" /></svg></span>
          <span className="login-people-label">PEOPLE</span>
          <span className="login-team-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="9" cy="8" r="2.5" /><circle cx="16.5" cy="9" r="2" /><path d="M3.8 18c.4-2.7 2.1-4.2 5.2-4.2s4.8 1.5 5.2 4.2M14 14.2c2.8-.8 5.2.5 5.8 3" /></svg></span>
        </div>
        <div className="login-people-scene login-people-scene-two">
          <span className="login-people-connector" />
          <span className="login-organization-icon"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2.2" /><path d="M9 20v-4h6v4M8 8h2M14 8h2M8 12h2M14 12h2" /></svg></span>
          <span className="login-people-label">ORGANIZATION</span>
          <span className="login-org-node"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v4m-6 5V9h12v3m-6-5v5m-7 0h6v5H5zm8 0h6v5h-6z" /></svg></span>
        </div>
        <div className="login-particle login-particle-one" />
        <div className="login-particle login-particle-two" />
        <div className="login-particle login-particle-three" />
        <div className="login-particle login-particle-four" />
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
            <p className="mt-5 max-w-md text-sm leading-7 text-slate-200/80">Satu sistem terintegrasi untuk mengelola data karyawan, kehadiran, jadwal kerja, cuti, lembur, dan penggajian PT Abdi Putra Pratama.</p>
            <div className="mt-9 grid max-w-md grid-cols-3 gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3"><p className="text-lg font-semibold text-white">01</p><p className="mt-1 text-[10px] tracking-wide text-emerald-100/80">PEOPLE</p></div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3"><p className="text-lg font-semibold text-white">02</p><p className="mt-1 text-[10px] tracking-wide text-emerald-100/80">ATTENDANCE</p></div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3"><p className="text-lg font-semibold text-white">03</p><p className="mt-1 text-[10px] tracking-wide text-emerald-100/80">PAYROLL</p></div>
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
