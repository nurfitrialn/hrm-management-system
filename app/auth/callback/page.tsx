"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const BASE_PATH = "/hrm-management-system";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [message, setMessage] = useState("Memverifikasi tautan akun...");

  useEffect(() => {
    let active = true;

    async function completeAuth() {
      const supabase = createClient();
      const params = new URLSearchParams(window.location.search);
      const nextParam = params.get("next") || "/login";
      const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const hashError = hashParams.get("error_description") || hashParams.get("error");

      if (hashError) {
        throw new Error(decodeURIComponent(hashError.replace(/\+/g, " ")));
      }

      // Supabase JS detects and stores the implicit-flow tokens from the URL
      // fragment during client initialization. getSession waits for that init.
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;

      if (!data.session) {
        throw new Error("Tautan tidak valid, sudah kedaluwarsa, atau dibuka pada sesi browser yang berbeda. Minta tautan baru dan bukalah di browser yang sama.");
      }

      if (active) router.replace(next);
    }

    completeAuth().catch((err) => {
      if (active) setMessage(err instanceof Error ? err.message : "Verifikasi gagal.");
    });

    return () => { active = false; };
  }, [router]);

  return (
    <main className="grid min-h-screen place-items-center bg-[#101c2c] px-5">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-xl">
        <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-emerald-100 border-t-emerald-700"/>
        <h1 className="text-xl font-semibold text-slate-900">HRM Account Verification</h1>
        <p className="mt-3 break-words text-sm text-slate-600">{message}</p>
        <a href={BASE_PATH + "/login/"} className="mt-6 inline-block text-sm font-semibold text-emerald-700">Kembali ke login</a>
      </div>
    </main>
  );
}
