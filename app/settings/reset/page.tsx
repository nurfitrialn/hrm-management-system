"use client";

import { useEffect,useState } from "react";
import Link from "next/link";
import { ArrowLeft,RotateCcw,ShieldCheck,AlertTriangle,CheckCircle2 } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { createClient } from "@/lib/supabase/client";

type Scope={employees:boolean;attendance:boolean;leave:boolean;overtime:boolean;payroll:boolean;compensation:boolean;fingerprint:boolean;contracts:boolean};
const empty:Scope={employees:false,attendance:false,leave:false,overtime:false,payroll:false,compensation:false,fingerprint:false,contracts:false};
const groups:{key:keyof Scope;title:string;desc:string}[]=[
{key:"employees",title:"Data karyawan",desc:"Master data karyawan. Hanya dapat dihapus bila tidak ada akun dan transaksi terkait."},
{key:"attendance",title:"Absensi & jadwal kerja",desc:"Absensi harian, jadwal kerja, impor fingerprint, koreksi dan log scan."},
{key:"leave",title:"Cuti & izin",desc:"Permohonan cuti dan saldo cuti."},
{key:"overtime",title:"Lembur",desc:"Pengajuan dan catatan lembur."},
{key:"payroll",title:"Payroll",desc:"Proses payroll dan slip. Payroll final yang disetujui, dibayar, atau ditutup dilindungi."},
{key:"compensation",title:"Kompensasi karyawan",desc:"Gaji dan komponen tunjangan/potongan per karyawan."},
{key:"fingerprint",title:"Pemetaan fingerprint",desc:"Hubungan ID perangkat fingerprint dengan karyawan."},
{key:"contracts",title:"Kontrak kerja",desc:"Seluruh riwayat kontrak kerja karyawan dan dokumen kontrak pada penyimpanan privat. Data karyawan tetap dipertahankan."}
];
export default function ResetSettingsPage(){
 const [allowed,setAllowed]=useState(false),[loading,setLoading]=useState(true),[scope,setScope]=useState<Scope>(empty),[phrase,setPhrase]=useState(""),[preview,setPreview]=useState(""),[result,setResult]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 useEffect(()=>{let live=true;(async()=>{try{const db=createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Sesi login tidak ditemukan.");const {data,error}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(error)throw error;if(!data?.is_active||data.role!=="SUPER_ADMIN")throw new Error("Menu ini hanya tersedia untuk SUPER_ADMIN aktif.");if(live)setAllowed(true);}catch(e){if(live)setError(e instanceof Error?e.message:"Verifikasi akses gagal.");}finally{if(live)setLoading(false);}})();return()=>{live=false}},[]);
 async function makePreview(){if(!allowed)return;setBusy(true);setError("");setNotice("");setPreview("");try{const {data,error}=await createClient().rpc("preview_hrm_reset",{p_scope:scope});if(error)throw error;setPreview(JSON.stringify(data,null,2));setNotice("Preview selesai. Data belum dihapus.");}catch(e){setError(e instanceof Error?e.message:"Preview gagal.");}finally{setBusy(false)}}
 async function runReset(){
  if(!allowed||phrase!=="RESET DATA PERCOBAAN PT APP"||!preview)return;
  if(!window.confirm("Reset permanen sesuai kategori yang dipilih? Pastikan preview sudah diperiksa."))return;
  setBusy(true);setError("");setNotice("");setResult("");
  try{
    const db=createClient();
    let contractDeleted=0;
    let contractDocsDeleted=0;
    if(scope.contracts){
      // Contract files are stored inside employee-ID folders, so list recursively.
      const collectContractFiles = async (folder = ""): Promise<string[]> => {
        const { data: entries, error: listError } = await db.storage
          .from("employee-contracts")
          .list(folder, { limit: 1000 });
        if (listError) throw listError;

        const found: string[] = [];
        for (const entry of entries ?? []) {
          if (!entry.name) continue;
          const path = folder ? `${folder}/${entry.name}` : entry.name;
          if (entry.id) {
            found.push(path);
          } else {
            found.push(...(await collectContractFiles(path)));
          }
        }
        return found;
      };

      const paths = await collectContractFiles();
      if (paths.length) {
        const { data: removed, error: removeError } = await db.storage
          .from("employee-contracts")
          .remove(paths);
        if (removeError) throw removeError;
        contractDocsDeleted = removed?.length ?? paths.length;
      }
      const {data:historyResult,error:historyError}=await db.rpc("reset_employee_contract_history",{p_confirmation:phrase});
      if(historyError)throw historyError;
      contractDeleted=Number(historyResult?.deleted_count??0);
    }
    const remainingScope={...scope,contracts:false};
    if(Object.values(remainingScope).some(Boolean)){
      const {data,error}=await db.rpc("reset_hrm_test_data",{p_confirmation:phrase,p_scope:remainingScope});
      if(error)throw error;
      setResult(JSON.stringify({contracts:{employee_contracts:contractDeleted,contract_documents:contractDocsDeleted},other_reset:data},null,2));
    }else{
      setResult(JSON.stringify({success:true,message:"Reset kontrak kerja berhasil.",deleted_counts:{employee_contracts:contractDeleted,contract_documents:contractDocsDeleted}},null,2));
    }
    setNotice("Reset kategori terpilih berhasil.");
    setScope(empty);setPhrase("");setPreview("");
  }catch(e){
    const err=e as {message?:string;details?:string;hint?:string;code?:string};
    const parts=[err?.message,err?.details,err?.hint,err?.code?("Kode: "+err.code):undefined].filter(Boolean);
    setError(parts.length?parts.join(" | "):JSON.stringify(e)||"Reset gagal. Periksa log Supabase.");
  }finally{setBusy(false)}
}
 return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar/><main className="min-h-screen px-4 py-7 sm:px-6 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-4xl"><Link href="/settings" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-700"><ArrowLeft size={16}/> Kembali ke Pengaturan</Link><div className="mb-6 flex items-center gap-3"><span className="rounded-2xl bg-rose-50 p-3 text-rose-700"><RotateCcw size={22}/></span><div><p className="text-[10px] font-semibold tracking-[0.18em] text-rose-700">SUPER ADMINISTRATION</p><h1 className="text-2xl font-semibold text-slate-900">Reset Data Operasional</h1><p className="mt-1 text-xs text-slate-500">Pilih kelompok data operasional yang memang perlu direset saat penggunaan sistem.</p></div></div>
 <section className="mb-4 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"><AlertTriangle className="mt-0.5 shrink-0 text-amber-700" size={20}/><p className="text-xs leading-5 text-amber-900">Tindakan ini permanen. Jangan gunakan untuk koreksi data rutin satu per satu. Akun login, profil pengguna, struktur organisasi, shift, pengaturan perusahaan, kebijakan payroll, dan definisi komponen gaji tidak ikut dihapus. Payroll APPROVED/PAID/CLOSED tidak dapat direset.</p></section>
 {loading?<div className="rounded-xl border bg-white p-6 text-sm text-slate-500">Memverifikasi hak akses Super Admin...</div>:!allowed?<div className="rounded-xl border border-rose-200 bg-white p-5 text-sm text-rose-700">{error||"Akses ditolak."}</div>:<>
 <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4 flex items-center gap-2"><ShieldCheck className="text-emerald-700" size={19}/><h2 className="font-semibold text-slate-900">Pilih kelompok data</h2></div><div className="grid gap-3 sm:grid-cols-2">{groups.map(g=><label key={g.key} className="flex cursor-pointer gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-rose-300"><input type="checkbox" className="mt-1 h-4 w-4 accent-rose-700" checked={scope[g.key]} onChange={e=>{setScope(s=>({...s,[g.key]:e.target.checked}));setPreview("");setResult("");}}/><span><b className="block text-sm text-slate-800">{g.title}</b><span className="mt-1 block text-xs leading-5 text-slate-500">{g.desc}</span></span></label>)}</div>
 <div className="mt-5 flex flex-wrap gap-2"><button onClick={()=>void makePreview()} disabled={busy||!Object.values(scope).some(Boolean)} className="rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-semibold text-rose-800 disabled:opacity-40">{busy?"Memproses...":"Preview jumlah data"}</button></div>
 {preview&&<div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="mb-2 text-sm font-semibold text-amber-900">Hasil preview — belum ada data dihapus</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs leading-5 text-amber-950">{preview}</pre></div>}
 <div className="mt-5 rounded-xl bg-rose-50 p-4"><p className="text-sm font-semibold text-rose-900">Konfirmasi tindakan permanen</p><p className="mt-1 text-xs leading-5 text-rose-800">Periksa hasil preview. Ketik frasa persis berikut untuk membuka tombol reset:</p><p className="mt-2 font-mono text-sm font-bold text-rose-900">RESET DATA PERCOBAAN PT APP</p><input value={phrase} onChange={e=>setPhrase(e.target.value)} placeholder="Ketik frasa konfirmasi" className="mt-3 h-11 w-full rounded-xl border border-rose-200 bg-white px-3 text-sm outline-none focus:border-rose-500"/><button onClick={()=>void runReset()} disabled={busy||phrase!=="RESET DATA PERCOBAAN PT APP"||!preview} className="mt-3 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{busy?"Memproses...":"Jalankan Reset Data Terpilih"}</button></div>
 {error&&<p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</p>}{notice&&<p role="status" className="mt-4 flex gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800"><CheckCircle2 size={15}/>{notice}</p>}{result&&<pre className="mt-4 max-h-64 overflow-auto rounded-xl bg-slate-950 p-4 text-xs text-emerald-200">{result}</pre>}
 </section></>}</div></main></div>
}
