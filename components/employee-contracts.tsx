"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Search, RefreshCw, FileClock, AlertTriangle, CheckCircle2, CalendarDays, Plus, X, Save, History, FileText, ExternalLink, Printer } from "lucide-react";

type Employee = {
  id:string; npk:string; full_name:string; employment_status:string; join_date:string; end_date:string|null; birth_place:string|null; birth_date:string|null; address:string|null; nik:string|null; placement:string|null;
  departments?:{name:string}|{name:string}[]|null; positions?:{name:string}|{name:string}[]|null;
};
type Contract = {
  id:string; employee_id:string; contract_number:string|null; contract_type:string;
  start_date:string; end_date:string|null; notes:string|null; document_path:string|null; project:string|null;
  status:"ACTIVE"|"SUPERSEDED"|"ENDED"|"CANCELLED"; created_at:string;
  employees?:Employee|Employee[]|null;
};
type Draft = { employee_id:string; contract_number:string; contract_type:string; start_date:string; end_date:string; notes:string; project:string };
type CompanyIdentity = { id?:string; name?:string; legalName?:string; logoText?:string; industry?:string; headOfficeAddress?:string; headOfficeCity?:string; headOfficeProvince?:string; headOfficePostalCode?:string; phone?:string; email?:string; website?:string; npwp?:string; nib?:string; deedNumber?:string; };
type PrintTarget = { employee:Employee; contract:Contract };
const today=()=>new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Jakarta"});
const dateLabel=(v:string|null)=>v?new Date(v+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"long",year:"numeric"}):"Tidak ditentukan";
const blank=():Draft=>({employee_id:"",contract_number:"",contract_type:"PHL",start_date:today(),end_date:"",notes:"",project:""});
const field="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100";
const label="block text-xs font-medium text-slate-600";
const relationName=(value:{name:string}|{name:string}[]|null|undefined)=>Array.isArray(value)?value[0]?.name||"":value?.name||"";
const contractTypeLabel=(value:string)=>({PKWT:"PKWT",PKWTT:"PKWTT",PHL:"PHL (Pekerja Harian Lepas)",PROBATION:"Probation",OTHER:"Lainnya"}[value]||value);
const MAX_CONTRACT_FILE_SIZE=10*1024*1024;
const monthRoman=(date:string)=>["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"][new Date(date+"T00:00:00").getMonth()]||"I";
const durationLabel=(start:string,end:string|null)=>{if(!end)return "Tidak ditentukan";const a=new Date(start+"T00:00:00"),b=new Date(end+"T00:00:00");let months=(b.getFullYear()-a.getFullYear())*12+b.getMonth()-a.getMonth();if(b.getDate()<a.getDate())months--;if(months<1)return Math.max(1,Math.ceil((b.getTime()-a.getTime())/86400000)+1)+" hari";const years=Math.floor(months/12),remaining=months%12;return [years?years+" tahun":null,remaining?remaining+" bulan":null].filter(Boolean).join(" ")};
const printDate=(value:string)=>dateLabel(value);

export function EmployeeContracts(){
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [contracts,setContracts]=useState<Contract[]>([]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [search,setSearch]=useState("");
 const [filter,setFilter]=useState("ALL");
 const [employeeFilter,setEmployeeFilter]=useState("ALL");
 const [modal,setModal]=useState(false);
 const [history,setHistory]=useState<Employee|null>(null);
 const [draft,setDraft]=useState<Draft>(blank());
 const [documentFile,setDocumentFile]=useState<File|null>(null);
 const [uploading,setUploading]=useState(false);
 const [company,setCompany]=useState<CompanyIdentity|null>(null);
 const [printTarget,setPrintTarget]=useState<PrintTarget|null>(null);

 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;
   if(!user)throw new Error("Silakan masuk kembali untuk mengakses kontrak kerja.");
   const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pError)throw pError;
   if(!profile?.is_active||![ "SUPER_ADMIN","HRD" ].includes(profile.role))throw new Error("Menu Kontrak Kerja hanya dapat dikelola Super Admin atau HRD.");
   const [e,c]=await Promise.all([
    db.from("employees").select("id,npk,full_name,employment_status,join_date,end_date,birth_place,birth_date,address,nik,placement,departments(name),positions(name)").order("full_name").limit(10000),
    db.from("employee_contracts").select("id,employee_id,contract_number,contract_type,start_date,end_date,notes,document_path,project,status,created_at,employees(id,npk,full_name,employment_status,join_date,end_date,birth_place,birth_date,address,nik,placement,departments(name),positions(name))").order("start_date",{ascending:false}).limit(20000)
   ]);
   if(e.error)throw e.error;if(c.error)throw c.error;
   setEmployees((e.data||[]) as unknown as Employee[]);
   setContracts((c.data||[]) as unknown as Contract[]);
   const {data:companyData,error:companyError}=await db.from("company_settings").select("settings").eq("id","default").maybeSingle();
   if(companyError)throw companyError;
   const settings=companyData?.settings as {companies?:CompanyIdentity[];activeId?:string}|null;
   const companies=settings?.companies||[];
   setCompany(companies.find(entry=>entry.id===settings?.activeId)||companies[0]||null);
  }catch(e){setError(e instanceof Error?e.message:"Data kontrak gagal dimuat.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);

 const enriched=useMemo(()=>employees.map(employee=>{
  const rows=contracts.filter(c=>c.employee_id===employee.id);
  const current=rows.find(c=>c.status==="ACTIVE")||(!rows.length&&employee.end_date?{id:"legacy",employee_id:employee.id,contract_number:null,contract_type:"OTHER",start_date:employee.join_date,end_date:employee.end_date,notes:"Tanggal akhir berasal dari Master Data Karyawan; belum ada arsip kontrak terverifikasi.",document_path:null,status:"ACTIVE" as const,created_at:""}:null);
  const end=current?.end_date||employee.end_date;
  const days=end?Math.ceil((new Date(end+"T00:00:00").getTime()-new Date(today()+"T00:00:00").getTime())/86400000):null;
  const status=current?(days===null?"TANPA BATAS":days<0?"BERAKHIR":days<=90?"SEGERA BERAKHIR":"AKTIF"):end?(days!==null&&days<0?"BERAKHIR":"BELUM DICATAT"):"BELUM DICATAT";
  return {employee,rows,current,end,days,status};
 }),[employees,contracts]);
 const visible=enriched.filter(item=>{
  const hay=[item.employee.npk,item.employee.full_name,relationName(item.employee.departments),relationName(item.employee.positions),item.current?.contract_number||""].join(" ").toLowerCase();
  const okSearch=!search||hay.includes(search.toLowerCase());
  const okStatus=filter==="ALL"||item.status===filter;
  const okEmployee=employeeFilter==="ALL"||item.employee.id===employeeFilter;
  return okSearch&&okStatus&&okEmployee;
 });
 const stats=[
  {label:"Total Karyawan",value:employees.length,icon:<FileText size={18}/>,tone:"bg-slate-100 text-slate-700"},
  {label:"Kontrak Aktif",value:enriched.filter(x=>x.status==="AKTIF"||x.status==="SEGERA BERAKHIR"||x.status==="TANPA BATAS").length,icon:<CheckCircle2 size={18}/>,tone:"bg-emerald-50 text-emerald-700"},
  {label:"Segera Berakhir (90 hari)",value:enriched.filter(x=>x.status==="SEGERA BERAKHIR").length,icon:<AlertTriangle size={18}/>,tone:"bg-amber-50 text-amber-700"},
  {label:"Sudah Berakhir",value:enriched.filter(x=>x.status==="BERAKHIR").length,icon:<CalendarDays size={18}/>,tone:"bg-rose-50 text-rose-700"}
 ];

 function beginRenewal(employeeId:string){
  const emp=employees.find(e=>e.id===employeeId);
  const active=contracts.filter(c=>c.employee_id===employeeId&&c.status==="ACTIVE").sort((a,b)=>b.start_date.localeCompare(a.start_date))[0];
  const baseEnd=active?.end_date||emp?.end_date||null;
  const nextStart=baseEnd?new Date(new Date(baseEnd+"T00:00:00").getTime()+86400000).toLocaleDateString("en-CA",{timeZone:"Asia/Jakarta"}):today();
  setDraft({...blank(),employee_id:employeeId,start_date:nextStart,contract_type:active?.contract_type||"PHL"});
  setError("");setNotice("");setDocumentFile(null);setModal(true);
 }
 function previewContract(employee:Employee,contract:Contract){
  setError("");
  setPrintTarget({employee,contract});
 }
 function closePreview(){
  setPrintTarget(null);
 }
 function confirmPrint(){
  window.print();
 }
 async function openContractDocument(contract:Contract){
  if(!contract.document_path)return;
  try{
   const db=createClient();
   const {data,error}=await db.storage.from("employee-contracts").createSignedUrl(contract.document_path,300);
   if(error)throw error;
   if(!data?.signedUrl)throw new Error("Tautan dokumen tidak berhasil dibuat.");
   window.open(data.signedUrl,"_blank","noopener,noreferrer");
  }catch(e){setError(e instanceof Error?e.message:"Dokumen kontrak gagal dibuka.");}
 }
 async function deleteContractHistory(contract:Contract){
  const confirmation=window.confirm(
   "HAPUS RIWAYAT KONTRAK\n\nRiwayat kontrak, file dokumen terkait, dan relasi dokumennya akan dihapus permanen. Jika ini kontrak aktif, sistem akan mencoba memulihkan kontrak sebelumnya. Lanjutkan?"
  );
  if(!confirmation)return;
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();
   if(authError)throw authError;
   if(!user)throw new Error("Sesi login berakhir.");
   const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
   if(profileError)throw profileError;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak. Hanya Super Admin atau HRD yang dapat menghapus riwayat kontrak.");
   if(contract.status==="ACTIVE"){
    const {data:otherActive,error:activeError}=await db.from("employee_contracts").select("id").eq("employee_id",contract.employee_id).eq("status","ACTIVE").neq("id",contract.id).limit(1);
    if(activeError)throw activeError;
    if(otherActive?.length)throw new Error("Terdapat lebih dari satu kontrak aktif untuk karyawan ini. Periksa data kontrak terlebih dahulu.");
   }
   if(contract.document_path){
    const {error:removeError}=await db.storage.from("employee-contracts").remove([contract.document_path]);
    if(removeError)throw new Error("Dokumen gagal dihapus. Riwayat tidak dihapus: "+removeError.message);
   }
   const {error:deleteError}=await db.rpc("delete_employee_contract_history",{p_contract_id:contract.id});
   if(deleteError)throw deleteError;
   setContracts(current=>current.filter(item=>item.id!==contract.id));
   setNotice("Riwayat kontrak dan dokumen terkait berhasil dihapus.");
  }catch(e){setError(e instanceof Error?e.message:"Riwayat kontrak gagal dihapus.");}
  finally{setSaving(false);}
 }
 async function deleteContractDocument(contract:Contract){
  if(!contract.document_path)return;
  const confirmed=window.confirm("Hapus dokumen kontrak ini secara permanen? Catatan kontrak dan riwayatnya tetap dipertahankan.");
  if(!confirmed)return;
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();
   if(authError)throw authError;
   if(!user)throw new Error("Sesi login berakhir.");
   const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
   if(profileError)throw profileError;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak. Hanya Super Admin atau HRD yang dapat menghapus dokumen.");
   const {error:removeError}=await db.storage.from("employee-contracts").remove([contract.document_path]);
   if(removeError)throw removeError;
   const {error:updateError}=await db.from("employee_contracts").update({document_path:null}).eq("id",contract.id);
   if(updateError)throw new Error("File sudah terhapus, tetapi referensi database gagal diperbarui: "+updateError.message);
   setContracts(current=>current.map(item=>item.id===contract.id?{...item,document_path:null}:item));
   setNotice("Dokumen kontrak berhasil dihapus. Riwayat kontrak tetap tersimpan.");
  }catch(e){setError(e instanceof Error?e.message:"Dokumen kontrak gagal dihapus.");}
  finally{setSaving(false);}
 }
 async function save(){
  if(!draft.employee_id||!draft.start_date){setError("Karyawan dan tanggal mulai kontrak wajib diisi.");return;}
  if(draft.end_date&&draft.end_date<draft.start_date){setError("Tanggal akhir kontrak tidak boleh sebelum tanggal mulai.");return;}
  if(documentFile){
   const validType=["application/pdf","image/jpeg","image/png"].includes(documentFile.type);
   if(!validType){setError("Dokumen harus berformat PDF, JPG, atau PNG.");return;}
   if(documentFile.size>MAX_CONTRACT_FILE_SIZE){setError("Ukuran dokumen maksimal 10 MB.");return;}
  }
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();
   const {data:{user},error:authError}=await db.auth.getUser();if(authError)throw authError;if(!user)throw new Error("Sesi login berakhir.");
   const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pError)throw pError;
   if(!profile?.is_active||![ "SUPER_ADMIN","HRD" ].includes(profile.role))throw new Error("Akses ditolak.");
   const active=contracts.filter(c=>c.employee_id===draft.employee_id&&c.status==="ACTIVE").sort((a,b)=>b.start_date.localeCompare(a.start_date))[0];
   const employee=employees.find(e=>e.id===draft.employee_id);
   if(active&&draft.start_date<=active.start_date)throw new Error("Tanggal mulai kontrak baru harus lebih baru dari kontrak aktif.");
   if(active&&active.end_date&&draft.start_date<=active.end_date)throw new Error("Tanggal mulai kontrak baru harus setelah tanggal akhir kontrak aktif.");
   if(!active&&employee?.end_date&&draft.start_date<=employee.end_date)throw new Error("Tanggal mulai kontrak baru harus setelah tanggal akhir kerja pada Master Data.");
   let uploadedPath:string|null=null;
   if(documentFile){
    setUploading(true);
    const ext=documentFile.name.split(".").pop()?.toLowerCase()||"pdf";
    const safeName=documentFile.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100)||`contract.${ext}`;
    uploadedPath=`${draft.employee_id}/${crypto.randomUUID()}-${safeName}`;
    const {error:uploadError}=await db.storage.from("employee-contracts").upload(uploadedPath,documentFile,{contentType:documentFile.type,upsert:false});
    if(uploadError)throw uploadError;
   }
   const {data:renewed,error:renewError}=await db.rpc("renew_employee_contract",{
    p_employee_id:draft.employee_id,
    p_contract_number:draft.contract_number.trim()||null,
    p_contract_type:draft.contract_type,
    p_start_date:draft.start_date,
    p_end_date:draft.end_date||null,
    p_notes:draft.notes.trim()||null,
    p_project:draft.project.trim()||null
   });
   if(renewError){
    if(uploadedPath)await db.storage.from("employee-contracts").remove([uploadedPath]);
    throw renewError;
   }
   if(!renewed){
    if(uploadedPath)await db.storage.from("employee-contracts").remove([uploadedPath]);
    throw new Error("Pembaruan kontrak tidak menghasilkan catatan baru.");
   }
   if(uploadedPath){
    const {error:pathError}=await db.from("employee_contracts").update({document_path:uploadedPath}).eq("id",renewed);
    if(pathError)throw new Error("Kontrak tersimpan, tetapi path dokumen gagal disimpan: "+pathError.message);
   }
   setModal(false);setDocumentFile(null);setNotice("Kontrak kerja berhasil disimpan. Riwayat kontrak sebelumnya tetap tersimpan.");

   await load();
  }catch(e){setError(e instanceof Error?e.message:"Kontrak gagal disimpan.");}
  finally{setUploading(false);setSaving(false);}
 }

 return <div className="space-y-6">
  <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
   <div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">PEOPLE · EMPLOYMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Kontrak Kerja</h1><p className="mt-2 max-w-2xl text-sm text-slate-500">Pantau masa kontrak karyawan dan catat perpanjangan tanpa menghapus riwayat kontrak sebelumnya.</p></div>
   <button onClick={()=>void load()} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700"><RefreshCw size={15}/> Muat Ulang</button>
  </header>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
  <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{stats.map(s=><article key={s.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-500">{s.label}</span><span className={"rounded-xl p-2 "+s.tone}>{s.icon}</span></div><p className="mt-3 text-2xl font-semibold tabular-nums text-slate-900">{loading?"—":s.value}</p></article>)}</section>
  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
   <div className="grid gap-3 md:grid-cols-[1fr_220px_230px]">
    <label className={label}>Cari karyawan / NPK / nomor kontrak<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Ketik nama, NPK, atau nomor kontrak..." className={field}/></label>
    <label className={label}>Status kontrak<select value={filter} onChange={e=>setFilter(e.target.value)} className={field}><option value="ALL">Semua status</option><option value="AKTIF">Aktif</option><option value="SEGERA BERAKHIR">Segera berakhir (90 hari)</option><option value="BERAKHIR">Sudah berakhir</option><option value="BELUM DICATAT">Belum dicatat</option><option value="TANPA BATAS">Tanpa batas waktu</option></select></label>
    <label className={label}>Karyawan<select value={employeeFilter} onChange={e=>setEmployeeFilter(e.target.value)} className={field}><option value="ALL">Semua karyawan</option>{employees.map(e=><option key={e.id} value={e.id}>{e.npk} · {e.full_name}</option>)}</select></label>
   </div>
  </section>
  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
   <div className="flex flex-col justify-between gap-2 border-b border-slate-100 p-5 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Daftar Masa Kontrak</h2><p className="mt-1 text-xs text-slate-500">Status segera berakhir menggunakan ambang 90 hari dari tanggal hari ini.</p></div><span className="text-xs text-slate-500">{visible.length} dari {employees.length} karyawan</span></div>
   <div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3 font-semibold">NPK / Karyawan</th><th className="px-4 py-3 font-semibold">Departemen</th><th className="px-4 py-3 font-semibold">Jabatan</th><th className="px-4 py-3 font-semibold">Jenis Kontrak</th><th className="px-4 py-3 font-semibold">Nomor Kontrak</th><th className="px-4 py-3 font-semibold">Mulai</th><th className="px-4 py-3 font-semibold">Berakhir</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 text-right font-semibold">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
    {loading?<tr><td colSpan={9} className="p-10 text-center text-slate-400">Memuat data kontrak...</td></tr>:visible.length===0?<tr><td colSpan={9} className="p-10 text-center text-slate-400">Belum ada data karyawan atau data sesuai filter.</td></tr>:visible.map(item=><tr key={item.employee.id} className="hover:bg-slate-50/70"><td className="px-4 py-3"><p className="font-semibold text-slate-800">{item.employee.npk}</p><p className="mt-0.5 text-xs text-slate-500">{item.employee.full_name}</p></td><td className="px-4 py-3 text-slate-600">{relationName(item.employee.departments)||"—"}</td><td className="px-4 py-3 text-slate-600">{relationName(item.employee.positions)||"—"}</td><td className="px-4 py-3">{item.current?contractTypeLabel(item.current.contract_type):"—"}</td><td className="px-4 py-3 text-slate-600">{item.current?.contract_number||"—"}</td><td className="whitespace-nowrap px-4 py-3 text-slate-600">{dateLabel(item.current?.start_date||null)}</td><td className="whitespace-nowrap px-4 py-3 text-slate-600">{dateLabel(item.end||null)}</td><td className="px-4 py-3"><span className={"rounded-full px-2.5 py-1 text-xs font-semibold "+(item.status==="AKTIF"||item.status==="TANPA BATAS"?"bg-emerald-50 text-emerald-700":item.status==="SEGERA BERAKHIR"?"bg-amber-50 text-amber-700":item.status==="BERAKHIR"?"bg-rose-50 text-rose-700":"bg-slate-100 text-slate-600")}>{item.status}</span></td><td className="px-4 py-3 text-right"><div className="inline-flex gap-1.5">{item.current?.document_path&&item.current.id!=="legacy"&&<button onClick={()=>void openContractDocument(item.current as Contract)} title="Buka dokumen kontrak" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600"><ExternalLink size={13}/> Dokumen</button>}<button onClick={()=>previewContract(item.employee,item.current as Contract)} disabled={!item.current||item.current.id==="legacy"} title="Pratinjau kontrak" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40"><FileText size={13}/> Pratinjau</button><button onClick={()=>beginRenewal(item.employee.id)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"><Plus size={13}/> Perbarui</button><button onClick={()=>setHistory(item.employee)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600"><History size={13}/> Riwayat</button></div></td></tr>)}
   </tbody></table></div>
  </section>
  {modal&&<div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-2xl rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">Perbarui Kontrak Kerja</h2><p className="mt-1 text-xs text-slate-500">Pembaruan membuat catatan baru dan mempertahankan kontrak sebelumnya.</p></div><button onClick={()=>setModal(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18}/></button></div><div className="grid gap-4 p-5 sm:grid-cols-2">
   <label className={label}>Karyawan *<select value={draft.employee_id} onChange={e=>setDraft({...draft,employee_id:e.target.value})} className={field}><option value="">Pilih karyawan</option>{employees.filter(e=>e.employment_status==="ACTIVE").map(e=><option key={e.id} value={e.id}>{e.npk} · {e.full_name}</option>)}</select></label>
   <label className={label}>Jenis kontrak *<select value={draft.contract_type} onChange={e=>setDraft({...draft,contract_type:e.target.value})} className={field}><option value="PKWT">PKWT</option><option value="PKWTT">PKWTT</option><option value="PHL">PHL</option><option value="PROBATION">Probation</option><option value="OTHER">Lainnya</option></select></label>
   <label className={label}>Nomor kontrak<input value={draft.contract_number} onChange={e=>setDraft({...draft,contract_number:e.target.value})} className={field} placeholder="Nomor dokumen kontrak"/></label>
   <label className={label}>Tanggal mulai *<input type="date" value={draft.start_date} onChange={e=>setDraft({...draft,start_date:e.target.value})} className={field}/></label>
   <label className={label}>Tanggal berakhir<input type="date" value={draft.end_date} onChange={e=>setDraft({...draft,end_date:e.target.value})} className={field}/></label>
   <label className={label+" sm:col-span-2"}>Project<input value={draft.project} onChange={e=>setDraft({...draft,project:e.target.value})} className={field} placeholder="Nama project / pekerjaan"/></label>
   <label className={label+" sm:col-span-2"}>Dokumen kontrak (PDF, JPG, PNG)<input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e=>setDocumentFile(e.target.files?.[0]||null)} className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-emerald-700"/><span className="mt-1 block text-[11px] font-normal text-slate-400">Maksimal 10 MB. File disimpan secara privat; tautan hanya dibuat saat diminta.</span>{documentFile&&<span className="mt-1 block text-xs font-medium text-emerald-700">{documentFile.name}</span>}</label>
   <label className={label+" sm:col-span-2"}>Catatan<textarea rows={3} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-emerald-500" placeholder="Contoh: Perpanjangan kontrak sesuai addendum nomor ..."/></label>
   {error&&<div className="sm:col-span-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
  </div><div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:justify-end"><button onClick={()=>setModal(false)} className="h-10 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-600">Batal</button><button onClick={()=>void save()} disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{uploading?"Mengunggah dokumen...":saving?"Menyimpan...":"Simpan Kontrak"}</button></div></div></div>}
  {history&&<div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-2xl rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">Riwayat Kontrak</h2><p className="mt-1 text-xs text-slate-500">{history.npk} · {history.full_name}</p></div><button onClick={()=>setHistory(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18}/></button></div><div className="max-h-[65vh] overflow-y-auto p-5"><div className="space-y-3">{contracts.filter(c=>c.employee_id===history.id).sort((a,b)=>b.start_date.localeCompare(a.start_date)).map(c=><article key={c.id} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-slate-800">{contractTypeLabel(c.contract_type)} {c.contract_number||""}</p><p className="mt-1 text-xs text-slate-500">{dateLabel(c.start_date)} — {dateLabel(c.end_date)}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{c.status}</span></div>{c.notes&&<p className="mt-2 text-sm text-slate-600">{c.notes}</p>}<div className="mt-3 flex flex-wrap gap-2"><button onClick={()=>previewContract(history,c)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"><FileText size={13}/> Pratinjau kontrak</button>{c.document_path&&<><button onClick={()=>void openContractDocument(c)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"><ExternalLink size={13}/> Buka dokumen</button><button onClick={()=>void deleteContractDocument(c)} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 disabled:opacity-50"><X size={13}/> Hapus dokumen</button></>}<button onClick={()=>void deleteContractHistory(c)} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 disabled:opacity-50"><X size={13}/> Hapus riwayat</button></div></article>)}{contracts.filter(c=>c.employee_id===history.id).length===0&&<p className="text-sm text-slate-500">Belum ada riwayat kontrak tercatat.</p>}</div></div><div className="border-t border-slate-100 px-5 py-4 text-right"><button onClick={()=>setHistory(null)} className="h-10 rounded-xl border border-slate-200 px-4 text-sm">Tutup</button></div></div></div>}

  {printTarget&&<div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-3 print:hidden">
  <div className="flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
   <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
    <div><h2 className="font-semibold text-slate-900">Pratinjau Kontrak Kerja</h2><p className="text-xs text-slate-500">{printTarget.employee.npk} · {printTarget.employee.full_name}</p></div>
    <button onClick={closePreview} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Tutup pratinjau"><X size={18}/></button>
   </div>
   <div className="flex-1 overflow-auto bg-slate-100 p-5">
    <div className="mx-auto w-full max-w-[794px] bg-white p-8 shadow-md">
     <div className="contract-preview-document">
      <div className="mb-5 flex items-center gap-4 border-b-4 border-double border-slate-800 pb-3">
       <div className="grid h-14 w-14 place-items-center rounded-full border border-slate-700 text-base font-bold">{company?.logoText||"APP"}</div>
       <div><h1 className="text-sm font-bold uppercase">{company?.legalName||company?.name||"PT ABDI PUTRA PRATAMA"}</h1><p className="text-xs text-slate-600">{company?.headOfficeAddress||""}</p><p className="text-xs text-slate-600">{[company?.headOfficeCity,company?.headOfficeProvince,company?.phone].filter(Boolean).join(" · ")}</p></div>
      </div>
      <h2 className="text-center text-base font-bold underline">PERJANJIAN KERJA HARIAN LEPAS</h2>
      <p className="mt-4 text-sm font-semibold">Nomor: {printTarget.contract.contract_number||"________"}/SPKHL/APP-HRD/{monthRoman(printTarget.contract.start_date)}/{new Date(printTarget.contract.start_date+"T00:00:00").getFullYear()}</p>
      <div className="mt-4 space-y-3 text-justify text-xs leading-relaxed">
       <p>Pada tanggal <b>{dateLabel(printTarget.contract.start_date)}</b>, para pihak di bawah ini bermaksud membuat perjanjian kerja dengan rincian identitas sebagai berikut:</p>
       <h3 className="font-bold">PIHAK PERTAMA — PERUSAHAAN</h3>
       <table className="w-full border-collapse text-xs"><tbody>
        <tr><td className="w-1/3 border p-2 font-semibold">Nama perusahaan</td><td className="border p-2">{company?.legalName||company?.name||"________________"}</td></tr>
        <tr><td className="border p-2 font-semibold">Alamat</td><td className="border p-2">{company?.headOfficeAddress||"________________"}</td></tr>
        <tr><td className="border p-2 font-semibold">NPWP / NIB</td><td className="border p-2">{[company?.npwp,company?.nib].filter(Boolean).join(" / ")||"________________"}</td></tr>
        <tr><td className="border p-2 font-semibold">Diwakili oleh</td><td className="border p-2">____________________________</td></tr>
        <tr><td className="border p-2 font-semibold">Jabatan</td><td className="border p-2">____________________________</td></tr>
       </tbody></table>
       <h3 className="font-bold">PIHAK KEDUA — KARYAWAN</h3>
       <table className="w-full border-collapse text-xs"><tbody>
        <tr><td className="w-1/3 border p-2 font-semibold">Nama</td><td className="border p-2">{printTarget.employee.full_name}</td></tr>
        <tr><td className="border p-2 font-semibold">Tempat/Tgl Lahir</td><td className="border p-2">{printTarget.employee.birth_place||"«TEMPAT_LAHIR»"}, {printTarget.employee.birth_date?dateLabel(printTarget.employee.birth_date):"«TANGGAL_LAHIR»"}</td></tr>
        <tr><td className="border p-2 font-semibold">Alamat</td><td className="border p-2">{printTarget.employee.address||"«ALAMAT»"}</td></tr>
        <tr><td className="border p-2 font-semibold">No. KTP</td><td className="border p-2">{printTarget.employee.nik||"«NIK»"}</td></tr>
       </tbody></table>
       <h3 className="mt-2 font-bold">RINGKASAN KETENTUAN KERJA</h3>
       <table className="w-full border-collapse text-xs"><tbody>
        <tr><td className="w-1/3 border p-2 font-semibold">Jangka Waktu</td><td className="border p-2">{durationLabel(printTarget.contract.start_date,printTarget.contract.end_date)}</td></tr>
        <tr><td className="border p-2 font-semibold">Mulai Tanggal</td><td className="border p-2">{dateLabel(printTarget.contract.start_date)}</td></tr>
        <tr><td className="border p-2 font-semibold">Berakhir Tanggal</td><td className="border p-2">{dateLabel(printTarget.contract.end_date)}</td></tr>
        <tr><td className="border p-2 font-semibold">Project</td><td className="border p-2">{printTarget.contract.project||"________________"}</td></tr>
       </tbody></table>
       <p className="mt-3 border p-3 text-[10px]"><b>PERHATIAN — DRAFT UNTUK DILENGKAPI</b><br/>Lengkapi dan tinjau klausul perjanjian serta identitas penandatangan sebelum dokumen final ditandatangani.</p>
       <h3 className="font-bold">PERSETUJUAN PARA PIHAK</h3>
       <p>Dengan menandatangani dokumen final, para pihak menyatakan telah membaca dan menyetujui seluruh ketentuan yang telah dilengkapi dalam perjanjian ini.</p>
       <div className="mt-8 grid grid-cols-2 gap-10 text-xs"><div><b>PIHAK PERTAMA</b><p>{company?.legalName||company?.name||"Perusahaan"}</p><div className="h-20"/><p>Nama: ____________________</p><p>Jabatan: __________________</p></div><div><b>PIHAK KEDUA</b><p>{printTarget.employee.full_name}</p><div className="h-20"/><p>Nama: {printTarget.employee.full_name}</p><p>NPK: {printTarget.employee.npk}</p></div></div>
      </div>
    </div>
   </div>
   <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
    <p className="text-xs text-slate-500">Periksa data dan tata letak sebelum mencetak.</p>
    <div className="flex gap-2"><button onClick={closePreview} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Tutup</button><button onClick={confirmPrint} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white"><Printer size={15}/> Cetak / Simpan PDF</button></div>
   </div>
  </div>
 </div>}
  {printTarget&&<section className="contract-print-sheet" aria-label="Draft kontrak kerja">
   <header className="contract-print-header">
    <div className="contract-print-logo">{company?.logoText||"APP"}</div>
    <div className="contract-print-company"><h1>{company?.legalName||company?.name||"NAMA PERUSAHAAN"}</h1><p>{company?.headOfficeAddress||"Alamat kantor pusat belum diisi"}</p><p>{[company?.headOfficeCity,company?.headOfficeProvince,company?.headOfficePostalCode].filter(Boolean).join(", ")}</p><p>{[company?.phone,company?.email,company?.website].filter(Boolean).join(" | ")}</p></div>
   </header>
   <div className="contract-print-title"><h2>PERJANJIAN KERJA HARIAN LEPAS</h2></div>
   <p className="contract-print-intro">Nomor: {printTarget.contract.contract_number||"________"}/SPKHL/APP HRD/{monthRoman(printTarget.contract.start_date)}/{new Date(printTarget.contract.start_date+"T00:00:00").getFullYear()}</p>
   <p className="contract-print-page2-number">Nomor : {printTarget.contract.contract_number||"________"}/SPKHL/APP-HRD/{monthRoman(printTarget.contract.start_date)}/{new Date(printTarget.contract.start_date+"T00:00:00").getFullYear()}</p>
   <p>Pada tanggal <strong>{printDate(printTarget.contract.start_date)}</strong>, para pihak di bawah ini bermaksud membuat perjanjian kerja dengan rincian identitas sebagai berikut:</p>
   <h3>PIHAK PERTAMA — PERUSAHAAN</h3>
   <table><tbody>
    <tr><td>Nama perusahaan</td><td>{company?.legalName||company?.name||"____________________________"}</td></tr>
    <tr><td>Alamat</td><td>{[company?.headOfficeAddress,company?.headOfficeCity,company?.headOfficeProvince].filter(Boolean).join(", ")||"____________________________"}</td></tr>
    <tr><td>NPWP / NIB</td><td>{[company?.npwp,company?.nib].filter(Boolean).join(" / ")||"____________________________"}</td></tr>
    <tr><td>Diwakili oleh</td><td>________________________________________</td></tr>
    <tr><td>Jabatan</td><td>________________________________________</td></tr>
   </tbody></table>
   <h3>PIHAK KEDUA — KARYAWAN</h3>
   <table><tbody>
    <tr><td>Nama</td><td>{printTarget.employee.full_name}</td></tr>
    <tr><td>Tempat/Tgl Lahir</td><td>{printTarget.employee.birth_place||"«TEMPAT_LAHIR»"}, {printTarget.employee.birth_date?dateLabel(printTarget.employee.birth_date):"«TANGGAL_LAHIR»"}</td></tr>
    <tr><td>Alamat</td><td>{printTarget.employee.address||"«ALAMAT»"}</td></tr>
    <tr><td>No. KTP</td><td>{printTarget.employee.nik||"«NIK»"}</td></tr>
   </tbody></table>
   <h3>RINGKASAN KETENTUAN KERJA</h3>
   <table><tbody>
    <tr><td>Jangka Waktu</td><td>{durationLabel(printTarget.contract.start_date,printTarget.contract.end_date)}</td></tr>
    <tr><td>Mulai Tanggal</td><td>{dateLabel(printTarget.contract.start_date)}</td></tr>
    <tr><td>Berakhir Tanggal</td><td>{dateLabel(printTarget.contract.end_date)}</td></tr>
    <tr><td>Project</td><td>{printTarget.contract.project||"____________________________"}</td></tr>
   </tbody></table>
   <div className="contract-print-warning"><strong>PERHATIAN — DRAFT UNTUK DILENGKAPI</strong><br/>Dokumen ini merupakan format awal untuk keperluan administrasi. Klausul mengenai ruang lingkup pekerjaan, upah dan tunjangan, waktu kerja, hak dan kewajiban, cuti, disiplin, jaminan sosial, pengakhiran hubungan kerja, penyelesaian perselisihan, serta ketentuan khusus perusahaan belum dimasukkan. Lengkapi dan tinjau oleh HRD/personalia dan pihak berwenang sebelum digunakan atau ditandatangani.</div>
   <h3>PERSETUJUAN PARA PIHAK</h3>
   <p>Dengan menandatangani dokumen final, para pihak menyatakan telah membaca dan menyetujui seluruh ketentuan yang telah dilengkapi dalam perjanjian ini.</p>
   <div className="contract-print-signatures">
    <div><strong>PIHAK PERTAMA</strong><br/>{company?.legalName||company?.name||"Perusahaan"}<div className="contract-print-signspace"></div>Nama: __________________________<br/>Jabatan: ________________________<br/>Tanggal: ________________________</div>
    <div><strong>PIHAK KEDUA</strong><br/>{printTarget.employee.full_name}<div className="contract-print-signspace"></div>Nama: {printTarget.employee.full_name}<br/>NPK: {printTarget.employee.npk}<br/>Tanggal: ________________________</div>
   </div>
   <footer className="contract-print-footer">Draft administrasi HRM · Dicetak {dateLabel(today())} · Belum berlaku sebagai perjanjian final sebelum seluruh klausul dilengkapi dan ditandatangani.</footer>
  </section>}
 </div>;
}
