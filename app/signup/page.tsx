"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ArrowRight, CheckCircle2, Eye, EyeOff, LockKeyhole, Mail, UserRound } from "lucide-react";

const APP_BASE_PATH = "/hrm-management-system";

export default function SignUpPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (fullName.trim().length < 2) {
      setError("Nama lengkap minimal 2 karakter.");
      return;
    }
    if (password.length < 8) {
      setError("Password minimal 8 karakter.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Konfirmasi password tidak sama.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { error: signUpError } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: { full_name: fullName.trim() },
          emailRedirectTo: `${window.location.origin}${APP_BASE_PATH}/auth/callback/?next=/login`
        }
      });

      if (signUpError) throw signUpError;
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pendaftaran tidak dapat diproses. Silakan coba kembali.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#101c2c] px-4 py-10">
      <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-emerald-500/10 blur-3xl" />
      <div className="absolute -bottom-40 -right-24 h-[30rem] w-[30rem] rounded-full bg-teal-400/10 blur-3xl" />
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

          {success ? (
            <div className="flex min-h-[420px] flex-col justify-center">
              <div className="mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><CheckCircle2 size={28}/></div>
              <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">REGISTRATION SUBMITTED</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Periksa email Anda</h2>
              <p className="mt-3 text-sm leading-6 text-slate-600">Jika konfirmasi email diaktifkan, buka tautan yang kami kirim ke <strong>{email}</strong> untuk memverifikasi akun.</p>
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">Pendaftaran belum memberikan hak akses dashboard. Administrator HRM harus memeriksa dan menetapkan role akun terlebih dahulu.</p>
              <Link href="/login" className="mt-7 inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white hover:bg-[#124d37]">Kembali ke login <ArrowRight size={17}/></Link>
            </div>
          ) : (
            <>
              <div className="mb-8">
                <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">CREATE ACCOUNT</p>
                <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Sign up</h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">Daftarkan akun menggunakan email aktif Anda.</p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-5">
                <div>
                  <label htmlFor="full-name" className="mb-2 block text-sm font-medium text-slate-700">Nama lengkap</label>
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 focus-within:border-emerald-600 focus-within:bg-white">
                    <UserRound size={18} className="text-slate-400"/>
                    <input id="full-name" type="text" autoComplete="name" required minLength={2} maxLength={100} value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Nama lengkap" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"/>
                  </div>
                </div>

                <div>
                  <label htmlFor="email" className="mb-2 block text-sm font-medium text-slate-700">Email</label>
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 focus-within:border-emerald-600 focus-within:bg-white">
                    <Mail size={18} className="text-slate-400"/>
                    <input id="email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="nama@gmail.com" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"/>
                  </div>
                </div>

                <div>
                  <label htmlFor="password" className="mb-2 block text-sm font-medium text-slate-700">Password</label>
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 focus-within:border-emerald-600 focus-within:bg-white">
                    <LockKeyhole size={18} className="text-slate-400"/>
                    <input id="password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder="Minimal 8 karakter" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"/>
                    <button type="button" aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"} onClick={() => setShowPassword(!showPassword)} className="text-slate-400 hover:text-slate-700">{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
                  </div>
                </div>

                <div>
                  <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium text-slate-700">Konfirmasi password</label>
                  <input id="confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Ulangi password" className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm outline-none focus:border-emerald-600 focus:bg-white"/>
                </div>

                {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

                <button disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white shadow-lg shadow-emerald-900/10 transition hover:bg-[#124d37] disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Mendaftarkan..." : "Buat akun HRM"} {!busy && <ArrowRight size={17}/>}</button>
              </form>

              <p className="mt-7 text-center text-sm text-slate-500">Sudah punya akun? <Link href="/login" className="font-semibold text-emerald-700 hover:text-emerald-900">Masuk di sini</Link></p>
              <p className="mt-5 text-center text-xs leading-5 text-slate-400">Akun baru menunggu verifikasi email dan persetujuan administrator sebelum memperoleh akses HRM.</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
