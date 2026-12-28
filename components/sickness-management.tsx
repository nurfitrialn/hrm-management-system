"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { HeartPulse, RefreshCw, Plus, Save, CheckCircle2, AlertCircle, FileUp, Trash2, Pencil, X, ShieldCheck, Send, History } from "lucide-react";

type Employee={id:string;npk:string;full_name:string};
type Sickness={id:string;employee_id:string;sick_date:string;sick_category:"SKD"|"SICK_UNPAID"|"WORK_ACCIDENT";days:number;diagnosis_note:string|null;incident_note:string|null;document_path:string|null;payment_status:"PENDING"|"PAID"|"UNPAID"|"REVIEW_REQUIRED";payroll_treatment?:"PAID"|"UNPAID"|"REVIEW_REQUIRED"|null;is_approved:boolean;paid_in_month:string|null;created_at:string;verification_status:"PENDING_VERIFICATION"|"VERIFIED"|"RETURNED";verification_note:string|null;verified_by:string|null;verified_at:string|null;approval_status:"NOT_SUBMITTED"|"PENDING_APPROVAL"|"APPROVED"|"REJECTED"|"RETURNED";approval_note:string|null;approval_submitted_by:string|null;approval_submitted_at:string|null;decision_by:string|null;decision_at:string|null};
type WorkflowTab="ALL"|"PENDING_VERIFICATION"|"VERIFIED"|"PENDING_APPROVAL"|"APPROVED"|"REJECTED"|"CORRECTION_REQUESTS"|"CANCELLED";
const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
const monthStart=(date:string)=>date.slice(0,7)+"-01";
const fmt=(d:string)=>new Date(d+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"});
const money=(n:number)=>n.toLocaleString("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0});
const errorText=(e:unknown)=>e&&typeof e==="object"&&"message"in e?String((e as {message:unknown}).message):"Terjadi kesalahan.";

export function SicknessManagement(){
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [rows,setRows]=useState<Sickness[]>([]);
 const [activeCorrectionCount,setActiveCorrectionCount]=useState(0);
 const [correctionRequests,setCorrectionRequests]=useState<Array<{
  id:string;sickness_record_id:string;reason:string;before_data:Record<string,unknown>;
  proposed_data:Record<string,unknown>;status:string;created_at:string;
  requested_by_role:string;requires_payroll_adjustment?:boolean;
  employee_name?:string;employee_npk?:string;cancelled_at?:string;cancel_reason?:string;
 }>>([]);
 const [correctionListOpen,setCorrectionListOpen]=useState(false);
 const [correctionListLoading,setCorrectionListLoading]=useState(false);
 const [filter,setFilter]=useState<"ALL"|"SKD"|"SICK_UNPAID"|"WORK_ACCIDENT">("ALL");
 const [month,setMonth]=useState(today().slice(0,7));
 const [query,setQuery]=useState("");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [formOpen,setFormOpen]=useState(false);
 const [editingRow,setEditingRow]=useState<Sickness|null>(null);
 const [deleteTarget,setDeleteTarget]=useState<Sickness|null>(null);
 const [tab,setTab]=useState<WorkflowTab>("ALL");
 const [workflowTarget,setWorkflowTarget]=useState<Sickness|null>(null);
 const [workflowAction,setWorkflowAction]=useState<"VERIFY"|"RETURN_HRD"|"SUBMIT"|"APPROVE"|"REJECT"|"RETURN_APPROVAL"|null>(null);
 const [workflowNote,setWorkflowNote]=useState("");
 const [workflowHistory,setWorkflowHistory]=useState<Array<{id:string;action:string;actor_role:string;note:string|null;created_at:string}>>([]);
 const [employeeId,setEmployeeId]=useState("");
 const [sickDate,setSickDate]=useState(today());
 const [category,setCategory]=useState<"SKD"|"SICK_UNPAID"|"WORK_ACCIDENT">("SKD");
 const [employeeNpkSearch,setEmployeeNpkSearch]=useState("");
 const [employeeNameSearch,setEmployeeNameSearch]=useState("");
 const [days,setDays]=useState("1");
 const [diagnosis,setDiagnosis]=useState("");
 const [incident,setIncident]=useState("");
 const [file,setFile]=useState<File|null>(null);
 const [correctionTarget,setCorrectionTarget]=useState<Sickness|null>(null);
 const [correctionReason,setCorrectionReason]=useState("");
 const [correctionSaving,setCorrectionSaving]=useState(false);
 const [correctionCancelTarget,setCorrectionCancelTarget]=useState<{id:string;employee_name:string;date:string}|null>(null);
 const [sicknessVoidTarget,setSicknessVoidTarget]=useState<Sickness|null>(null);
 const [cancellationReason,setCancellationReason]=useState("");
 const [cancellationSaving,setCancellationSaving]=useState(false);
 const [correctionDate,setCorrectionDate]=useState(today());
 const [correctionCategory,setCorrectionCategory]=useState<"SKD"|"SICK_UNPAID"|"WORK_ACCIDENT">("SKD");
 const [correctionDays,setCorrectionDays]=useState("1");
 const [correctionDiagnosis,setCorrectionDiagnosis]=useState("");
 const [correctionIncident,setCorrectionIncident]=useState("");
 const [correctionFile,setCorrectionFile]=useState<File|null>(null);

 async function load(){
  setLoading(true);setError("");
  try{
   const db=createClient();const {data:{user},error:auth}=await db.auth.getUser();if(auth)throw auth;if(!user)throw new Error("Silakan login terlebih dahulu.");
   const {data:profile,error:p}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(p)throw p;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Modul Sakit hanya untuk Super Admin dan HRD.");
   // Use the same employee master source and access scope as the Data Karyawan page.
   // Include inactive/former employees too so historical sick dates can still be recorded.
   // Load the employee master independently from sickness history.
   // A missing sickness_records migration must not block the employee dropdown.
   const {data:employeeRows,error:employeeError}=await db.from("employees")
     .select("id,npk,full_name,employment_status")
     .order("full_name",{ascending:true});
   if(employeeError)throw new Error("Gagal membaca master Data Karyawan: "+employeeError.message);
   const masterRows=(employeeRows||[]) as Array<Employee&{employment_status:string|null}>;
   setEmployees(masterRows.map(({id,npk,full_name})=>({id,npk,full_name})));
   if(masterRows.length===0){
     throw new Error("Data Karyawan mengembalikan 0 baris. Pastikan akun HRD/Super Admin memiliki akses baca ke tabel employees.");
   }

   const {data:sicknessRows,error:sicknessError}=await db.from("sickness_records")
     .select("id,employee_id,sick_date,sick_category,days,diagnosis_note,incident_note,document_path,payment_status,payroll_treatment,is_approved,paid_in_month,created_at,verification_status,verification_note,verified_by,verified_at,approval_status,approval_note,approval_submitted_by,approval_submitted_at,decision_by,decision_at")
     .gte("sick_date",month+"-01")
     .lt("sick_date",new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),1).toISOString().slice(0,10))
     .order("sick_date",{ascending:false});
   if(sicknessError){
     setRows([]);
     const message=sicknessError.message||"";
     if(sicknessError.code==="42P01"||message.includes("schema cache")||message.includes("Could not find the table")){
       setError("Database menu Sakit belum disiapkan. Buka Supabase > SQL Editor, jalankan seluruh isi file supabase/migrations/050_harden_sickness_records_migration.sql, lalu tekan Muat Ulang.");
     }else{
       setError("Gagal membaca daftar sakit: "+sicknessError.message);
     }
     return;
   }
   setRows((sicknessRows||[]) as Sickness[]);
   const {data:correctionRows,error:correctionError}=await db
     .from("sickness_correction_requests")
     .select("id")
     .in("status",["PENDING_VERIFICATION","VERIFIED","PENDING_APPROVAL"]);
   if(correctionError){
     if(correctionError.code==="42P01"||correctionError.message?.includes("schema cache")){
       setActiveCorrectionCount(0);
     }else{
       throw new Error("Gagal membaca pengajuan koreksi: "+correctionError.message);
     }
   }else{
     setActiveCorrectionCount(correctionRows?.length||0);
   }
   const {data:cancelledRequests,error:cancelledError}=await db
     .from("sickness_correction_request_cancellations")
     .select("request_id,cancelled_at,reason");
   if(cancelledError&&cancelledError.code!=="42P01"&&!cancelledError.message?.includes("schema cache"))throw cancelledError;
   const cancelledMap=new Map((cancelledRequests||[]).map(item=>[item.request_id,item]));
   setCorrectionRequests(current=>current.map(request=>{
     const cancelled=cancelledMap.get(request.id);
     return cancelled?{...request,status:"CANCELLED",cancelled_at:cancelled.cancelled_at,cancel_reason:cancelled.reason}:request;
   }));
  }catch(e){setError(errorText(e));}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[month]);
 const employeeMap=useMemo(()=>new Map(employees.map(e=>[e.id,e])),[employees]);
 const employeeSearch=query.trim().toLowerCase();
 const shown=rows.filter(r=>(filter==="ALL"||r.sick_category===filter)&&(!employeeSearch||(employeeMap.get(r.employee_id)?.npk+" "+employeeMap.get(r.employee_id)?.full_name).toLowerCase().includes(employeeSearch)));
 const paidSkdCount=rows.filter(r=>r.sick_category==="SKD"&&r.payment_status==="PAID").length;
 const employeeNpkNeedle=employeeNpkSearch.trim().toLowerCase();
 const employeeNameNeedle=employeeNameSearch.trim().toLowerCase();
 const employeeMatches=employees.filter(e=>(!employeeNpkNeedle||e.npk.toLowerCase().includes(employeeNpkNeedle))&&(!employeeNameNeedle||e.full_name.toLowerCase().includes(employeeNameNeedle))).slice(0,20);

 const reset=()=>{setEmployeeId("");setEmployeeNpkSearch("");setEmployeeNameSearch("");setSickDate(today());setCategory("SKD");setDays("1");setDiagnosis("");setIncident("");setFile(null);};
 const startCreate=()=>{reset();setEditingRow(null);setError("");setNotice("");setFormOpen(true);};
 const startEdit=(row:Sickness)=>{const employee=employees.find(e=>e.id===row.employee_id);setEditingRow(row);setEmployeeId(row.employee_id);setEmployeeNpkSearch(employee?.npk||"");setEmployeeNameSearch(employee?.full_name||"");setSickDate(row.sick_date);setCategory(row.sick_category);setDays(String(row.days));setDiagnosis(row.diagnosis_note||"");setIncident(row.incident_note||"");setFile(null);setError("");setNotice("");setFormOpen(true);};

 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setError("");setNotice("");
  if(!employeeId){setError("Pilih karyawan terlebih dahulu.");return;}
  if(editingRow&&(editingRow.is_approved||editingRow.payment_status==="PAID"||editingRow.verification_status==="VERIFIED"||editingRow.approval_status==="PENDING_APPROVAL"||editingRow.approval_status==="APPROVED")){setError("Catatan terverifikasi/diajukan/disetujui/dibayar harus dikembalikan ke HRD atau ditolak sebelum diedit.");return;}
  const duration=Number(days);if(!Number.isFinite(duration)||duration<=0||duration>31){setError("Durasi sakit harus lebih dari 0 dan maksimal 31 hari.");return;}
  if(category==="SKD"&&duration>1){setError("Aturan perusahaan untuk SKD berbayar dibatasi maksimal 1 hari dalam satu catatan. Untuk periode sakit lebih lama, catat hari lainnya sebagai tidak dibayar sambil menunggu kebijakan lanjutan.");return;}
  if(category==="WORK_ACCIDENT"&&!incident.trim()){setError("Keterangan kronologi kecelakaan kerja wajib diisi.");return;}
  if(!editingRow&&!file){setError("Unggah dokumen pendukung: SKD atau bukti kecelakaan kerja.");return;}
  if(file&&file.size>10*1024*1024){setError("Ukuran file maksimal 10 MB.");return;}
  if(file&&!/\.(pdf|png|jpe?g)$/i.test(file.name)){setError("Format file harus PDF, PNG, atau JPG.");return;}
  setSaving(true);
  try{
   const db=createClient();const {data:{user},error:auth}=await db.auth.getUser();if(auth)throw auth;if(!user)throw new Error("Sesi login berakhir.");
   const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(profileError)throw profileError;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses pengelolaan catatan sakit ditolak.");
   let documentPath=editingRow?.document_path||null;
   if(file){
    const path=user.id+"/"+Date.now()+"-"+crypto.randomUUID()+"."+file.name.split(".").pop()!.toLowerCase();
    const {error:uploadError}=await db.storage.from("sickness-documents").upload(path,file,{upsert:false,contentType:file.type||undefined});
    if(uploadError)throw new Error("Upload bukti sakit gagal. Detail: "+uploadError.message);
    documentPath=path;
   }
   const payload={employee_id:employeeId,sick_date:sickDate,sick_category:category,days:duration,diagnosis_note:diagnosis.trim()||null,incident_note:category==="WORK_ACCIDENT"?incident.trim():null,document_path:documentPath,payment_status:category==="SICK_UNPAID"?"UNPAID":editingRow?.sick_category==="SICK_UNPAID"?"PENDING":undefined,payroll_treatment:category==="SICK_UNPAID"?"UNPAID":editingRow?.sick_category==="SICK_UNPAID"?null:undefined,updated_at:new Date().toISOString()};
   if(editingRow){
    const {data:lockedPeriods,error:lockError}=await db.from("payroll_periods").select("id,status").lte("start_date",editingRow.sick_date).gte("end_date",editingRow.sick_date).in("status",["APPROVED","PAID","CLOSED"]);
    if(lockError)throw lockError;if((lockedPeriods||[]).length)throw new Error("Catatan terkait periode payroll final. Koreksi harus melalui prosedur payroll adjustment.");
    const {data:updatedRows,error:updateError}=await db.from("sickness_records").update(payload).eq("id",editingRow.id).eq("is_approved",false).eq("verification_status","PENDING_VERIFICATION").in("approval_status",["NOT_SUBMITTED","REJECTED","RETURNED"]).neq("payment_status","PAID").select("id");
    if(updateError)throw updateError;if(!updatedRows?.length)throw new Error("Catatan tidak dapat diedit karena status berubah atau akses ditolak.");
    const {error:auditError}=await db.from("audit_logs").insert({actor_id:user.id,action:"UPDATE_SICKNESS_RECORD",entity_table:"sickness_records",entity_id:editingRow.id,before_data:{employee_id:editingRow.employee_id,sick_date:editingRow.sick_date,sick_category:editingRow.sick_category,days:editingRow.days,diagnosis_note:editingRow.diagnosis_note,incident_note:editingRow.incident_note,document_path:editingRow.document_path},after_data:{...payload,reason:"HRD edit catatan sakit"}});
    if(auditError)throw new Error("Perubahan tersimpan tetapi audit gagal: "+auditError.message);
    setNotice("Catatan sakit berhasil diperbarui.");
   }else{
    const {data:created,error:insertError}=await db.from("sickness_records").insert({...payload,payment_status:category==="SICK_UNPAID"?"UNPAID":"PENDING",payroll_treatment:category==="SICK_UNPAID"?"UNPAID":null,is_approved:false,verification_status:"PENDING_VERIFICATION",approval_status:"NOT_SUBMITTED",created_by:user.id}).select("id").single();
    if(insertError)throw insertError;
    const {error:auditError}=await db.rpc("log_sickness_workflow",{p_record_id:created.id,p_action:"CREATED",p_note:"Catatan sakit dibuat",p_before:null,p_after:payload});
    if(auditError)throw new Error("Catatan sakit sudah tersimpan, tetapi pencatatan riwayat workflow gagal: "+auditError.message);
    setNotice("Catatan sakit berhasil dicatat dan menunggu verifikasi HRD.");
   }
   setFormOpen(false);setEditingRow(null);reset();await load();
  }catch(e){setError(errorText(e));}finally{setSaving(false);}
 }


 function startCorrection(row:Sickness){
  setCorrectionTarget(row);setCorrectionReason("");setCorrectionDate(row.sick_date);
  setCorrectionCategory(row.sick_category);setCorrectionDays(String(row.days));
  setCorrectionDiagnosis(row.diagnosis_note||"");setCorrectionIncident(row.incident_note||"");
  setCorrectionFile(null);setError("");setNotice("");
 }
 async function submitCorrection(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!correctionTarget)return;
  const reason=correctionReason.trim();const duration=Number(correctionDays);
  if(reason.length<5){setError("Alasan koreksi minimal 5 karakter.");return;}
  if(!Number.isFinite(duration)||duration<=0||duration>31||(correctionCategory==="SKD"&&duration>1)){setError("Durasi atau kategori koreksi tidak valid.");return;}
  if(correctionCategory==="WORK_ACCIDENT"&&correctionIncident.trim().length<5){setError("Kronologi kecelakaan kerja wajib diisi.");return;}
  if(correctionFile&&(correctionFile.size>10*1024*1024||!/\\.(pdf|png|jpe?g)$/i.test(correctionFile.name))){setError("Dokumen harus PDF/PNG/JPG maksimal 10 MB.");return;}
  setCorrectionSaving(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user},error:auth}=await db.auth.getUser();if(auth)throw auth;if(!user)throw new Error("Sesi login berakhir.");
   const {data:profile,error:p}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(p)throw p;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses koreksi ditolak.");
   let documentPath=correctionTarget.document_path;
   if(correctionFile){
    const ext=correctionFile.name.split(".").pop()?.toLowerCase()||"pdf";
    const path=user.id+"/"+Date.now()+"-"+crypto.randomUUID()+"."+ext;
    const {error:uploadError}=await db.storage.from("sickness-documents").upload(path,correctionFile,{upsert:false,contentType:correctionFile.type||undefined});
    if(uploadError)throw uploadError;
    documentPath=path;
   }
   const {error:rpcError}=await db.rpc("request_sickness_record_correction",{
    p_record_id:correctionTarget.id,p_sick_date:correctionDate,p_sick_category:correctionCategory,
    p_days:duration,p_diagnosis_note:correctionDiagnosis.trim()||null,
    p_incident_note:correctionCategory==="WORK_ACCIDENT"?correctionIncident.trim():null,
    p_document_path:documentPath,p_reason:reason
   });
   if(rpcError)throw rpcError;
   setCorrectionTarget(null);setCorrectionFile(null);
   setNotice("Pengajuan koreksi tersimpan dan masuk ke tab Pengajuan Koreksi. Proposal belum mengubah catatan aktif.");await load();await openCorrectionRequests();setTab("CORRECTION_REQUESTS");
  }catch(err){setError(errorText(err));}finally{setCorrectionSaving(false);}
 }

 async function openCorrectionRequests(){
  setCorrectionListOpen(true);setCorrectionListLoading(true);setError("");
  try{
   const db=createClient();
   const {data,error:requestError}=await db.from("sickness_correction_requests")
    .select("id,sickness_record_id,reason,before_data,proposed_data,status,created_at,requested_by_role")
    .order("created_at",{ascending:false}).limit(200);
   if(requestError)throw requestError;
   const requests=(data||[]) as typeof correctionRequests;
   const {data:cancelledRows,error:cancelledError}=await db.from("sickness_correction_request_cancellations").select("request_id,cancelled_at,reason");
   if(cancelledError&&cancelledError.code!=="42P01"&&!cancelledError.message?.includes("schema cache"))throw cancelledError;
   const cancelledMap=new Map((cancelledRows||[]).map(item=>[item.request_id,item]));
   const withCancellation=requests.map(request=>{
    const cancellation=cancelledMap.get(request.id);
    return cancellation?{...request,status:"CANCELLED",cancelled_at:cancellation.cancelled_at,cancel_reason:cancellation.reason}:request;
   });
   const recordIds=[...new Set(requests.map(r=>r.sickness_record_id))];
   const {data:recordRows,error:recordError}=recordIds.length
    ?await db.from("sickness_records").select("id,employee_id").in("id",recordIds)
    :{data:[],error:null};
   if(recordError)throw recordError;
   const employeeIds=[...new Set((recordRows||[]).map(record=>record.employee_id))];
   const {data:employeeRowsForRequests,error:requestEmployeeError}=employeeIds.length
    ?await db.from("employees").select("id,npk,full_name").in("id",employeeIds)
    :{data:[],error:null};
   if(requestEmployeeError)throw requestEmployeeError;
   const requestRecordMap=new Map((recordRows||[]).map(record=>[record.id,record]));
   const requestEmployeeMap=new Map((employeeRowsForRequests||[]).map(employee=>[employee.id,employee]));
   const {data:lockedPeriods,error:periodError}=await db.from("payroll_periods")
    .select("start_date,end_date,status").in("status",["APPROVED","PAID","CLOSED"]);
   if(periodError)throw periodError;
   const normalized=withCancellation.map(request=>{
    const proposedDate=String(request.proposed_data?.sick_date||"");
    const oldDate=String(request.before_data?.sick_date||"");
    const sourceRecord=requestRecordMap.get(request.sickness_record_id);
    const employee=sourceRecord?requestEmployeeMap.get(sourceRecord.employee_id):undefined;
    const requiresPayrollAdjustment=(lockedPeriods||[]).some(period=>
      [oldDate,proposedDate].some(date=>date>=period.start_date&&date<=period.end_date));
    return {...request,employee_name:employee?.full_name||"Karyawan historis",
      employee_npk:employee?.npk||"—",requires_payroll_adjustment:requiresPayrollAdjustment};
   });
   setCorrectionRequests(normalized);
  }catch(e){setError("Gagal memuat daftar pengajuan koreksi: "+errorText(e));}
  finally{setCorrectionListLoading(false);}
 }


 const filteredCorrectionRequests=correctionRequests.filter(request=>{
  const oldDate=String(request.before_data?.sick_date||"");
  const proposedDate=String(request.proposed_data?.sick_date||"");
  const inSelectedMonth=oldDate.startsWith(month)||proposedDate.startsWith(month);
  const matchesSearch=!employeeSearch||((request.employee_npk||"")+" "+(request.employee_name||"")).toLowerCase().includes(employeeSearch);
  const proposedCategory=String(request.proposed_data?.sick_category||request.before_data?.sick_category||"");
  const matchesCategory=filter==="ALL"||proposedCategory===filter;
  const matchesTab=tab==="CANCELLED"?request.status==="CANCELLED":request.status!=="CANCELLED";
  return inSelectedMonth&&matchesSearch&&matchesCategory&&matchesTab;
 });

 async function cancelCorrectionRequest(){
  if(!correctionCancelTarget)return;
  if(cancellationReason.trim().length<5){setError("Alasan pembatalan minimal 5 karakter.");return;}
  setCancellationSaving(true);setError("");setNotice("");
  try{
   const db=createClient();
   const {error:rpcError}=await db.rpc("cancel_sickness_correction_request",{p_request_id:correctionCancelTarget.id,p_reason:cancellationReason.trim()});
   if(rpcError)throw rpcError;
   setNotice("Pengajuan koreksi berhasil dibatalkan. Catatan sakit asli tidak berubah.");
   setCorrectionCancelTarget(null);setCancellationReason("");
   await openCorrectionRequests();await load();
  }catch(e){setError(errorText(e));}finally{setCancellationSaving(false);}
 }

 async function voidSicknessRecord(){
  if(!sicknessVoidTarget)return;
  if(cancellationReason.trim().length<5){setError("Alasan pembatalan minimal 5 karakter.");return;}
  setCancellationSaving(true);setError("");setNotice("");
  try{
   const db=createClient();
   const {error:rpcError}=await db.rpc("void_paid_sickness_record",{p_record_id:sicknessVoidTarget.id,p_reason:cancellationReason.trim()});
   if(rpcError)throw rpcError;
   setNotice("Catatan sakit dibatalkan secara administratif. Status dan histori pembayaran tidak dihapus.");
   setSicknessVoidTarget(null);setCancellationReason("");await load();
  }catch(e){setError(errorText(e));}finally{setCancellationSaving(false);}
 }

 async function decide(row:Sickness,paid:boolean){
  setError("Pembayaran tidak lagi diputuskan dari menu Sakit. Keputusan sakit harus melalui verifikasi dan persetujuan; pembayaran dicatat melalui proses payroll.");
 }

 async function remove(row:Sickness){
  if(row.is_approved||row.payment_status==="PAID"||row.verification_status==="VERIFIED"||row.approval_status==="PENDING_APPROVAL"||row.approval_status==="APPROVED"){setError("Catatan terverifikasi/diajukan/disetujui/dibayar tidak dapat dihapus langsung.");return;}
  setDeleteTarget(row);
 }
 async function confirmRemove(){
  if(!deleteTarget)return;const row=deleteTarget;setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user},error:auth}=await db.auth.getUser();if(auth)throw auth;if(!user)throw new Error("Sesi login berakhir.");
   const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(profileError)throw profileError;
   if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses hapus catatan sakit ditolak.");
   const {data:lockedPeriods,error:lockError}=await db.from("payroll_periods").select("id,status").lte("start_date",row.sick_date).gte("end_date",row.sick_date).in("status",["APPROVED","PAID","CLOSED"]);
   if(lockError)throw lockError;if((lockedPeriods||[]).length)throw new Error("Catatan terkait periode payroll final dan tidak dapat dihapus.");
   const {error:auditError}=await db.from("audit_logs").insert({actor_id:user.id,action:"DELETE_SICKNESS_RECORD",entity_table:"sickness_records",entity_id:row.id,before_data:{employee_id:row.employee_id,sick_date:row.sick_date,sick_category:row.sick_category,days:row.days,payment_status:row.payment_status,is_approved:row.is_approved},after_data:{reason:"HRD menghapus catatan sakit yang belum disetujui"}});
   if(auditError)throw new Error("Audit penghapusan gagal, data tidak dihapus: "+auditError.message);
   const {data:deletedRows,error:deleteError}=await db.from("sickness_records").delete().eq("id",row.id).eq("is_approved",false).eq("verification_status","PENDING_VERIFICATION").in("approval_status",["NOT_SUBMITTED","REJECTED","RETURNED"]).neq("payment_status","PAID").select("id");
   if(deleteError)throw deleteError;if(!deletedRows?.length)throw new Error("Catatan tidak terhapus karena status berubah atau akses ditolak.");
   setDeleteTarget(null);setNotice("Catatan sakit berhasil dihapus.");await load();
  }catch(e){setError(errorText(e));}finally{setSaving(false);}
 }
 async function openWorkflow(row:Sickness,action:"VERIFY"|"RETURN_HRD"|"SUBMIT"|"APPROVE"|"REJECT"|"RETURN_APPROVAL"){
  setWorkflowTarget(row);setWorkflowAction(action);setWorkflowNote("");setError("");setNotice("");setWorkflowHistory([]);
  try{const db=createClient();const {data,error:e}=await db.from("sickness_workflow_logs").select("id,action,actor_role,note,created_at").eq("sickness_record_id",row.id).order("created_at",{ascending:false}).limit(30);if(e)throw e;setWorkflowHistory(data||[]);}
  catch(e){setError("Riwayat workflow tidak dapat dibaca: "+errorText(e));}
 }
 async function runWorkflowAction(){
  if(!workflowTarget||!workflowAction)return;
  if(["RETURN_HRD","REJECT","RETURN_APPROVAL"].includes(workflowAction)&&workflowNote.trim().length<5){setError("Alasan minimal 5 karakter.");return;}
  setSaving(true);setError("");setNotice("");
  try{
   const db=createClient();const {data:{user},error:auth}=await db.auth.getUser();if(auth)throw auth;if(!user)throw new Error("Sesi login berakhir.");
   const {data:profile,error:p}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();if(p)throw p;if(!profile?.is_active)throw new Error("Akun tidak aktif.");
   let rpc:string;let args:Record<string,unknown>;
   switch(workflowAction){
    case "VERIFY":rpc="verify_sickness_record";args={p_record_id:workflowTarget.id,p_note:workflowNote};break;
    case "RETURN_HRD":rpc="return_sickness_to_hrd";args={p_record_id:workflowTarget.id,p_reason:workflowNote};break;
    case "SUBMIT":rpc="submit_sickness_for_approval";args={p_record_id:workflowTarget.id,p_note:workflowNote};break;
    case "APPROVE":rpc="decide_sickness_approval";args={p_record_id:workflowTarget.id,p_decision:"APPROVED",p_note:workflowNote};break;
    case "REJECT":rpc="decide_sickness_approval";args={p_record_id:workflowTarget.id,p_decision:"REJECTED",p_note:workflowNote};break;
    case "RETURN_APPROVAL":rpc="decide_sickness_approval";args={p_record_id:workflowTarget.id,p_decision:"RETURNED",p_note:workflowNote};break;
   }
   const {error:rpcError}=await db.rpc(rpc,args);if(rpcError)throw rpcError;
   setNotice(workflowAction==="VERIFY"?"Catatan berhasil diverifikasi.":workflowAction==="SUBMIT"?"Catatan diajukan untuk persetujuan.":workflowAction==="APPROVE"?"Catatan sakit disetujui.":workflowAction==="REJECT"?"Catatan sakit ditolak.":"Catatan dikembalikan untuk koreksi.");
   setWorkflowTarget(null);setWorkflowAction(null);await load();
  }catch(e){setError(errorText(e));}finally{setSaving(false);}
 }
 const tabs:Array<{key:WorkflowTab;label:string}>=[
  {key:"ALL",label:"Semua Catatan"},{key:"PENDING_VERIFICATION",label:"Menunggu Verifikasi"},
  {key:"VERIFIED",label:"Terverifikasi"},{key:"PENDING_APPROVAL",label:"Menunggu Persetujuan"},
  {key:"APPROVED",label:"Disetujui"},{key:"REJECTED",label:"Ditolak"},
  {key:"CORRECTION_REQUESTS",label:"Pengajuan Koreksi"},{key:"CANCELLED",label:"Dibatalkan"}
 ];
 const statusOf=(row:Sickness):WorkflowTab=>{
  if(row.approval_status==="APPROVED"||row.is_approved)return "APPROVED";
  if(row.approval_status==="PENDING_APPROVAL")return "PENDING_APPROVAL";
  if(row.approval_status==="REJECTED")return "REJECTED";
  if(row.verification_status==="VERIFIED")return "VERIFIED";
  return "PENDING_VERIFICATION";
 };
 const tabCounts=Object.fromEntries(tabs.map(t=>[t.key,t.key==="ALL"?rows.length:t.key==="CORRECTION_REQUESTS"?activeCorrectionCount:rows.filter(r=>statusOf(r)===t.key).length])) as Record<WorkflowTab,number>;
 const filteredByTab=tab==="CORRECTION_REQUESTS"?[]:shown.filter(r=>tab==="ALL"||statusOf(r)===tab);
 const statusLabel=(row:Sickness)=>row.approval_status==="APPROVED"||row.is_approved?"Disetujui":row.approval_status==="PENDING_APPROVAL"?"Menunggu Persetujuan":row.approval_status==="REJECTED"?"Ditolak":row.verification_status==="VERIFIED"?"Terverifikasi":row.verification_status==="RETURNED"?"Dikembalikan":"Menunggu Verifikasi";

 const input="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm";
 const badge=(row:Sickness)=>row.sick_category==="SKD"?(row.payment_status==="PAID"?"bg-emerald-50 text-emerald-700":row.payment_status==="UNPAID"?"bg-slate-100 text-slate-700":"bg-amber-50 text-amber-800"):row.sick_category==="SICK_UNPAID"?"bg-slate-100 text-slate-700":"bg-orange-50 text-orange-800";
 return <div className="space-y-6">
  <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold tracking-[.18em] text-emerald-700">TIME MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold text-slate-900">Sakit</h1><p className="mt-2 max-w-3xl text-sm text-slate-500">Pencatatan sakit dengan SKD, sakit tanpa SKD, dan kecelakaan kerja; dilengkapi bukti serta persetujuan HRD.</p></div><div className="flex gap-2"><button onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button><button onClick={startCreate} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white"><Plus size={15}/> Catat Sakit</button></div></header>
  {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={16} className="mr-2 inline"/>{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16} className="mr-2 inline"/>{notice}</div>}
  <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Total catatan sakit bulan ini</p><p className="mt-2 text-2xl font-semibold">{rows.length}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">SKD dibayar</p><p className="mt-2 text-2xl font-semibold">{paidSkdCount}</p><p className="text-xs text-slate-400">Maksimal satu hari berbayar per karyawan per bulan.</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Kecelakaan kerja</p><p className="mt-2 text-2xl font-semibold">{rows.filter(r=>r.sick_category==="WORK_ACCIDENT").length}</p><p className="text-xs text-slate-400">Dibayar setelah verifikasi HRD; transport dan makan harian tidak dibayar.</p></div></div>
  <section className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex flex-col gap-3 md:flex-row"><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cari NPK atau nama karyawan..." className={input+" min-w-0 flex-1"}/><input type="month" value={month} onChange={e=>setMonth(e.target.value)} className={input}/><select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} className={input}><option value="ALL">Semua kategori</option><option value="SKD">Sakit dengan SKD</option><option value="SICK_UNPAID">Sakit Tanpa SKD</option><option value="WORK_ACCIDENT">Kecelakaan kerja</option></select></div></section>
<section className="rounded-2xl border border-slate-200 bg-white p-3"><div className="flex flex-wrap gap-2">{tabs.filter(t=>t.key!=="CANCELLED").map(t=><button key={t.key} onClick={()=>{setTab(t.key);if(t.key==="CORRECTION_REQUESTS")void openCorrectionRequests();}} className={"rounded-xl px-3 py-2 text-xs font-medium "+(tab===t.key?"bg-[#176044] text-white":"bg-slate-100 text-slate-700")}>{t.label} <span className="ml-1 opacity-70">{tabCounts[t.key]}</span></button>)}</div></section>
  {(tab==="CORRECTION_REQUESTS"||tab==="CANCELLED")?<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4 flex items-center justify-between gap-3"><div><h2 className="font-semibold">{tab==="CANCELLED"?"Riwayat Pembatalan":"Pengajuan Koreksi Catatan Sakit"}</h2><p className="mt-1 text-xs text-slate-500">{tab==="CANCELLED"?"Riwayat pengajuan koreksi yang dibatalkan. Histori payroll tetap dipertahankan.":"Proposal koreksi terpisah dari catatan aktif. Belum ada perubahan pada data sakit maupun payroll."}</p></div><button type="button" onClick={()=>void openCorrectionRequests()} className="rounded-lg border px-3 py-2 text-xs">Muat Ulang</button></div>{correctionListLoading?<p className="p-8 text-center text-sm text-slate-500">Memuat pengajuan koreksi...</p>:filteredCorrectionRequests.length===0?<p className="p-8 text-center text-sm text-slate-500">Belum ada pengajuan koreksi untuk filter dan bulan ini.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Karyawan</th><th className="p-3">Tanggal Lama</th><th className="p-3">Tanggal Usulan</th><th className="p-3">Alasan</th><th className="p-3">Status</th><th className="p-3">Dampak Payroll</th><th className="p-3">Diajukan</th><th className="p-3">Aksi</th></tr></thead><tbody>{filteredCorrectionRequests.map(request=>{const beforeDate=String(request.before_data?.sick_date||"—");const proposedDate=String(request.proposed_data?.sick_date||"—");return <tr key={request.id} className="border-t border-slate-100"><td className="p-3"><b>{request.employee_name||"Karyawan"}</b><p className="text-xs text-slate-500">{request.employee_npk||request.sickness_record_id.slice(0,8)}</p></td><td className="p-3">{beforeDate==="—"?"—":fmt(beforeDate)}</td><td className="p-3">{proposedDate==="—"?"—":fmt(proposedDate)}</td><td className="p-3">{request.reason}</td><td className="p-3"><span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">{request.status}</span></td><td className="p-3">{request.requires_payroll_adjustment?"Perlu payroll adjustment":"Tidak terdeteksi periode final"}</td><td className="p-3">{new Date(request.created_at).toLocaleString("id-ID")}</td><td className="p-3">{request.status!=="CANCELLED"&&<button type="button" onClick={()=>{setCorrectionCancelTarget({id:request.id,employee_name:request.employee_name||"Karyawan",date:beforeDate});setCancellationReason("");setError("");}} className="rounded-lg border border-rose-300 px-2 py-1 text-xs text-rose-800">Batalkan Pengajuan</button>}{request.status==="CANCELLED"&&<span className="text-xs text-slate-500">{request.cancel_reason||"Dibatalkan"} · {request.cancelled_at?new Date(request.cancelled_at).toLocaleString("id-ID"):""}</span>}</td></tr>})}</tbody></table></div>}</section>:<></>}
  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">Daftar catatan sakit</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filteredByTab.length} dari {rows.length} catatan pada {month}.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3">Tanggal</th><th className="p-3">Karyawan</th><th className="p-3">Kategori</th><th className="p-3">Durasi</th><th className="p-3">Pembayaran</th><th className="p-3">Persetujuan</th><th className="p-3 text-right">Aksi</th></tr></thead><tbody>{loading?<tr><td colSpan={7} className="p-8 text-center text-slate-500">Memuat data...</td></tr>:filteredByTab.length===0?<tr><td colSpan={7} className="p-8 text-center text-slate-500">Belum ada catatan sakit untuk status ini.</td></tr>:filteredByTab.map(row=><tr key={row.id} className="border-t border-slate-100"><td className="p-3">{fmt(row.sick_date)}</td><td className="p-3"><b>{employeeMap.get(row.employee_id)?.full_name||"Karyawan"}</b><p className="text-xs text-slate-500">{employeeMap.get(row.employee_id)?.npk||"—"}</p></td><td className="p-3"><span className={"rounded-full px-2.5 py-1 text-xs "+badge(row)}>{row.sick_category==="SKD"?"Sakit dengan SKD":row.sick_category==="SICK_UNPAID"?"Sakit Tanpa SKD":"Kecelakaan Kerja"}</span></td><td className="p-3">{row.days} hari</td><td className="p-3">{row.payment_status==="PAID"?"Dibayar":row.payment_status==="UNPAID"?"Tidak Dibayar":row.payment_status==="REVIEW_REQUIRED"?"Perlu Tinjauan":"Menunggu"}</td><td className="p-3">{statusLabel(row)}</td><td className="p-3 text-right"><div className="inline-flex flex-wrap justify-end gap-1">{(row.approval_status==="APPROVED"||row.is_approved)&&<><button onClick={()=>startCorrection(row)} disabled={saving||correctionSaving} title="Ajukan koreksi melalui verifikasi dan persetujuan ulang" className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-2 py-1.5 text-xs font-medium text-amber-800"><History size={13}/> Ajukan Koreksi</button><button onClick={()=>{setSicknessVoidTarget(row);setCancellationReason("");setError("");}} disabled={saving||cancellationSaving} title="Batalkan catatan secara administratif" className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2 py-1.5 text-xs font-medium text-rose-800"><X size={13}/> Batalkan</button></>}{statusOf(row)==="PENDING_VERIFICATION"&&<button onClick={()=>void openWorkflow(row,"VERIFY")} disabled={saving} className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs text-white"><ShieldCheck size={13} className="mr-1 inline"/>Verifikasi</button>}{statusOf(row)==="VERIFIED"&&<button onClick={()=>void openWorkflow(row,"SUBMIT")} disabled={saving} className="rounded-lg bg-blue-700 px-2.5 py-1.5 text-xs text-white"><Send size={13} className="mr-1 inline"/>Ajukan Persetujuan</button>}{statusOf(row)==="PENDING_APPROVAL"&&<button onClick={()=>void openWorkflow(row,"APPROVE")} disabled={saving} className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs text-white">Persetujuan</button>}<button onClick={()=>startEdit(row)} disabled={saving||row.is_approved||row.payment_status==="PAID"||row.verification_status==="VERIFIED"||row.approval_status==="PENDING_APPROVAL"||row.approval_status==="APPROVED"} title="Edit hanya sebelum verifikasi atau setelah ditolak/dikembalikan" className="rounded-lg border border-emerald-200 p-1.5 text-emerald-800 disabled:opacity-30"><Pencil size={14}/></button><button onClick={()=>void remove(row)} disabled={saving||row.is_approved||row.payment_status==="PAID"||row.verification_status==="VERIFIED"||row.approval_status==="PENDING_APPROVAL"||row.approval_status==="APPROVED"} title="Hapus hanya sebelum verifikasi atau setelah ditolak/dikembalikan" className="rounded-lg border border-rose-200 p-1.5 text-rose-700 disabled:opacity-30"><Trash2 size={14}/></button></div></td></tr>)}</tbody></table></div></section>
  {formOpen&&<div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-950/50 p-4"><form onSubmit={submit} className="my-4 w-full max-w-xl rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold">{editingRow?"Edit Catatan Sakit Karyawan":"Catat Sakit Karyawan"}</h2><p className="mt-1 text-xs text-slate-500">{editingRow?"Perubahan hanya untuk catatan yang belum disetujui/dibayar.":"Catatan hanya diproses setelah verifikasi HRD."}</p></div><button type="button" onClick={()=>{setFormOpen(false);setEditingRow(null);reset();}} className="text-sm text-slate-500">Tutup</button></div><div className="grid gap-3 p-5 sm:grid-cols-2"><label className="text-xs font-medium text-slate-600">NPK<input value={employeeNpkSearch} onChange={e=>{setEmployeeNpkSearch(e.target.value);setEmployeeId("");}} placeholder="Cari berdasarkan NPK..." disabled={loading||!!editingRow} className={input}/></label><label className="text-xs font-medium text-slate-600">Nama Karyawan<input value={employeeNameSearch} onChange={e=>{setEmployeeNameSearch(e.target.value);setEmployeeId("");}} placeholder="Cari berdasarkan nama..." disabled={loading||!!editingRow} className={input}/></label><div className="sm:col-span-2"><p className="text-[11px] text-slate-500">{employees.length} karyawan tersedia, termasuk karyawan nonaktif untuk pencatatan historis. Cari melalui NPK atau nama, lalu pilih satu hasil.</p>{(employeeNpkNeedle||employeeNameNeedle)&&!employeeId&&<div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white">{employeeMatches.length?employeeMatches.map(e=><button type="button" key={e.id} onClick={()=>{setEmployeeId(e.id);setEmployeeNpkSearch(e.npk);setEmployeeNameSearch(e.full_name);}} className="block w-full border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-emerald-50"><b>{e.npk}</b><span className="text-slate-600"> — {e.full_name}</span></button>):<p className="p-3 text-xs text-slate-500">Karyawan tidak ditemukan.</p>}</div>}{employeeId&&<p className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">Karyawan dipilih: {employeeNpkSearch} — {employeeNameSearch}</p>}</div><label className="text-xs font-medium text-slate-600">Tanggal sakit<input type="date" value={sickDate} onChange={e=>setSickDate(e.target.value)} required className={input}/></label><label className="text-xs font-medium text-slate-600">Kategori<select value={category} onChange={e=>setCategory(e.target.value as typeof category)} className={input}><option value="SKD">Sakit dengan SKD</option><option value="SICK_UNPAID">Sakit Tanpa SKD (Tidak Dibayar)</option><option value="WORK_ACCIDENT">Kecelakaan kerja</option></select></label><label className="text-xs font-medium text-slate-600">Durasi (hari)<input type="number" min="0.5" max="31" step="0.5" value={days} onChange={e=>setDays(e.target.value)} className={input}/></label><label className="text-xs font-medium text-slate-600 sm:col-span-2">Keterangan medis singkat / alasan<textarea value={diagnosis} onChange={e=>setDiagnosis(e.target.value)} rows={2} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label>{category==="WORK_ACCIDENT"&&<label className="text-xs font-medium text-slate-600 sm:col-span-2">Kronologi kecelakaan kerja<textarea value={incident} onChange={e=>setIncident(e.target.value)} required rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label>}<label className="text-xs font-medium text-slate-600 sm:col-span-2">Bukti pendukung (PDF/JPG/PNG, maks. 10 MB){editingRow?.document_path&&<span className="mt-1 block text-[11px] text-slate-500">Dokumen lama dipertahankan jika tidak memilih file baru.</span>}<input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={e=>setFile(e.target.files?.[0]||null)} className="mt-1.5 block w-full text-sm" required={!editingRow}/></label><div className="sm:col-span-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">{category==="SKD"?"SKD: perusahaan membayar maksimal satu hari sakit per karyawan dalam satu bulan.":category==="SICK_UNPAID"?"Sakit tanpa SKD: tetap memerlukan verifikasi dan persetujuan HRD, tetapi tidak menghasilkan pembayaran SKD atau komponen pendapatan sakit. Dampak potongan mengikuti kebijakan absensi yang berlaku.":"Kecelakaan kerja yang diverifikasi HRD menjadi hari dibayar. Gaji pokok dan tunjangan tetap dibayar; transport dan makan harian tidak dibayar pada hari tidak hadir. Tidak ada potongan alpha."}</div></div><div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4"><button type="button" onClick={()=>{setFormOpen(false);setEditingRow(null);reset();}} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Batal</button><button disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-[#176044] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":editingRow?"Simpan Perubahan":"Simpan Catatan Sakit"}</button></div></form></div>} {deleteTarget&&<div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start justify-between"><div><h2 className="font-semibold text-slate-900">Konfirmasi Hapus Catatan Sakit</h2><p className="mt-2 text-sm text-slate-600">{employeeMap.get(deleteTarget.employee_id)?.full_name||"Karyawan"} — {fmt(deleteTarget.sick_date)}</p><p className="mt-2 text-xs text-slate-500">Hanya catatan yang belum disetujui dan belum dibayar yang dapat dihapus.</p></div><button type="button" onClick={()=>setDeleteTarget(null)} className="text-slate-500"><X size={18}/></button></div><div className="mt-5 flex justify-end gap-2"><button type="button" disabled={saving} onClick={()=>setDeleteTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Batal</button><button type="button" disabled={saving} onClick={()=>void confirmRemove()} className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving?"Menghapus...":"Hapus"}</button></div></div></div>}

  {workflowTarget&&workflowAction&&<div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" className="my-4 w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl"><div className="flex items-start justify-between"><div><h2 className="font-semibold text-slate-900">{workflowAction==="VERIFY"?"Verifikasi Catatan Sakit":workflowAction==="SUBMIT"?"Ajukan Persetujuan":workflowAction==="APPROVE"?"Persetujuan Akhir":workflowAction==="REJECT"?"Tolak Catatan Sakit":"Kembalikan untuk Koreksi"}</h2><p className="mt-1 text-xs text-slate-500">{employeeMap.get(workflowTarget.employee_id)?.npk||"—"} — {employeeMap.get(workflowTarget.employee_id)?.full_name||"Karyawan"} · {fmt(workflowTarget.sick_date)}</p></div><button onClick={()=>{setWorkflowTarget(null);setWorkflowAction(null);}} className="text-slate-500"><X size={18}/></button></div><div className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2"><div><b>Kategori:</b> {workflowTarget.sick_category==="SKD"?"Sakit dengan SKD":workflowTarget.sick_category==="SICK_UNPAID"?"Sakit Tanpa SKD":"Kecelakaan Kerja"}</div><div><b>Durasi:</b> {workflowTarget.days} hari</div><div><b>Pembayaran:</b> {workflowTarget.payment_status}</div><div><b>Verifikasi:</b> {workflowTarget.verification_status}</div><div className="sm:col-span-2"><b>Keterangan:</b> {workflowTarget.incident_note||workflowTarget.diagnosis_note||"—"}</div><div className="sm:col-span-2"><b>Bukti:</b> {workflowTarget.document_path||"Tidak ada"}</div></div><label className="mt-4 block text-xs font-medium text-slate-600">Catatan / alasan<textarea value={workflowNote} onChange={e=>setWorkflowNote(e.target.value)} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Catatan verifikasi atau alasan keputusan..."/></label><div className="mt-4 rounded-xl border border-slate-100 p-3"><h3 className="text-xs font-semibold text-slate-700">Riwayat workflow</h3>{workflowHistory.length===0?<p className="mt-2 text-xs text-slate-500">Belum ada riwayat workflow.</p>:<div className="mt-2 space-y-2">{workflowHistory.map(h=><div key={h.id} className="border-l-2 border-emerald-300 pl-3 text-xs"><b>{h.action}</b> · {h.actor_role} · {new Date(h.created_at).toLocaleString("id-ID")}<p className="text-slate-500">{h.note||"—"}</p></div>)}</div>}</div><div className="mt-5 flex flex-wrap justify-end gap-2"><button onClick={()=>{setWorkflowTarget(null);setWorkflowAction(null);}} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Batal</button>{workflowAction==="VERIFY"&&<button disabled={saving} onClick={()=>void runWorkflowAction()} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Simpan Verifikasi</button>}{workflowAction==="SUBMIT"&&<button disabled={saving} onClick={()=>void runWorkflowAction()} className="rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white">Ajukan Persetujuan</button>}{workflowAction==="APPROVE"&&<><button disabled={saving} onClick={()=>void openWorkflow(workflowTarget,"REJECT")} className="rounded-xl border border-rose-200 px-4 py-2 text-sm text-rose-700">Tolak</button><button disabled={saving} onClick={()=>void runWorkflowAction()} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Setujui</button></>}{workflowAction==="REJECT"&&<button disabled={saving} onClick={()=>void runWorkflowAction()} className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white">Konfirmasi Tolak</button>}</div></div></div>}


  {(correctionCancelTarget||sicknessVoidTarget)&&<div className="fixed inset-0 z-[110] grid place-items-center bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"><h2 className="font-semibold text-slate-900">{correctionCancelTarget?"Batalkan Pengajuan Koreksi":"Batalkan Catatan Sakit"}</h2><p className="mt-2 text-sm text-slate-600">{correctionCancelTarget?correctionCancelTarget.employee_name+" · "+fmt(correctionCancelTarget.date):sicknessVoidTarget?employeeMap.get(sicknessVoidTarget.employee_id)?.full_name+" · "+fmt(sicknessVoidTarget.sick_date):""}</p><p className="mt-2 text-xs text-amber-800">Histori payroll tidak dihapus. Pembatalan catatan ditolak apabila periode terkait sudah final.</p><label className="mt-4 block text-xs font-medium text-slate-600">Alasan pembatalan (wajib)<textarea value={cancellationReason} onChange={e=>setCancellationReason(e.target.value)} minLength={5} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Masukkan alasan minimal 5 karakter."/></label><div className="mt-5 flex justify-end gap-2"><button type="button" disabled={cancellationSaving} onClick={()=>{setCorrectionCancelTarget(null);setSicknessVoidTarget(null);setCancellationReason("");}} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Batal</button><button type="button" disabled={cancellationSaving||cancellationReason.trim().length<5} onClick={()=>void(correctionCancelTarget?cancelCorrectionRequest():voidSicknessRecord())} className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{cancellationSaving?"Memproses...":"Konfirmasi Pembatalan"}</button></div></div></div>}
  {correctionTarget&&<div className="fixed inset-0 z-[95] grid place-items-center overflow-y-auto bg-slate-950/50 p-4"><form onSubmit={submitCorrection} className="my-4 w-full max-w-xl rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold">Ajukan Koreksi Catatan Sakit</h2><p className="mt-1 text-xs text-slate-500">{employeeMap.get(correctionTarget.employee_id)?.npk||"—"} — {employeeMap.get(correctionTarget.employee_id)?.full_name||"Karyawan"} · {fmt(correctionTarget.sick_date)}</p></div><button type="button" onClick={()=>setCorrectionTarget(null)} className="text-sm text-slate-500">Tutup</button></div><div className="grid gap-3 p-5 sm:grid-cols-2"><label className="text-xs font-medium text-slate-600">Tanggal sakit<input type="date" value={correctionDate} onChange={e=>setCorrectionDate(e.target.value)} required className={input}/></label><label className="text-xs font-medium text-slate-600">Kategori<select value={correctionCategory} onChange={e=>setCorrectionCategory(e.target.value as "SKD"|"SICK_UNPAID"|"WORK_ACCIDENT")} className={input}><option value="SKD">Sakit dengan SKD</option><option value="SICK_UNPAID">Sakit Tanpa SKD (Tidak Dibayar)</option><option value="WORK_ACCIDENT">Kecelakaan kerja</option></select></label><label className="text-xs font-medium text-slate-600">Durasi (hari)<input type="number" min="0.5" max="31" step="0.5" value={correctionDays} onChange={e=>setCorrectionDays(e.target.value)} required className={input}/></label><label className="text-xs font-medium text-slate-600 sm:col-span-2">Keterangan medis<textarea value={correctionDiagnosis} onChange={e=>setCorrectionDiagnosis(e.target.value)} rows={2} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label>{correctionCategory==="WORK_ACCIDENT"&&<label className="text-xs font-medium text-slate-600 sm:col-span-2">Kronologi<textarea value={correctionIncident} onChange={e=>setCorrectionIncident(e.target.value)} required rows={2} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label>}<label className="text-xs font-medium text-slate-600 sm:col-span-2">Dokumen pendukung baru (opsional, PDF/JPG/PNG maks. 10 MB)<input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={e=>setCorrectionFile(e.target.files?.[0]||null)} className="mt-1.5 block w-full text-sm"/></label><label className="text-xs font-medium text-slate-600 sm:col-span-2">Alasan koreksi (wajib)<textarea value={correctionReason} onChange={e=>setCorrectionReason(e.target.value)} required minLength={5} rows={3} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Jelaskan alasan perubahan data..."/></label><div className="sm:col-span-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">Pengajuan ini tidak mengubah catatan aktif atau histori pembayaran. Perubahan baru berlaku setelah verifikasi ulang dan persetujuan ulang. Payroll final tetap tidak berubah.</div></div><div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4"><button type="button" disabled={correctionSaving} onClick={()=>setCorrectionTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Batal</button><button disabled={correctionSaving} className="rounded-xl bg-[#176044] px-4 py-2 text-sm font-semibold text-white">{correctionSaving?"Mengajukan...":"Simpan dan Ajukan Koreksi"}</button></div></form></div>}

 </div>;
}
