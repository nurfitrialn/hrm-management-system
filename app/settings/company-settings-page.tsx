"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Save, Plus, Trash2, ArrowLeft, CheckCircle2, MapPin, Phone, FileText, Settings2 } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";

type Company = {
  id: string; name: string; legalName: string; logoText: string; industry: string;
  foundedYear: string; logoUrl: string;
  headOfficeAddress: string; headOfficeCity: string; headOfficeProvince: string; headOfficePostalCode: string;
  plant1Address: string; plant1City: string; plant1Province: string; plant1PostalCode: string;
  plant2Address: string; plant2City: string; plant2Province: string; plant2PostalCode: string;
  phone: string; email: string; website: string;
  npwp: string; nib: string; deedNumber: string;
  timezone: string; currency: string; dateFormat: string; payrollCutoff: string; payrollPaymentDay: string;
  active: boolean;
};
type Tab = "general" | "locations" | "contact" | "legal" | "hr";

const STORAGE_KEY = "hrm-company-list-v1";
const ACTIVE_KEY = "hrm-active-company-v1";
const DEFAULT_COMPANY: Company = {
  id: "company-app", name: "PT Abdi Putra Pratama", legalName: "PT Abdi Putra Pratama",
  logoText: "APP", industry: "Manufaktur / Fabrikasi", foundedYear: "", logoUrl: "",
  headOfficeAddress: "", headOfficeCity: "Kabupaten Bekasi", headOfficeProvince: "Jawa Barat", headOfficePostalCode: "",
  plant1Address: "Kp. Babakan Rengas, Jl. Raya Pebayuran No. 30, Karangsegar, Pebayuran",
  plant1City: "Kabupaten Bekasi", plant1Province: "Jawa Barat", plant1PostalCode: "17710",
  plant2Address: "Jl. Raya Pebayuran, Kertasari, Pebayuran", plant2City: "Kabupaten Bekasi",
  plant2Province: "Jawa Barat", plant2PostalCode: "17710",
  phone: "", email: "", website: "", npwp: "", nib: "", deedNumber: "",
  timezone: "Asia/Jakarta", currency: "IDR", dateFormat: "DD/MM/YYYY",
  payrollCutoff: "29–28", payrollPaymentDay: "5", active: true
};
const tabs: { id: Tab; label: string; icon: typeof Building2 }[] = [
  { id: "general", label: "Identitas Umum", icon: Building2 },
  { id: "locations", label: "Alamat & Lokasi", icon: MapPin },
  { id: "contact", label: "Kontak", icon: Phone },
  { id: "legal", label: "Legalitas (Opsional)", icon: FileText },
  { id: "hr", label: "Pengaturan HR", icon: Settings2 }
];

function readCompanies(): Company[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [DEFAULT_COMPANY];
    const parsed = JSON.parse(raw) as Partial<Company>[];
    return Array.isArray(parsed) && parsed.length
      ? parsed.map(item => ({ ...DEFAULT_COMPANY, ...item }))
      : [DEFAULT_COMPANY];
  } catch { return [DEFAULT_COMPANY]; }
}

export default function CompanySettingsPage() {
  const [companies, setCompanies] = useState<Company[]>([DEFAULT_COMPANY]);
  const [activeId, setActiveId] = useState(DEFAULT_COMPANY.id);
  const [draft, setDraft] = useState<Company>(DEFAULT_COMPANY);
  const [tab, setTab] = useState<Tab>("general");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [canEdit, setCanEdit] = useState(false);
  const [resetScope,setResetScope] = useState({employees:false,attendance:false,leave:false,overtime:false,payroll:false,compensation:false,fingerprint:false});
  const [resetPhrase,setResetPhrase] = useState("");
  const [resetBusy,setResetBusy] = useState(false);
  const [resetResult,setResetResult] = useState("");
  const [resetPreview,setResetPreview] = useState("");
  const [previewBusy,setPreviewBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function loadSharedSettings() {
      try {
        const supabase = createClient();
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) throw new Error("Silakan masuk ke HRM terlebih dahulu.");
        const { data: profile, error: profileError } = await supabase
          .from("user_profiles").select("role,is_active").eq("id", auth.user.id).maybeSingle();
        if (profileError) throw profileError;
        if (!profile?.is_active) throw new Error("Akun HRM belum aktif.");
        const isSuperAdmin = profile.role === "SUPER_ADMIN";
        const { data, error: settingsError } = await supabase
          .from("company_settings").select("settings").eq("id", "default").maybeSingle();
        if (settingsError) throw settingsError;
        const stored = data?.settings as { companies?: Company[]; activeId?: string } | null;
        const legacy = !stored?.companies?.length ? readCompanies() : stored.companies;
        const saved = legacy.map(item => ({ ...DEFAULT_COMPANY, ...item }));
        const selected = stored?.activeId || saved[0].id;
        if (!mounted) return;
        setCanEdit(isSuperAdmin);
        setCompanies(saved); setActiveId(selected);
        setDraft(saved.find(company => company.id === selected) || saved[0]);
        if (!stored?.companies?.length && isSuperAdmin) {
          const { error: migrateError } = await supabase.from("company_settings").upsert({
            id: "default", settings: { companies: saved, activeId: selected }, updated_by: auth.user.id
          });
          if (migrateError) throw migrateError;
        }
        setNotice("Data perusahaan dimuat dari database bersama.");
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : "Data perusahaan gagal dimuat.");
      } finally { if (mounted) setLoading(false); }
    }
    loadSharedSettings();
    return () => { mounted = false; };
  }, []);

  async function runSelectedReset() {
    if (!canEdit) { setError("Hanya Super Admin yang dapat melakukan reset data."); return; }
    if (resetPhrase !== "RESET DATA PERCOBAAN PT APP") { setError("Frasa konfirmasi tidak sesuai."); return; }
    if (!Object.values(resetScope).some(Boolean)) { setError("Pilih minimal satu kelompok data."); return; }
    if (!window.confirm("PERINGATAN: Data yang dipilih akan dihapus permanen. Pastikan pilihan sudah benar. Lanjutkan?")) return;
    setResetBusy(true); setError(""); setNotice(""); setResetResult("");
    try {
      const db = createClient();
      const { data: auth, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Sesi login berakhir.");
      const { data: profile, error: profileError } = await db.from("user_profiles").select("role,is_active").eq("id",auth.user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.is_active || profile.role !== "SUPER_ADMIN") throw new Error("Akses ditolak. Hanya SUPER_ADMIN aktif.");
      const { data, error: rpcError } = await db.rpc("reset_hrm_test_data", {
        p_confirmation: resetPhrase,
        p_scope: resetScope
      });
      if (rpcError) throw new Error("Database menolak reset: " + rpcError.message + (rpcError.details ? " Detail: " + rpcError.details : "") + (rpcError.hint ? " Petunjuk: " + rpcError.hint : ""));
      setResetResult(JSON.stringify(data,null,2));
      setResetPhrase("");
      setNotice("Reset kelompok data terpilih berhasil dijalankan.");
      setResetPreview("");
      setResetScope({employees:false,attendance:false,leave:false,overtime:false,payroll:false,compensation:false,fingerprint:false});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset data gagal. Respons tidak diketahui dari server.");
    } finally { setResetBusy(false); }
  }


  async function previewSelectedReset() {
    if (!canEdit) { setError("Hanya Super Admin yang dapat melihat preview reset."); return; }
    if (!Object.values(resetScope).some(Boolean)) { setError("Pilih minimal satu kelompok data."); return; }
    setPreviewBusy(true); setError(""); setResetPreview("");
    try {
      const db = createClient();
      const { data, error: rpcError } = await db.rpc("preview_hrm_reset", { p_scope: resetScope });
      if (rpcError) throw rpcError;
      setResetPreview(JSON.stringify(data, null, 2));
      setNotice("Preview selesai. Periksa jumlah data sebelum menjalankan reset.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview reset gagal. Pastikan migration 030 sudah dijalankan di Supabase.");
    } finally { setPreviewBusy(false); }
  }

  function update<K extends keyof Company>(key: K, value: Company[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }
  function selectCompany(id: string) {
    const selected = companies.find(c => c.id === id);
    if (!selected) return;
    setActiveId(id); setDraft(selected);
    window.dispatchEvent(new Event("hrm-company-changed"));
    setNotice("Perusahaan dipilih."); setError("");
  }
  async function saveCompany() {
    if (!draft.name.trim() || !draft.logoText.trim() || !draft.industry.trim()) {
      setError("Nama tampilan, singkatan, dan jenis usaha wajib diisi.");
      setNotice(""); setTab("general"); return;
    }
    if (!canEdit) { setError("Hanya Super Admin yang dapat mengubah identitas perusahaan."); return; }
    try {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sesi login berakhir. Silakan masuk kembali.");
      const updated = companies.map(c => c.id === draft.id ? draft : c);
      const { error: saveError } = await supabase.from("company_settings").upsert({
        id: "default", settings: { companies: updated, activeId: draft.id }, updated_by: auth.user.id
      });
      if (saveError) throw saveError;
      setCompanies(updated); setActiveId(draft.id);
      window.dispatchEvent(new Event("hrm-company-changed"));
      setNotice("Identitas perusahaan tersimpan di database dan akan tersedia di HP maupun komputer."); setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "Identitas perusahaan gagal disimpan."); setNotice(""); }
  }
  async function addCompany() {
    const company: Company = { ...DEFAULT_COMPANY, id: `company-${Date.now()}`, name: "Perusahaan Baru",
      legalName: "", logoText: "HR", industry: "", headOfficeAddress: "", plant1Address: "", plant2Address: "" };
    const updated = [...companies, company];
    if (!canEdit) { setError("Hanya Super Admin yang dapat menambah perusahaan."); return; }
    setCompanies(updated); setDraft(company); setActiveId(company.id);
    setTab("general"); setNotice("Perusahaan baru ditambahkan. Simpan identitas untuk menyinkronkannya.");
  }
  async function deleteCompany(id: string) {
    if (companies.length === 1) { setError("Minimal harus ada satu identitas perusahaan."); return; }
    const updated = companies.filter(c => c.id !== id);
    if (!canEdit) { setError("Hanya Super Admin yang dapat menghapus perusahaan."); return; }
    try {
      const nextActiveId = activeId === id ? updated[0].id : activeId;
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sesi login berakhir. Silakan masuk kembali.");
      const { error: saveError } = await supabase.from("company_settings").upsert({
        id: "default", settings: { companies: updated, activeId: nextActiveId }, updated_by: auth.user.id
      });
      if (saveError) throw saveError;
      setCompanies(updated);
      if (activeId === id) { setActiveId(nextActiveId); setDraft(updated[0]); }
      setNotice("Perusahaan dihapus dari database bersama."); setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "Perusahaan gagal dihapus."); }
  }

  const field = (label: string, key: keyof Company, placeholder = "", optional = false) => (
    <label className="block" key={String(key)}>
      <span className="mb-1.5 block text-xs font-medium text-slate-600">{label}{optional && <span className="ml-1 font-normal text-slate-400">· Opsional</span>}</span>
      <input value={String(draft[key] ?? "")} disabled={!canEdit || loading} onChange={e => update(key, e.target.value as never)} placeholder={placeholder}
        className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600" />
    </label>
  );
  const heading = (title: string, desc: string) => <div className="mb-4"><h2 className="font-semibold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{desc}</p></div>;

  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <Sidebar userName="Pengaturan" userRole="Konfigurasi workspace" authenticated={false}/>
      <main className="min-h-screen px-4 py-6 sm:px-5 lg:pl-[304px] lg:pr-10">
        <div className="mx-auto max-w-5xl">
          <Link href="/" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-700"><ArrowLeft size={16}/> Kembali ke dashboard</Link>
          <div className="mb-6 flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><Building2 size={23}/></span><div><p className="text-[10px] font-semibold tracking-[0.16em] text-emerald-700">WORKSPACE CONFIGURATION</p><h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Identitas Perusahaan</h1><p className="mt-1 text-xs text-slate-500">Kelola identitas, lokasi, kontak, dan aturan dasar HR perusahaan.</p></div></div>

          <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-slate-900">Daftar perusahaan</h2><button onClick={addCompany} disabled={!canEdit || loading} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"><Plus size={13} className="mr-1 inline"/>Tambah</button></div>
            <div className="space-y-2">{companies.map(c=><div key={c.id} className={`flex items-center gap-2 rounded-xl border p-3 ${activeId===c.id?"border-emerald-300 bg-emerald-50":"border-slate-200"}`}><button onClick={()=>selectCompany(c.id)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold text-slate-800">{c.name}</span><span className="block text-xs text-slate-500">{c.industry || "Jenis usaha belum diisi"}</span></button>{companies.length>1 && <button aria-label="Hapus opsi perusahaan" onClick={()=>deleteCompany(c.id)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15}/></button>}</div>)}</div>
            <p className="mt-3 text-[11px] leading-5 text-slate-500">{loading ? "Memuat data perusahaan..." : "Data perusahaan tersimpan terpusat di Supabase dan dapat diakses lintas perangkat."} {!canEdit && !loading ? "Akun HRD hanya dapat melihat data ini." : ""}</p>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex gap-1 overflow-x-auto border-b border-slate-200 p-2">{tabs.map(item=>{const Icon=item.icon;return <button key={item.id} onClick={()=>setTab(item.id)} className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-medium ${tab===item.id?"bg-emerald-50 text-emerald-800":"text-slate-500 hover:bg-slate-50"}`}><Icon size={14}/>{item.label}</button>})}</div>
            <div className="p-4 sm:p-6">
              {tab==="general" && <>{heading("Identitas umum","Informasi utama yang tampil pada workspace HRM.")}<div className="grid gap-4 sm:grid-cols-2">{field("Nama tampilan perusahaan","name","PT Abdi Putra Pratama")}{field("Nama legal perusahaan","legalName","Nama legal (opsional)",true)}{field("Singkatan / logo teks","logoText","APP")}{field("Jenis usaha","industry","Manufaktur / Fabrikasi")}{field("Tahun berdiri","foundedYear","Contoh: 2010",true)}{field("URL logo perusahaan","logoUrl","https://...",true)}</div></>}
              {tab==="locations" && <>{heading("Alamat dan lokasi kerja","Lengkapi alamat kantor dan masing-masing plant. Kolom alamat boleh dilengkapi kemudian.")}<div className="space-y-5"><div><h3 className="mb-3 text-sm font-semibold text-emerald-800">Kantor pusat</h3><div className="grid gap-3 sm:grid-cols-2">{field("Alamat","headOfficeAddress","Alamat lengkap",true)}{field("Kota / Kabupaten","headOfficeCity","Kabupaten Bekasi",true)}{field("Provinsi","headOfficeProvince","Jawa Barat",true)}{field("Kode pos","headOfficePostalCode","Kode pos",true)}</div></div><div className="border-t border-slate-100 pt-4"><h3 className="mb-3 text-sm font-semibold text-emerald-800">Plant 1</h3><div className="grid gap-3 sm:grid-cols-2">{field("Alamat","plant1Address","Alamat lengkap",true)}{field("Kota / Kabupaten","plant1City","Kabupaten Bekasi",true)}{field("Provinsi","plant1Province","Jawa Barat",true)}{field("Kode pos","plant1PostalCode","17710",true)}</div></div><div className="border-t border-slate-100 pt-4"><h3 className="mb-3 text-sm font-semibold text-emerald-800">Plant 2</h3><div className="grid gap-3 sm:grid-cols-2">{field("Alamat","plant2Address","Alamat lengkap",true)}{field("Kota / Kabupaten","plant2City","Kabupaten Bekasi",true)}{field("Provinsi","plant2Province","Jawa Barat",true)}{field("Kode pos","plant2PostalCode","17710",true)}</div></div></div></>}
              {tab==="contact" && <>{heading("Kontak perusahaan","Kontak untuk dokumen dan komunikasi resmi.")}<div className="grid gap-4 sm:grid-cols-2">{field("Nomor telepon","phone","Nomor telepon",true)}{field("Email resmi","email","Email perusahaan",true)}{field("Website","website","https://...",true)}</div></>}
              {tab==="legal" && <>{heading("Informasi legalitas","Semua kolom pada bagian ini opsional dan boleh dikosongkan.")}<div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">Legalitas bukan persyaratan untuk menggunakan HRM. Isi hanya jika perusahaan ingin menyimpan informasi ini.</div><div className="grid gap-4 sm:grid-cols-2">{field("NPWP perusahaan","npwp","Nomor NPWP",true)}{field("NIB","nib","Nomor Induk Berusaha",true)}{field("Nomor akta perusahaan","deedNumber","Nomor akta",true)}</div></>}
              {tab==="hr" && <>{heading("Pengaturan HR","Nilai awal mengikuti aturan operasional HR PT APP.")}<div className="grid gap-4 sm:grid-cols-2">{field("Zona waktu","timezone","Asia/Jakarta")}{field("Mata uang","currency","IDR")}{field("Format tanggal","dateFormat","DD/MM/YYYY")}{field("Periode payroll","payrollCutoff","29–28")}{field("Tanggal pembayaran gaji","payrollPaymentDay","5")}</div><p className="mt-3 text-[11px] text-slate-400">Penerapan nilai ini pada perhitungan absensi dan payroll memerlukan integrasi di modul terkait.</p></>}
              {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</p>}
              {notice && <p role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs text-emerald-800"><CheckCircle2 size={15} className="mt-0.5 shrink-0"/>{notice}</p>}
              <div className="mt-6 flex justify-end border-t border-slate-100 pt-4"><button onClick={saveCompany} disabled={!canEdit || loading} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white hover:bg-[#124d37] sm:w-auto"><Save size={16}/> {canEdit ? "Simpan identitas" : "Hanya dapat dilihat"}</button></div>
            </div>
          </section>
          {canEdit && <section className="mt-5 rounded-2xl border border-rose-200 bg-white p-5 shadow-sm">
            <div className="flex items-start gap-3"><span className="rounded-xl bg-rose-50 p-2 text-rose-700"><Settings2 size={20}/></span><div><h2 className="font-semibold text-rose-900">Reset Data Percobaan</h2><p className="mt-1 text-xs leading-5 text-slate-600">Khusus Super Admin. Pilih kelompok data yang ingin dibersihkan. Akun, profil pengguna, struktur organisasi, shift, identitas perusahaan, kebijakan payroll, dan definisi komponen gaji tidak ikut dihapus.</p></div></div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {([
                ["employees","Data karyawan","Master data karyawan. Pastikan kelompok terkait yang memiliki relasi ikut dipilih."],
                ["attendance","Absensi & jadwal kerja","Absensi harian, jadwal kerja, import fingerprint, dan log scan."],
                ["leave","Cuti & izin","Permohonan cuti dan saldo cuti."],
                ["overtime","Lembur","Pengajuan dan catatan lembur."],
                ["payroll","Payroll percobaan","Periode, proses, detail, item, dan slip payroll. Payroll APPROVED/PAID/CLOSED dilindungi."],
                ["compensation","Kompensasi karyawan","Gaji dan komponen tunjangan/potongan yang ditetapkan per karyawan."],
                ["fingerprint","Pemetaan fingerprint","Hubungan ID mesin dengan karyawan."]
              ] as const).map(([key,label,desc])=><label key={key} className="flex cursor-pointer gap-3 rounded-xl border border-slate-200 p-3 hover:border-rose-300">
                <input type="checkbox" checked={resetScope[key]} onChange={e=>setResetScope(s=>({...s,[key]:e.target.checked}))} className="mt-1 h-4 w-4 accent-rose-700"/>
                <span><span className="block text-sm font-semibold text-slate-800">{label}</span><span className="mt-1 block text-[11px] leading-5 text-slate-500">{desc}</span></span>
              </label>)}
            </div>
            <div className="mt-4 rounded-xl bg-rose-50 p-4">
              <p className="text-xs font-semibold text-rose-900">Tindakan permanen dan tidak dapat dibatalkan.</p>
              <p className="mt-2 text-xs text-rose-800">Ketik frasa berikut untuk mengaktifkan tombol reset:</p>
              <p className="mt-1 font-mono text-sm font-bold text-rose-900">RESET DATA PERCOBAAN PT APP</p>
              <input value={resetPhrase} onChange={e=>setResetPhrase(e.target.value)} placeholder="Ketik frasa konfirmasi" className="mt-2 h-10 w-full rounded-lg border border-rose-200 bg-white px-3 text-sm"/>
              <div className="mt-3 flex flex-wrap gap-2"><button onClick={()=>void previewSelectedReset()} disabled={previewBusy||resetBusy||!Object.values(resetScope).some(Boolean)} className="h-10 rounded-xl border border-rose-300 bg-white px-4 text-sm font-semibold text-rose-800 disabled:opacity-40">{previewBusy?"Menghitung...":"Preview jumlah data"}</button><button onClick={()=>void runSelectedReset()} disabled={resetBusy||resetPhrase!=="RESET DATA PERCOBAAN PT APP"||!Object.values(resetScope).some(Boolean)||!resetPreview} className="h-10 rounded-xl bg-rose-700 px-4 text-sm font-semibold text-white disabled:opacity-40">{resetBusy?"Memproses reset...":"Jalankan Reset Data Terpilih"}</button></div>
              <p className="mt-2 text-[11px] leading-5 text-rose-800">Langkah wajib: pilih kelompok → Preview jumlah data → tinjau hasil → ketik frasa konfirmasi → jalankan reset.</p>
            </div>
            {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
            {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}
            {resetPreview && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="mb-2 text-xs font-semibold text-amber-900">Preview data yang akan diproses (belum dihapus)</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs text-amber-950">{resetPreview}</pre></div>}
            {resetResult && <pre className="mt-3 max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-emerald-200">{resetResult}</pre>}
          </section>}
          <section className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50 p-4"><h3 className="text-sm font-semibold text-emerald-900">Sinkronisasi perangkat</h3><p className="mt-1 text-xs leading-5 text-emerald-800">Identitas perusahaan dibaca dan disimpan di database Supabase. Perubahan yang disimpan Super Admin dapat dilihat pengguna berwenang dari HP maupun komputer setelah memuat ulang halaman.</p></section>
        </div>
      </main>
    </div>
  );
}
