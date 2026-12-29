"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function DayOffRouteRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/schedules/?tab=day-off");
  }, [router]);
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f7fb] px-5">
      <p className="rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600 shadow-sm">
        Mengarahkan ke Shift &amp; Jadwal → Jadwal OFF…
      </p>
    </main>
  );
}
