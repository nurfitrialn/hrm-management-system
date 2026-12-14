"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ShieldCheck, Users, UserCheck, UserX, RefreshCw, AlertCircle, CheckCircle2, LockKeyhole, Link2, Unlink } from "lucide-react";

type EmployeeOption = { id: string; npk: string; full_name: string; department_name: string | null; position_name: string | null };

type Account = {
  id: string;
  full_name: string;
  role: "SUPER_ADMIN" | "HRD" | "ADMIN" | "FINANCE" | "MANAGER" | "EMPLOYEE";
  is_active: boolean;
  employee_id: string | null;
  created_at: string;
};

const roleNames: Record<Account["role"], string> = {
  SUPER_ADMIN: "Super Admin",
  HRD: "HRD",
  ADMIN: "Admin (legacy)",
  FINANCE: "Finance (legacy)",
  MANAGER: "Manager (legacy)",
  EMPLOYEE: "Employee (legacy)"
};

export function AccessManagement() {
  const [accounts,setAccounts] = useState<Account[]>([]);
  const [employees,setEmployees] = useState<EmployeeOption[]>([]);
  const [selectedEmployee,setSelectedEmployee] = useState<Record<string,string>>({});
  const [loading,setLoading] = useState(true);
  const [savingId,setSavingId] = useState("");
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [isSuperAdmin,setIsSuperAdmin] = useState(false);
  const [currentUserId,setCurrentUserId] = useState("");

  async function load() {
    setLoading(true); setError(""); setNotice("");
    try {
      const supabase = createClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Silakan login kembali.");
      setCurrentUserId(user.id);
      const { data: currentProfile, error: currentError } = await supabase
        .from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if (currentError) throw currentError;
      if (!currentProfile?.is_active || currentProfile.role !== "SUPER_ADMIN") {
        setIsSuperAdmin(false);
        throw new Error("Akses ditolak. Manajemen Akses hanya dapat dibuka oleh SUPER_ADMIN.");
      }
      setIsSuperAdmin(true);
      const { data, error: listError } = await supabase
        .from("user_profiles")
        .select("id,full_name,role,is_active,employee_id,created_at")
        .order("created_at",{ascending:false});
      if (listError) throw listError;
      setAccounts((data || []) as Account[]);
      const { data: employeeRows, error: employeeError } = await supabase
        .from("employees")
        .select("id,npk,full_name,departments(name),positions(name)")
        .eq("employment_status", "ACTIVE")
        .order("full_name", { ascending: true });
      if (employeeError) throw employeeError;
      const linkedIds = new Set((data || []).map((a: any) => a.employee_id).filter(Boolean));
      const options = (employeeRows || []).map((person: any) => ({
        id: person.id,
        npk: person.npk,
        full_name: person.full_name,
        department_name: Array.isArray(person.departments) ? person.departments[0]?.name || null : null,
        position_name: Array.isArray(person.positions) ? person.positions[0]?.name || null : null
      })).filter((person: EmployeeOption) => !linkedIds.has(person.id));
      setEmployees(options);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat daftar akun.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function updateAccount(account: Account, patch: Partial<Pick<Account,"role"|"is_active">>) {
    if (account.id === currentUserId && patch.role && patch.role !== "SUPER_ADMIN") {
      setError("Peran Super Admin untuk akun yang sedang digunakan tidak dapat diturunkan dari halaman ini.");
      return;
    }
    setSavingId(account.id); setError(""); setNotice("");
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase
        .from("user_profiles").update(patch).eq("id",account.id);
      if (updateError) throw updateError;
      setNotice(`Perubahan untuk ${account.full_name} berhasil disimpan.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Perubahan akun gagal disimpan.");
    } finally {
      setSavingId("");
    }
  }

  async function linkEmployee(account: Account) {
    const employeeId = selectedEmployee[account.id] || "";
    if (!employeeId) {
      setError("Pilih data karyawan terlebih dahulu.");
      return;
    }
    setSavingId(account.id); setError(""); setNotice("");
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase
        .from("user_profiles")
        .update({ employee_id: employeeId })
        .eq("id", account.id);
      if (updateError) throw updateError;
      setNotice(`Akun ${account.full_name} berhasil dihubungkan dengan data karyawan.`);
      setSelectedEmployee(current => ({ ...current, [account.id]: "" }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Hubungan akun dan karyawan gagal disimpan.");
    } finally {
      setSavingId("");
    }
  }

  async function unlinkEmployee(account: Account) {
    if (!account.employee_id) return;
    const confirmed = window.confirm(`Putuskan hubungan akun ${account.full_name} dengan data karyawan?`);
    if (!confirmed) return;
    setSavingId(account.id); setError(""); setNotice("");
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase
        .from("user_profiles")
        .update({ employee_id: null })
        .eq("id", account.id);
      if (updateError) throw updateError;
      setNotice(`Hubungan akun ${account.full_name} dengan data karyawan telah diputus.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Hubungan akun gagal diputus.");
    } finally {
      setSavingId("");
    }
  }

  const hrdCount = accounts.filter(a => a.role === "HRD" && a.is_active).length;
  const inactiveCount = accounts.filter(a => !a.is_active).length;

  if (loading) return <section aria-live="polite" className="space-y-5">
    <div className="overflow-hidden rounded-2xl border border-emerald-100 bg-gradient-to-r from-white via-emerald-50/70 to-white p-6 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-emerald-700"><ShieldCheck size={21} className="animate-pulse"/></div>
        <div className="min-w-0 flex-1"><p className="font-semibold text-slate-800">Menyiapkan Manajemen Akses</p><p className="mt-1 text-xs text-slate-500">Memeriksa hak akses dan mengambil data akun dengan aman...</p></div>
        <div className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-emerald-200 border-t-emerald-600"/>
      </div>
      <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-emerald-100"><div className="h-full w-1/3 animate-pulse rounded-full bg-emerald-500"/></div>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">{[1,2,3].map(item=><div key={item} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="h-3 w-28 animate-pulse rounded bg-slate-100"/><div className="mt-4 h-7 w-12 animate-pulse rounded bg-slate-100"/></div>)}</div>
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-5"><div className="h-4 w-36 animate-pulse rounded bg-slate-100"/><div className="mt-2 h-3 w-64 max-w-full animate-pulse rounded bg-slate-100"/></div>{[1,2].map(item=><div key={item} className="flex items-center gap-4 border-b border-slate-100 p-5"><div className="h-10 w-10 animate-pulse rounded-full bg-slate-100"/><div className="flex-1"><div className="h-3 w-40 animate-pulse rounded bg-slate-100"/><div className="mt-2 h-3 w-56 max-w-full animate-pulse rounded bg-slate-100"/></div><div className="hidden h-9 w-28 animate-pulse rounded-lg bg-slate-100 sm:block"/></div>)}</div>
  </section>;
  if (!isSuperAdmin) return <section className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"><LockKeyhole className="mb-2" size={20}/><b>Akses khusus Super Admin</b><p className="mt-1">{error || "Anda tidak memiliki izin untuk membuka halaman ini."}</p></section>;

  return <div className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">ADMINISTRATION</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Manajemen Akses</h1><p className="mt-2 text-sm text-slate-500">Kelola peran, status akun, dan hubungan akun dengan master karyawan. Menu ini hanya tersedia untuk Super Admin.</p></div>
      <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:border-emerald-300"><RefreshCw size={15}/> Muat ulang</button>
    </header>

    <div className="grid gap-3 sm:grid-cols-3">
      <Stat label="Total akun terdaftar" value={accounts.length} icon={<Users size={18}/>} />
      <Stat label="HRD aktif" value={hrdCount} icon={<UserCheck size={18}/>} />
      <Stat label="Akun nonaktif" value={inactiveCount} icon={<UserX size={18}/>} />
    </div>

    {error && <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={17} className="shrink-0"/>{error}</div>}
    {notice && <div role="status" className="flex gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17} className="shrink-0"/>{notice}</div>}

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 p-5"><h2 className="font-semibold text-slate-900">Daftar akun HRM</h2><p className="mt-1 text-xs text-slate-500">Hubungkan akun dengan master karyawan menggunakan NPK. Akun Super Admin boleh tidak dihubungkan. Akun Auth tanpa profil belum tampil di sini.</p></div>
      {accounts.length === 0 ? <div className="p-8 text-center text-sm text-slate-500">Belum ada profil pengguna.</div> : <div className="divide-y divide-slate-100">
        {accounts.map(account => <article key={account.id} className="space-y-4 p-5">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_180px_160px] lg:items-center">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate font-semibold text-slate-900">{account.full_name}</p>{account.id === currentUserId && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Akun Anda</span>}</div><p className="mt-1 break-all font-mono text-[11px] text-slate-400">{account.id}</p><p className="mt-1 text-xs text-slate-500">{account.employee_id ? "Terhubung ke data karyawan" : "Belum terhubung ke data karyawan"}</p></div>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">Peran akses</span><select value={account.role} disabled={savingId===account.id || account.id===currentUserId} onChange={e=>void updateAccount(account,{role:e.target.value as Account["role"]})} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800 disabled:bg-slate-100">{Object.entries(roleNames).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
            <div className="flex items-center justify-between gap-3 lg:block"><span className="mb-1 block text-xs font-medium text-slate-500">Status akun</span><button disabled={savingId===account.id || account.id===currentUserId} onClick={()=>void updateAccount(account,{is_active:!account.is_active})} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50 ${account.is_active ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "bg-rose-50 text-rose-700 hover:bg-rose-100"}`}>{savingId===account.id ? "Menyimpan..." : account.is_active ? "Aktif" : "Nonaktif"}</button></div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="text-xs font-semibold text-slate-700">Hubungan data karyawan</p><p className="mt-1 text-xs text-slate-500">{account.employee_id ? "Akun ini sudah memiliki tautan ke master karyawan." : account.role === "SUPER_ADMIN" ? "Super Admin boleh tidak terhubung ke data karyawan." : "Pilih karyawan aktif untuk menghubungkan akun ini."}</p></div>
              {account.employee_id ? <button type="button" disabled={savingId===account.id || account.id===currentUserId} onClick={()=>void unlinkEmployee(account)} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50"><Unlink size={14}/> Putuskan hubungan</button> : account.role === "SUPER_ADMIN" ? <span className="rounded-full bg-slate-200 px-3 py-1.5 text-xs text-slate-600">Opsional</span> : <div className="flex w-full flex-col gap-2 sm:flex-row">
                <select value={selectedEmployee[account.id] || ""} onChange={e=>setSelectedEmployee(current=>({...current,[account.id]:e.target.value}))} className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800">
                  <option value="">Pilih karyawan aktif (NPK — Nama)</option>
                  {employees.map(person=><option key={person.id} value={person.id}>{person.npk} — {person.full_name}{person.department_name ? ` · ${person.department_name}` : ""}</option>)}
                </select>
                <button type="button" disabled={savingId===account.id || !(selectedEmployee[account.id])} onClick={()=>void linkEmployee(account)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"><Link2 size={14}/> {savingId===account.id ? "Menyimpan..." : "Hubungkan"}</button>
              </div>}
            </div>
            {account.employee_id && <p className="mt-3 text-xs text-emerald-700">ID karyawan: {account.employee_id}</p>}
            {!account.employee_id && account.role !== "SUPER_ADMIN" && employees.length===0 && <p className="mt-2 text-xs text-amber-700">Tidak ada karyawan aktif yang belum terhubung. Periksa menu Data Karyawan.</p>}
          </div>
        </article>)}
      </div>}
    </section>

    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
      <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 shrink-0 text-amber-700" size={20}/><div><h3 className="font-semibold text-amber-950">Catatan pengelolaan akun baru</h3><p className="mt-1 text-sm leading-6 text-amber-900">Halaman ini mengelola peran dan status profil yang sudah ada. Pembuatan akun Auth baru membutuhkan undangan melalui sisi server Supabase yang aman; jangan menaruh service-role key di aplikasi browser.</p></div></div>
    </section>
  </div>;
}

function Stat({label,value,icon}:{label:string;value:number;icon:React.ReactNode}) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-3"><p className="text-xs text-slate-500">{label}</p><span className="text-emerald-700">{icon}</span></div><p className="mt-3 text-2xl font-semibold text-slate-900">{value}</p></section>;
}
