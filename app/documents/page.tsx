"use client";

import { useEffect, useState } from "react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";
import { ExternalLink, RefreshCw } from "lucide-react";

const field="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-500";
type DocumentRow={id:string;employeeName:string;npk:string;contractNumber:string;contractType:string;startDate:string;endDate:string|null;documentPath:string;createdAt:string};

export default function DocumentsPage(){
  const [rows,setRows]=useState<DocumentRow[]>([]);
  const [search,setSearch]=useState("");
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");

  async function load(){
    setLoading(true);
    setError("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Silakan masuk kembali.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!profile?.is_active||!profile.role)throw new Error("Akses hanya untuk pengguna sistem yang aktif.");
      const {data,error:queryError}=await db.from("employee_contracts").select("id,contract_number,contract_type,start_date,end_date,document_path,created_at,employees(npk,full_name)").not("document_path","is",null).order("created_at",{ascending:false}).limit(1000);
      if(queryError)throw queryError;
      setRows((data||[]).map((row:any)=>{
        const employee=Array.isArray(row.employees)?row.employees[0]:row.employees;
        return {id:row.id,employeeName:employee?.full_name||"Karyawan",npk:employee?.npk||"—",contractNumber:row.contract_number||"—",contractType:row.contract_type||"—",startDate:row.start_date,endDate:row.end_date,documentPath:row.document_path,createdAt:row.created_at};
      }));
    }catch(e){setError(e instanceof Error?e.message:"Dokumen gagal dimuat.");}
    finally{setLoading(false);}
  }

  useEffect(()=>{void load();},[]);

  async function openDocument(path:string){
    try{
      const db=createClient();
      const {data,error}=await db.storage.from("employee-contracts").createSignedUrl(path,300);
      if(error)throw error;
      if(!data?.signedUrl)throw new Error("Tautan dokumen tidak tersedia.");
      window.open(data.signedUrl,"_blank","noopener,noreferrer");
    }catch(e){setError(e instanceof Error?e.message:"Dokumen gagal dibuka.");}
  }

  const visible=rows.filter(row=>[row.employeeName,row.npk,row.contractNumber].join(" ").toLowerCase().includes(search.toLowerCase()));

  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-7 sm:px-6 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-6xl">
    <div className="mb-7"><p className="text-[10px] font-semibold tracking-[.18em] text-emerald-700">DOCUMENT WORKSPACE</p><h1 className="mt-1 text-2xl font-semibold text-slate-900 sm:text-3xl">Pembuatan Dokumen</h1><p className="mt-2 text-sm text-slate-500">Akses dokumen kontrak yang telah dibuat dan disimpan di sistem.</p></div>
    {error&&<div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold text-slate-900">Dokumen Berhasil Dibuat</h2><p className="mt-1 text-xs text-slate-500">Daftar file kontrak yang telah diunggah dan tersimpan.</p></div><button onClick={()=>void load()} className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs text-slate-700"><RefreshCw size={14}/> Muat ulang</button></div>
      <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nama karyawan, NPK, atau nomor kontrak..." className={field+" mb-4"}/>
      <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-3">Karyawan</th><th className="px-3 py-3">Nomor kontrak</th><th className="px-3 py-3">Jenis</th><th className="px-3 py-3">Masa berlaku</th><th className="px-3 py-3">Dibuat</th><th className="px-3 py-3 text-right">Dokumen</th></tr></thead><tbody className="divide-y divide-slate-100">
        {loading?<tr><td colSpan={6} className="p-8 text-center text-slate-500">Memuat dokumen...</td></tr>:visible.map(row=><tr key={row.id}><td className="px-3 py-3"><p className="font-medium text-slate-800">{row.employeeName}</p><p className="text-xs text-slate-500">{row.npk}</p></td><td className="px-3 py-3 text-slate-700">{row.contractNumber}</td><td className="px-3 py-3 text-slate-600">{row.contractType}</td><td className="px-3 py-3 text-xs text-slate-600">{row.startDate} — {row.endDate||"Tidak ditentukan"}</td><td className="px-3 py-3 text-xs text-slate-600">{new Date(row.createdAt).toLocaleDateString("id-ID")}</td><td className="px-3 py-3 text-right"><button onClick={()=>void openDocument(row.documentPath)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"><ExternalLink size={13}/> Buka dokumen</button></td></tr>)}
        {!loading&&visible.length===0&&<tr><td colSpan={6} className="p-8 text-center text-sm text-slate-500">Belum ada dokumen sesuai pencarian.</td></tr>}
      </tbody></table></div>
    </section>
  </div></main></div>;
}
