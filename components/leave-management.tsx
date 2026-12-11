"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CalendarDays, RefreshCw, CheckCircle2, XCircle, Clock3, AlertCircle, Eye } from "lucide-react";

type LeaveStatus = "SUBMITTED" | "APPROVED" | "REJECTED" | "CANCELLED";
type LeaveRequest = {
  id: string;
  employee_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  requested_days: number;
  reason: string | null;
  document_path: string | null;
  status: LeaveStatus;
  is_paid: boolean;
  created_at: string;
  approved_at: string | null;
  employee?: { npk: string; full_name: string } | null;
  leave_type?: { code: string; name: string; requires_document: boolean } | null;
};
type Filter = "ALL" | LeaveStatus;
const labels: Record<LeaveStatus, string> = {
  SUBMITTED: "Menunggu Persetujuan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  CANCELLED: "Dibatalkan"
};
const dateLabel = (value: string) => new Date(value + "T00:00:00").toLocaleDateString("id-ID", {
  day: "2-digit", month: "short", year: "numeric"
});
const errorText = (error: unknown) =>
  error && typeof error === "object" && "message" in error
    ? String((error as { message: unknown }).message)
    : "Terjadi kesalahan saat memproses permohonan.";

export function LeaveManagement() {
  const [rows, setRows] = useState<LeaveRequest[]>([]);
  const [filter, setFilter] = useState<Filter>("SUBMITTED");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<LeaveRequest | null>(null);
  const [decisionNote, setDecisionNote] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Silakan login sebagai Super Admin atau HRD.");
      const { data: profile, error: profileError } = await db.from("user_profiles")
        .select("role,is_active").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) {
        throw new Error("Akses modul Cuti & Izin hanya untuk Super Admin dan HRD.");
      }
      const { data, error: queryError } = await db.from("leave_requests")
        .select("id,employee_id,leave_type_id,start_date,end_date,requested_days,reason,document_path,status,is_paid,created_at,approved_at,employee:employees(npk,full_name),leave_type:leave_types(code,name,requires_document)")
        .order("created_at", { ascending: false }).limit(500);
      if (queryError) throw queryError;
      setRows((data || []) as unknown as LeaveRequest[]);
    } catch (e) {
      setError(errorText(e));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  const counts = useMemo(() => ({
    all: rows.length,
    submitted: rows.filter(r => r.status === "SUBMITTED").length,
    approved: rows.filter(r => r.status === "APPROVED").length,
    rejected: rows.filter(r => r.status === "REJECTED").length
  }), [rows]);
  const filtered = useMemo(() => rows.filter(r => {
    const text = search.trim().toLowerCase();
    const matches = !text || [
      r.employee?.npk || "", r.employee?.full_name || "",
      r.leave_type?.name || "", r.reason || ""
    ].some(v => v.toLowerCase().includes(text));
    return matches && (filter === "ALL" || r.status === filter);
  }), [rows, filter, search]);

  async function decide(row: LeaveRequest, next: "APPROVED" | "REJECTED") {
    setBusyId(row.id);
    setError("");
    setNotice("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: profileError } = await db.from("user_profiles")
        .select("role,is_active").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) {
        throw new Error("Akun tidak memiliki hak persetujuan.");
      }
      const note = decisionNote.trim();
      const existingReason = row.reason?.trim() || "";
      const reason = note
        ? (existingReason ? existingReason + "\n\nCatatan HRD: " + note : "Catatan HRD: " + note)
        : existingReason || null;
      const { error: updateError } = await db.from("leave_requests").update({
        status: next,
        approved_by: user.id,
        approved_at: new Date().toISOString(),
        reason
      }).eq("id", row.id).eq("status", "SUBMITTED");
      if (updateError) throw updateError;
      setNotice("Permohonan " + (next === "APPROVED" ? "disetujui" : "ditolak") + ".");
      setSelected(null);
      setDecisionNote("");
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyId("");
    }
  }

  const field = "h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600";
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div>
        <p className="text-xs font-semibold tracking-[.18em] text-emerald-700">TIME MANAGEMENT</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Cuti & Izin</h1>
        <p className="mt-2 text-sm text-slate-500">Tinjau permohonan cuti dan izin karyawan serta catat keputusan HRD.</p>
      </div>
      <button onClick={() => void load()} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600">
        <RefreshCw size={15}/> Muat Ulang
      </button>
    </header>
    {error && <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={17}/>{error}</div>}
    {notice && <div role="status" className="flex gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17}/>{notice}</div>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Total Permohonan" value={counts.all} icon={<CalendarDays size={17}/>}/>
      <Stat label="Menunggu Persetujuan" value={counts.submitted} icon={<Clock3 size={17}/>}/>
      <Stat label="Disetujui" value={counts.approved} icon={<CheckCircle2 size={17}/>}/>
      <Stat label="Ditolak" value={counts.rejected} icon={<XCircle size={17}/>}/>
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 md:flex-row">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari NPK, nama karyawan, atau jenis cuti..." className={field + " min-w-0 flex-1"}/>
        <select value={filter} onChange={e => setFilter(e.target.value as Filter)} className={field}>
          <option value="SUBMITTED">Menunggu Persetujuan</option>
          <option value="APPROVED">Disetujui</option>
          <option value="REJECTED">Ditolak</option>
          <option value="CANCELLED">Dibatalkan</option>
          <option value="ALL">Semua Status</option>
        </select>
      </div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="font-semibold text-slate-900">Daftar Permohonan</h2>
        <p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length} dari {rows.length} permohonan.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[950px] text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr>
            <th className="px-4 py-3">Karyawan</th><th className="px-4 py-3">Jenis</th><th className="px-4 py-3">Tanggal</th>
            <th className="px-4 py-3">Durasi</th><th className="px-4 py-3">Dibayar</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Detail</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-500">Memuat permohonan...</td></tr>
              : filtered.length === 0 ? <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-500">Belum ada permohonan pada filter ini.</td></tr>
              : filtered.map(row => <tr key={row.id} className="hover:bg-slate-50">
                <td className="px-4 py-3"><p className="font-medium text-slate-800">{row.employee?.full_name || "Karyawan"}</p><p className="text-xs text-slate-400">{row.employee?.npk || "—"}</p></td>
                <td className="px-4 py-3 text-slate-700">{row.leave_type?.name || "Jenis tidak ditemukan"}</td>
                <td className="px-4 py-3 text-slate-600">{dateLabel(row.start_date)} – {dateLabel(row.end_date)}</td>
                <td className="px-4 py-3 text-slate-600">{row.requested_days} hari</td>
                <td className="px-4 py-3 text-slate-600">{row.is_paid ? "Ya" : "Tidak"}</td>
                <td className="px-4 py-3"><span className={"rounded-full px-2.5 py-1 text-xs font-medium " + (row.status === "APPROVED" ? "bg-emerald-50 text-emerald-700" : row.status === "REJECTED" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700")}>{labels[row.status]}</span></td>
                <td className="px-4 py-3 text-right"><button onClick={() => { setSelected(row); setDecisionNote(""); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-emerald-300 hover:text-emerald-700"><Eye size={14}/> Tinjau</button></td>
              </tr>)}
          </tbody>
        </table>
      </div>
    </section>
    {selected && <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
      <div className="my-6 w-full max-w-xl rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">Detail Permohonan</h2><p className="mt-1 text-xs text-slate-500">{selected.employee?.npk} · {selected.employee?.full_name}</p></div><button onClick={() => setSelected(null)} className="text-slate-400">Tutup</button></div>
        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info label="Jenis cuti" value={selected.leave_type?.name || "—"}/>
            <Info label="Durasi" value={selected.requested_days + " hari"}/>
            <Info label="Tanggal mulai" value={dateLabel(selected.start_date)}/>
            <Info label="Tanggal selesai" value={dateLabel(selected.end_date)}/>
            <Info label="Status pembayaran" value={selected.is_paid ? "Dibayar" : "Tidak dibayar"}/>
            <Info label="Dokumen" value={selected.document_path ? "Terlampir" : "Tidak ada"}/>
          </div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-medium text-slate-500">Alasan permohonan</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{selected.reason || "Tidak ada keterangan."}</p></div>
          {selected.document_path && <p className="break-all text-xs text-slate-500">Path dokumen: {selected.document_path}. Tautan dokumen belum dibuka karena konfigurasi Storage belum diperiksa.</p>}
          {selected.status === "SUBMITTED" ? <>
            <label className="block text-xs font-medium text-slate-600">Catatan HRD (opsional)<textarea value={decisionNote} onChange={e => setDecisionNote(e.target.value)} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-emerald-600" placeholder="Catatan keputusan..."/></label>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button onClick={() => void decide(selected, "REJECTED")} disabled={!!busyId} className="h-10 rounded-xl border border-rose-200 px-4 text-sm font-semibold text-rose-700 disabled:opacity-50">{busyId === selected.id ? "Memproses..." : "Tolak Permohonan"}</button>
              <button onClick={() => void decide(selected, "APPROVED")} disabled={!!busyId} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{busyId === selected.id ? "Memproses..." : "Setujui Permohonan"}</button>
            </div>
          </> : <p className="text-xs text-slate-500">Permohonan ini sudah diproses dan tidak dapat disetujui ulang.</p>}
        </div>
      </div>
    </div>}
  </div>;
}

function Stat({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500">{icon}{label}</div><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></div>;
}
function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-slate-100 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-sm font-medium text-slate-800">{value}</p></div>;
}
