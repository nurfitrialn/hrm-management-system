"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Building2, BriefcaseBusiness, Plus, Search, RefreshCw, Pencil, Trash2, X, Save, AlertCircle, CheckCircle2, Users } from "lucide-react";

type Department = { id:string; code:string; name:string; is_active:boolean; created_at:string };
type Position = { id:string; code:string; name:string; employee_group:"OPERATOR"|"LEADER"|"MANAGEMENT"|"OTHER"; workdays_per_week:number; effective_minutes_per_day:number; saturday_effective_minutes:number; break_minutes:number; default_employment_type:"DAILY"|"MONTHLY"; is_active:boolean; created_at:string };
type Tab = "departments" | "positions";
type DraftDepartment = { code:string; name:string; is_active:boolean };
type DraftPosition = { code:string; name:string; employee_group:Position["employee_group"]; workdays_per_week:number; effective_minutes_per_day:number; saturday_effective_minutes:number; break_minutes:number; default_employment_type:Position["default_employment_type"]; is_active:boolean };

const groupLabels:Record<Position["employee_group"],string> = {
  OPERATOR:"Operator",
  LEADER:"Leader",
  MANAGEMENT:"Management",
  OTHER:"Lainnya"
};
const emptyDepartment=():DraftDepartment=>({code:"",name:"",is_active:true});
const emptyPosition=():DraftPosition=>({code:"",name:"",employee_group:"OPERATOR",workdays_per_week:6,effective_minutes_per_day:430,saturday_effective_minutes:300,break_minutes:50,default_employment_type:"DAILY",is_active:true});
const positionPrefixes:Record<Position["employee_group"],string>={OPERATOR:"OP",LEADER:"LD",MANAGEMENT:"MG",OTHER:"OT"};
function positionDefaults(group:Position["employee_group"],name=""){
  const normalized=name.trim().toLowerCase();
  if(normalized==="qc")return {workdays_per_week:6,effective_minutes_per_day:430,saturday_effective_minutes:300,break_minutes:50,default_employment_type:"MONTHLY" as const};
  if(normalized==="ppic"||normalized==="forman"||group==="OPERATOR"||group==="LEADER")return {workdays_per_week:6,effective_minutes_per_day:430,saturday_effective_minutes:300,break_minutes:50,default_employment_type:"DAILY" as const};
  return {workdays_per_week:5,effective_minutes_per_day:490,saturday_effective_minutes:0,break_minutes:50,default_employment_type:"MONTHLY" as const};
}

function errorMessage(err:unknown,fallback:string){
  if(err&&typeof err==="object"&&"message" in err&&typeof (err as {message?:unknown}).message==="string"){
    const detail=(err as {message:string}).message;
    return detail;
  }
  return fallback;
}

export function OrganizationMaster() {
  const [tab,setTab]=useState<Tab>("departments");
  const [departments,setDepartments]=useState<Department[]>([]);
  const [positions,setPositions]=useState<Position[]>([]);
  const [employeeCounts,setEmployeeCounts]=useState<Record<string,number>>({});
  const [search,setSearch]=useState("");
  const [selectedDepartments,setSelectedDepartments]=useState<string[]>([]);
  const [selectedPositions,setSelectedPositions]=useState<string[]>([]);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [modal,setModal]=useState(false);
  const [editingId,setEditingId]=useState<string|null>(null);
  const [departmentDraft,setDepartmentDraft]=useState<DraftDepartment>(emptyDepartment());
  const [positionDraft,setPositionDraft]=useState<DraftPosition>(emptyPosition());

  async function load() {
    setLoading(true);setError("");setNotice("");
    try {
      const supabase=createClient();
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError) throw authError;
      if(!user) throw new Error("Silakan login menggunakan akun Super Admin atau HRD.");
      const {data:profile,error:profileError}=await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError) throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role)) throw new Error("Akses ditolak. Modul Organisasi hanya untuk Super Admin dan HRD.");

      const [deptResult,posResult,empResult]=await Promise.all([
        supabase.from("departments").select("id,code,name,is_active,created_at").order("name"),
        supabase.from("positions").select("*").order("name"),
        supabase.from("employees").select("department_id,position_id")
      ]);
      if(deptResult.error) throw deptResult.error;
      if(posResult.error) throw posResult.error;
      if(empResult.error) throw empResult.error;
      setDepartments((deptResult.data||[]) as Department[]);
      setPositions((posResult.data||[]).map((p:any)=>({...p,workdays_per_week:p.workdays_per_week??(p.employee_group==="OPERATOR"||p.employee_group==="LEADER"?6:5),effective_minutes_per_day:p.effective_minutes_per_day??(p.employee_group==="OPERATOR"||p.employee_group==="LEADER"?430:490),saturday_effective_minutes:p.saturday_effective_minutes??(p.employee_group==="OPERATOR"||p.employee_group==="LEADER"?300:0),break_minutes:p.break_minutes??50,default_employment_type:p.default_employment_type??(p.employee_group==="OPERATOR"||p.employee_group==="LEADER"?"DAILY":"MONTHLY")})) as Position[]);
      const counts:Record<string,number>={};
      (empResult.data||[]).forEach((emp:{department_id:string|null;position_id:string|null})=>{
        if(emp.department_id) counts[`department:${emp.department_id}`]=(counts[`department:${emp.department_id}`]||0)+1;
        if(emp.position_id) counts[`position:${emp.position_id}`]=(counts[`position:${emp.position_id}`]||0)+1;
      });
      setEmployeeCounts(counts);
    } catch(err) {
      setError(errorMessage(err,"Data organisasi gagal dimuat."));
    } finally {setLoading(false);}
  }

  useEffect(()=>{void load();},[]);

  const filteredDepartments=useMemo(()=>{
    const q=search.trim().toLowerCase();
    return departments.filter(d=>!q||d.code.toLowerCase().includes(q)||d.name.toLowerCase().includes(q));
  },[departments,search]);
  const filteredPositions=useMemo(()=>{
    const q=search.trim().toLowerCase();
    return positions.filter(p=>!q||p.code.toLowerCase().includes(q)||p.name.toLowerCase().includes(q)||groupLabels[p.employee_group].toLowerCase().includes(q));
  },[positions,search]);

  const activeSelection=tab==="departments"?selectedDepartments:selectedPositions;
  const visibleIds=tab==="departments"?filteredDepartments.map(d=>d.id):filteredPositions.map(p=>p.id);
  function toggleSelected(id:string,checked:boolean){
    if(tab==="departments")setSelectedDepartments(old=>checked?[...old,id]:old.filter(x=>x!==id));
    else setSelectedPositions(old=>checked?[...old,id]:old.filter(x=>x!==id));
  }
  function selectVisible(checked:boolean){
    if(tab==="departments")setSelectedDepartments(old=>checked?Array.from(new Set([...old,...visibleIds])):old.filter(id=>!visibleIds.includes(id)));
    else setSelectedPositions(old=>checked?Array.from(new Set([...old,...visibleIds])):old.filter(id=>!visibleIds.includes(id)));
  }
  async function deleteSelected(){
    if(!activeSelection.length)return;
    const table=tab==="departments"?"departments":"positions";
    const column=tab==="departments"?"department_id":"position_id";
    if(!window.confirm("Hapus "+activeSelection.length+" data "+(tab==="departments"?"departemen":"jabatan")+" yang dipilih? Data yang masih dipakai karyawan akan dilewati."))return;
    setSaving(true);setError("");setNotice("");
    try{
      const db=createClient();
      const {data:referencedEmployees,error:usedError}=await db.from("employees").select(column).in(column,activeSelection);
      if(usedError)throw usedError;
      const usedIds=new Set((referencedEmployees||[]).map((r:any)=>r[column]).filter(Boolean));
      const deletable=activeSelection.filter(id=>!usedIds.has(id));
      const blocked=activeSelection.length-deletable.length;
      let deleted=0;
      if(deletable.length){const {error:delError}=await db.from(table).delete().in("id",deletable);if(delError)throw delError;deleted=deletable.length;}
      setSelectedDepartments([]);setSelectedPositions([]);
      setNotice(deleted+" data berhasil dihapus; "+blocked+" data tidak dihapus karena masih digunakan karyawan.");
      await load();
    }catch(err){setError(errorMessage(err,"Data terpilih gagal dihapus."));}finally{setSaving(false);}
  }

  function generatePositionCode(group:Position["employee_group"]){
    const prefix=positionPrefixes[group];
    const used=positions.map(p=>p.code.toUpperCase()).filter(code=>code.startsWith(prefix+"-")).map(code=>Number(code.slice(prefix.length+1))).filter(n=>Number.isInteger(n)&&n>0);
    return prefix+"-"+String(Math.max(0,...used)+1).padStart(3,"0");
  }
  function openNew(){
    setEditingId(null);setError("");setNotice("");
    if(tab==="departments") setDepartmentDraft(emptyDepartment());
    else {const initial=emptyPosition();initial.code=generatePositionCode(initial.employee_group);setPositionDraft(initial);}
    setModal(true);
  }
  function openEditDepartment(d:Department){setEditingId(d.id);setDepartmentDraft({code:d.code,name:d.name,is_active:d.is_active});setError("");setNotice("");setModal(true);}
  function openEditPosition(p:Position){setEditingId(p.id);setPositionDraft({code:p.code,name:p.name,employee_group:p.employee_group,workdays_per_week:p.workdays_per_week,effective_minutes_per_day:p.effective_minutes_per_day,saturday_effective_minutes:p.saturday_effective_minutes,break_minutes:p.break_minutes,default_employment_type:p.default_employment_type,is_active:p.is_active});setError("");setNotice("");setModal(true);}

  async function save() {
    const supabase=createClient();
    setSaving(true);setError("");setNotice("");
    try {
      if(tab==="departments") {
        const payload={code:departmentDraft.code.trim().toUpperCase(),name:departmentDraft.name.trim(),is_active:departmentDraft.is_active};
        if(!payload.code||!payload.name) throw new Error("Kode dan nama departemen wajib diisi.");
        const result=editingId?await supabase.from("departments").update(payload).eq("id",editingId):await supabase.from("departments").insert(payload);
        if(result.error) throw result.error;
      } else {
        const payload={code:(editingId?positionDraft.code:generatePositionCode(positionDraft.employee_group)).trim().toUpperCase(),name:positionDraft.name.trim(),employee_group:positionDraft.employee_group,workdays_per_week:positionDraft.workdays_per_week,effective_minutes_per_day:positionDraft.effective_minutes_per_day,saturday_effective_minutes:positionDraft.saturday_effective_minutes,break_minutes:positionDraft.break_minutes,default_employment_type:positionDraft.default_employment_type,is_active:positionDraft.is_active};
        if(!payload.name) throw new Error("Nama jabatan wajib diisi.");
        const result=editingId?await supabase.from("positions").update(payload).eq("id",editingId):await supabase.from("positions").insert(payload);
        if(result.error) throw result.error;
      }
      setModal(false);
      setNotice(tab==="departments"?(editingId?"Departemen berhasil diperbarui.":"Departemen berhasil ditambahkan."):(editingId?"Jabatan berhasil diperbarui.":"Jabatan berhasil ditambahkan."));
      await load();
    } catch(err) {
      setError(errorMessage(err,"Data organisasi gagal disimpan."));
    } finally {setSaving(false);}
  }

  async function toggleActive(kind:Tab,id:string,active:boolean,name:string) {
    const ok=window.confirm(active? `Nonaktifkan ${name}? Data karyawan lama tetap tersimpan.` : `Aktifkan kembali ${name}?`);
    if(!ok) return;
    setError("");setNotice("");
    const table=kind==="departments"?"departments":"positions";
    try {
      const {error:updateError}=await createClient().from(table).update({is_active:!active}).eq("id",id);
      if(updateError) throw updateError;
      setNotice(`${name} berhasil ${active?"dinonaktifkan":"diaktifkan"}.`);
      await load();
    } catch(err) {
      setError(errorMessage(err,"Status data gagal diperbarui."));
    }
  }

  async function deleteRecord(kind:Tab,id:string,name:string) {
    const table=kind==="departments"?"departments":"positions";
    setError("");setNotice("");
    try {
      const supabase=createClient();
      const employeeColumn=kind==="departments"?"department_id":"position_id";
      const {count,error:countError}=await supabase.from("employees").select("id",{count:"exact",head:true}).eq(employeeColumn,id);
      if(countError) throw countError;
      if((count||0)>0) {
        throw new Error(`${name} tidak dapat dihapus permanen karena masih digunakan oleh ${count} data karyawan. Nonaktifkan saja agar riwayat tetap aman.`);
      }
      const confirmed=window.confirm(`HAPUS PERMANEN ${name}? Tindakan ini tidak dapat dibatalkan.`);
      if(!confirmed) return;
      const {error:deleteError}=await supabase.from(table).delete().eq("id",id);
      if(deleteError) throw deleteError;
      setNotice(`${name} berhasil dihapus permanen.`);
      await load();
    } catch(err) {
      setError(errorMessage(err,"Data gagal dihapus. Pastikan tidak sedang digunakan."));
    }
  }

  const activeDepartments=departments.filter(d=>d.is_active).length;
  const activePositions=positions.filter(p=>p.is_active).length;
  const field="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-600";
  const label="block text-xs font-medium text-slate-600";

  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><p className="text-xs font-semibold tracking-[0.18em] text-emerald-700">ORGANIZATION MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Organisasi</h1><p className="mt-2 text-sm text-slate-500">Kelola struktur departemen dan jabatan perusahaan.</p></div>
      <div className="flex gap-2"><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button><button onClick={openNew} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white"><Plus size={16}/> Tambah {tab==="departments"?"Departemen":"Jabatan"}</button></div>
    </header>

    <div className="grid gap-3 sm:grid-cols-3">
      <Stat label="Total Departemen" value={departments.length} icon={<Building2 size={18}/>}/>
      <Stat label="Departemen Aktif" value={activeDepartments} icon={<Building2 size={18}/>}/>
      <Stat label="Jabatan Aktif" value={activePositions} icon={<BriefcaseBusiness size={18}/>}/>
    </div>

    <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
      <div className="flex rounded-xl bg-slate-100 p-1">
        <button onClick={()=>{setTab("departments");setSearch("");setNotice("");setError("");}} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab==="departments"?"bg-white text-emerald-800 shadow-sm":"text-slate-500"}`}>Departemen ({departments.length})</button>
        <button onClick={()=>{setTab("positions");setSearch("");setNotice("");setError("");}} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab==="positions"?"bg-white text-emerald-800 shadow-sm":"text-slate-500"}`}>Jabatan ({positions.length})</button>
      </div>
      <div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={tab==="departments"?"Cari kode atau nama departemen...":"Cari kode, jabatan, atau kelompok..."} className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-600"/></div>
    </div>

    {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
    {notice&&!modal&&<div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17}/>{notice}</div>}

    {tab==="departments"?(
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Daftar Departemen</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filteredDepartments.length} dari {departments.length} departemen.</p></div><div className="flex items-center gap-3"><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={filteredDepartments.length>0&&filteredDepartments.every(d=>selectedDepartments.includes(d.id))} onChange={e=>selectVisible(e.target.checked)}/> Pilih semua</label><button onClick={()=>void deleteSelected()} disabled={!selectedDepartments.length||saving} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 disabled:opacity-40"><Trash2 size={14} className="mr-1 inline"/> Hapus ({selectedDepartments.length})</button></div></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3"><input type="checkbox" aria-label="Pilih semua departemen" checked={filteredDepartments.length>0&&filteredDepartments.every(d=>selectedDepartments.includes(d.id))} onChange={e=>selectVisible(e.target.checked)}/></th><th className="px-4 py-3">Kode</th><th className="px-4 py-3">Nama Departemen</th><th className="px-4 py-3">Jumlah Karyawan</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
          {loading?<tr><td colSpan={5} className="p-10 text-center text-slate-500">Memuat...</td></tr>:filteredDepartments.length===0?<tr><td colSpan={5} className="p-10 text-center text-slate-500">Belum ada data departemen.</td></tr>:filteredDepartments.map(d=><tr key={d.id} className="hover:bg-slate-50"><td className="px-4 py-3"><input type="checkbox" checked={selectedDepartments.includes(d.id)} onChange={e=>toggleSelected(d.id,e.target.checked)} aria-label={"Pilih "+d.name}/></td><td className="px-4 py-3 font-semibold text-slate-800">{d.code}</td><td className="px-4 py-3 font-medium text-slate-800">{d.name}</td><td className="px-4 py-3 text-slate-600">{employeeCounts[`department:${d.id}`]||0}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${d.is_active?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-500"}`}>{d.is_active?"Aktif":"Nonaktif"}</span></td><td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button onClick={()=>openEditDepartment(d)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Pencil size={15}/></button><button onClick={()=>void toggleActive("departments",d.id,d.is_active,d.name)} title={d.is_active?"Nonaktifkan":"Aktifkan kembali"} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">{d.is_active?<Trash2 size={15}/>:<RefreshCw size={15}/>}</button><button onClick={()=>void deleteRecord("departments",d.id,d.name)} title="Hapus permanen" className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><X size={15}/></button></div></td></tr>)}
        </tbody></table></div>
      </section>
    ):(
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Daftar Jabatan</h2><p className="mt-1 text-xs text-slate-500">Kelompok Jabatan adalah kategori posisi kerja (Operator, Leader, Management, atau Lainnya), bukan nama departemen. Kategori ini digunakan untuk menentukan aturan kerja dan penggajian.</p></div><div className="flex items-center gap-3"><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={filteredPositions.length>0&&filteredPositions.every(p=>selectedPositions.includes(p.id))} onChange={e=>selectVisible(e.target.checked)}/> Pilih semua</label><button onClick={()=>void deleteSelected()} disabled={!selectedPositions.length||saving} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 disabled:opacity-40"><Trash2 size={14} className="mr-1 inline"/> Hapus ({selectedPositions.length})</button></div></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3"><input type="checkbox" aria-label="Pilih semua jabatan" checked={filteredPositions.length>0&&filteredPositions.every(p=>selectedPositions.includes(p.id))} onChange={e=>selectVisible(e.target.checked)}/></th><th className="px-4 py-3">Kode</th><th className="px-4 py-3">Nama Jabatan</th><th className="px-4 py-3">Kelompok Jabatan</th><th className="px-4 py-3">Hari Kerja</th><th className="px-4 py-3">Penggajian Default</th><th className="px-4 py-3">Jumlah Karyawan</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
          {loading?<tr><td colSpan={6} className="p-10 text-center text-slate-500">Memuat...</td></tr>:filteredPositions.length===0?<tr><td colSpan={6} className="p-10 text-center text-slate-500">Belum ada data jabatan.</td></tr>:filteredPositions.map(p=><tr key={p.id} className="hover:bg-slate-50"><td className="px-4 py-3"><input type="checkbox" checked={selectedPositions.includes(p.id)} onChange={e=>toggleSelected(p.id,e.target.checked)} aria-label={"Pilih "+p.name}/></td><td className="px-4 py-3 font-semibold text-slate-800">{p.code}</td><td className="px-4 py-3 font-medium text-slate-800">{p.name}</td><td className="px-4 py-3 text-slate-600">{groupLabels[p.employee_group]}</td><td className="px-4 py-3 text-slate-600">{p.workdays_per_week} hari</td><td className="px-4 py-3 text-slate-600">{p.default_employment_type==="DAILY"?"Daily":"Monthly"}</td><td className="px-4 py-3 text-slate-600">{employeeCounts[`position:${p.id}`]||0}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${p.is_active?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-500"}`}>{p.is_active?"Aktif":"Nonaktif"}</span></td><td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><button onClick={()=>openEditPosition(p)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Pencil size={15}/></button><button onClick={()=>void toggleActive("positions",p.id,p.is_active,p.name)} title={p.is_active?"Nonaktifkan":"Aktifkan kembali"} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">{p.is_active?<Trash2 size={15}/>:<RefreshCw size={15}/>}</button><button onClick={()=>void deleteRecord("positions",p.id,p.name)} title="Hapus permanen" className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><X size={15}/></button></div></td></tr>)}
        </tbody></table></div>
      </section>
    )}

    {modal&&<div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-xl rounded-2xl bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">{editingId?"Edit":"Tambah"} {tab==="departments"?"Departemen":"Jabatan"}</h2><p className="mt-1 text-xs text-slate-500">Isi kode dan nama secara konsisten agar mudah digunakan di data karyawan.</p></div><button onClick={()=>setModal(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18}/></button></div>
      <div className="space-y-4 p-5">
        {tab==="departments"?<>
          <label className={label}>Kode departemen *<input value={departmentDraft.code} onChange={e=>setDepartmentDraft({...departmentDraft,code:e.target.value})} className={field} placeholder="Contoh: PROD"/></label>
          <label className={label}>Nama departemen *<input value={departmentDraft.name} onChange={e=>setDepartmentDraft({...departmentDraft,name:e.target.value})} className={field} placeholder="Contoh: Produksi"/></label>
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={departmentDraft.is_active} onChange={e=>setDepartmentDraft({...departmentDraft,is_active:e.target.checked})}/> Aktif</label>
        </>:<>
          <div><label className={label}>Kode jabatan otomatis</label><input value={positionDraft.code} readOnly className={field+" bg-slate-50 text-slate-500"} placeholder="Dibuat otomatis"/><p className="mt-1 text-[11px] text-slate-500">Kode dibuat otomatis berdasarkan kelompok jabatan dan nomor urut.</p></div>
          <label className={label}>Nama jabatan *<input value={positionDraft.name} onChange={e=>{const name=e.target.value;setPositionDraft({...positionDraft,name,...positionDefaults(positionDraft.employee_group,name)});}} className={field} placeholder="Contoh: Operator Produksi"/></label>
          <label className={label}>Kelompok Jabatan (kategori posisi kerja)<select value={positionDraft.employee_group} onChange={e=>{const group=e.target.value as DraftPosition["employee_group"];setPositionDraft({...positionDraft,employee_group:group,code:editingId?positionDraft.code:generatePositionCode(group),...positionDefaults(group,positionDraft.name)});}} className={field}>{Object.entries(groupLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
          <div className="grid gap-3 sm:grid-cols-2"><label className={label}>Hari kerja per minggu<select value={positionDraft.workdays_per_week} onChange={e=>{const days=Number(e.target.value);setPositionDraft({...positionDraft,workdays_per_week:days,effective_minutes_per_day:days===6?430:490,saturday_effective_minutes:days===6?300:0});}} className={field}><option value={6}>6 hari (Senin–Sabtu)</option><option value={5}>5 hari (Senin–Jumat)</option></select></label><label className={label}>Jenis penggajian default<select value={positionDraft.default_employment_type} onChange={e=>setPositionDraft({...positionDraft,default_employment_type:e.target.value as Position["default_employment_type"]})} className={field}><option value="DAILY">Daily</option><option value="MONTHLY">Monthly</option></select></label></div><div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600"><p className="font-semibold text-slate-700">Aturan jam efektif otomatis</p><p className="mt-1">Senin–Jumat: {positionDraft.effective_minutes_per_day===430?"7 jam 10 menit":"8 jam 10 menit"} · Sabtu: {positionDraft.saturday_effective_minutes===300?"5 jam":"Libur"} · Istirahat: {positionDraft.break_minutes} menit.</p></div><label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={positionDraft.is_active} onChange={e=>setPositionDraft({...positionDraft,is_active:e.target.checked})}/> Aktif</label>
        </>}
        {error&&<p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:justify-end"><button onClick={()=>setModal(false)} className="h-10 rounded-xl border border-slate-200 px-4 text-sm text-slate-600">Batal</button><button onClick={()=>void save()} disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":"Simpan"}</button></div>
    </div></div>}
  </div>;
}

function Stat({label,value,icon}:{label:string;value:number;icon:React.ReactNode}) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-3"><p className="text-xs text-slate-500">{label}</p><span className="text-emerald-700">{icon}</span></div><p className="mt-3 text-2xl font-semibold text-slate-900">{value}</p></section>;
}
