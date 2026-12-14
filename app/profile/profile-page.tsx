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
  avatar_path: string | null;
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
  const [avatarUrl,setAvatarUrl] = useState<string | null>(null);
  const [uploadingAvatar,setUploadingAvatar] = useState(false);
  const [avatarMessage,setAvatarMessage] = useState("");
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
        .select("full_name,role,is_active,employee_id,avatar_path")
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
      if (account.avatar_path) {
        const { data: signedAvatar, error: avatarError } = await supabase.storage
          .from("profile-photos")
          .createSignedUrl(account.avatar_path, 60 * 60);
        if (avatarError) console.warn("[HRM profile] foto profil tidak dapat dimuat:", avatarError.message);
        setAvatarUrl(signedAvatar?.signedUrl || null);
      } else {
        setAvatarUrl(null);
      }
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

  async function handleAvatarChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !userId) return;
    setAvatarMessage("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setAvatarMessage("Gunakan foto JPG, PNG, atau WEBP.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarMessage("Ukuran foto maksimal 2 MB.");
      return;
    }
    setUploadingAvatar(true);
    try {
      const supabase = createClient();
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${userId}/avatar.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("profile-photos")
        .upload(path, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
      if (uploadError) throw uploadError;

      const { error: updateError } = await supabase
        .from("user_profiles")
        .update({ avatar_path: path })
        .eq("id", userId);
      if (updateError) {
        await supabase.storage.from("profile-photos").remove([path]);
        throw updateError;
      }

      const { data: signedAvatar, error: signedError } = await supabase.storage
        .from("profile-photos")
        .createSignedUrl(path, 60 * 60);
      if (signedError) throw signedError;
      setAvatarUrl(signedAvatar.signedUrl);
      setProfile(current => current ? { ...current, avatar_path: path } : current);
      setAvatarMessage("Foto profil berhasil diperbarui.");
      window.dispatchEvent(new Event("hrm-profile-updated"));
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : "Foto profil gagal disimpan.";
      setAvatarMessage(`Gagal menyimpan foto profil: ${message}`);
      console.error("[HRM profile] upload foto gagal:", uploadError);
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleRemoveAvatar() {
    if (!userId || !profile?.avatar_path || uploadingAvatar) return;
    const confirmed = window.confirm("Hapus foto profil saat ini?");
    if (!confirmed) return;
    setUploadingAvatar(true);
    setAvatarMessage("");
    try {
      const supabase = createClient();
      const oldPath = profile.avatar_path;
      const { error: updateError } = await supabase
        .from("user_profiles")
        .update({ avatar_path: null })
        .eq("id", userId);
      if (updateError) throw updateError;
      const { error: deleteError } = await supabase.storage.from("profile-photos").remove([oldPath]);
      if (deleteError) console.warn("[HRM profile] file foto lama tidak terhapus:", deleteError.message);
      setAvatarUrl(null);
      setProfile(current => current ? { ...current, avatar_path: null } : current);
      setAvatarMessage("Foto profil telah dihapus.");
      window.dispatchEvent(new Event("hrm-profile-updated"));
    } catch (removeError) {
      const message = removeError instanceof Error ? removeError.message : "Foto profil gagal dihapus.";
      setAvatarMessage(`Gagal menghapus foto profil: ${message}`);
    } finally {
      setUploadingAvatar(false);
    }
  }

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
                  <div className="relative h-20 w-20 shrink-0">
                    <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-2xl bg-emerald-50 text-emerald-700">
                      {avatarUrl ? <img src={avatarUrl} alt="Foto profil pengguna" className="h-full w-full object-cover"/> : <UserCircle2 size={42}/>}
                    </div>
                    <label htmlFor="profile-photo-upload" title="Unggah foto profil" className="absolute -bottom-2 -right-2 grid h-8 w-8 cursor-pointer place-items-center rounded-full border-2 border-white bg-emerald-700 text-white shadow hover:bg-emerald-800">
                      <UserCircle2 size={15}/>
                    </label>
                    <input id="profile-photo-upload" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handleAvatarChange} disabled={uploadingAvatar}/>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-2xl font-semibold text-slate-900">{profile.full_name}</h2>
                    <p className="mt-1 text-sm text-slate-500">{role}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label htmlFor="profile-photo-upload" className="cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-emerald-400 hover:text-emerald-700">
                        {uploadingAvatar ? "Mengunggah..." : avatarUrl ? "Ganti foto" : "Unggah foto"}
                      </label>
                      {avatarUrl && <button type="button" onClick={()=>void handleRemoveAvatar()} disabled={uploadingAvatar} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50">Hapus foto</button>}
                    </div>
                    <p className="mt-2 text-xs text-slate-400">JPG, PNG, atau WEBP. Maksimal 2 MB.</p>
                    {avatarMessage && <p role="status" className="mt-2 text-xs text-slate-600">{avatarMessage}</p>}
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
