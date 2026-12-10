"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CalendarDays, Clock3, Plus, RefreshCw, Save, Pencil, X, Search, AlertCircle, CheckCircle2, Users } from "lucide-react";

type Shift={id:string;shift_code:string;shift_name:string;start_time:string;end_time:string;break_minutes:number;is_overnight:boolean;is_active:boolean};
type Employee={id:string;npk:string;full_name:string;department_id:string|null;position_id:string|null;employment_status:string};
type Department={id:string;name:string};
type Schedule={id:string;employee_id:string;shift_id:string|null;work_date:string;schedule_status:"SCHEDULED"|"DAY_OFF"|"HOLIDAY";notes:string|null};
type Tab="shifts"|"schedules";
const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
const msg=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String((e as {message:unknown}).message):"Terjadi kesalahan.";
const time=(v:string)=>v.slice(0,5);
const labelStatus:Record<Schedule["schedule_status"],string>={SCHEDULED:"Masuk Kerja",DAY_OFF:"Libur / OFF",HOLIDAY:"Hari Libur"};
const emptyShift=()=>({shift_code:"",shift_name:"",start_time:"08:00",end_time:"16:00",break_minutes:50,is_overnight:false,is_active:true});

export function ShiftSchedule(){
 const [tab,setTab]=useState<Tab>("schedules");
 const [shifts,setShifts]=useState<Shift[]>([]);
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [departments,setDepartments]=useState<Department[]>([]);
 const [schedules,setSchedules]=useState<Schedule[]>([]);
 const [date,setDate]=useState(today());
 const [search,setSearch]=useState("");
 const [department,setDepartment]=useState("ALL");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [shiftModal,setShiftModal]=useState(false);
 const [editingShift,setEditingShift]=useState<string|null>(null);
 const [shiftDraft,setShiftDraft]=useState(emptyShift());
 const [employeeId,setEmployeeId]=useState("");
 const [scheduleStatus,setScheduleStatus]=useState<Schedule["schedule_status"]>("SCHEDULED");
 const [shiftId,setShiftId]=useState("");
 const [notes,setNotes]=useState("");
 const [editingSchedule,setEditingSchedule]=useState<string|null>(null);

 async function load(){
  setLoading(true);setError("");
  try{
   const supabase=createClient();
   const {data:{user},error:authError}=await supabase.auth.getUser();if(authError)throw authError;
   if(!user)throw new Error("Silakan login menggunakan akun Super Admin atau HRD.");
   const {data:profile,error:pe}=await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(pe)throw pe;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak. Modul Shift & Jadwal hanya untuk Super Admin dan HRD.");
   const [sr,er,dr,wr]=await Promise.all([
    supabase.from("shifts").select("id,shift_code,shift_name,start_time,end_time,break_minutes,is_overnight,is_active").order("shift_code"),
    supabase.from("employees").select("id,npk,full_name,department_id,position_id,employment_status").eq("employment_status","ACTIVE").order("full_name"),
    supabase.from("departments").select("id,name").order("name"),
    supabase.from("work_schedules").select("id,employee_id,shift_id,work_date,schedule_status,notes").eq("work_date",date).order("created_at")
   ]);
   if(sr.error)throw sr.error;if(er.error)throw er.error;if(dr.error)throw dr.error;if(wr.error)throw wr.error;
   setShifts((sr.data||[]) as Shift[]);setEmployees((er.data||[]) as Employee[]);setDepartments((dr.data||[]) as Department[]);setSchedules((wr.data||[]) as Schedule[]);
  }catch(e){setError(msg(e));}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[date]);
 const deptMap=useMemo(()=>new Map(departments.map(d=>[d.id,d.name])),[departments]);
 const empMap=useMemo(()=>new Map(employees.map(e=>[e.id,e])),[employees]);
 const shiftMap=useMemo(()=>new Map(shifts.map(s=>[s.id,s])),[shifts]);
 const scheduledIds=new Set(schedules.map(s=>s.employee_id));
 const filtered=employees.filter(e=>{
  const q=search.trim().toLowerCase();
  return (!q||e.npk.toLowerCase().includes(q)||e.full_name.toLowerCase().includes(q))&&(department==="ALL"||e.department_id===department);
 });
 const totalMinutes=(s:Shift)=>{let a=Number(s.start_time.slice(0,2))*60+Number(s.start_time.slice(3,5));let b=Number(s.end_time.slice(0,2))*60+Number(s.end_time.slice(3,5));if(s.is_overnight||b<=a)b+=1440;return Math.max(0,b-a-s.break_minutes);};
 function openNewShift(){setEditingShift(null);setShiftDraft(emptyShift());setError("");setShiftModal(true);}
 function openEditShift(s:Shift){setEditingShift(s.id);setShiftDraft({shift_code:s.shift_code,shift_name:s.shift_name,start_time:time(s.start_time),end_time:time(s.end_time),break_minutes:s.break_minutes,is_overnight:s.is_overnight,is_active:s.is_active});setError("");setShiftModal(true);}
 async function saveShift(){
  setSaving(true);setError("");
  try{
   if(!shiftDraft.shift_code.trim()||!shiftDraft.shift_name.trim())throw new Error("Kode dan nama shift wajib diisi.");
   if(shiftDraft.break_minutes<0||shiftDraft.break_minutes>600)throw new Error("Durasi istirahat tidak valid.");
   const payload={...shiftDraft,shift_code:shiftDraft.shift_code.trim().toUpperCase(),shift_name:shiftDraft.shift_name.trim()};
   const supabase=createClient();const result=editingShift?await supabase.from("shifts").update(payload).eq("id",editingShift):await supabase.from("shifts").insert(payload);
   if(result.error)throw result.error;setShiftModal(false);setNotice("Master shift berhasil disimpan.");await load();
  }catch(e){setError(msg(e));}finally{setSaving(false);}
 }
 function resetSchedule(){setEditingSchedule(null);setEmployeeId("");setScheduleStatus("SCHEDULED");setShiftId(shifts.find(s=>s.is_active)?.id||"");setNotes("");}
 function editSchedule(s:Schedule){setEditingSchedule(s.id);setEmployeeId(s.employee_id);setScheduleStatus(s.schedule_status);setShiftId(s.shift_id||"");setNotes(s.notes||"");setError("");setNotice("");}
 async function saveSchedule(){
  setSaving(true);setError("");
  try{
   if(!employeeId)throw new Error("Pilih karyawan terlebih dahulu.");
   if(scheduleStatus==="SCHEDULED"&&!shiftId)throw new Error("Pilih shift untuk jadwal masuk kerja.");
   const payload={employee_id:employeeId,work_date:date,schedule_status:scheduleStatus,shift_id:scheduleStatus==="SCHEDULED"?shiftId:null,notes:notes.trim()||null};
   const supabase=createClient();
   const result=editingSchedule?await supabase.from("work_schedules").update(payload).eq("id",editingSchedule):await supabase.from("work_schedules").upsert(payload,{onConflict:"employee_id,work_date"});
   if(result.error)throw result.error;setNotice("Jadwal karyawan berhasil disimpan.");resetSchedule();await load();
  }catch(e){setError(msg(e));}finally{setSaving(false);}
 }
 async function deleteSchedule(s:Schedule){
  if(!window.confirm("Hapus jadwal karyawan ini?"))return;
  try{const {error:e}=await createClient().from("work_schedules").delete().eq("id",s.id);if(e)throw e;setNotice("Jadwal berhasil dihapus.");await load();}catch(e){setError(msg(e));}
 }
 const field="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-600";
 const lab="block text-xs font-medium text-slate-600";
 return <div className="space-y-6">
  <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[0.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Shift & Jadwal</h1><p className="mt-2 text-sm text-slate-500">Atur jam kerja dan penugasan shift setiap karyawan.</p></div><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></header>
  <div className="grid gap-3 sm:grid-cols-3"><Stat label="Shift Aktif" value={shifts.filter(s=>s.is_active).length} icon={<Clock3 size={18}/>}/><Stat label="Karyawan Aktif" value={employees.length} icon={<Users size={18}/>}/><Stat label="Jadwal Terisi" value={schedules.length} icon={<CalendarDays size={18}/>}/></div>
  <div className="flex gap-1 rounded-xl bg-slate-100 p-1 sm:w-fit"><button onClick={()=>{setTab("schedules");setError("");setNotice("");}} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab==="schedules"?"bg-white text-emerald-800 shadow-sm":"text-slate-500"}`}>Jadwal Karyawan</button><button onClick={()=>{setTab("shifts");setError("");setNotice("");}} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab==="shifts"?"bg-white text-emerald-800 shadow-sm":"text-slate-500"}`}>Master Shift</button></div>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}</div>}
  {tab==="shifts"?<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">Master Shift Kerja</h2><p className="mt-1 text-xs text-slate-500">Durasi efektif dihitung dari jam mulai sampai selesai dikurangi waktu istirahat.</p></div><button onClick={openNewShift} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white"><Plus size={16}/> Tambah Shift</button></div><div className="grid gap-3 p-4 md:grid-cols-2">{shifts.map(s=><article key={s.id} className="rounded-xl border border-slate-200 p-4"><div className="flex items-start justify-between"><div><span className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">{s.shift_code}</span><h3 className="mt-3 font-semibold text-slate-900">{s.shift_name}</h3></div><button onClick={()=>openEditShift(s)} className="rounded-lg border border-slate-200 p-2 text-slate-600"><Pencil size={15}/></button></div><div className="mt-3 grid grid-cols-2 gap-2 text-sm"><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Jam Kerja</p><p className="mt-1 font-semibold">{time(s.start_time)} – {time(s.end_time)}{s.is_overnight?" (+1 hari)":""}</p></div><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Jam Efektif</p><p className="mt-1 font-semibold">{Math.floor(totalMinutes(s)/60)} jam {totalMinutes(s)%60} menit</p></div></div><p className="mt-3 text-xs text-slate-500">Istirahat {s.break_minutes} menit · {s.is_active?"Aktif":"Nonaktif"}</p></article>)}</div>{!shifts.length&&!loading&&<p className="p-8 text-center text-sm text-slate-500">Belum ada master shift.</p>}</section>:<>
   <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="grid gap-3 md:grid-cols-4"><label className={lab}>Tanggal kerja<input type="date" value={date} onChange={e=>{setDate(e.target.value);resetSchedule();}} className={field}/></label><label className={lab}>Departemen<select value={department} onChange={e=>setDepartment(e.target.value)} className={field}><option value="ALL">Semua Departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label className={lab+" md:col-span-2"}>Cari karyawan<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="NPK atau nama karyawan..." className={field}/></label></div></section>
   <section className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,.7fr)]"><div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Daftar Jadwal</h2><p className="mt-1 text-xs text-slate-500">{new Date(date+"T00:00:00").toLocaleDateString("id-ID",{weekday:"long",day:"2-digit",month:"long",year:"numeric"})} · {schedules.length} jadwal tersimpan</p></div><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">Karyawan</th><th className="px-4 py-3">Departemen</th><th className="px-4 py-3">Jadwal</th><th className="px-4 py-3">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={4} className="p-8 text-center text-slate-500">Memuat jadwal...</td></tr>:schedules.length===0?<tr><td colSpan={4} className="p-8 text-center text-slate-500">Belum ada jadwal untuk tanggal ini.</td></tr>:schedules.map(s=>{const e=empMap.get(s.employee_id);const sh=s.shift_id?shiftMap.get(s.shift_id):undefined;return <tr key={s.id}><td className="px-4 py-3"><p className="font-semibold text-slate-800">{e?.full_name||"Karyawan"}</p><p className="text-xs text-slate-500">{e?.npk||"—"}</p></td><td className="px-4 py-3 text-slate-600">{deptMap.get(e?.department_id||"")||"—"}</td><td className="px-4 py-3"><p className="font-medium">{labelStatus[s.schedule_status]}</p><p className="text-xs text-slate-500">{sh?sh.shift_name+" · "+time(sh.start_time)+"–"+time(sh.end_time):s.schedule_status==="SCHEDULED"?"Shift belum dipilih":"—"}</p></td><td className="px-4 py-3"><div className="flex gap-1"><button onClick={()=>editSchedule(s)} className="rounded-lg border border-slate-200 p-2 text-slate-600"><Pencil size={14}/></button><button onClick={()=>void deleteSchedule(s)} className="rounded-lg border border-slate-200 p-2 text-rose-600"><X size={14}/></button></div></td></tr>})}</tbody></table></div></div>
   <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">{editingSchedule?"Ubah Jadwal":"Tetapkan Jadwal"}</h2><p className="mt-1 text-xs text-slate-500">Satu karyawan untuk tanggal yang dipilih.</p></div><CalendarDays className="text-emerald-700" size={20}/></div><div className="mt-4 space-y-3"><label className={lab}>Karyawan<select value={employeeId} onChange={e=>setEmployeeId(e.target.value)} className={field}><option value="">Pilih karyawan</option>{filtered.map(e=><option key={e.id} value={e.id}>{e.npk} · {e.full_name}</option>)}</select></label><label className={lab}>Status jadwal<select value={scheduleStatus} onChange={e=>setScheduleStatus(e.target.value as Schedule["schedule_status"])} className={field}><option value="SCHEDULED">Masuk Kerja</option><option value="DAY_OFF">Libur / OFF</option><option value="HOLIDAY">Hari Libur</option></select></label>{scheduleStatus==="SCHEDULED"&&<label className={lab}>Shift<select value={shiftId} onChange={e=>setShiftId(e.target.value)} className={field}><option value="">Pilih shift</option>{shifts.filter(s=>s.is_active).map(s=><option key={s.id} value={s.id}>{s.shift_code} · {s.shift_name} ({time(s.start_time)}–{time(s.end_time)})</option>)}</select></label>}<label className={lab}>Catatan (opsional)<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-emerald-600"/></label><div className="flex gap-2"><button onClick={()=>void saveSchedule()} disabled={saving} className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":editingSchedule?"Simpan Perubahan":"Simpan Jadwal"}</button>{editingSchedule&&<button onClick={resetSchedule} className="h-10 rounded-xl border border-slate-200 px-3 text-sm">Batal</button>}</div></div></div></section>
   <p className="text-xs leading-5 text-slate-500">Karyawan aktif: {filtered.length} · Sudah memiliki jadwal: {schedules.length} · Belum dijadwalkan: {Math.max(0,filtered.length-schedules.filter(s=>filtered.some(e=>e.id===s.employee_id)).length)}. Penetapan jadwal dilakukan per tanggal; jadwal yang sudah ada pada karyawan dan tanggal yang sama akan diperbarui.</p>
  </>}
  {shiftModal&&<div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{editingShift?"Edit Shift":"Tambah Shift"}</h2><button onClick={()=>setShiftModal(false)} className="rounded-lg p-2 text-slate-400"><X size={18}/></button></div><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className={lab}>Kode Shift<input value={shiftDraft.shift_code} onChange={e=>setShiftDraft(v=>({...v,shift_code:e.target.value}))} className={field} placeholder="S1"/></label><label className={lab}>Nama Shift<input value={shiftDraft.shift_name} onChange={e=>setShiftDraft(v=>({...v,shift_name:e.target.value}))} className={field} placeholder="Shift 1"/></label><label className={lab}>Jam Mulai<input type="time" value={shiftDraft.start_time} onChange={e=>setShiftDraft(v=>({...v,start_time:e.target.value}))} className={field}/></label><label className={lab}>Jam Selesai<input type="time" value={shiftDraft.end_time} onChange={e=>setShiftDraft(v=>({...v,end_time:e.target.value}))} className={field}/></label><label className={lab}>Istirahat (menit)<input type="number" min="0" max="600" value={shiftDraft.break_minutes} onChange={e=>setShiftDraft(v=>({...v,break_minutes:Number(e.target.value)}))} className={field}/></label><label className="flex items-center gap-2 pt-5 text-sm text-slate-700"><input type="checkbox" checked={shiftDraft.is_overnight} onChange={e=>setShiftDraft(v=>({...v,is_overnight:e.target.checked}))}/> Shift melewati tengah malam</label><label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input type="checkbox" checked={shiftDraft.is_active} onChange={e=>setShiftDraft(v=>({...v,is_active:e.target.checked}))}/> Shift aktif</label></div>{error&&<p className="mt-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}<div className="mt-5 flex justify-end gap-2"><button onClick={()=>setShiftModal(false)} className="h-10 rounded-xl border border-slate-200 px-4 text-sm">Batal</button><button onClick={()=>void saveShift()} disabled={saving} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white"><Save size={15}/>{saving?"Menyimpan...":"Simpan Shift"}</button></div></div></div>}
 </div>;
}
function Stat({label,value,icon}:{label:string;value:number;icon:React.ReactNode}){return <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between text-sm text-slate-500"><span>{label}</span><span className="text-emerald-700">{icon}</span></div><p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p></div>}
