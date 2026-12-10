"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Save, Plus, Trash2, ArrowLeft, CheckCircle2, MapPin, Phone, FileText, Settings2 } from "lucide-react";
import { Sidebar } from "@/components/sidebar";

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

  useEffect(() => {
    const saved = readCompanies();
    const selected = localStorage.getItem(ACTIVE_KEY) || saved[0].id;
    setCompanies(saved); setActiveId(selected);
    setDraft(saved.find(c => c.id === selected) || saved[0]);
  }, []);

  function update<K extends keyof Company>(key: K, value: Company[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }
  function selectCompany(id: string) {
    const selected = companies.find(c => c.id === id);
    if (!selected) return;
    setActiveId(id); setDraft(selected);
    localStorage.setItem(ACTIVE_KEY, id);
    window.dispatchEvent(new Event("hrm-company-changed"));
    setNotice("Identitas perusahaan dipilih pada browser ini."); setError("");
  }
  function saveCompany() {
    if (!draft.name.trim() || !draft.logoText.trim() || !draft.industry.trim()) {
      setError("Nama tampilan, singkatan, dan jenis usaha wajib diisi.");
      setNotice(""); setTab("general"); return;
    }
    const updated = companies.map(c => c.id === draft.id ? draft : c);
    setCompanies(updated); localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    localStorage.setItem(ACTIVE_KEY, draft.id);
    window.dispatchEvent(new Event("hrm-company-changed"));
    setActiveId(draft.id); setNotice("Identitas perusahaan berhasil disimpan pada browser ini."); setError("");
  }
  function addCompany() {
    const company: Company = { ...DEFAULT_COMPANY, id: `company-${Date.now()}`, name: "Perusahaan Baru",
      legalName: "", logoText: "HR", industry: "", headOfficeAddress: "", plant1Address: "", plant2Address: "" };
    const updated = [...companies, company];
    setCompanies(updated); setDraft(company); setActiveId(company.id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated)); localStorage.setItem(ACTIVE_KEY, company.id);
    window.dispatchEvent(new Event("hrm-company-changed"));
    setTab("general"); setNotice("Perusahaan baru ditambahkan. Lengkapi identitas lalu simpan.");
  }
  function deleteCompany(id: string) {
    if (companies.length === 1) { setError("Minimal harus ada satu identitas perusahaan."); return; }
    const updated = companies.filter(c => c.id !== id);
    setCompanies(updated); localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    if (activeId === id) {
      setActiveId(updated[0].id); setDraft(updated[0]); localStorage.setItem(ACTIVE_KEY, updated[0].id);
      window.dispatchEvent(new Event("hrm-company-changed"));
    }
    setNotice("Opsi perusahaan dihapus dari daftar browser ini. Data database tidak dihapus."); setError("");
  }

  const field = (label: string, key: keyof Company, placeholder = "", optional = false) => (
    <label className="block" key={String(key)}>
      <span className="mb-1.5 block text-xs font-medium text-slate-600">{label}{optional && <span className="ml-1 font-normal text-slate-400">· Opsional</span>}</span>
      <input value={String(draft[key] ?? "")} onChange={e => update(key, e.target.value as never)} placeholder={placeholder}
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
            <div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-slate-900">Daftar perusahaan</h2><button onClick={addCompany} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white"><Plus size={13} className="mr-1 inline"/>Tambah</button></div>
            <div className="space-y-2">{companies.map(c=><div key={c.id} className={`flex items-center gap-2 rounded-xl border p-3 ${activeId===c.id?"border-emerald-300 bg-emerald-50":"border-slate-200"}`}><button onClick={()=>selectCompany(c.id)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold text-slate-800">{c.name}</span><span className="block text-xs text-slate-500">{c.industry || "Jenis usaha belum diisi"}</span></button>{companies.length>1 && <button aria-label="Hapus opsi perusahaan" onClick={()=>deleteCompany(c.id)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15}/></button>}</div>)}</div>
            <p className="mt-3 text-[11px] leading-5 text-slate-400">Daftar perusahaan masih tersimpan di browser perangkat ini, belum menjadi data bersama di Supabase.</p>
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
              <div className="mt-6 flex justify-end border-t border-slate-100 pt-4"><button onClick={saveCompany} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white hover:bg-[#124d37] sm:w-auto"><Save size={16}/> Simpan identitas</button></div>
            </div>
          </section>
          <section className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4"><h3 className="text-sm font-semibold text-amber-900">Catatan penyimpanan</h3><p className="mt-1 text-xs leading-5 text-amber-800">Saat ini perubahan masih disimpan pada browser perangkat ini. Agar identitas dan alamat digunakan bersama oleh semua pengguna, perlu tahap integrasi Supabase dan pembatasan perubahan khusus Super Admin.</p></section>
        </div>
      </main>
    </div>
  );
}
