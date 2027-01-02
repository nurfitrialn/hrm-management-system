"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { CalendarDays, RefreshCw, CheckCircle2, XCircle, Clock3, AlertCircle, Eye, Plus, Upload, FileText, Trash2, Pencil } from "lucide-react";

type LeaveStatus = "SUBMITTED" | "APPROVED" | "REJECTED" | "CANCELLED";
type Employee = { id: string; npk: string; full_name: string; employment_status: string; join_date: string; department_id?: string | null; department?: {name:string} | null; position?: {name:string} | null };
type LeaveType = { id: string; code: string; name: string; requires_document: boolean; is_paid: boolean };
type LeaveRequest = {
  id: string; employee_id: string; leave_type_id: string; start_date: string; end_date: string;
  requested_days: number; reason: string | null; document_path: string | null; status: LeaveStatus;
  is_paid: boolean; created_at: string; approved_at: string | null;
  employee?: { npk: string; full_name: string } | null;
  leave_type?: { code: string; name: string; requires_document: boolean } | null;
};
type Filter = "ALL" | LeaveStatus;
type LeaveBalance = { id: string; employee_id: string; leave_type_id: string; entitlement_year: number; entitled_days: number; used_days: number };
const labels: Record<LeaveStatus, string> = {
  SUBMITTED: "Menunggu Persetujuan", APPROVED: "Disetujui", REJECTED: "Ditolak", CANCELLED: "Dibatalkan"
};
const dateLabel = (value: string) => new Date(value + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
const formatLeaveDays = (value: number) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(Number(value || 0));
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const errorText = (error: unknown) => error && typeof error === "object" && "message" in error
  ? String((error as { message: unknown }).message) : "Terjadi kesalahan saat memproses permohonan.";

export function LeaveManagement() {
  const [rows, setRows] = useState<LeaveRequest[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [filter, setFilter] = useState<Filter>("SUBMITTED");
  const [activeTab, setActiveTab] = useState<"requests" | "entitlements" | "history">("requests");
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [balanceYear, setBalanceYear] = useState(String(new Date().getFullYear()));
  const [balanceSearch, setBalanceSearch] = useState("");
  const [balanceDepartment, setBalanceDepartment] = useState("ALL");
  const [departments, setDepartments] = useState<{id:string;name:string}[]>([]);
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [adjustEmployeeId, setAdjustEmployeeId] = useState("");
  const [adjustEmployeeSearch, setAdjustEmployeeSearch] = useState("");
  const [adjustMode, setAdjustMode] = useState<"ADJUST" | "EDIT">("ADJUST");
  const [editingBalance, setEditingBalance] = useState<LeaveBalance | null>(null);
  const [adjustDays, setAdjustDays] = useState("");
  const [adjustType, setAdjustType] = useState<"ADD"|"SUBTRACT">("ADD");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<LeaveRequest | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [startDate, setStartDate] = useState(today());
  const [endDate, setEndDate] = useState(today());
  const [requestedDays, setRequestedDays] = useState("1");
  const [requestReason, setRequestReason] = useState("");
  const [requestStatus, setRequestStatus] = useState<"SUBMITTED" | "APPROVED">("SUBMITTED");
  const [formFile, setFormFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  async function load() {
    setLoading(true); setError("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Silakan login sebagai Super Admin atau HRD.");
      const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Akses modul Cuti & Izin hanya untuk Super Admin dan HRD.");
      const [req, emps, leaveTypes, balanceData, deptData] = await Promise.all([
        db.from("leave_requests").select("id,employee_id,leave_type_id,start_date,end_date,requested_days,reason,document_path,status,is_paid,created_at,approved_at,employee:employees(npk,full_name),leave_type:leave_types(code,name,requires_document)").order("created_at", { ascending: false }).limit(500),
        db.from("employees").select("id,npk,full_name,employment_status,placement,join_date,department_id,department:departments(name),position:positions(name)").eq("employment_status", "ACTIVE").order("full_name"),
        db.from("leave_types").select("id,code,name,requires_document,is_paid").eq("is_active", true).not("code","ilike","%SKD%").not("name","ilike","%SKD%").order("name"),
        db.from("leave_balances").select("id,employee_id,leave_type_id,entitlement_year,entitled_days,used_days").order("entitlement_year", {ascending:false}),
        db.from("departments").select("id,name").eq("is_active",true).order("name")
      ]);
      if (req.error) throw req.error;
      if (emps.error) throw emps.error;
      if (leaveTypes.error) throw leaveTypes.error;
      if (balanceData.error) throw balanceData.error;
      if (deptData.error) throw deptData.error;
      setRows((req.data || []) as unknown as LeaveRequest[]);
      setEmployees(((emps.data || []) as any[]).filter(e=>!String(e.placement||"").trim().toLowerCase().replace(/\s+/g," ").includes("plant 1")) as Employee[]);
      setTypes((leaveTypes.data || []) as LeaveType[]);
      setBalances((balanceData.data || []) as LeaveBalance[]);
      setDepartments((deptData.data || []) as {id:string;name:string}[]);
    } catch (e) { setError(errorText(e)); setRows([]); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  const counts = useMemo(() => ({
    all: rows.length, submitted: rows.filter(r => r.status === "SUBMITTED").length,
    approved: rows.filter(r => r.status === "APPROVED").length, rejected: rows.filter(r => r.status === "REJECTED").length
  }), [rows]);
  const filtered = useMemo(() => rows.filter(r => {
    const q = search.trim().toLowerCase();
    const matches = !q || [r.employee?.npk || "", r.employee?.full_name || "", r.leave_type?.name || "", r.reason || ""].some(v => v.toLowerCase().includes(q));
    return matches && (filter === "ALL" || r.status === filter);
  }), [rows, filter, search]);
  const selectedEmployee = employees.find(e => e.id === selectedEmployeeId);
  const chosenType = types.find(t => t.id === leaveTypeId);
  const annualType = types.find(t => t.code === "ANNUAL");
  const eligibleEmployees = employees.filter(e => e.employment_status === "ACTIVE");
  const selectedAdjustEmployee = eligibleEmployees.find(e => e.id === adjustEmployeeId);
  const adjustEmployeeMatches = adjustEmployeeSearch.trim()
    ? eligibleEmployees.filter(e => (e.npk + " " + e.full_name).toLowerCase().includes(adjustEmployeeSearch.trim().toLowerCase())).slice(0, 12)
    : [];
  const employeeMatches = employeeSearch.trim()
    ? employees.filter(e => (e.npk + " " + e.full_name).toLowerCase().includes(employeeSearch.trim().toLowerCase())).slice(0, 12)
    : [];
  const balanceRows = eligibleEmployees.map(employee => {
    const balance = balances.find(b => b.employee_id === employee.id && b.leave_type_id === annualType?.id && b.entitlement_year === Number(balanceYear));
    const requests = rows.filter(r => r.employee_id === employee.id && r.leave_type?.code === "ANNUAL" && new Date(r.start_date).getFullYear() === Number(balanceYear));
    const pendingDays = requests.filter(r => r.status === "SUBMITTED").reduce((n,r)=>n+Number(r.requested_days||0),0);
    const usedFromRequests = requests.filter(r => r.status === "APPROVED").reduce((n,r)=>n+Number(r.requested_days||0),0);
    const isEligible = employee.join_date <= balanceYear+"-12-31" && new Date(employee.join_date+"T00:00:00").getTime() <= new Date(Number(balanceYear),11,31).getTime();
    const entitled = isEligible ? Number(balance?.entitled_days ?? 0) : 0;
    const used = Number(balance?.used_days ?? usedFromRequests);
    const remaining = entitled - used;
    const q = balanceSearch.trim().toLowerCase();
    return {employee, entitled, used, pendingDays, remaining, balance, isEligible, matched:(!q || (employee.npk+" "+employee.full_name).toLowerCase().includes(q))};
  }).filter(x=>x.matched);
  const totalEntitled = balanceRows.reduce((n,x)=>n+x.entitled,0);
  const totalUsed = balanceRows.reduce((n,x)=>n+x.used,0);
  const totalRemaining = balanceRows.reduce((n,x)=>n+x.remaining,0);

  function resetForm() {
    setEmployeeSearch(""); setSelectedEmployeeId(""); setLeaveTypeId(""); setStartDate(today()); setEndDate(today()); setRequestedDays("1");
    setRequestReason(""); setRequestStatus("SUBMITTED"); setFormFile(null); setFileInputKey(v => v + 1);
  }

  async function createRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    if (!selectedEmployee) { setError("Pilih karyawan dari hasil pencarian NPK atau nama terlebih dahulu."); return; }
    if (!chosenType) { setError("Silakan pilih jenis cuti atau izin."); return; }
    if (chosenType.code.toUpperCase().includes("SKD") || chosenType.name.toUpperCase().includes("SKD")) { setError("Pencatatan sakit dengan SKD hanya tersedia pada menu Sakit."); return; }
    if (endDate < startDate) { setError("Tanggal selesai tidak boleh sebelum tanggal mulai."); return; }
    const days = Number(requestedDays);
    if (!Number.isFinite(days) || days <= 0 || days > 366) { setError("Jumlah hari harus lebih dari 0 dan maksimal 366."); return; }
    setSaving(true);
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Hanya Super Admin atau HRD yang dapat mencatat formulir manual.");
      let documentPath: string | null = null;
      if (formFile) {
        if (formFile.size > 10 * 1024 * 1024) throw new Error("Ukuran file maksimal 10 MB.");
        if (!/\.(pdf|png|jpe?g)$/i.test(formFile.name)) throw new Error("Format dokumen harus PDF, PNG, atau JPG.");
        const ext = formFile.name.split(".").pop()?.toLowerCase() || "pdf";
        const path = user.id + "/" + Date.now() + "-" + crypto.randomUUID() + "." + ext;
        const { error: uploadError } = await db.storage.from("leave-documents").upload(path, formFile, { upsert: false, contentType: formFile.type || undefined });
        if (uploadError) throw new Error("Upload bukti formulir gagal. Pastikan bucket Storage 'leave-documents' sudah dibuat dan kebijakan aksesnya terpasang. Detail: " + uploadError.message);
        documentPath = path;
      }
      if (chosenType.code === "ANNUAL" && requestStatus === "APPROVED") {
        throw new Error("Pengajuan Cuti Tahunan tidak dapat langsung disimpan sebagai disetujui. Simpan sebagai menunggu persetujuan agar saldo terpotong melalui proses persetujuan HRD.");
      }
      const { error: insertError } = await db.from("leave_requests").insert({
        employee_id: selectedEmployee.id, leave_type_id: chosenType.id, start_date: startDate, end_date: endDate,
        requested_days: days, reason: requestReason.trim() || null, document_path: documentPath,
        status: requestStatus, is_paid: chosenType.is_paid,
        approved_by: requestStatus === "APPROVED" ? user.id : null,
        approved_at: requestStatus === "APPROVED" ? new Date().toISOString() : null
      });
      if (insertError) throw insertError;
      setNotice("Catatan formulir manual berhasil disimpan.");
      setFormOpen(false); resetForm(); await load();
    } catch (e) { setError(errorText(e)); }
    finally { setSaving(false); }
  }

  async function decide(row: LeaveRequest, next: "APPROVED" | "REJECTED") {
    setBusyId(row.id); setError(""); setNotice("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Akun tidak memiliki hak persetujuan.");
      const note = decisionNote.trim();
      const reason = note ? ((row.reason?.trim() ? row.reason.trim() + "\n\n" : "") + "Catatan HRD: " + note) : row.reason?.trim() || null;
      if (next === "APPROVED" && row.leave_type?.code === "ANNUAL") {
        const annualType = types.find(t => t.code === "ANNUAL");
        if (!annualType) throw new Error("Master Cuti Tahunan tidak ditemukan.");
        const year = new Date(row.start_date).getFullYear();
        const { data: balance, error: balanceError } = await db.from("leave_balances")
          .select("id,entitled_days,used_days").eq("employee_id", row.employee_id)
          .eq("leave_type_id", annualType.id).eq("entitlement_year", year).maybeSingle();
        if (balanceError) throw balanceError;
        if (!balance) throw new Error("Jatah cuti tahunan karyawan untuk tahun " + year + " belum diatur. Atur saldo terlebih dahulu sebelum menyetujui.");
        const alreadyUsed = Number(balance.used_days || 0);
        const entitlement = Number(balance.entitled_days || 0);
        if (alreadyUsed + Number(row.requested_days) > entitlement) throw new Error("Saldo cuti tidak mencukupi. Sisa tersedia " + Math.max(0, entitlement - alreadyUsed) + " hari.");
        const { data: balanceUpdated, error: balanceUpdateError } = await db.from("leave_balances").update({ used_days: alreadyUsed + Number(row.requested_days) }).eq("id", balance.id).eq("used_days", alreadyUsed).select("id").maybeSingle();
        if (balanceUpdateError) throw balanceUpdateError;
        if (!balanceUpdated) throw new Error("Saldo cuti berubah bersamaan dengan proses lain. Muat ulang sebelum menyetujui.");
        const { data: updatedRequest, error: requestError } = await db.from("leave_requests").update({ status: next, approved_by: user.id, approved_at: new Date().toISOString(), reason })
          .eq("id", row.id).eq("status", "SUBMITTED").select("id").maybeSingle();
        if (requestError || !updatedRequest) {
          const {error:rollbackError}=await db.from("leave_balances").update({ used_days: alreadyUsed }).eq("id", balance.id).eq("used_days", alreadyUsed + Number(row.requested_days));
          if (rollbackError) throw new Error("Status permohonan gagal diperbarui dan rollback saldo gagal. Perlu audit saldo karyawan. Detail: "+rollbackError.message);
          if (requestError) throw requestError;
          throw new Error("Permohonan sudah diproses oleh pengguna lain. Muat ulang data.");
        }
      } else {
        const { data: updatedRequest, error: updateError } = await db.from("leave_requests").update({ status: next, approved_by: user.id, approved_at: new Date().toISOString(), reason })
          .eq("id", row.id).eq("status", "SUBMITTED").select("id").maybeSingle();
        if (updateError) throw updateError;
        if (!updatedRequest) throw new Error("Permohonan sudah diproses oleh pengguna lain. Muat ulang data.");
      }
      setNotice("Permohonan " + (next === "APPROVED" ? "disetujui" : "ditolak") + ".");
      setSelected(null); setDecisionNote(""); await load();
    } catch (e) { setError(errorText(e)); }
    finally { setBusyId(""); }
  }

  async function deleteLeaveRequest(row:LeaveRequest){
    if(row.status==="APPROVED"){setError("Permohonan cuti yang sudah disetujui tidak dapat dihapus dari daftar. Periksa koreksi ke HRD.");return;}
    if(!window.confirm("Hapus permohonan "+(row.employee?.full_name||"karyawan")+" tanggal "+dateLabel(row.start_date)+"–"+dateLabel(row.end_date)+"?"))return;
    setBusyId(row.id);setError("");setNotice("");
    try{
      const db=createClient();const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(profileError)throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak.");
      const {error:deleteError}=await db.from("leave_requests").delete().eq("id",row.id).in("status",["SUBMITTED","REJECTED","CANCELLED"]);if(deleteError)throw deleteError;
      setSelected(null);setNotice("Permohonan cuti/izin berhasil dihapus.");await load();
    }catch(e){setError(errorText(e));}finally{setBusyId("");}
  }

  function openNewAdjustment() {
    setAdjustMode("ADJUST"); setEditingBalance(null); setAdjustEmployeeId(""); setAdjustEmployeeSearch("");
    setAdjustDays(""); setAdjustType("ADD"); setAdjustReason(""); setError(""); setNotice(""); setAdjustmentOpen(true);
  }

  function openEditBalance(employee: Employee, balance: LeaveBalance | undefined) {
    setAdjustMode("EDIT"); setEditingBalance(balance || null); setAdjustEmployeeId(employee.id);
    setAdjustEmployeeSearch(employee.npk + " — " + employee.full_name);
    setAdjustDays(String(balance?.entitled_days ?? 12)); setAdjustType("ADD");
    setAdjustReason(""); setError(""); setNotice(""); setAdjustmentOpen(true);
  }

  async function deleteAnnualBalance(employee: Employee, balance: LeaveBalance) {
    const label = employee.npk + " — " + employee.full_name + " (" + balanceYear + ")";
    if (!window.confirm("Hapus jatah cuti tahunan " + label + "? Riwayat pengajuan tidak akan dihapus. Saldo hanya dapat dihapus jika tidak ada pengajuan tahunan aktif/disetujui.")) return;
    setBusyId(balance.id); setError(""); setNotice("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Hanya HRD/SUPER_ADMIN yang dapat menghapus jatah cuti.");
      if (Number(balance.used_days || 0) > 0) throw new Error("Jatah tidak dapat dihapus karena cuti sudah pernah digunakan. Gunakan Edit untuk koreksi hak cuti.");
      const { data: linkedRequests, error: requestsError } = await db.from("leave_requests").select("id,status")
        .eq("employee_id", employee.id).eq("leave_type_id", balance.leave_type_id)
        .gte("start_date", balanceYear + "-01-01").lte("start_date", balanceYear + "-12-31")
        .in("status", ["SUBMITTED", "APPROVED"]).limit(1);
      if (requestsError) throw requestsError;
      if (linkedRequests?.length) throw new Error("Jatah tidak dapat dihapus karena masih memiliki pengajuan cuti menunggu atau disetujui. Riwayat tetap dipertahankan.");
      const { data: deleted, error: deleteError } = await db.from("leave_balances").delete().eq("id", balance.id).select("id").maybeSingle();
      if (deleteError) throw deleteError;
      if (!deleted) throw new Error("Data tidak terhapus. Periksa hak akses atau muat ulang data.");
      const { error: auditError } = await db.from("audit_logs").insert({
        actor_id: user.id, action: "DELETE_ANNUAL_LEAVE_ENTITLEMENT", entity_table: "leave_balances",
        entity_id: balance.id, before_data: balance, after_data: { employee_id: employee.id, npk: employee.npk, full_name: employee.full_name, entitlement_year: balanceYear, reason: "Penghapusan saldo tanpa pemakaian/pengajuan aktif" }
      });
      if (auditError) throw new Error("Saldo berhasil dihapus tetapi audit log gagal. Hubungi administrator untuk pemeriksaan: " + auditError.message);
      setNotice("Jatah cuti tahunan " + label + " berhasil dihapus. Riwayat pengajuan tetap tersimpan.");
      await load();
    } catch (e) { setError(errorText(e)); }
    finally { setBusyId(""); }
  }

  async function adjustAnnualBalance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    const amount = Number(adjustDays);
    if (!adjustEmployeeId || !Number.isFinite(amount) || amount < (adjustMode === "EDIT" ? 0 : 0.5) || amount > 365 || !adjustReason.trim()) {
      setError("Pilih karyawan, masukkan hak/jumlah hari yang valid, dan isi alasan."); return;
    }
    if (!annualType) { setError("Master jenis Cuti Tahunan (ANNUAL) tidak ditemukan."); return; }
    setAdjustSaving(true);
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser(); if (authError) throw authError; if (!user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id", user.id).maybeSingle(); if (profileError) throw profileError;
      if (!profile?.is_active || !["SUPER_ADMIN", "HRD"].includes(profile.role)) throw new Error("Hanya HRD/SUPER_ADMIN yang dapat menyesuaikan saldo.");
      const existing = editingBalance || balances.find(b => b.employee_id === adjustEmployeeId && b.leave_type_id === annualType.id && b.entitlement_year === Number(balanceYear));
      const currentEntitled = Number(existing?.entitled_days || 0);
      const nextEntitled = adjustMode === "EDIT" ? amount : Math.max(0, currentEntitled + (adjustType === "ADD" ? amount : -amount));
      if (nextEntitled < Number(existing?.used_days || 0)) throw new Error("Hak cuti baru tidak boleh lebih kecil daripada cuti yang sudah digunakan.");
      if (existing) {
        const { error: updateError } = await db.from("leave_balances").update({ entitled_days: nextEntitled }).eq("id", existing.id);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await db.from("leave_balances").insert({
          employee_id: adjustEmployeeId, leave_type_id: annualType.id, entitlement_year: Number(balanceYear), entitled_days: nextEntitled, used_days: 0
        });
        if (insertError) throw insertError;
      }
      const { error: auditError } = await db.from("audit_logs").insert({
        actor_id: user.id, action: adjustMode === "EDIT" ? "EDIT_ANNUAL_LEAVE_ENTITLEMENT" : "ADJUST_ANNUAL_LEAVE_ENTITLEMENT",
        entity_table: "leave_balances", entity_id: existing?.id || null, before_data: existing || null,
        after_data: { employee_id: adjustEmployeeId, leave_type_id: annualType.id, entitlement_year: Number(balanceYear), entitled_days: nextEntitled, adjustment: adjustMode === "EDIT" ? "SET" : adjustType, days: amount, reason: adjustReason.trim() }
      });
      if (auditError) throw new Error("Saldo tersimpan tetapi audit log gagal. Hubungi administrator untuk pemeriksaan: " + auditError.message);
      setNotice(adjustMode === "EDIT" ? "Hak cuti tahunan berhasil diperbarui." : "Penyesuaian hak cuti tahunan tersimpan.");
      setAdjustmentOpen(false); setAdjustEmployeeId(""); setAdjustEmployeeSearch(""); setAdjustDays(""); setAdjustReason(""); setEditingBalance(null);
      await load();
    } catch (e) { setError(errorText(e)); }
    finally { setAdjustSaving(false); }
  }

  const field = "h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600";
  const label = "mb-1.5 block text-xs font-medium text-slate-600";
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Cuti & Izin</h1><p className="mt-2 text-sm text-slate-500">Input formulir manual karyawan, pantau status, dan catat keputusan HRD.</p></div>
      <div className="flex gap-2"><button onClick={() => void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button><button onClick={() => { setError(""); setNotice(""); setFormOpen(true); }} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white"><Plus size={16}/> Input Pengajuan Cuti</button></div>
    </header>
    {error && <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={17}/>{error}</div>}
    {notice && <div role="status" className="flex gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17}/>{notice}</div>}
    <nav className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
      <button onClick={()=>setActiveTab("requests")} className={"rounded-xl px-4 py-2 text-sm font-semibold "+(activeTab==="requests"?"bg-[#176044] text-white":"text-slate-600 hover:bg-slate-50")}>Daftar Permohonan</button>
      <button onClick={()=>setActiveTab("entitlements")} className={"rounded-xl px-4 py-2 text-sm font-semibold "+(activeTab==="entitlements"?"bg-[#176044] text-white":"text-slate-600 hover:bg-slate-50")}>Jatah Cuti Tahunan</button>
      <button onClick={()=>setActiveTab("history")} className={"rounded-xl px-4 py-2 text-sm font-semibold "+(activeTab==="history"?"bg-[#176044] text-white":"text-slate-600 hover:bg-slate-50")}>Riwayat Cuti</button>
    </nav>
    {activeTab==="requests" && <>
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Total Permohonan" value={counts.all} icon={<CalendarDays size={17}/>}/><Stat label="Menunggu Persetujuan" value={counts.submitted} icon={<Clock3 size={17}/>}/><Stat label="Disetujui" value={counts.approved} icon={<CheckCircle2 size={17}/>}/><Stat label="Ditolak" value={counts.rejected} icon={<XCircle size={17}/>}/>
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-col gap-3 md:flex-row"><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari NPK, nama karyawan, atau jenis cuti..." className={field + " min-w-0 flex-1"}/><select value={filter} onChange={e => setFilter(e.target.value as Filter)} className={field}><option value="SUBMITTED">Menunggu Persetujuan</option><option value="APPROVED">Disetujui</option><option value="REJECTED">Ditolak</option><option value="CANCELLED">Dibatalkan</option><option value="ALL">Semua Status</option></select></div></section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Daftar Permohonan</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length} dari {rows.length} permohonan.</p></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[950px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">Karyawan</th><th className="px-4 py-3">Jenis</th><th className="px-4 py-3">Tanggal</th><th className="px-4 py-3">Durasi</th><th className="px-4 py-3">Dibayar</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
        {loading ? <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-500">Memuat permohonan...</td></tr> : filtered.length === 0 ? <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-500">Belum ada catatan permohonan. Gunakan tombol Input Pengajuan Cuti untuk mencatat formulir kertas.</td></tr> : filtered.map(row => <tr key={row.id} className="hover:bg-slate-50">
          <td className="px-4 py-3"><p className="font-medium text-slate-800">{row.employee?.full_name || "Karyawan"}</p><p className="text-xs text-slate-400">{row.employee?.npk || "—"}</p></td><td className="px-4 py-3 text-slate-700">{row.leave_type?.name || "Jenis tidak ditemukan"}</td><td className="px-4 py-3 text-slate-600">{dateLabel(row.start_date)} – {dateLabel(row.end_date)}</td><td className="px-4 py-3 text-slate-600">{row.requested_days} hari</td><td className="px-4 py-3 text-slate-600">{row.is_paid ? "Ya" : "Tidak"}</td>
          <td className="px-4 py-3"><span className={"rounded-full px-2.5 py-1 text-xs font-medium " + (row.status === "APPROVED" ? "bg-emerald-50 text-emerald-700" : row.status === "REJECTED" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700")}>{labels[row.status]}</span></td><td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button onClick={() => { setSelected(row); setDecisionNote(""); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600"><Eye size={14}/> Tinjau</button><button onClick={() => void deleteLeaveRequest(row)} disabled={!!busyId||row.status==="APPROVED"} title={row.status==="APPROVED"?"Permohonan disetujui tidak dapat dihapus":"Hapus permohonan"} className="rounded-lg border border-rose-200 p-1.5 text-rose-700 disabled:opacity-30"><Trash2 size={14}/></button></div></td></tr>)}
      </tbody></table></div>
    </section>
    </>}
    {activeTab==="entitlements" && <>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Karyawan Aktif" value={eligibleEmployees.length} icon={<CalendarDays size={17}/>}/>
        <Stat label="Total Hak Cuti" value={totalEntitled} icon={<CheckCircle2 size={17}/>}/>
        <Stat label="Cuti Terpakai" value={totalUsed} icon={<Clock3 size={17}/>}/>
        <Stat label="Sisa Cuti" value={totalRemaining} icon={<CheckCircle2 size={17}/>}/>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs font-medium text-slate-600">Tahun Cuti<select value={balanceYear} onChange={e=>setBalanceYear(e.target.value)} className={field+" mt-1.5 w-full"}>{Array.from({length:7},(_,i)=>String(new Date().getFullYear()-3+i)).map(y=><option key={y}>{y}</option>)}</select></label>
          <label className="text-xs font-medium text-slate-600 md:col-span-2">Pencarian<input value={balanceSearch} onChange={e=>setBalanceSearch(e.target.value)} placeholder="Cari NPK atau nama karyawan..." className={field+" mt-1.5 w-full"}/></label>
        </div>
        <div className="mt-3 flex justify-end"><button onClick={openNewAdjustment} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white">Penyesuaian Jatah Cuti</button></div>
      </section>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Jatah Cuti Tahunan Karyawan</h2><p className="mt-1 text-xs text-slate-500">Hak cuti menampilkan data dari leave_balances. Karyawan tanpa saldo tercatat ditampilkan sebagai Belum Diatur.</p></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">NPK / Nama</th><th className="px-4 py-3">Departemen</th><th className="px-4 py-3">Tanggal Masuk</th><th className="px-4 py-3">Hak</th><th className="px-4 py-3">Terpakai</th><th className="px-4 py-3">Menunggu</th><th className="px-4 py-3">Sisa</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{balanceRows.map(({employee,entitled,used,pendingDays,remaining,balance,isEligible})=><tr key={employee.id}><td className="px-4 py-3"><p className="font-medium text-slate-800">{employee.full_name}</p><p className="text-xs text-slate-400">{employee.npk}</p></td><td className="px-4 py-3">{employee.department?.name || "—"}</td><td className="px-4 py-3">{dateLabel(employee.join_date)}</td><td className="px-4 py-3">{isEligible?formatLeaveDays(entitled)+" hari":"Belum berhak"}</td><td className="px-4 py-3">{formatLeaveDays(used)} hari</td><td className="px-4 py-3">{formatLeaveDays(pendingDays)} hari</td><td className="px-4 py-3 font-semibold">{formatLeaveDays(isEligible?remaining:0)} hari</td><td className="px-4 py-3"><span className={"rounded-full px-2 py-1 text-xs "+(!isEligible?"bg-slate-100 text-slate-600":!balance?"bg-slate-100 text-slate-600":remaining<=0?"bg-rose-50 text-rose-700":"bg-emerald-50 text-emerald-700")}>{!isEligible?"Belum Berhak":!balance?"Belum Diatur":remaining<=0?"Habis":"Aktif"}</span></td><td className="px-4 py-3 text-right"><div className="inline-flex items-center gap-1"><button type="button" onClick={()=>openEditBalance(employee,balance)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700"><Pencil size={13}/>{balance?"Edit":"Atur"}</button>{balance && <button type="button" onClick={()=>void deleteAnnualBalance(employee,balance)} disabled={!!busyId} title="Hapus jatah cuti" className="rounded-lg border border-rose-200 p-1.5 text-rose-700 disabled:opacity-40"><Trash2 size={14}/></button>}</div></td></tr>)}</tbody></table></div>
      </section>
    </>}
    {activeTab==="history" && <section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-semibold text-slate-900">Riwayat Cuti</h2><p className="mt-1 text-sm text-slate-500">Riwayat permohonan cuti dan izin berdasarkan status serta tanggal.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Pengajuan</th><th className="p-3">Karyawan</th><th className="p-3">Jenis</th><th className="p-3">Periode</th><th className="p-3">Durasi</th><th className="p-3">Status</th></tr></thead><tbody className="divide-y divide-slate-100">{rows.map(r=><tr key={r.id}><td className="p-3">{dateLabel(r.created_at.slice(0,10))}</td><td className="p-3">{r.employee?.npk} · {r.employee?.full_name}</td><td className="p-3">{r.leave_type?.name}</td><td className="p-3">{dateLabel(r.start_date)} – {dateLabel(r.end_date)}</td><td className="p-3">{r.requested_days} hari</td><td className="p-3">{labels[r.status]}</td></tr>)}</tbody></table></div></section>}
    {adjustmentOpen && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4"><form onSubmit={adjustAnnualBalance} className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><h2 className="text-lg font-semibold">{adjustMode==="EDIT"?"Edit Jatah Cuti Tahunan":"Penyesuaian Jatah Cuti"}</h2><p className="mt-1 text-sm text-slate-500">Periode {balanceYear}. Perubahan dicatat pada audit log.</p><label className="mt-4 block text-xs font-medium">Cari Karyawan (Nama/NPK)<input required autoComplete="off" value={adjustEmployeeSearch} onChange={e=>{setAdjustEmployeeSearch(e.target.value);setAdjustEmployeeId("");setEditingBalance(null);}} placeholder="Ketik nama atau NPK karyawan..." className={field+" mt-1.5 w-full"}/></label>{adjustEmployeeSearch.trim() && !adjustEmployeeId && <div className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm">{adjustEmployeeMatches.length ? adjustEmployeeMatches.map(e=><button key={e.id} type="button" onClick={()=>{setAdjustEmployeeId(e.id);setAdjustEmployeeSearch(e.npk+" — "+e.full_name);}} className="flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2.5 text-left last:border-b-0 hover:bg-emerald-50"><span className="font-medium text-slate-800">{e.full_name}</span><span className="text-xs text-slate-500">{e.npk}</span></button>) : <p className="px-3 py-3 text-xs text-slate-500">Karyawan aktif tidak ditemukan.</p>}</div>}{selectedAdjustEmployee && <div className="mt-2 grid grid-cols-2 gap-2"><Info label="NPK" value={selectedAdjustEmployee.npk}/><Info label="Nama Karyawan" value={selectedAdjustEmployee.full_name}/><Info label="Departemen" value={selectedAdjustEmployee.department?.name||"—"}/><Info label="Jabatan" value={selectedAdjustEmployee.position?.name||"—"}/></div>}{adjustMode==="ADJUST" && <label className="mt-3 block text-xs font-medium">Jenis penyesuaian<select value={adjustType} onChange={e=>setAdjustType(e.target.value as "ADD"|"SUBTRACT")} className={field+" mt-1.5 w-full"}><option value="ADD">Penambahan</option><option value="SUBTRACT">Pengurangan</option></select></label>}<label className="mt-3 block text-xs font-medium">{adjustMode==="EDIT"?"Hak Cuti Baru":"Jumlah hari"}<input type="number" min={adjustMode==="EDIT"?"0":"0.5"} max="365" step="0.5" required value={adjustDays} onChange={e=>setAdjustDays(e.target.value)} className={field+" mt-1.5 w-full"}/></label><label className="mt-3 block text-xs font-medium">Alasan<textarea required value={adjustReason} onChange={e=>setAdjustReason(e.target.value)} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={()=>{setAdjustmentOpen(false);setAdjustEmployeeId("");setAdjustEmployeeSearch("");setEditingBalance(null);}} className="h-10 rounded-xl border px-4 text-sm">Batal</button><button disabled={adjustSaving} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white">{adjustSaving?"Menyimpan...":adjustMode==="EDIT"?"Simpan Perubahan":"Simpan Penyesuaian"}</button></div></form></div>}
    {formOpen && <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><form onSubmit={createRequest} className="my-6 w-full max-w-2xl rounded-2xl bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">Input Formulir Manual</h2><p className="mt-1 text-xs text-slate-500">Catat data dari formulir fisik yang diterima HRD.</p></div><button type="button" onClick={() => setFormOpen(false)} className="text-sm text-slate-500">Tutup</button></div>
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="leave-employee-search" className="text-xs font-medium text-slate-600">Cari Karyawan (NPK atau Nama)
            <input id="leave-employee-search" value={employeeSearch} onChange={e => { setEmployeeSearch(e.target.value); setSelectedEmployeeId(""); }} autoComplete="off" required={!selectedEmployee} placeholder="Ketik NPK atau nama karyawan..." className={field + " mt-1.5 w-full"}/>
          </label>
          {employeeSearch.trim() && !selectedEmployee && <div className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            {employeeMatches.length ? employeeMatches.map(e => <button key={e.id} type="button" onClick={() => { setSelectedEmployeeId(e.id); setEmployeeSearch(e.npk + " — " + e.full_name); }} className="flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2.5 text-left last:border-b-0 hover:bg-emerald-50">
              <span className="font-medium text-slate-800">{e.full_name}</span><span className="text-xs text-slate-500">{e.npk}</span>
            </button>) : <p className="px-3 py-3 text-xs text-slate-500">Karyawan aktif tidak ditemukan.</p>}
          </div>}
          {selectedEmployee && <div className="mt-2 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3"><p className="text-[11px] text-slate-500">NPK</p><p className="mt-1 text-sm font-semibold text-slate-900">{selectedEmployee.npk}</p></div>
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3"><p className="text-[11px] text-slate-500">Nama Karyawan</p><p className="mt-1 text-sm font-semibold text-slate-900">{selectedEmployee.full_name}</p></div>
          </div>}
        </div>
        <label className="text-xs font-medium text-slate-600">Jenis Cuti/Izin<select value={leaveTypeId} onChange={e => setLeaveTypeId(e.target.value)} required className={field + " mt-1.5 w-full"}><option value="">Pilih jenis</option>{types.filter(t => !t.code.toUpperCase().includes("SKD") && !t.name.toUpperCase().includes("SKD")).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label className="text-xs font-medium text-slate-600">Jumlah hari<input type="number" min="0.5" max="366" step="0.5" value={requestedDays} onChange={e => setRequestedDays(e.target.value)} required className={field + " mt-1.5 w-full"}/></label>
        <label className="text-xs font-medium text-slate-600">Tanggal mulai<input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} required className={field + " mt-1.5 w-full"}/></label>
        <label className="text-xs font-medium text-slate-600">Tanggal selesai<input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} min={startDate} required className={field + " mt-1.5 w-full"}/></label>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Alasan/keterangan<textarea value={requestReason} onChange={e => setRequestReason(e.target.value)} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Alasan sesuai formulir fisik..."/></label>
        <div className="sm:col-span-2"><label className="text-xs font-medium text-slate-600">Dokumen Pendukung (Opsional)<span className="mt-1 block font-normal text-slate-400">Unggah surat atau bukti pendukung jika tersedia. Pengajuan tetap dapat dicatat tanpa dokumen.</span><span className="mt-1.5 flex items-center gap-2 rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-600"><Upload size={16}/>{formFile?.name || "Pilih file PDF/JPG/PNG"}<input key={fileInputKey} type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={e => setFormFile(e.target.files?.[0] || null)} className="ml-auto max-w-[210px] text-xs"/></span></label>{formFile && <button type="button" onClick={() => { setFormFile(null); setFileInputKey(v => v + 1); }} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-rose-700"><Trash2 size={13}/> Hapus lampiran</button>}</div>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Status awal<select value={requestStatus} onChange={e => setRequestStatus(e.target.value as "SUBMITTED" | "APPROVED")} className={field + " mt-1.5 w-full"}><option value="SUBMITTED">Menunggu Persetujuan HRD</option><option value="APPROVED">Sudah disetujui (berdasarkan formulir/tanda tangan manual)</option></select><span className="mt-1 block font-normal text-slate-400">Pilih sudah disetujui hanya jika persetujuan manual telah diterima.</span></label>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4"><button type="button" onClick={() => { setFormOpen(false); resetForm(); }} className="h-10 rounded-xl border border-slate-200 px-4 text-sm text-slate-600">Batal</button><button disabled={saving} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Menyimpan..." : "Simpan Catatan"}</button></div>
    </form></div>}
    {selected && <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-xl rounded-2xl bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">Detail Permohonan</h2><p className="mt-1 text-xs text-slate-500">{selected.employee?.npk} · {selected.employee?.full_name}</p></div><button onClick={() => setSelected(null)} className="text-sm text-slate-500">Tutup</button></div>
      <div className="space-y-4 p-5"><div className="grid grid-cols-2 gap-3 text-sm"><Info label="Jenis cuti" value={selected.leave_type?.name || "—"}/><Info label="Durasi" value={selected.requested_days + " hari"}/><Info label="Tanggal mulai" value={dateLabel(selected.start_date)}/><Info label="Tanggal selesai" value={dateLabel(selected.end_date)}/><Info label="Status pembayaran" value={selected.is_paid ? "Dibayar" : "Tidak dibayar"}/><Info label="Dokumen" value={selected.document_path ? "Terlampir" : "Tidak ada"}/></div>
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-medium text-slate-500">Alasan permohonan</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{selected.reason || "Tidak ada keterangan."}</p></div>
        {selected.document_path && <p className="break-all text-xs text-slate-500">Path dokumen: {selected.document_path}</p>}
        {selected.status === "SUBMITTED" ? <><label className="block text-xs font-medium text-slate-600">Catatan HRD (opsional)<textarea value={decisionNote} onChange={e => setDecisionNote(e.target.value)} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Catatan keputusan..."/></label><div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button onClick={() => void decide(selected, "REJECTED")} disabled={!!busyId} className="h-10 rounded-xl border border-rose-200 px-4 text-sm font-semibold text-rose-700 disabled:opacity-50">{busyId === selected.id ? "Memproses..." : "Tolak Permohonan"}</button><button onClick={() => void decide(selected, "APPROVED")} disabled={!!busyId} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{busyId === selected.id ? "Memproses..." : "Setujui Permohonan"}</button></div></> : <p className="text-xs text-slate-500">Permohonan ini sudah diproses.</p>}
      </div></div></div>}
  </div>;
}
function Stat({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500">{icon}{label}</div><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></div>;
}
function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-slate-100 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-sm font-medium text-slate-800">{value}</p></div>;
}
