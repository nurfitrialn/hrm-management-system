"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const BASE_PATH = "/hrm-management-system";

export default function AuthCallbackPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [message, setMessage] = useState("Memverifikasi tautan akun...");

  useEffect(() => {
    let active = true;
    async function completeAuth() {
      const supabase = createClient();
      const code = searchParams.get("code");
      const tokenHash = searchParams.get("token_hash");
      const type = searchParams.get("type");
      let error: Error | null = null;

      if (tokenHash && (type === "recovery" || type === "signup" || type === "email")) {
        const result = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as "recovery" | "signup" | "email" });
        error = result.error;
      } else if (code) {
        const result = await supabase.auth.exchangeCodeForSession(code);
        error = result.error;
      } else {
        error = new Error("Tautan verifikasi tidak lengkap atau sudah kedaluwarsa.");
      }

      if (error) {
        if (active) setMessage(error.message);
        return;
      }

      const nextParam = searchParams.get("next") || (type === "recovery" ? "/reset-password" : "/login");
      const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
      if (active) router.replace(next);
    }
    completeAuth().catch(err => { if (active) setMessage(err instanceof Error ? err.message : "Verifikasi gagal."); });
    return () => { active = false; };
  }, [router, searchParams]);

  return <main className="grid min-h-screen place-items-center bg-[#101c2c] px-5"><div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-xl"><div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-emerald-100 border-t-emerald-700"/><h1 className="text-xl font-semibold text-slate-900">HRM Account Verification</h1><p className="mt-3 break-words text-sm text-slate-600">{message}</p><a href={BASE_PATH + "/login/"} className="mt-6 inline-block text-sm font-semibold text-emerald-700">Kembali ke login</a></div></main>;
}
