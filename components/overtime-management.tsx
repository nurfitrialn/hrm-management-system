"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { Clock3, RefreshCw, CheckCircle2, XCircle, AlertCircle, Eye, Plus, Search, Trash2 } from "lucide-react";

type Status = "SUBMITTED" | "APPROVED" | "REJECTED" | "PAID";
type Employee = { id: string; npk: string; full_name: string };
type Overtime = {
  id: string; employee_id: string; work_date: string; start_at: string; end_at: string;
  approved_minutes: number; status: Status; approved_by: string | null; approved_at: string | null; notes: string | null;
  employee?: { npk: string; full_name: string } | null;
};
type Filter = "ALL" | Status;
const labels: Record<Status, string> = { SUBMITTED: "Menunggu Persetujuan", APPROVED: "Disetujui", REJECTED: "Ditolak", PAID: "Dibayar" };
const dayLabel = (v: string) => new Date(v + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
const timeLabel = (v: string) => new Date(v).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const errText = (e: unknown) => e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "Terjadi kesalahan.";

export function OvertimeManagement() {
  const [rows, setRows] = useState<Overtime[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [filter, setFilter] = useState<Filter>("SUBMITTED");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [selected, setSelected] = useState<Overtime | null>(null);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [workDate, setWorkDate] = useState(today());
  const [startTime, setStartTime] = useState("16:00");
  const [endTime, setEndTime] = useState("17:00");
  const [minutes, setMinutes] = useState("60");
  const [status, setStatus] = useState<"SUBMITTED" | "APPROVED">("SUBMITTED");
  const [notes, setNotes] = useState("");
  const [decisionNote, setDecisionNote] = useState("");

  async function load() {
    setLoading(true); setError("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Silakan login sebagai Super Admin atau HRD.");
      const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Akses modul Lembur hanya untuk Super Admin dan HRD.");
      const [overtime, employeeResult] = await Promise.all([
        db.from("overtime_records").select("id,employee_id,work_date,start_at,end_at,approved_minutes,status,approved_by,approved_at,notes,employee:employees(npk,full_name)").order("work_date", { ascending: false }).limit(500),
        db.from("employees").select("id,npk,full_name").eq("employment_status", "ACTIVE").order("full_name")
      ]);
      if (overtime.error) throw overtime.error;
      if (employeeResult.error) throw employeeResult.error;
      setRows((overtime.data || []) as unknown as Overtime[]);
      setEmployees((employeeResult.data || []) as Employee[]);
    } catch (e) { setError(errText(e)); setRows([]); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  const employee = employees.find(e => e.id === employeeId);
  const matches = employeeSearch.trim() ? employees.filter(e => (e.npk + " " + e.full_name).toLowerCase().includes(employeeSearch.trim().toLowerCase())).slice(0, 10) : [];
  const counts = useMemo(() => ({
    all: rows.length, submitted: rows.filter(r => r.status === "SUBMITTED").length,
    approved: rows.filter(r => r.status === "APPROVED").length, paid: rows.filter(r => r.status === "PAID").length,
    rejected: rows.filter(r => r.status === "REJECTED").length
  }), [rows]);
  const filtered = useMemo(() => rows.filter(r => {
    const q = search.trim().toLowerCase();
    const matchesText = !q || [r.employee?.npk || "", r.employee?.full_name || "", r.notes || ""].some(v => v.toLowerCase().includes(q));
    return matchesText && (filter === "ALL" || r.status === filter);
  }), [rows, search, filter]);

  function resetForm() {
    setEmployeeSearch(""); setEmployeeId(""); setWorkDate(today()); setStartTime("16:00"); setEndTime("17:00");
    setMinutes("60"); setStatus("SUBMITTED"); setNotes("");
  }
  async function createRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    if (!employee) { setError("Pilih karyawan dari hasil pencarian NPK atau nama."); return; }
    if (endTime <= startTime) { setError("Jam selesai harus lebih akhir daripada jam mulai pada tanggal kerja yang sama."); return; }
    const mins = Number(minutes);
    if (!Number.isInteger(mins) || mins <= 0 || mins > 1440) { setError("Durasi lembur harus 1–1.440 menit."); return; }
    setSaving(true);
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: pError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (pError) throw pError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Hanya HRD atau Super Admin yang dapat mencatat lembur.");
      const startAt = new Date(workDate + "T" + startTime + ":00");
      const endAt = new Date(workDate + "T" + endTime + ":00");
      const { error: insertError } = await db.from("overtime_records").insert({
        employee_id: employee.id, work_date: workDate, start_at: startAt.toISOString(), end_at: endAt.toISOString(),
        approved_minutes: status === "APPROVED" ? mins : 0, status,
        approved_by: status === "APPROVED" ? user.id : null,
        approved_at: status === "APPROVED" ? new Date().toISOString() : null,
        notes: notes.trim() || null
      });
      if (insertError) throw insertError;
      setNotice("Catatan lembur berhasil disimpan.");
      setFormOpen(false); resetForm(); await load();
    } catch (e) { setError(errText(e)); }
    finally { setSaving(false); }
  }
  async function decide(row: Overtime, next: "APPROVED" | "REJECTED") {
    setBusy(row.id); setError(""); setNotice("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: pError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (pError) throw pError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Akun tidak memiliki hak persetujuan.");
      const { error: updateError } = await db.from("overtime_records").update({
        status: next, approved_by: user.id, approved_at: new Date().toISOString(),
        notes: [row.notes?.trim(), decisionNote.trim() ? "Catatan HRD: " + decisionNote.trim() : ""].filter(Boolean).join("\n\n") || null
      }).eq("id", row.id).eq("status", "SUBMITTED");
      if (updateError) throw updateError;
      setNotice("Pengajuan lembur " + (next === "APPROVED" ? "disetujui" : "ditolak") + ".");
      setSelected(null); setDecisionNote(""); await load();
    } catch (e) { setError(errText(e)); }
    finally { setBusy(""); }
  }
  async function deleteOvertime(row:Overtime){
    if(row.status==="PAID"){setError("Catatan lembur yang sudah dibayar tidak dapat dihapus.");return;}
    if(!window.confirm("Hapus catatan lembur "+(row.employee?.full_name||"karyawan")+" tanggal "+dayLabel(row.work_date)+"?"))return;
    setBusy(row.id);setError("");setNotice("");
    try{
      const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pError)throw pError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak.");
      const {error:delError}=await db.from("overtime_records").delete().eq("id",row.id).neq("status","PAID");if(delError)throw delError;
      setSelected(null);setNotice("Catatan lembur berhasil dihapus.");await load();
    }catch(e){setError(errText(e));}finally{setBusy("");}
  }
  async function markPaid(row: Overtime) {
    setBusy(row.id); setError(""); setNotice("");
    try {
      const db = createClient();
      const { data: { user } } = await db.auth.getUser();
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Akses ditolak.");
      const { error: updateError } = await db.from("overtime_records").update({ status: "PAID" }).eq("id", row.id).eq("status", "APPROVED");
      if (updateError) throw updateError;
      setNotice("Status pembayaran lembur diperbarui."); await load();
    } catch (e) { setError(errText(e)); }
    finally { setBusy(""); }
  }

  const input = "mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600";
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Lembur</h1><p className="mt-2 text-sm text-slate-500">Pencatatan lembur berdasarkan formulir manual dan proses persetujuan HRD.</p></div>
      <div className="flex gap-2"><button onClick={() => void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button><button onClick={() => { setError(""); setNotice(""); setFormOpen(true); }} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white"><Plus size={16}/> Input Lembur</button></div>
    </header>
    {error && <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={17}/>{error}</div>}
    {notice && <div role="status" className="flex gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17}/>{notice}</div>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Total Catatan" value={counts.all}/><Stat label="Menunggu Persetujuan" value={counts.submitted}/><Stat label="Disetujui" value={counts.approved}/><Stat label="Sudah Dibayar" value={counts.paid}/>
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 md:flex-row"><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari NPK, nama karyawan, atau catatan..." className={input + " min-w-0 flex-1"}/><select value={filter} onChange={e => setFilter(e.target.value as Filter)} className={input}><option value="SUBMITTED">Menunggu Persetujuan</option><option value="APPROVED">Disetujui</option><option value="REJECTED">Ditolak</option><option value="PAID">Dibayar</option><option value="ALL">Semua Status</option></select></div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Daftar Lembur</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length} dari {rows.length} catatan.</p></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">Karyawan</th><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3">Jam</th><th className="px-4 py-3">Durasi disetujui</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
        {loading ? <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-500">Memuat data...</td></tr> : filtered.length === 0 ? <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-500">Belum ada catatan lembur. Gunakan Input Lembur untuk mencatat formulir manual.</td></tr> : filtered.map(row => <tr key={row.id}><td className="px-4 py-3"><p className="font-medium text-slate-800">{row.employee?.full_name || "Karyawan"}</p><p className="text-xs text-slate-400">{row.employee?.npk || "—"}</p></td><td className="px-4 py-3">{dayLabel(row.work_date)}</td><td className="px-4 py-3">{timeLabel(row.start_at)} – {timeLabel(row.end_at)}</td><td className="px-4 py-3">{row.approved_minutes ? row.approved_minutes + " menit" : "—"}</td><td className="px-4 py-3"><span className={"rounded-full px-2.5 py-1 text-xs " + (row.status === "APPROVED" ? "bg-emerald-50 text-emerald-700" : row.status === "REJECTED" ? "bg-rose-50 text-rose-700" : row.status === "PAID" ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700")}>{labels[row.status]}</span></td><td className="px-4 py-3 text-right"><button onClick={() => { setSelected(row); setDecisionNote(""); }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs">Detail</button>{row.status === "APPROVED" && <button onClick={() => void markPaid(row)} disabled={!!busy} className="ml-2 rounded-lg border border-sky-200 px-3 py-1.5 text-xs text-sky-700">{busy === row.id ? "..." : "Tandai Dibayar"}</button>}<button onClick={() => void deleteOvertime(row)} disabled={!!busy||row.status==="PAID"} title="Hapus catatan lembur" className="ml-2 inline-flex items-center rounded-lg border border-rose-200 p-1.5 text-rose-700 disabled:opacity-30"><Trash2 size={14}/></button></td></tr>)}
      </tbody></table></div>
    </section>
    {formOpen && <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><form onSubmit={createRecord} className="my-6 w-full max-w-xl rounded-2xl bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold">Input Formulir Lembur Manual</h2><p className="mt-1 text-xs text-slate-500">Catat berdasarkan formulir lembur yang diterima HRD.</p></div><button type="button" onClick={() => setFormOpen(false)} className="text-sm text-slate-500">Tutup</button></div>
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="text-xs font-medium text-slate-600">Cari Karyawan (NPK atau Nama)<input value={employeeSearch} onChange={e => { setEmployeeSearch(e.target.value); setEmployeeId(""); }} required={!employee} placeholder="Ketik NPK atau nama..." className={input}/></label>{employeeSearch && !employee && <div className="mt-1 max-h-40 overflow-auto rounded-xl border border-slate-200">{matches.length ? matches.map(e => <button type="button" key={e.id} onClick={() => { setEmployeeId(e.id); setEmployeeSearch(e.npk + " — " + e.full_name); }} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50"><span>{e.full_name}</span><span className="text-slate-500">{e.npk}</span></button>) : <p className="p-3 text-xs text-slate-500">Tidak ditemukan.</p>}</div>}{employee && <div className="mt-2 grid grid-cols-2 gap-2"><Info label="NPK" value={employee.npk}/><Info label="Nama" value={employee.full_name}/></div>}</div>
        <label className="text-xs font-medium text-slate-600">Tanggal lembur<input type="date" required value={workDate} onChange={e => setWorkDate(e.target.value)} className={input}/></label>
        <label className="text-xs font-medium text-slate-600">Durasi disetujui (menit)<input type="number" min="1" max="1440" required value={minutes} onChange={e => setMinutes(e.target.value)} className={input}/></label>
        <label className="text-xs font-medium text-slate-600">Jam mulai<input type="time" required value={startTime} onChange={e => setStartTime(e.target.value)} className={input}/></label>
        <label className="text-xs font-medium text-slate-600">Jam selesai<input type="time" required value={endTime} onChange={e => setEndTime(e.target.value)} className={input}/></label>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Catatan formulir<textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Nomor formulir, alasan, atau keterangan..."/></label>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Status awal<select value={status} onChange={e => setStatus(e.target.value as "SUBMITTED" | "APPROVED")} className={input}><option value="SUBMITTED">Menunggu Persetujuan</option><option value="APPROVED">Sudah disetujui manual</option></select><span className="mt-1 block text-xs font-normal text-slate-400">Jika langsung disetujui, durasi disetujui disimpan sesuai input HRD.</span></label>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4"><button type="button" onClick={() => { setFormOpen(false); resetForm(); }} className="h-10 rounded-xl border border-slate-200 px-4 text-sm">Batal</button><button disabled={saving} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Menyimpan..." : "Simpan Catatan"}</button></div>
    </form></div>}
    {selected && <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-lg rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">Detail Lembur</h2><button onClick={() => setSelected(null)} className="text-sm text-slate-500">Tutup</button></div><div className="space-y-3 p-5"><Info label="Karyawan" value={(selected.employee?.npk || "—") + " · " + (selected.employee?.full_name || "—")}/><Info label="Tanggal" value={dayLabel(selected.work_date)}/><Info label="Jam" value={timeLabel(selected.start_at) + " – " + timeLabel(selected.end_at)}/><Info label="Durasi disetujui" value={selected.approved_minutes + " menit"}/><Info label="Status" value={labels[selected.status]}/><p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{selected.notes || "Tidak ada catatan."}</p>{selected.status === "SUBMITTED" && <><label className="block text-xs font-medium text-slate-600">Catatan keputusan<textarea rows={3} value={decisionNote} onChange={e => setDecisionNote(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label><div className="flex justify-end gap-2"><button onClick={() => void decide(selected, "REJECTED")} disabled={!!busy} className="h-10 rounded-xl border border-rose-200 px-4 text-sm text-rose-700">Tolak</button><button onClick={() => void decide(selected, "APPROVED")} disabled={!!busy} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white">Setujui</button></div></>}</div></div></div>}
  </div>;
}
function Stat({ label, value }: { label: string; value: number }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500"><Clock3 size={17}/>{label}</div><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></div>;
}
function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-slate-100 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-sm font-medium text-slate-800">{value}</p></div>;
}
