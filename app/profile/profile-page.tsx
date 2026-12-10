"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, UserCircle2, Mail, ShieldCheck, BriefcaseBusiness,
  Building2, CalendarDays, Phone, BadgeCheck, RefreshCw, KeyRound
} from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";

type Profile = {
  full_name: string;
  role: string;
  is_active: boolean;
  employee_id: string | null;
};
type Employee = {
  npk: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  employment_status: string;
  employment_type: string | null;
  join_date: string;
  department_name: string | null;
  position_name: string | null;
};

const roleLabels: Record<string,string> = {
  SUPER_ADMIN: "Super Administrator",
  ADMIN: "Administrator",
  HRD: "Human Resources (HRD)",
  FINANCE: "Finance",
  MANAGER: "Manager",
  EMPLOYEE: "Karyawan"
};
const statusLabels: Record<string,string> = {
  ACTIVE: "Aktif",
  INACTIVE: "Tidak aktif",
  RESIGNED: "Mengundurkan diri",
  CONTRACT_ENDED: "Kontrak berakhir"
};

export default function ProfilePage() {
  const [profile,setProfile] = useState<Profile|null>(null);
  const [employee,setEmployee] = useState<Employee|null>(null);
  const [email,setEmail] = useState("");
  const [userId,setUserId] = useState("");
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");

  async function loadProfile() {
    setLoading(true);
    setError("");
    try {
      const supabase = createClient();
      // In static GitHub Pages, recover the persisted browser session first.
      // getSession reads local storage; getUser then validates it with Auth.
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const sessionUser = sessionData.session?.user;
      if (!sessionUser) {
        setProfile(null);
        setEmployee(null);
        setEmail("");
        setUserId("");
        setError("Sesi login tidak ditemukan di browser ini. Silakan masuk kembali melalui halaman login.");
        return;
      }
      const {data:{user},error:authError} = await supabase.auth.getUser();
      if(authError) throw authError;
      if (!user) throw new Error("Sesi ditemukan tetapi tidak dapat diverifikasi. Silakan masuk kembali.");
      if(!user) {
        setProfile(null);
        setEmployee(null);
        setError("Anda belum masuk. Silakan masuk untuk melihat profil akun.");
        return;
      }
      setEmail(user.email || "");
      setUserId(user.id);
      const {data:account,error:profileError} = await supabase
        .from("user_profiles")
        .select("full_name,role,is_active,employee_id")
        .eq("id",user.id)
        .maybeSingle();
      if(profileError) {
        throw new Error(`Gagal membaca profil HRM dari Supabase. ${profileError.message} (kode ${profileError.code || "tanpa kode"}).`);
      }
      if(!account) {
        setProfile(null);
        setEmployee(null);
        setError("Akun berhasil masuk, tetapi profil HRM belum dibuat. Hubungi administrator untuk menetapkan nama, peran, dan status akun.");
        return;
      }
      setProfile(account as Profile);
      if(account.employee_id) {
        const {data:person,error:employeeError} = await supabase
          .from("employees")
          .select("npk,full_name,email,phone,employment_status,employment_type,join_date,departments(name),positions(name)")
          .eq("id",account.employee_id)
          .maybeSingle();
        if(employeeError) throw employeeError;
        if(person) {
          const department = Array.isArray(person.departments) ? person.departments[0]?.name : null;
          const position = Array.isArray(person.positions) ? person.positions[0]?.name : null;
          setEmployee({
            npk:person.npk,full_name:person.full_name,email:person.email,phone:person.phone,
            employment_status:person.employment_status,employment_type:person.employment_type,
            join_date:person.join_date,department_name:department||null,position_name:position||null
          });
        } else setEmployee(null);
      } else setEmployee(null);
    } catch(err) {
      const toText = (value: unknown): string => {
        if (value === null || value === undefined) return "";
        if (typeof value === "string") return value;
        if (typeof value === "number" || typeof value === "boolean") return String(value);
        if (value instanceof Error) return value.message || value.name;
        try { return JSON.stringify(value); } catch { return String(value); }
      };
      const dbError = err as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
      const detail = [
        toText(dbError?.message),
        dbError?.code ? `Kode: ${toText(dbError.code)}` : "",
        toText(dbError?.details),
        dbError?.hint ? `Petunjuk: ${toText(dbError.hint)}` : ""
      ].filter(Boolean).join(" — ");
      setError(detail || toText(err) || "Profil gagal dimuat. Periksa koneksi akun dan database Supabase.");
      console.error("[HRM profile] gagal memuat profil:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(()=>{ void loadProfile(); },[]);

  const role = profile ? roleLabels[profile.role] || profile.role : "Belum ditetapkan";
  const createdAt = "Informasi tanggal pembuatan akun tidak tersedia melalui profil HRM.";

  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <Sidebar userName={profile?.full_name || "Profil Pengguna"} userRole={role} authenticated={!!profile}/>
      <main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10">
        <div className="mx-auto max-w-5xl">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <Link href="/" className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-700"><ArrowLeft size={16}/> Kembali ke dashboard</Link>
            <button onClick={()=>void loadProfile()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:border-emerald-300 disabled:opacity-50"><RefreshCw size={15}/> Muat ulang</button>
          </div>

          <header className="mb-7">
            <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">ACCOUNT & ACCESS</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Profil Pengguna</h1>
            <p className="mt-2 text-sm text-slate-500">Informasi identitas akun, hak akses, dan data karyawan yang terhubung.</p>
          </header>

          {loading ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Memuat informasi profil...</section>
          ) : error ? (
            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              <p className="font-semibold">Profil belum dapat ditampilkan</p>
              <p className="mt-1 leading-6">{error}</p>
              {!profile && <Link href="/login/" className="mt-4 inline-flex rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white">Masuk ke HRM</Link>}
            </section>
          ) : profile ? (
            <div className="space-y-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <div className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><UserCircle2 size={42}/></div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-2xl font-semibold text-slate-900">{profile.full_name}</h2>
                    <p className="mt-1 text-sm text-slate-500">{role}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${profile.is_active ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}><span className={`h-1.5 w-1.5 rounded-full ${profile.is_active ? "bg-emerald-500" : "bg-rose-500"}`}/>{profile.is_active ? "Akun aktif" : "Akun tidak aktif"}</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600"><BadgeCheck size={13}/> Profil HRM terdaftar</span>
                    </div>
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-5"><h3 className="font-semibold text-slate-900">Informasi Akun</h3><p className="mt-1 text-xs text-slate-500">Identitas yang digunakan untuk masuk ke sistem HRM.</p></div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Info icon={<Mail size={17}/>} label="Email akun" value={email || "Tidak tersedia"}/>
                  <Info icon={<ShieldCheck size={17}/>} label="Peran akses" value={role}/>
                  <Info icon={<KeyRound size={17}/>} label="ID akun" value={userId} mono/>
                  <Info icon={<BadgeCheck size={17}/>} label="Status akun" value={profile.is_active ? "Aktif — dapat menggunakan akses sesuai peran" : "Tidak aktif — akses dinonaktifkan"}/>
                </div>
                <p className="mt-4 text-xs leading-5 text-slate-400">Password tidak ditampilkan pada halaman profil. Gunakan proses lupa password pada halaman login untuk mengubahnya.</p>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-5"><h3 className="font-semibold text-slate-900">Data Karyawan Terhubung</h3><p className="mt-1 text-xs text-slate-500">Data ini muncul apabila administrator menghubungkan akun dengan master karyawan.</p></div>
                {employee ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Info icon={<BadgeCheck size={17}/>} label="NPK" value={employee.npk}/>
                    <Info icon={<BriefcaseBusiness size={17}/>} label="Nama karyawan" value={employee.full_name}/>
                    <Info icon={<Building2 size={17}/>} label="Departemen" value={employee.department_name || "Belum ditentukan"}/>
                    <Info icon={<BriefcaseBusiness size={17}/>} label="Jabatan" value={employee.position_name || "Belum ditentukan"}/>
                    <Info icon={<Phone size={17}/>} label="Nomor telepon" value={employee.phone || "Belum diisi"}/>
                    <Info icon={<CalendarDays size={17}/>} label="Tanggal masuk" value={employee.join_date}/>
                    <Info icon={<ShieldCheck size={17}/>} label="Status kerja" value={statusLabels[employee.employment_status] || employee.employment_status}/>
                    <Info icon={<BriefcaseBusiness size={17}/>} label="Jenis penggajian" value={employee.employment_type === "DAILY" ? "Harian" : employee.employment_type === "MONTHLY" ? "Bulanan" : employee.employment_type || "Belum ditentukan"}/>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-600">
                    Akun ini belum terhubung dengan data karyawan. Hubungi administrator HRM untuk menghubungkan NPK yang sesuai.
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <h3 className="font-semibold text-slate-900">Pengelolaan Akun</h3>
                <p className="mt-1 text-sm text-slate-500">Pengaturan akun dan sesi dapat diakses melalui menu akun pada sidebar.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href="/settings/" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:border-emerald-400">Buka Pengaturan</Link>
                  <Link href="/login/" className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">Ke halaman login</Link>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}

function Info({icon,label,value,mono=false}:{icon:React.ReactNode;label:string;value:string;mono?:boolean}) {
  return <div className="min-w-0 rounded-xl bg-slate-50 p-4">
    <div className="flex items-center gap-2 text-xs text-slate-500">{icon}{label}</div>
    <p className={`mt-2 break-words text-sm font-medium text-slate-800 ${mono ? "font-mono text-xs" : ""}`}>{value}</p>
  </div>;
}
