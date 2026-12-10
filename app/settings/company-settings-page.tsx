"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Building2, Save, Plus, Trash2, ArrowLeft, CheckCircle2, Clock3 } from "lucide-react";
import { Sidebar } from "@/components/sidebar";

type Company = { id: string; name: string; legalName: string; logoText: string; industry: string; active: boolean };

const STORAGE_KEY = "hrm-company-list-v1";
const ACTIVE_KEY = "hrm-active-company-v1";
const DEFAULT_COMPANY: Company = {
  id: "company-app",
  name: "PT Abdi Putra Pratama",
  legalName: "PT Abdi Putra Pratama",
  logoText: "APP",
  industry: "Manufaktur / Fabrikasi",
  active: true
};

function readCompanies(): Company[] {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (!value) return [DEFAULT_COMPANY];
    const parsed = JSON.parse(value) as Company[];
    return Array.isArray(parsed) && parsed.length ? parsed : [DEFAULT_COMPANY];
  } catch {
    return [DEFAULT_COMPANY];
  }
}

export default function CompanySettingsPage() {
  const [companies, setCompanies] = useState<Company[]>([DEFAULT_COMPANY]);
  const [activeId, setActiveId] = useState(DEFAULT_COMPANY.id);
  const [draft, setDraft] = useState<Company>(DEFAULT_COMPANY);
  const [notice, setNotice] = useState("");
  const router = useRouter();

  useEffect(() => {
    const saved = readCompanies();
    const selected = localStorage.getItem(ACTIVE_KEY) || saved[0].id;
    setCompanies(saved);
    setActiveId(selected);
    setDraft(saved.find(company => company.id === selected) || saved[0]);
  }, []);

  function selectCompany(id: string) {
    const selected = companies.find(company => company.id === id);
    if (!selected) return;
    setActiveId(id);
    setDraft(selected);
    localStorage.setItem(ACTIVE_KEY, id);
    window.dispatchEvent(new Event("hrm-company-changed"));
    setNotice("Identitas perusahaan aktif telah dipilih pada browser ini.");
  }

  function saveCompany() {
    if (!draft.name.trim() || !draft.legalName.trim()) {
      setNotice("Nama tampilan dan nama legal perusahaan wajib diisi.");
      return;
    }
    const updated = companies.map(company => company.id === draft.id ? draft : company);
    setCompanies(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    localStorage.setItem(ACTIVE_KEY, draft.id);
    window.dispatchEvent(new Event("hrm-company-changed"));
    setActiveId(draft.id);
    setNotice("Identitas perusahaan berhasil disimpan pada browser ini.");
  }

  function addCompany() {
    const company: Company = {
      id: `company-${Date.now()}`,
      name: "Perusahaan Baru",
      legalName: "Nama Legal Perusahaan",
      logoText: "HR",
      industry: "",
      active: true
    };
    const updated = [...companies, company];
    setCompanies(updated);
    setDraft(company);
    setActiveId(company.id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    localStorage.setItem(ACTIVE_KEY, company.id);
    window.dispatchEvent(new Event("hrm-company-changed"));
    setNotice("Opsi perusahaan baru ditambahkan. Lengkapi identitasnya lalu simpan.");
  }

  function deleteCompany(id: string) {
    if (companies.length === 1) {
      setNotice("Minimal harus ada satu identitas perusahaan.");
      return;
    }
    const updated = companies.filter(company => company.id !== id);
    setCompanies(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    if (activeId === id) {
      setActiveId(updated[0].id);
      setDraft(updated[0]);
      localStorage.setItem(ACTIVE_KEY, updated[0].id);
      window.dispatchEvent(new Event("hrm-company-changed"));
    }
    setNotice("Opsi perusahaan dihapus dari daftar browser ini. Data database tidak dihapus.");
  }

  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <Sidebar userName="Pengaturan" userRole="Konfigurasi workspace" authenticated={false}/>
      <main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10">
        <div className="mx-auto max-w-5xl">
          <Link href="/" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-700"><ArrowLeft size={16}/> Kembali ke dashboard</Link>
          <div className="mb-5"><Link href="/settings/system" className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"><Clock3 size={16}/> Informasi Sistem</Link></div>
          <div className="mb-7 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><Building2 size={24}/></span><div><p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">WORKSPACE CONFIGURATION</p><h1 className="text-3xl font-semibold tracking-tight text-slate-900">Identitas Perusahaan</h1><p className="mt-1 text-sm text-slate-500">Pilih dan atur nama perusahaan untuk tampilan workspace HRM.</p></div></div>

          <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold text-slate-900">Daftar perusahaan</h2><button onClick={addCompany} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"><Plus size={14}/> Tambah</button></div>
              <div className="space-y-2">
                {companies.map(company=><div key={company.id} className={`flex items-center gap-2 rounded-xl border p-3 ${activeId===company.id?"border-emerald-300 bg-emerald-50":"border-slate-200"}`}><button onClick={()=>selectCompany(company.id)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold text-slate-800">{company.name}</span><span className="mt-0.5 block text-xs text-slate-500">{company.industry || "Jenis usaha belum diisi"}</span></button><button aria-label="Hapus opsi perusahaan" onClick={()=>deleteCompany(company.id)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15}/></button></div>)}
              </div>
              <p className="mt-4 text-xs leading-5 text-slate-400">Daftar ini saat ini disimpan di browser yang digunakan. Belum menjadi sistem multi-tenant bersama.</p>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-5 font-semibold text-slate-900">Detail identitas</h2>
              <div className="space-y-4">
                <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Nama tampilan perusahaan</span><input value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-emerald-600"/></label>
                <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Nama legal perusahaan</span><input value={draft.legalName} onChange={e=>setDraft({...draft,legalName:e.target.value})} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-emerald-600"/></label>
                <div className="grid gap-4 sm:grid-cols-2"><label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Singkatan / logo teks</span><input value={draft.logoText} onChange={e=>setDraft({...draft,logoText:e.target.value})} maxLength={5} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-emerald-600"/></label><label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-600">Jenis usaha</span><input value={draft.industry} onChange={e=>setDraft({...draft,industry:e.target.value})} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-emerald-600"/></label></div>
                <button onClick={saveCompany} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#176044] text-sm font-semibold text-white hover:bg-[#124d37]"><Save size={16}/> Simpan identitas</button>
                {notice && <p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs leading-5 text-emerald-800"><CheckCircle2 size={15} className="mt-0.5 shrink-0"/>{notice}</p>}
              </div>
            </section>
          </div>

          <section className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5"><h3 className="font-semibold text-amber-900">Catatan produk & lisensi</h3><p className="mt-1 text-sm leading-6 text-amber-800">Pengaturan ini baru mengubah identitas tampilan pada browser. Untuk menjual atau mengalihkan HRM kepada perusahaan lain secara aman, tahap berikutnya perlu membuat pemisahan data per perusahaan (tenant_id), pengaturan administrator per tenant, dan lisensi/aktivasi produk. Jangan masukkan data perusahaan lain ke database yang sama sebelum pemisahan tenant dan kebijakan RLS selesai.</p></section>
        </div>
      </main>
    </div>
  );
}
