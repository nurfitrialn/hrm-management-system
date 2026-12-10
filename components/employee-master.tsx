"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  Search, Plus, RefreshCw, Pencil, X, Save, Users, UserCheck,
  UserX, FileSpreadsheet, Download, AlertCircle, CheckCircle2
} from "lucide-react";

type Employee = {
  id: string; npk: string; full_name: string; email: string | null; phone: string | null;
  department_id: string | null; position_id: string | null; employment_type: string | null;
  employment_status: "ACTIVE"|"INACTIVE"|"RESIGNED"|"CONTRACT_ENDED";
  join_date: string; end_date: string | null;
  departments?: { name: string }[] | null; positions?: { name: string }[] | null;
};
type Lookup = { id: string; name: string };
type Draft = {
  npk:string; full_name:string; email:string; phone:string; department_id:string;
  position_id:string; employment_type:string; employment_status:Employee["employment_status"];
  join_date:string; end_date:string;
};
const emptyDraft=():Draft=>({npk:"",full_name:"",email:"",phone:"",department_id:"",position_id:"",employment_type:"DAILY",employment_status:"ACTIVE",join_date:new Date().toISOString().slice(0,10),end_date:""});
const statusLabels:Record<Employee["employment_status"],string>={ACTIVE:"Aktif",INACTIVE:"Tidak Aktif",RESIGNED:"Resign",CONTRACT_ENDED:"Kontrak Berakhir"};

export function EmployeeMaster() {
  const [rows,setRows]=useState<Employee[]>([]);
  const [departments,setDepartments]=useState<Lookup[]>([]);
  const [positions,setPositions]=useState<Lookup[]>([]);
  const [search,setSearch]=useState("");
  const [statusFilter,setStatusFilter]=useState("ALL");
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [modal,setModal]=useState(false);
  const [saving,setSaving]=useState(false);
  const [editingId,setEditingId]=useState<string|null>(null);
  const [draft,setDraft]=useState<Draft>(emptyDraft());

  async function load() {
    setLoading(true);setError("");setNotice("");
    try {
      const supabase=createClient();
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError) throw authError;
      if(!user) {setRows([]);setError("Silakan masuk menggunakan akun HRD/Admin untuk mengakses data karyawan.");return;}
      const {data:profile,error:profileError}=await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError) throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","ADMIN","HRD"].includes(profile.role)){setRows([]);setError("Akses ditolak. Menu Data Karyawan hanya dapat dikelola oleh Super Admin, Admin, atau HRD.");return;}
      const [employeesResult,departmentsResult,positionsResult]=await Promise.all([
        supabase.from("employees").select("id,npk,full_name,email,phone,department_id,position_id,employment_type,employment_status,join_date,end_date,departments(name),positions(name)").order("full_name"),
        supabase.from("departments").select("id,name").eq("is_active",true).order("name"),
        supabase.from("positions").select("id,name").eq("is_active",true).order("name")
      ]);
      if(employeesResult.error) throw employeesResult.error;
      if(departmentsResult.error) throw departmentsResult.error;
      if(positionsResult.error) throw positionsResult.error;
      setRows((employeesResult.data||[]) as Employee[]);
      setDepartments(departmentsResult.data||[]);
      setPositions(positionsResult.data||[]);
    } catch(e) {
      setError(e instanceof Error?e.message:"Data karyawan gagal dimuat.");
    } finally {setLoading(false);}
  }

  useEffect(()=>{void load();},[]);

  const filtered=useMemo(()=>rows.filter(row=>{
    const q=search.trim().toLowerCase();
    const matchSearch=!q||[row.npk,row.full_name,row.email||"",row.phone||"",row.departments?.[0]?.name||"",row.positions?.[0]?.name||""].some(v=>v.toLowerCase().includes(q));
    return matchSearch&&(statusFilter==="ALL"||row.employment_status===statusFilter);
  }),[rows,search,statusFilter]);

  function openNew(){setEditingId(null);setDraft(emptyDraft());setNotice("");setModal(true);}
  function openEdit(row:Employee){setEditingId(row.id);setDraft({npk:row.npk,full_name:row.full_name,email:row.email||"",phone:row.phone||"",department_id:row.department_id||"",position_id:row.position_id||"",employment_type:row.employment_type||"DAILY",employment_status:row.employment_status,join_date:row.join_date,end_date:row.end_date||""});setNotice("");setModal(true);}

  async function save() {
    if(!draft.npk.trim()||!draft.full_name.trim()||!draft.join_date){setNotice("NPK, nama lengkap, dan tanggal masuk wajib diisi.");return;}
    if(["RESIGNED","CONTRACT_ENDED","INACTIVE"].includes(draft.employment_status)&&!draft.end_date){setNotice("Tanggal akhir kerja wajib diisi untuk status nonaktif.");return;}
    if(draft.end_date&&draft.end_date<draft.join_date){setNotice("Tanggal akhir kerja tidak boleh sebelum tanggal masuk.");return;}
    setSaving(true);setNotice("");
    try{
      const supabase=createClient();
      const payload={
        npk:draft.npk.trim().toUpperCase(),full_name:draft.full_name.trim(),
        email:draft.email.trim()||null,phone:draft.phone.trim()||null,
        department_id:draft.department_id||null,position_id:draft.position_id||null,
        employment_type:draft.employment_type||null,employment_status:draft.employment_status,
        join_date:draft.join_date,end_date:draft.end_date||null,updated_at:new Date().toISOString()
      };
      const result=editingId?await supabase.from("employees").update(payload).eq("id",editingId):await supabase.from("employees").insert(payload);
      if(result.error) throw result.error;
      setModal(false);setNotice(editingId?"Data karyawan berhasil diperbarui.":"Karyawan berhasil ditambahkan.");
      await load();
    }catch(e){setNotice(e instanceof Error?e.message:"Data gagal disimpan.");}
    finally{setSaving(false);}
  }

  function exportCsv(){
    const header=["NPK","Nama Lengkap","Email","Telepon","Departemen","Jabatan","Jenis Penggajian","Status","Tanggal Masuk","Tanggal Akhir"];
    const lines=filtered.map(r=>[r.npk,r.full_name,r.email||"",r.phone||"",r.departments?.[0]?.name||"",r.positions?.[0]?.name||"",r.employment_type||"",statusLabels[r.employment_status],r.join_date,r.end_date||""].map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(","));
    const csv="\uFEFF"+[header.join(","),...lines].join("\r\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="data-karyawan.csv";a.click();URL.revokeObjectURL(url);
  }

  const activeCount=rows.filter(r=>r.employment_status==="ACTIVE").length;
  const inactiveCount=rows.length-activeCount;
  const field="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-600";
  const label="block text-xs font-medium text-slate-600";

  return <div className="space-y-6">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">PEOPLE MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Data Karyawan</h1><p className="mt-2 text-sm text-slate-500">Kelola master data, status kerja, dan informasi dasar karyawan.</p></div><div className="flex flex-wrap gap-2"><button onClick={exportCsv} disabled={!filtered.length} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 disabled:opacity-40"><Download size={16}/> Ekspor CSV</button><button onClick={openNew} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white hover:bg-[#124d37]"><Plus size={16}/> Tambah Karyawan</button></div></div>

    <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500"><Users size={17}/> Total Karyawan</div><p className="mt-2 text-2xl font-semibold text-slate-900">{loading?"—":rows.length}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-emerald-700"><UserCheck size={17}/> Karyawan Aktif</div><p className="mt-2 text-2xl font-semibold text-slate-900">{loading?"—":activeCount}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500"><UserX size={17}/> Tidak Aktif / Keluar</div><p className="mt-2 text-2xl font-semibold text-slate-900">{loading?"—":inactiveCount}</p></div></div>

    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-col gap-3 lg:flex-row"><div className="relative flex-1"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari NPK, nama, departemen, atau jabatan..." className="h-10 w-full rounded-xl border border-slate-200 pl-10 pr-3 text-sm outline-none focus:border-emerald-600"/></div><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} className="h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="ALL">Semua Status</option><option value="ACTIVE">Aktif</option><option value="INACTIVE">Tidak Aktif</option><option value="RESIGNED">Resign</option><option value="CONTRACT_ENDED">Kontrak Berakhir</option></select><button onClick={()=>void load()} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></div></div>

    {error&&<div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertCircle size={18} className="mt-0.5 shrink-0"/><div><p className="font-semibold">Data belum dapat ditampilkan</p><p className="mt-1 leading-6">{error}</p></div></div>}
    {notice&&!modal&&<div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16}/>{notice}</div>}

    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">Daftar Karyawan</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length} dari {rows.length} data</p></div><FileSpreadsheet size={19} className="text-slate-400"/></div><div className="overflow-x-auto">
      <table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3 font-semibold">NPK</th><th className="px-4 py-3 font-semibold">Nama Karyawan</th><th className="px-4 py-3 font-semibold">Departemen</th><th className="px-4 py-3 font-semibold">Jabatan</th><th className="px-4 py-3 font-semibold">Jenis Penggajian</th><th className="px-4 py-3 font-semibold">Tanggal Masuk</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 text-right font-semibold">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
        {loading?<tr><td colSpan={8} className="px-4 py-12 text-center text-slate-500">Memuat data karyawan...</td></tr>:filtered.length===0?<tr><td colSpan={8} className="px-4 py-12 text-center text-slate-500">{error?"Tidak ada data yang dapat ditampilkan.":"Belum ada data karyawan atau tidak ada hasil pencarian."}</td></tr>:filtered.map(row=><tr key={row.id} className="hover:bg-slate-50"><td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-800">{row.npk}</td><td className="px-4 py-3"><p className="font-medium text-slate-800">{row.full_name}</p><p className="mt-0.5 text-xs text-slate-400">{row.email||row.phone||"—"}</p></td><td className="px-4 py-3 text-slate-600">{row.departments?.[0]?.name||"—"}</td><td className="px-4 py-3 text-slate-600">{row.positions?.[0]?.name||"—"}</td><td className="px-4 py-3 text-slate-600">{row.employment_type==="DAILY"?"Harian":row.employment_type==="MONTHLY"?"Bulanan":row.employment_type||"—"}</td><td className="whitespace-nowrap px-4 py-3 text-slate-600">{row.join_date}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${row.employment_status==="ACTIVE"?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-600"}`}>{statusLabels[row.employment_status]}</span></td><td className="px-4 py-3 text-right"><button onClick={()=>openEdit(row)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-emerald-300 hover:text-emerald-700"><Pencil size={13}/> Edit</button></td></tr>)}
      </tbody></table>
    </div></div>

    {modal&&<div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-3xl rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">{editingId?"Edit Karyawan":"Tambah Karyawan"}</h2><p className="mt-1 text-xs text-slate-500">Lengkapi informasi dasar karyawan.</p></div><button onClick={()=>setModal(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18}/></button></div><div className="grid gap-4 p-5 sm:grid-cols-2">
      <label className={label}>NPK *<input value={draft.npk} onChange={e=>setDraft({...draft,npk:e.target.value})} className={field} placeholder="Contoh: APP001" disabled={!!editingId}/></label>
      <label className={label}>Nama lengkap *<input value={draft.full_name} onChange={e=>setDraft({...draft,full_name:e.target.value})} className={field} placeholder="Nama sesuai identitas"/></label>
      <label className={label}>Email<input type="email" value={draft.email} onChange={e=>setDraft({...draft,email:e.target.value})} className={field}/></label>
      <label className={label}>Nomor telepon<input value={draft.phone} onChange={e=>setDraft({...draft,phone:e.target.value})} className={field}/></label>
      <label className={label}>Departemen<select value={draft.department_id} onChange={e=>setDraft({...draft,department_id:e.target.value})} className={field}><option value="">Pilih departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label className={label}>Jabatan<select value={draft.position_id} onChange={e=>setDraft({...draft,position_id:e.target.value})} className={field}><option value="">Pilih jabatan</option>{positions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className={label}>Jenis penggajian<select value={draft.employment_type} onChange={e=>setDraft({...draft,employment_type:e.target.value})} className={field}><option value="DAILY">Harian</option><option value="MONTHLY">Bulanan</option></select></label>
      <label className={label}>Status<select value={draft.employment_status} onChange={e=>setDraft({...draft,employment_status:e.target.value as Draft["employment_status"]})} className={field}><option value="ACTIVE">Aktif</option><option value="INACTIVE">Tidak Aktif</option><option value="RESIGNED">Resign</option><option value="CONTRACT_ENDED">Kontrak Berakhir</option></select></label>
      <label className={label}>Tanggal masuk *<input type="date" value={draft.join_date} onChange={e=>setDraft({...draft,join_date:e.target.value})} className={field}/></label>
      <label className={label}>Tanggal akhir kerja{draft.employment_status!=="ACTIVE"&&<span className="text-rose-600"> *</span>}<input type="date" value={draft.end_date} onChange={e=>setDraft({...draft,end_date:e.target.value})} className={field}/></label>
      {notice&&<p className="sm:col-span-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{notice}</p>}
    </div><div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:justify-end"><button onClick={()=>setModal(false)} className="h-10 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-600">Batal</button><button onClick={()=>void save()} disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":"Simpan Karyawan"}</button></div></div></div>}
  </div>;
}
