"use client";

import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password
      });

      if (signInError) throw signInError;
      router.replace(searchParams.get("next") || "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login gagal. Periksa email dan password.");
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
            <div className="mb-12 flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-500 text-xl font-bold">H</div>
              <div><p className="font-semibold tracking-wide">HRM SYSTEM</p><p className="text-[10px] tracking-[0.22em] text-emerald-100/70">PEOPLE & OPERATIONS</p></div>
            </div>
            <p className="text-xs font-semibold tracking-[0.2em] text-emerald-300">HUMAN RESOURCES INFORMATION SYSTEM</p>
            <h1 className="mt-5 text-4xl font-semibold leading-tight">People are the strength of every operation.</h1>
            <p className="mt-5 max-w-md text-sm leading-7 text-slate-200/80">Satu workspace untuk mengelola data karyawan, kehadiran, jadwal shift, cuti, lembur, dan payroll.</p>
          </div>
          <p className="text-xs text-white/50">Secure workspace · Authorized access only</p>
        </div>

        <div className="p-7 sm:p-12">
          <div className="mb-10 lg:hidden">
            <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-[#17263a] text-xl font-bold text-white">H</div>
            <p className="font-semibold text-slate-900">HRM SYSTEM</p>
            <p className="text-[10px] tracking-[0.2em] text-slate-400">PEOPLE & OPERATIONS</p>
          </div>
          <div className="mb-8">
            <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">WELCOME BACK</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Sign in</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">Masuk menggunakan akun yang telah dibuat oleh administrator.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-medium text-slate-700">Email</label>
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 focus-within:border-emerald-600 focus-within:bg-white">
                <Mail size={18} className="text-slate-400" />
                <input id="email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="nama@perusahaan.com" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
              </div>
            </div>
            <div>
              <label htmlFor="password" className="mb-2 block text-sm font-medium text-slate-700">Password</label>
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 focus-within:border-emerald-600 focus-within:bg-white">
                <LockKeyhole size={18} className="text-slate-400" />
                <input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="Masukkan password" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
                <button type="button" aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"} onClick={() => setShowPassword(!showPassword)} className="text-slate-400 hover:text-slate-700">{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
              </div>
            </div>
            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            <button disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white shadow-lg shadow-emerald-900/10 transition hover:bg-[#124d37] disabled:cursor-not-allowed disabled:opacity-60">
              {busy ? "Memproses..." : "Masuk ke HRM"} {!busy && <ArrowRight size={17}/>}
            </button>
          </form>
          <p className="mt-8 text-center text-xs leading-5 text-slate-400">Akses terbatas untuk pengguna yang telah diotorisasi. Hubungi administrator jika Anda belum memiliki akun.</p>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          Memuat halaman login...
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
