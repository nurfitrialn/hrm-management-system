"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getEmployeeImportAction, normalizeEmployeeNpk } from "@/lib/employee-import-plan.mjs";
import {
  Search, Plus, RefreshCw, Pencil, X, Save, Users, UserCheck, Trash2,
  UserX, FileSpreadsheet, Download, AlertCircle, CheckCircle2, Upload
} from "lucide-react";

type Employee = {
  id: string; npk: string; full_name: string; email: string | null; phone: string | null; placement: string | null; transport_distance_km:number|null; birth_place:string|null; birth_date:string|null; address:string|null; kelurahan:string|null; kecamatan:string|null; kabupaten_kota:string|null; provinsi:string|null; nik:string|null;
  department_id: string | null; position_id: string | null; employment_type: string | null;
  employment_status: "ACTIVE"|"INACTIVE"|"RESIGNED"|"CONTRACT_ENDED";
  join_date: string; end_date: string | null;
  departments?: { name: string } | { name: string }[] | null; positions?: { name: string } | { name: string }[] | null;
};
type Lookup = { id: string; name: string };
type PositionLookup=Lookup & { employee_group?:string; workdays_per_week?:number; effective_minutes_per_day?:number; saturday_effective_minutes?:number; break_minutes?:number; default_employment_type?:"DAILY"|"MONTHLY" };
type ImportMode="INSERT_ONLY"|"UPDATE_ONLY"|"UPSERT";
type ImportUpdateField="full_name"|"department_id"|"position_id"|"placement"|"transport_distance_km"|"employment_type"|"employment_status"|"join_date";
type ImportEmployeeSnapshot=Pick<Employee,"id"|"npk"|"full_name"|"department_id"|"position_id"|"placement"|"transport_distance_km"|"employment_type"|"employment_status"|"join_date">;
type ImportRow={existingId?:string|null;existingEmployee?:ImportEmployeeSnapshot|null;line:number;npk:string;full_name:string;email:string;phone:string;department:string;position:string;placement:string;transport_distance_km:string;birth_place:string;birth_date:string;nik:string;address:string;kelurahan:string;kecamatan:string;kabupaten_kota:string;provinsi:string;employment_type:string;employment_status:Employee["employment_status"];join_date:string;department_id:string|null;position_id:string|null;issue:string};
type Draft = {
  npk:string; full_name:string; email:string; phone:string; placement:string; transport_distance_km:string; birth_place:string; birth_date:string; address:string; kelurahan:string; kecamatan:string; kabupaten_kota:string; provinsi:string; nik:string; department_id:string;
  position_id:string; employment_type:string; employment_status:Employee["employment_status"];
  join_date:string; end_date:string;
};
const emptyDraft=():Draft=>({npk:"",full_name:"",email:"",phone:"",placement:"",transport_distance_km:"",birth_place:"",birth_date:"",address:"",kelurahan:"",kecamatan:"",kabupaten_kota:"",provinsi:"",nik:"",department_id:"",position_id:"",employment_type:"DAILY",employment_status:"ACTIVE",join_date:new Date().toISOString().slice(0,10),end_date:""});
const statusLabels:Record<Employee["employment_status"],string>={ACTIVE:"Aktif",INACTIVE:"Tidak Aktif",RESIGNED:"Resign",CONTRACT_ENDED:"Kontrak Berakhir"};
const relationName=(value:{name:string}|{name:string}[]|null|undefined)=>Array.isArray(value)?value[0]?.name||"":value?.name||"";

export function EmployeeMaster() {
  const [rows,setRows]=useState<Employee[]>([]);
  const [departments,setDepartments]=useState<Lookup[]>([]);
  const [positions,setPositions]=useState<PositionLookup[]>([]);
  const [search,setSearch]=useState("");
  const [selectedIds,setSelectedIds]=useState<string[]>([]);
  const [statusFilter,setStatusFilter]=useState("ALL");
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [modal,setModal]=useState(false);
  const [saving,setSaving]=useState(false);
  const [editingId,setEditingId]=useState<string|null>(null);
  const [draft,setDraft]=useState<Draft>(emptyDraft());
  const [importFile,setImportFile]=useState<File|null>(null);
  const [importRows,setImportRows]=useState<ImportRow[]>([]);
  const [selectedImportLines,setSelectedImportLines]=useState<number[]>([]);
  const [importing,setImporting]=useState(false);
  const [importMessage,setImportMessage]=useState("");
  const [importTab,setImportTab]=useState<"preview"|"needs_fix">("preview");
  const [importMode,setImportMode]=useState<ImportMode>("UPSERT");
  const [importUpdateFields,setImportUpdateFields]=useState<ImportUpdateField[]>(["position_id"]);
  const [excelMenuOpen,setExcelMenuOpen]=useState(false);
  const [employeeTab,setEmployeeTab]=useState<"main"|"identity">("main");
  const [identityCompletenessFilter,setIdentityCompletenessFilter]=useState<"ALL"|"INCOMPLETE"|"MISSING_NIK"|"MISSING_ADDRESS"|"MISSING_REGION">("ALL");
  const [identityImportFile,setIdentityImportFile]=useState<File|null>(null);
  const [identityImportRows,setIdentityImportRows]=useState<Array<{line:number;npk:string;nik:string;address:string;kelurahan:string;kecamatan:string;kabupaten_kota:string;provinsi:string;employee_id:string|null;issue:string;skip:boolean}>>([]);
  const [identityImportMessage,setIdentityImportMessage]=useState("");
  const [identityImportBusy,setIdentityImportBusy]=useState(false);
  const [identityImportPreviewed,setIdentityImportPreviewed]=useState(false);
  async function load() {
    setLoading(true);setError("");setNotice("");
    try {
      const supabase=createClient();
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError) throw authError;
      if(!user) {setRows([]);setError("Silakan masuk menggunakan akun Super Admin/HRD untuk mengakses data karyawan.");return;}
      const {data:profile,error:profileError}=await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError) throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role)){setRows([]);setError("Akses ditolak. Menu Data Karyawan hanya dapat dikelola oleh Super Admin atau HRD.");return;}
      const [employeesResult,departmentsResult,positionsResult]=await Promise.all([
        supabase.from("employees").select("id,npk,full_name,email,phone,placement,transport_distance_km,birth_place,birth_date,address,kelurahan,kecamatan,kabupaten_kota,provinsi,nik,department_id,position_id,employment_type,employment_status,join_date,end_date,departments(name),positions(name)").order("full_name"),
        supabase.from("departments").select("id,name").eq("is_active",true).order("name"),
        supabase.from("positions").select("*").eq("is_active",true).order("name")
      ]);
      if(employeesResult.error) throw employeesResult.error;
      if(departmentsResult.error) throw departmentsResult.error;
      if(positionsResult.error) throw positionsResult.error;
      setRows((employeesResult.data||[]) as Employee[]);
      setDepartments(departmentsResult.data||[]);
      setPositions(positionsResult.data||[]);
    } catch(e) {
      const detail = e && typeof e === "object" && "message" in e ? String(e.message || "") : e instanceof Error ? e.message : "";
      console.error("Gagal memuat Data Karyawan:", e);
      setError(detail ? "Data karyawan gagal dimuat: " + detail : "Data karyawan gagal dimuat. Periksa koneksi Supabase dan hak akses.");
    } finally {setLoading(false);}
  }

  useEffect(()=>{void load();},[]);

  const filtered=useMemo(()=>rows.filter(row=>{
    const q=search.trim().toLowerCase();
    const matchSearch=!q||[row.npk,row.full_name,row.email||"",row.phone||"",relationName(row.departments),relationName(row.positions)].some(v=>v.toLowerCase().includes(q));
    return matchSearch&&(statusFilter==="ALL"||row.employment_status===statusFilter);
  }),[rows,search,statusFilter]);

  const identityMissingFields=(row:Employee)=>{
    const fields=[
      ["NIK",row.nik],
      ["Alamat",row.address],
      ["Kelurahan/Desa",row.kelurahan],
      ["Kecamatan",row.kecamatan],
      ["Kabupaten/Kota",row.kabupaten_kota],
      ["Provinsi",row.provinsi]
    ] as const;
    return fields.filter(([,value])=>!value||!value.trim()).map(([label])=>label);
  };
  const identityFiltered=useMemo(()=>rows.filter(row=>{
    const q=search.trim().toLowerCase();
    const matchSearch=!q||[row.npk,row.full_name].some(v=>v.toLowerCase().includes(q));
    const missing=identityMissingFields(row);
    const matchCompleteness=
      identityCompletenessFilter==="ALL" ||
      (identityCompletenessFilter==="INCOMPLETE"&&missing.length>0) ||
      (identityCompletenessFilter==="MISSING_NIK"&&missing.includes("NIK")) ||
      (identityCompletenessFilter==="MISSING_ADDRESS"&&missing.includes("Alamat")) ||
      (identityCompletenessFilter==="MISSING_REGION"&&missing.some(v=>["Kelurahan/Desa","Kecamatan","Kabupaten/Kota","Provinsi"].includes(v)));
    return matchSearch&&matchCompleteness;
  }),[rows,search,identityCompletenessFilter]);
  const identityIncompleteCount=useMemo(()=>rows.filter(row=>identityMissingFields(row).length>0).length,[rows]);


  function toggleSelected(id:string,checked:boolean){setSelectedIds(old=>checked?[...old,id]:old.filter(x=>x!==id));}
  function selectVisible(checked:boolean){setSelectedIds(old=>checked?Array.from(new Set([...old,...filtered.map(r=>r.id)])):old.filter(id=>!filtered.some(r=>r.id===id)));}
  async function deleteSelected(){
    if(!selectedIds.length)return;
    if(!window.confirm("KONFIRMASI PENGHAPUSAN DATA PERCOBAAN\\n\\nAnda akan menghapus "+selectedIds.length+" data karyawan terpilih secara permanen. Data yang mempunyai riwayat/transaksi akan ditolak database. Lanjutkan?"))return;
    setSaving(true);setError("");setNotice("");
    const ids=[...selectedIds];
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:pError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(pError)throw pError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak.");
      // Delete individually so one FK-protected employee does not block all removable test rows.
      const results=await Promise.all(ids.map(async id=>{
        const row=rows.find(item=>item.id===id);
        const {error:delError}=await db.from("employees").delete().eq("id",id);
        return {id,npk:row?.npk||id,error:delError?.message||null};
      }));
      const deleted=results.filter(r=>!r.error);
      const blocked=results.filter(r=>!!r.error);
      const deletedIds=new Set(deleted.map(r=>r.id));

      // Refresh first: load() clears previous notices, so show the deletion result afterward.
      await load();
      setSelectedIds(ids.filter(id=>!deletedIds.has(id)));
      if(deleted.length&&blocked.length){
        setNotice(deleted.length+" karyawan berhasil dihapus. "+blocked.length+" tidak dapat dihapus karena masih memiliki relasi atau riwayat; pilihan yang gagal tetap ditandai.");
        setError("Data yang tertahan: "+blocked.slice(0,12).map(r=>r.npk+": "+r.error).join(" | ")+(blocked.length>12?" | dan "+(blocked.length-12)+" data lainnya.":""));
      }else if(blocked.length){
        setError("Tidak ada data yang dapat dihapus. Rinciannya: "+blocked.slice(0,12).map(r=>r.npk+": "+r.error).join(" | ")+(blocked.length>12?" | dan "+(blocked.length-12)+" data lainnya.":""));
      }else{
        setNotice(deleted.length+" data karyawan percobaan berhasil dihapus.");
        setSelectedIds([]);
      }
    }catch(e){setError(e instanceof Error?e.message:"Data karyawan gagal dihapus.");}
    finally{setSaving(false);}
  }

  function openNew(){setEditingId(null);const first=positions[0];setDraft({...emptyDraft(),position_id:first?.id||"",employment_type:first?.default_employment_type||"DAILY"});setNotice("");setModal(true);}
  function openEdit(row:Employee){setEditingId(row.id);setDraft({npk:row.npk,full_name:row.full_name,email:row.email||"",phone:row.phone||"",placement:row.placement||"",transport_distance_km:row.transport_distance_km===null||row.transport_distance_km===undefined?"":String(row.transport_distance_km),birth_place:row.birth_place||"",birth_date:row.birth_date||"",address:row.address||"",kelurahan:row.kelurahan||"",kecamatan:row.kecamatan||"",kabupaten_kota:row.kabupaten_kota||"",provinsi:row.provinsi||"",nik:row.nik||"",department_id:row.department_id||"",position_id:row.position_id||"",employment_type:row.employment_type||"DAILY",employment_status:row.employment_status,join_date:row.join_date,end_date:row.end_date||""});setNotice("");setModal(true);}

  async function save() {
    const normalizedNpk=draft.npk.trim().toUpperCase();
    if(!normalizedNpk||!draft.full_name.trim()||!draft.join_date){setNotice("NPK, nama lengkap, dan tanggal masuk wajib diisi.");return;}
    if(!/^[A-Z0-9._/-]{3,30}$/.test(normalizedNpk)){setNotice("Format NPK tidak valid. Gunakan 3–30 karakter berupa huruf, angka, titik, garis miring, atau tanda hubung.");return;}
    const duplicate=rows.find(r=>r.npk.trim().toUpperCase()===normalizedNpk&&r.id!==editingId);
    if(duplicate){setNotice("NPK "+normalizedNpk+" sudah digunakan oleh "+duplicate.full_name+". Gunakan NPK yang unik.");return;}
    if(["RESIGNED","CONTRACT_ENDED","INACTIVE"].includes(draft.employment_status)&&!draft.end_date){setNotice("Tanggal akhir kerja wajib diisi untuk status nonaktif.");return;}
    if(draft.transport_distance_km.trim()&&(!Number.isFinite(Number(draft.transport_distance_km))||Number(draft.transport_distance_km)<0||Number(draft.transport_distance_km)>500)) {setNotice("Jarak transport harus 0–500 km.");return;}
     if(draft.end_date&&draft.end_date<draft.join_date){setNotice("Tanggal akhir kerja tidak boleh sebelum tanggal masuk.");return;}
    setSaving(true);setNotice("");
    try{
      const supabase=createClient();
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir. Silakan masuk kembali.");
      const {data:profile,error:profileError}=await supabase.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak. Hanya Super Admin atau HRD yang dapat mengubah NPK.");
      const {data:existing,error:checkError}=await supabase.from("employees").select("id,full_name").eq("npk",normalizedNpk).neq("id",editingId||"00000000-0000-0000-0000-000000000000").limit(1);
      if(checkError)throw checkError;
      if(existing?.length)throw new Error("NPK "+normalizedNpk+" sudah digunakan oleh "+existing[0].full_name+".");
      const payload={
        npk:normalizedNpk,full_name:draft.full_name.trim(),
        email:draft.email.trim()||null,phone:draft.phone.trim()||null,placement:draft.placement.trim()||null,transport_distance_km:draft.transport_distance_km.trim()?Number(draft.transport_distance_km):null,birth_place:draft.birth_place.trim()||null,birth_date:draft.birth_date||null,address:draft.address.trim()||null,kelurahan:draft.kelurahan.trim()||null,kecamatan:draft.kecamatan.trim()||null,kabupaten_kota:draft.kabupaten_kota.trim()||null,provinsi:draft.provinsi.trim()||null,nik:draft.nik.trim()||null,
        department_id:draft.department_id||null,position_id:draft.position_id||null,
        employment_type:draft.employment_type||null,employment_status:draft.employment_status,
        join_date:draft.join_date,end_date:draft.end_date||null,updated_at:new Date().toISOString()
      };
      const result=editingId?await supabase.from("employees").update(payload).eq("id",editingId):await supabase.from("employees").insert(payload);
      if(result.error)throw result.error;
      setModal(false);setNotice(editingId?"Data karyawan berhasil diperbarui.":"Karyawan berhasil ditambahkan.");
      await load();
    }catch(e){setNotice(e instanceof Error?e.message:"Data gagal disimpan.");}
    finally{setSaving(false);}
  }

  function parseImportCsv(text:string){
    const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/).filter(line=>line.trim());
    if(lines.length<2)throw new Error("File tidak memiliki baris data.");
    const delimiter=(lines[0].match(/;/g)||[]).length>(lines[0].match(/,/g)||[]).length?";":",";
    const parse=(line:string)=>{const values:string[]=[];let current="",quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){current+='"';i++;}else quoted=!quoted;}else if(ch===delimiter&&!quoted){values.push(current.trim());current="";}else current+=ch;}values.push(current.trim());return values;};
    const normalize=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,"");
    const headers=parse(lines[0]).map(normalize);
    const aliases=[
      ["npk","nomorpokok"],["namalengkap","nama","fullname"],["email"],
      ["telepon","nomortelepon","phone"],["alamat","address"],["kelurahan"],["kecamatan"],["kabupatenkota","kabupaten","kota"],["provinsi","province"],
      ["departemen","department"],["jabatan","position"],["penempatan","lokasi","area","placement"],["jaraktransportkm","jaraktransport","transportdistancekm","transportdistance"],["tempatlahir","birthplace"],["tanggallahir","birthdate"],["nik","nomorindukkependudukan"],
      ["jenispenggajian","employmenttype"],["status","statuskaryawan"],["tanggalmasuk","joindate"]
    ];
    const indexes=aliases.map(alias=>headers.findIndex(header=>alias.includes(header)));
    if(indexes.slice(0,2).some(index=>index<0))throw new Error("Kolom wajib minimal: NPK dan Nama Lengkap. Unduh template untuk format lengkap.");
    const get=(cells:string[],index:number)=>index<0?"":(cells[index]||"").trim();
    return lines.slice(1).map((line,index)=>{
      const cells=parse(line);
      return {
        line:index+2,npk:get(cells,indexes[0]).toUpperCase(),full_name:get(cells,indexes[1]),
        email:get(cells,indexes[2]),phone:get(cells,indexes[3]),address:get(cells,indexes[4]),kelurahan:get(cells,indexes[5]),kecamatan:get(cells,indexes[6]),kabupaten_kota:get(cells,indexes[7]),provinsi:get(cells,indexes[8]),department:get(cells,indexes[9]),position:get(cells,indexes[10]),placement:get(cells,indexes[11]),transport_distance_km:get(cells,indexes[12]),birth_place:get(cells,indexes[13]),birth_date:get(cells,indexes[14]),nik:get(cells,indexes[15]),employment_type:get(cells,indexes[16]).toUpperCase(),employment_status:get(cells,indexes[17]).toUpperCase(),join_date:get(cells,indexes[18])
      };
    });
  }
  async function downloadImportTemplate(){
    const XLSX=await import("xlsx");
    // Satu sheet utama untuk seluruh master data karyawan; tidak ada sheet Penempatan terpisah.
    const headers=["NPK","Nama Lengkap","Email","Telepon","Alamat","Kelurahan","Kecamatan","Kabupaten/Kota","Provinsi","Departemen","Jabatan","Penempatan","Jarak Transport (KM)","Tempat Lahir","Tanggal Lahir","NIK","Jenis Penggajian","Status","Tanggal Masuk"];
    const sample=["APP001","Contoh Nama","nama@email.com","08123456789","Jl. Contoh No. 1","Contoh Kelurahan","Contoh Kecamatan","Kabupaten Bekasi","Jawa Barat","FINISHING","OPERATOR","Plant 1","8.5","Bekasi","01-01-1990","3200000000000000","DAILY","ACTIVE","01-01-2026"];
    const ws=XLSX.utils.aoa_to_sheet([headers,sample]);
    ws["!cols"]=[{wch:16},{wch:28},{wch:28},{wch:18},{wch:22},{wch:22},{wch:30},{wch:20},{wch:18},{wch:18}];
    ws["!freeze"]={xSplit:0,ySplit:1,topLeftCell:"A2",activePane:"bottomLeft",state:"frozen"};
    ws["!autofilter"]={ref:"A1:S2"};
    const instructions=[
      ["PETUNJUK IMPORT DATA KARYAWAN"],
      ["Isi seluruh data pada sheet Template Karyawan. Hapus atau ganti baris contoh sebelum import."],
      ["Kolom wajib: NPK, Nama Lengkap, Departemen, Jabatan, dan Tanggal Masuk."],
      ["Departemen dan Jabatan harus sama persis dengan data pada menu Organisasi."],
      ["Alamat, Kelurahan, Kecamatan, Kabupaten/Kota, dan Provinsi diisi pada baris karyawan yang sama."],
      ["Kolom Jarak Transport (KM) diisi angka 0–500; kosong berarti belum divalidasi HRD."],
      ["Kolom Tempat Lahir, Tanggal Lahir, dan NIK juga tersedia untuk identitas karyawan."],
      ["Jenis Penggajian diisi DAILY atau MONTHLY; Status diisi ACTIVE, INACTIVE, RESIGNED, atau CONTRACT_ENDED."],
      ["Tanggal Akhir tidak disediakan dalam template import. Kolom Tanggal Masuk menggunakan format DD-MM-YYYY atau YYYY-MM-DD."],
      ["NPK harus unik dan tidak boleh sudah terdaftar."],
      ["Email dan Telepon boleh dikosongkan jika tidak diperlukan."]
    ];
    const guide=XLSX.utils.aoa_to_sheet(instructions);
    guide["!cols"]=[{wch:110}];
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,"Template Karyawan");
    XLSX.utils.book_append_sheet(wb,guide,"Petunjuk");
    XLSX.writeFile(wb,"template-import-data-karyawan.xlsx");
  }
  async function previewImport(file:File|null){
    setImportFile(file);setImportRows([]);setImportMessage("");setError("");if(!file)return;
    if(file.size>5*1024*1024){setImportMessage("Ukuran file maksimal 5 MB.");return;}
    try{
      let parsed:ReturnType<typeof parseImportCsv>;
      if(/\.csv$/i.test(file.name)) parsed=parseImportCsv(await file.text());
      else{
        if(!/\.(xlsx|xls)$/i.test(file.name))throw new Error("Gunakan file .xlsx, .xls, atau .csv.");
        const XLSX=await import("xlsx");
        const workbook=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array",cellDates:false});
        const employeeSheet=workbook.Sheets["Template Karyawan"]||workbook.Sheets[workbook.SheetNames[0]];
        if(!employeeSheet)throw new Error("Sheet Template Karyawan tidak ditemukan.");
        const employeeMatrix=XLSX.utils.sheet_to_json<unknown[]>(employeeSheet,{header:1,defval:"",raw:false});
        if(employeeMatrix.length<2)throw new Error("Sheet Template Karyawan belum berisi data.");
        const toCsv=(matrix:unknown[][])=>matrix.map(row=>(row as unknown[]).map(v=>String(v??"").replace(/"/g,'""')).map(v=>v.includes(",")?'"'+v+'"':v).join(",")).join("\n");
        // Penempatan dibaca langsung dari kolom pada baris karyawan yang sama.
        parsed=parseImportCsv(toCsv(employeeMatrix));
      }
      const deptMap=new Map(departments.map(d=>[d.name.toLowerCase(),d.id]));
      const posMap=new Map(positions.map(p=>[p.name.toLowerCase(),p.id]));
      // Read the full employee NPK index from the database, not only the current UI page.
      const {data:existingEmployees,error:existingError}=await createClient().from("employees").select("id,npk,full_name,department_id,position_id,placement,transport_distance_km,employment_type,employment_status,join_date");
      if(existingError)throw existingError;
      const existingByNpk=new Map<string,ImportEmployeeSnapshot>();
      for(const employee of (existingEmployees||[]) as ImportEmployeeSnapshot[]){
        const key=String(employee.npk||"").trim().toUpperCase();
        if(key)existingByNpk.set(key,employee);
      }
      const seen=new Set<string>();
      const normalizeDate=(value:string)=>{
        const v=value.trim();
        if(/^\d{4}-\d{2}-\d{2}$/.test(v))return v;
        const match=v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
        if(match){const day=Number(match[1]),month=Number(match[2]),year=Number(match[3]);const d=new Date(Date.UTC(year,month-1,day));if(d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day)return year+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");}
        return v;
      };
      const mapped=parsed.map(row=>{
        const department_id=deptMap.get(row.department.toLowerCase())||null;
        const position_id=posMap.get(row.position.toLowerCase())||null;
        const status=(row.employment_status||"ACTIVE") as Employee["employment_status"];
        const validStatus=["ACTIVE","INACTIVE","RESIGNED","CONTRACT_ENDED"].includes(status);
        const selectedPosition=positions.find(position=>position.id===position_id);
        const resolvedEmploymentType=row.employment_type||selectedPosition?.default_employment_type||"DAILY";
        const validType=["DAILY","MONTHLY"].includes(resolvedEmploymentType);
        const normalizedJoinDate=normalizeDate(row.join_date);
        const dateOk=/^\d{4}-\d{2}-\d{2}$/.test(normalizedJoinDate)&&!Number.isNaN(new Date(normalizedJoinDate+"T00:00:00").getTime());
        const issues:string[]=[];
        if(row.transport_distance_km.trim()&&(!Number.isFinite(Number(row.transport_distance_km))||Number(row.transport_distance_km)<0||Number(row.transport_distance_km)>500))issues.push("Jarak transport harus angka 0–500 km");
        if(!row.npk)issues.push("NPK wajib");else if(seen.has(row.npk))issues.push("NPK duplikat di file");
        if(!row.full_name)issues.push("Nama wajib");
        if(!department_id)issues.push("Departemen tidak ditemukan");
        if(!position_id)issues.push("Jabatan tidak ditemukan");
        if(!dateOk)issues.push("Tanggal masuk wajib format DD-MM-YYYY atau YYYY-MM-DD");
        if(!validStatus)issues.push("Status tidak valid");
        if(!validType)issues.push("Jenis penggajian harus DAILY/MONTHLY");
        if(row.npk)seen.add(row.npk);
        const normalizedNpk=normalizeEmployeeNpk(row.npk);
        const existingEmployee=normalizedNpk?existingByNpk.get(normalizedNpk)||null:null;
        return {...row,npk:normalizedNpk,join_date:normalizedJoinDate,phone:row.phone.replace(/\.0$/,""),employment_type:resolvedEmploymentType,employment_status:validStatus?status:"ACTIVE",department_id,position_id,issue:issues.join("; "),existingId:existingEmployee?.id||null,existingEmployee};
      });
      const newCount=mapped.filter(row=>!row.issue&&!row.existingId).length;
      const updateCount=mapped.filter(row=>!row.issue&&!!row.existingId).length;
      const invalidCount=mapped.filter(row=>row.issue).length;
      setImportRows(mapped);setSelectedImportLines(mapped.filter(row=>!row.issue).map(row=>row.line));setImportMessage(newCount+" karyawan baru siap ditambahkan; "+updateCount+" karyawan terdaftar siap diperbarui berdasarkan NPK; "+invalidCount+" baris perlu diperbaiki.");
    }catch(e){setImportMessage(e instanceof Error?e.message:"File gagal dibaca.");}
  }
  function updateImportRow(line:number,field:keyof ImportRow,value:string){
    setImportRows(current=>{
      const candidate=current.map(row=>row.line===line?{...row,[field]:value}:row);
      const existingNpk=new Set(rows.map(row=>row.npk.toUpperCase()));
      const seen=new Set<string>();
      return candidate.map(row=>{
        const issues:string[]=[];
        const npk=row.npk.trim().toUpperCase();
        if(!npk)issues.push("NPK wajib");
        else if(seen.has(npk))issues.push("NPK duplikat di file");
        if(npk)seen.add(npk);
        if(!row.full_name.trim())issues.push("Nama wajib");
        const department=departments.find(x=>x.name.toLowerCase()===row.department.trim().toLowerCase());
        const position=positions.find(x=>x.name.toLowerCase()===row.position.trim().toLowerCase());
        if(!row.department.trim())issues.push("Departemen wajib");else if(!department)issues.push("Departemen tidak ditemukan di menu Organisasi");
        if(!row.position.trim())issues.push("Jabatan wajib");else if(!position)issues.push("Jabatan tidak ditemukan di menu Organisasi");
        if(row.transport_distance_km.trim()&&(!Number.isFinite(Number(row.transport_distance_km))||Number(row.transport_distance_km)<0||Number(row.transport_distance_km)>500))issues.push("Jarak transport harus angka 0–500 km");
        const validStatus=["ACTIVE","INACTIVE","RESIGNED","CONTRACT_ENDED"].includes(row.employment_status);
        if(!validStatus)issues.push("Status tidak valid");
        const payType=row.employment_type.toUpperCase();
        if(!["DAILY","MONTHLY"].includes(payType))issues.push("Jenis penggajian harus DAILY/MONTHLY");
        if(!/^\d{4}-\d{2}-\d{2}$/.test(row.join_date))issues.push("Tanggal masuk tidak valid");

        return {...row,npk,employment_type:payType,department_id:department?.id||null,position_id:position?.id||null,issue:issues.join("; ")};
      });
    });
  }
  async function exportRejectedRows(){
    const rejected=importRows.filter(row=>row.issue);
    if(!rejected.length)return;
    const XLSX=await import("xlsx");
    const headers=["Baris Asal","NPK","Nama Lengkap","Email","Telepon","Alamat","Kelurahan","Kecamatan","Kabupaten/Kota","Provinsi","Departemen","Jabatan","Penempatan","Jarak Transport (KM)","Tempat Lahir","Tanggal Lahir","NIK","Jenis Penggajian","Status","Tanggal Masuk","Alasan Validasi"];
    const data=rejected.map(r=>[r.line,r.npk,r.full_name,r.email,r.phone,r.address,r.kelurahan,r.kecamatan,r.kabupaten_kota,r.provinsi,r.department,r.position,r.placement,r.transport_distance_km,r.birth_place,r.birth_date,r.nik,r.employment_type,r.employment_status,r.join_date,r.issue]);
    const ws=XLSX.utils.aoa_to_sheet([headers,...data]);
    ws["!cols"]=[{wch:12},{wch:16},{wch:28},{wch:25},{wch:18},{wch:22},{wch:22},{wch:20},{wch:18},{wch:16},{wch:16},{wch:48}];
    ws["!autofilter"]={ref:"A1:T"+(data.length+1)};
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Belum Diimpor");
    XLSX.writeFile(wb,"data-karyawan-belum-diimpor.xlsx");
  }

  function getImportAction(row:ImportRow):"UPDATE"|"INSERT"|"UNCHANGED"|"SKIP"|"ERROR"{
    return getEmployeeImportAction(row,importMode,importUpdateFields);
  }
  const visibleImportRows=importRows.filter(r=>importTab==="preview"||getImportAction(r)==="ERROR"||getImportAction(r)==="SKIP");
  const selectableImportLines=visibleImportRows.filter(r=>!r.issue&&getImportAction(r)!=="SKIP").map(r=>r.line);
  const allVisibleImportSelected=selectableImportLines.length>0&&selectableImportLines.every(line=>selectedImportLines.includes(line));
  function toggleImportLine(line:number,checked:boolean){setSelectedImportLines(current=>checked?Array.from(new Set([...current,line])):current.filter(value=>value!==line));}
  function toggleAllVisibleImportLines(checked:boolean){setSelectedImportLines(current=>checked?Array.from(new Set([...current,...selectableImportLines])):current.filter(line=>!selectableImportLines.includes(line)));}
  const importActionCounts={
    update:importRows.filter(r=>getImportAction(r)==="UPDATE").length,
    insert:importRows.filter(r=>getImportAction(r)==="INSERT").length,
    unchanged:importRows.filter(r=>getImportAction(r)==="UNCHANGED").length,
    skipped:importRows.filter(r=>getImportAction(r)==="SKIP").length,
    error:importRows.filter(r=>getImportAction(r)==="ERROR").length
  };
  function toggleImportUpdateField(field:ImportUpdateField,checked:boolean){
    setImportUpdateFields(current=>checked?Array.from(new Set([...current,field])):current.filter(value=>value!==field));
  }
  async function saveImport(){
    const ready=importRows.filter(r=>selectedImportLines.includes(r.line)&&["UPDATE","INSERT","UNCHANGED"].includes(getImportAction(r)));
    if(!ready.length)return;
    if(ready.some(r=>r.existingId)&&importUpdateFields.length===0){setImportMessage("Pilih minimal satu kolom yang akan diperbarui.");return;}
    setImporting(true);setImportMessage("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak.");
      const payloadRows=ready.map(r=>({
        npk:r.npk,full_name:r.full_name.trim(),email:r.email||null,phone:r.phone||null,address:r.address||null,
        kelurahan:r.kelurahan||null,kecamatan:r.kecamatan||null,kabupaten_kota:r.kabupaten_kota||null,
        provinsi:r.provinsi||null,birth_place:r.birth_place||null,birth_date:r.birth_date||null,nik:r.nik||null,
        placement:r.placement||null,transport_distance_km:r.transport_distance_km.trim()?Number(r.transport_distance_km):null,department_id:r.department_id,position_id:r.position_id,
        employment_type:r.employment_type,employment_status:r.employment_status,join_date:r.join_date
      }));
      const {data:result,error:rpcError}=await db.rpc("bulk_import_employees_from_excel",{
        p_rows:payloadRows,p_mode:importMode,p_update_fields:importUpdateFields,p_source_file:importFile?.name||null
      });
      if(rpcError)throw rpcError;
      await load();
      const summary=(result||{}) as {inserted?:number;updated?:number;unchanged?:number;skipped?:number};
      setImportMessage((summary.inserted||0)+" karyawan baru ditambahkan; "+(summary.updated||0)+" karyawan diperbarui; "+(summary.unchanged||0)+" tidak berubah; "+(summary.skipped||0)+" dilewati. Audit perubahan tersimpan.");
      setImportFile(null);setImportRows([]);setSelectedImportLines([]);
    }catch(e){setImportMessage(e instanceof Error?e.message:"Import gagal disimpan.");}
    finally{setImporting(false);}
  }


  async function downloadIdentityTemplate(){
    const XLSX=await import("xlsx");
    const headers=["NPK","NIK","Alamat","Kelurahan","Kecamatan","Kabupaten/Kota","Provinsi"];
    const sample=["APP001","3200000000000000","Jl. Contoh No. 1 RT 001/RW 002","Contoh Kelurahan","Contoh Kecamatan","Kabupaten Bekasi","Jawa Barat"];
    const ws=XLSX.utils.aoa_to_sheet([headers,sample]);
    ws["!cols"]=[{wch:18},{wch:22},{wch:42},{wch:24},{wch:24},{wch:26},{wch:22}];
    ws["!freeze"]={xSplit:0,ySplit:1,topLeftCell:"A2",activePane:"bottomLeft",state:"frozen"};
    ws["!autofilter"]={ref:"A1:G2"};
    const guide=XLSX.utils.aoa_to_sheet([
      ["PETUNJUK IMPORT DATA IDENTITAS KARYAWAN"],
      ["Isi satu baris untuk satu karyawan. NPK wajib dan harus sama dengan NPK pada master Data Karyawan."],
      ["Kolom yang diperbarui: NIK, Alamat, Kelurahan, Kecamatan, Kabupaten/Kota, Provinsi."],
      ["Baris dengan NPK yang tidak ditemukan akan ditandai dan tidak akan membuat karyawan baru."],
      ["NPK duplikat di file akan ditandai untuk diperiksa. Kolom kosong tidak menghapus data yang sudah tersimpan."],
      ["NIK sebaiknya berupa 16 digit. Format kolom NIK sebagai Text agar angka nol di depan tidak hilang."]
    ]);
    guide["!cols"]=[{wch:125}];
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,"Template Identitas");
    XLSX.utils.book_append_sheet(wb,guide,"Petunjuk");
    XLSX.writeFile(wb,"template-import-identitas-karyawan.xlsx");
  }

  async function previewIdentityImport(file:File|null){
    setIdentityImportFile(file);setIdentityImportRows([]);setIdentityImportMessage("");setIdentityImportPreviewed(false);
    if(!file)return;
    if(file.size>5*1024*1024){setIdentityImportMessage("Ukuran file maksimal 5 MB.");return;}
    try{
      const XLSX=await import("xlsx");
      const workbook=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array",cellDates:false});
      const sheet=workbook.Sheets["Template Identitas"]||workbook.Sheets[workbook.SheetNames[0]];
      if(!sheet)throw new Error("Sheet Template Identitas tidak ditemukan.");
      const matrix=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:"",raw:false});
      if(matrix.length<2)throw new Error("Template belum berisi baris data.");
      const headers=(matrix[0] as unknown[]).map(v=>String(v??"").trim().toLowerCase().replace(/\s+/g," "));
      const aliases:Record<string,string[]>={npk:["npk","no npk"],nik:["nik","no nik"],address:["alamat","alamat lengkap"],kelurahan:["kelurahan","kelurahan/desa","desa"],kecamatan:["kecamatan"],kabupaten_kota:["kabupaten/kota","kabupaten kota","kota/kabupaten"],provinsi:["provinsi"]};
      const indexes=Object.fromEntries(Object.entries(aliases).map(([key,names])=>[key,headers.findIndex(h=>names.includes(h))])) as Record<string,number>;
      if(indexes.npk<0)throw new Error("Kolom NPK wajib tersedia pada template.");
      const values=(matrix as unknown[][]).slice(1).map((cells,index)=>{
        const get=(key:string)=>indexes[key]>=0?String(cells[indexes[key]]??"").trim():"";
        return {line:index+2,npk:get("npk").toUpperCase(),nik:get("nik"),address:get("address"),kelurahan:get("kelurahan"),kecamatan:get("kecamatan"),kabupaten_kota:get("kabupaten_kota"),provinsi:get("provinsi")};
      }).filter(r=>r.npk||r.nik||r.address||r.kelurahan||r.kecamatan||r.kabupaten_kota||r.provinsi);
      if(!values.length)throw new Error("Tidak ada baris identitas yang terisi.");
      const {data,error}=await createClient().from("employees").select("id,npk");
      if(error)throw error;
      const byNpk=new Map((data||[]).map((r:{id:string;npk:string})=>[String(r.npk||"").trim().toUpperCase(),r.id]));
      const seen=new Set<string>();
      const mapped=values.map(r=>{
        const employee_id=byNpk.get(r.npk)||null;
        const duplicate=seen.has(r.npk);
        if(r.npk)seen.add(r.npk);
        const issue=!r.npk?"NPK wajib":duplicate?"NPK duplikat di file":!employee_id?"NPK tidak ditemukan pada Data Karyawan":"";
        return {...r,employee_id,issue,skip:duplicate||!employee_id};
      });
      setIdentityImportRows(mapped);
      setIdentityImportPreviewed(true);
      setIdentityImportMessage(mapped.filter(r=>!r.issue&&!r.skip).length+" baris cocok dan siap diperbarui; "+mapped.filter(r=>r.skip).length+" baris dilewati/perlu diperiksa. Periksa pratinjau sebelum menyimpan.");
    }catch(e){setIdentityImportMessage(e instanceof Error?e.message:"File identitas gagal dibaca.");}
  }

  async function saveIdentityImport(){
    if(!identityImportPreviewed){setIdentityImportMessage("Buat dan periksa pratinjau terlebih dahulu.");return;}
    const ready=identityImportRows.filter(r=>!r.issue&&!r.skip&&r.employee_id);
    if(!ready.length){setIdentityImportMessage("Tidak ada baris valid untuk diperbarui.");return;}
    setIdentityImportBusy(true);setIdentityImportMessage("");
    try{
      const db=createClient();
      const {data:{user},error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      if(!user)throw new Error("Sesi login berakhir.");
      const {data:profile,error:profileError}=await db.from("user_profiles").select("role,is_active").eq("id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!profile?.is_active||!["SUPER_ADMIN","HRD"].includes(profile.role))throw new Error("Akses ditolak.");
      let updated=0;const failures:string[]=[];
      for(const row of ready){
        const payload:Record<string,string>={};
        if(row.nik)payload.nik=row.nik;
        if(row.address)payload.address=row.address;
        if(row.kelurahan)payload.kelurahan=row.kelurahan;
        if(row.kecamatan)payload.kecamatan=row.kecamatan;
        if(row.kabupaten_kota)payload.kabupaten_kota=row.kabupaten_kota;
        if(row.provinsi)payload.provinsi=row.provinsi;
        if(!Object.keys(payload).length)continue;
        const {error}=await db.from("employees").update(payload).eq("id",row.employee_id as string).eq("npk",row.npk);
        if(error)failures.push("Baris "+row.line+" ("+row.npk+"): "+error.message);else updated++;
      }
      await load();
      const skipped=identityImportRows.filter(r=>r.skip).length;
      setIdentityImportMessage(updated+" karyawan berhasil diperbarui; "+skipped+" baris dilewati."+(failures.length?" Gagal: "+failures.join(" | "):""));
      if(!failures.length){setIdentityImportFile(null);setIdentityImportRows([]);}
    }catch(e){setIdentityImportMessage(e instanceof Error?e.message:"Import identitas gagal disimpan.");}
    finally{setIdentityImportBusy(false);}
  }

  async function exportExcel(){
    const XLSX=await import("xlsx");
    const headers=["NPK","Nama Lengkap","Email","Telepon","Alamat","Kelurahan","Kecamatan","Kabupaten/Kota","Provinsi","Departemen","Jabatan","Penempatan","Jarak Transport (KM)","Tempat Lahir","Tanggal Lahir","NIK","Jenis Penggajian","Status","Tanggal Masuk"];
    const data=filtered.map(r=>[r.npk,r.full_name,r.email||"",r.phone||"",r.address||"",r.kelurahan||"",r.kecamatan||"",r.kabupaten_kota||"",r.provinsi||"",relationName(r.departments),relationName(r.positions),r.placement||"",r.transport_distance_km??"",r.birth_place||"",r.birth_date||"",r.nik||"",r.employment_type||"",r.employment_status,r.join_date]);
    const ws=XLSX.utils.aoa_to_sheet([headers,...data]);
    ws["!cols"]=[{wch:16},{wch:28},{wch:28},{wch:18},{wch:22},{wch:22},{wch:20},{wch:18},{wch:18},{wch:18}];
    ws["!freeze"]={xSplit:0,ySplit:1,topLeftCell:"A2",activePane:"bottomLeft",state:"frozen"};
    ws["!autofilter"]={ref:"A1:S"+Math.max(1,data.length+1)};
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,"Data Karyawan");
    XLSX.writeFile(wb,"data-karyawan.xlsx");
  }


  const activeCount=rows.filter(r=>r.employment_status==="ACTIVE").length;
  const inactiveCount=rows.length-activeCount;
  const field="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-600";
  const label="block text-xs font-medium text-slate-600";

  return <div className="space-y-6">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">PEOPLE MANAGEMENT</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">Data Karyawan</h1><p className="mt-2 text-sm text-slate-500">Kelola master data, status kerja, dan informasi dasar karyawan.</p></div><div className="flex flex-wrap gap-2"><div className="relative"><button onClick={()=>setExcelMenuOpen(v=>!v)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700"><FileSpreadsheet size={16}/> Import / Export Excel <span className="text-xs">▾</span></button>{excelMenuOpen&&<div className="absolute right-0 z-30 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"><button onClick={()=>{setExcelMenuOpen(false);void downloadImportTemplate();}} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"><FileSpreadsheet size={16}/> Unduh Template</button><label className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"><Upload size={16}/> Import Data Karyawan<input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e=>{setExcelMenuOpen(false);void previewImport(e.target.files?.[0]||null);e.currentTarget.value="";}}/></label><button onClick={()=>{setExcelMenuOpen(false);void exportExcel();}} disabled={!filtered.length} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40"><Download size={16}/> Export Data Karyawan</button></div>}</div><button onClick={openNew} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white hover:bg-[#124d37]"><Plus size={16}/> Tambah Karyawan</button></div></div>

    {importFile&&<section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-2"><div><h2 className="font-semibold text-slate-900">Pratinjau Import Karyawan</h2><p className="mt-1 text-xs text-slate-500">{importFile.name} · {importRows.length} baris</p></div><button onClick={()=>{setImportFile(null);setImportRows([]);setSelectedImportLines([]);setImportMessage("");}} className="rounded-lg p-2 text-slate-400"><X size={17}/></button></div>{importMessage&&<p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{importMessage}</p>}{importRows.length>0&&<><div className="mt-3 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
<div className="grid gap-2 sm:grid-cols-2"><label className="text-xs font-medium text-slate-600">Mode import<select value={importMode} onChange={e=>setImportMode(e.target.value as ImportMode)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="UPSERT">Tambah dan Update</option><option value="INSERT_ONLY">Tambah Karyawan Baru</option><option value="UPDATE_ONLY">Update Karyawan</option></select></label>
<div className="text-xs text-slate-600"><p className="font-medium">Kolom yang diperbarui untuk karyawan terdaftar</p><div className="mt-2 flex flex-wrap gap-x-3 gap-y-2"><label><input type="checkbox" checked={importUpdateFields.includes("position_id")} onChange={e=>toggleImportUpdateField("position_id",e.target.checked)}/> Jabatan</label><label><input type="checkbox" checked={importUpdateFields.includes("department_id")} onChange={e=>toggleImportUpdateField("department_id",e.target.checked)}/> Departemen</label><label><input type="checkbox" checked={importUpdateFields.includes("full_name")} onChange={e=>toggleImportUpdateField("full_name",e.target.checked)}/> Nama</label><label><input type="checkbox" checked={importUpdateFields.includes("placement")} onChange={e=>toggleImportUpdateField("placement",e.target.checked)}/> Penempatan</label><label><input type="checkbox" checked={importUpdateFields.includes("transport_distance_km")} onChange={e=>toggleImportUpdateField("transport_distance_km",e.target.checked)}/> Jarak transport</label><label><input type="checkbox" checked={importUpdateFields.includes("employment_type")} onChange={e=>toggleImportUpdateField("employment_type",e.target.checked)}/> Jenis gaji</label><label><input type="checkbox" checked={importUpdateFields.includes("employment_status")} onChange={e=>toggleImportUpdateField("employment_status",e.target.checked)}/> Status</label><label><input type="checkbox" checked={importUpdateFields.includes("join_date")} onChange={e=>toggleImportUpdateField("join_date",e.target.checked)}/> Tanggal masuk</label></div></div></div>
<div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5"><div>UPDATE <strong>{importActionCounts.update}</strong></div><div>INSERT <strong>{importActionCounts.insert}</strong></div><div>UNCHANGED <strong>{importActionCounts.unchanged}</strong></div><div>SKIP <strong>{importActionCounts.skipped}</strong></div><div>ERROR <strong>{importActionCounts.error}</strong></div></div></div>
<div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3"><div className="flex gap-2"><button onClick={()=>setImportTab("preview")} className={"rounded-lg px-3 py-2 text-xs font-semibold "+(importTab==="preview"?"bg-[#176044] text-white":"border border-slate-200 text-slate-600")}>Semua Baris ({importRows.length})</button><button onClick={()=>setImportTab("needs_fix")} className={"rounded-lg px-3 py-2 text-xs font-semibold "+(importTab==="needs_fix"?"bg-[#176044] text-white":"border border-slate-200 text-slate-600")}>Perlu Ditinjau ({importActionCounts.error+importActionCounts.skipped})</button></div><button onClick={()=>void exportRejectedRows()} disabled={!importRows.some(r=>r.issue)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium disabled:opacity-40"><Download size={14}/> Unduh Data Bermasalah</button></div><div className="mt-3 max-h-[420px] overflow-auto"><table className="w-full min-w-[1850px] text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="p-2"><input type="checkbox" aria-label="Pilih semua baris valid yang terlihat" checked={allVisibleImportSelected} onChange={e=>toggleAllVisibleImportLines(e.target.checked)}/></th><th className="p-2">Baris</th><th className="p-2">NPK *</th><th className="p-2">Nama *</th><th className="p-2">Departemen Saat Ini</th><th className="p-2">Departemen Excel</th><th className="p-2">Jabatan Saat Ini</th><th className="p-2">Jabatan Excel</th><th className="p-2">Jenis Gaji</th><th className="p-2">Status</th><th className="p-2">Penempatan</th><th className="p-2">Jarak Transport (KM)</th><th className="p-2">Tanggal Masuk *</th><th className="p-2">Validasi</th></tr></thead><tbody>{importRows.filter(r=>importTab==="preview"||getImportAction(r)==="ERROR"||getImportAction(r)==="SKIP").map(r=><tr key={r.line} className={"border-b border-slate-100 align-top "+(getImportAction(r)==="SKIP"?"bg-amber-50/60":"")}><td className="p-2"><input type="checkbox" aria-label={"Pilih baris "+r.line} checked={selectedImportLines.includes(r.line)} disabled={getImportAction(r)==="ERROR"||getImportAction(r)==="SKIP"} onChange={e=>toggleImportLine(r.line,e.target.checked)}/></td><td className="p-2">{r.line}</td><td className="p-1"><input aria-label={"NPK baris "+r.line} value={r.npk} onChange={e=>updateImportRow(r.line,"npk",e.target.value)} className="w-28 rounded border border-slate-200 px-2 py-1"/></td><td className="p-1"><input aria-label={"Nama baris "+r.line} value={r.full_name} onChange={e=>updateImportRow(r.line,"full_name",e.target.value)} className="w-40 rounded border border-slate-200 px-2 py-1"/></td><td className="p-2">{r.existingEmployee?departments.find(d=>d.id===r.existingEmployee?.department_id)?.name||"—":"—"}</td><td className="p-1"><select value={r.department_id||""} onChange={e=>{const item=departments.find(d=>d.id===e.target.value);updateImportRow(r.line,"department",item?.name||"");}} className="w-36 rounded border border-slate-200 px-2 py-1"><option value="">Pilih departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></td><td className="p-2">{r.existingEmployee?positions.find(p=>p.id===r.existingEmployee?.position_id)?.name||"—":"—"}</td><td className="p-1"><select value={r.position_id||""} onChange={e=>{const item=positions.find(p=>p.id===e.target.value);updateImportRow(r.line,"position",item?.name||"");if(item?.default_employment_type)updateImportRow(r.line,"employment_type",item.default_employment_type);}} className="w-36 rounded border border-slate-200 px-2 py-1"><option value="">Pilih jabatan</option>{positions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></td><td className="p-1"><select value={r.employment_type} onChange={e=>updateImportRow(r.line,"employment_type",e.target.value)} className="rounded border border-slate-200 px-2 py-1"><option value="DAILY">Harian</option><option value="MONTHLY">Bulanan</option></select></td><td className="p-1"><select value={r.employment_status} onChange={e=>updateImportRow(r.line,"employment_status",e.target.value)} className="rounded border border-slate-200 px-2 py-1"><option value="ACTIVE">Aktif</option><option value="INACTIVE">Tidak Aktif</option><option value="RESIGNED">Resign</option><option value="CONTRACT_ENDED">Kontrak Berakhir</option></select></td><td className="p-1"><select aria-label={"Penempatan baris "+r.line} value={r.placement} onChange={e=>updateImportRow(r.line,"placement",e.target.value)} className="w-36 rounded border border-slate-200 px-2 py-1"><option value="">Pilih lokasi</option><option value="Plant 1">Plant 1</option><option value="Plant 2">Plant 2</option></select></td><td className="p-1"><input type="number" min="0" max="500" step="0.1" aria-label={"Jarak transport baris "+r.line} value={r.transport_distance_km} onChange={e=>updateImportRow(r.line,"transport_distance_km",e.target.value)} className="w-24 rounded border border-slate-200 px-2 py-1"/></td><td className="p-1"><input type="date" value={r.join_date} onChange={e=>updateImportRow(r.line,"join_date",e.target.value)} className="w-36 rounded border border-slate-200 px-2 py-1"/></td><td className={"max-w-56 p-2 "+(r.issue?"text-rose-700":"text-emerald-700")}>{r.issue||getImportAction(r)}</td></tr>)}</tbody></table></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">{importActionCounts.insert} karyawan baru · {importActionCounts.update} akan diperbarui · {importActionCounts.unchanged} tidak berubah · {importActionCounts.skipped} dilewati · {importActionCounts.error} error</p><button onClick={()=>void saveImport()} disabled={importing||selectedImportLines.filter(line=>{const row=importRows.find(item=>item.line===line);return row&&["INSERT","UPDATE"].includes(getImportAction(row));}).length===0} className="h-10 rounded-xl bg-[#176044] px-4 text-sm font-semibold text-white disabled:opacity-50">{importing?"Menyimpan...":"Terapkan "+selectedImportLines.filter(line=>{const row=importRows.find(item=>item.line===line);return row&&["INSERT","UPDATE"].includes(getImportAction(row));}).length+" Perubahan Terpilih"}</button></div></>}</section>}<div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500"><Users size={17}/> Total Karyawan</div><p className="mt-2 text-2xl font-semibold text-slate-900">{loading?"—":rows.length}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-emerald-700"><UserCheck size={17}/> Karyawan Aktif</div><p className="mt-2 text-2xl font-semibold text-slate-900">{loading?"—":activeCount}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-500"><UserX size={17}/> Tidak Aktif / Keluar</div><p className="mt-2 text-2xl font-semibold text-slate-900">{loading?"—":inactiveCount}</p></div></div>

    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-col gap-3 lg:flex-row"><div className="relative flex-1"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari NPK, nama, departemen, atau jabatan..." className="h-10 w-full rounded-xl border border-slate-200 pl-10 pr-3 text-sm outline-none focus:border-emerald-600"/></div><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} className="h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="ALL">Semua Status</option><option value="ACTIVE">Aktif</option><option value="INACTIVE">Tidak Aktif</option><option value="RESIGNED">Resign</option><option value="CONTRACT_ENDED">Kontrak Berakhir</option></select><button onClick={()=>void load()} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm text-slate-600"><RefreshCw size={15}/> Muat Ulang</button></div></div>

    {error&&<div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertCircle size={18} className="mt-0.5 shrink-0"/><div><p className="font-semibold">Data belum dapat ditampilkan</p><p className="mt-1 leading-6">{error}</p></div></div>}
    {notice&&!modal&&<div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16}/>{notice}</div>}

    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex gap-2 border-b border-slate-100 px-5 pt-4">
        <button onClick={()=>setEmployeeTab("main")} className={"rounded-t-lg border-b-2 px-4 py-3 text-sm font-semibold "+(employeeTab==="main"?"border-emerald-700 text-emerald-800":"border-transparent text-slate-500 hover:text-slate-800")}>Data Utama</button>
        <button onClick={()=>setEmployeeTab("identity")} className={"rounded-t-lg border-b-2 px-4 py-3 text-sm font-semibold "+(employeeTab==="identity"?"border-emerald-700 text-emerald-800":"border-transparent text-slate-500 hover:text-slate-800")}>Data Identitas</button>
      </div>
      {employeeTab==="main"?<>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Daftar Karyawan</h2><p className="mt-1 text-xs text-slate-500">Menampilkan {filtered.length} dari {rows.length} data</p></div><div className="flex items-center gap-3"><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={filtered.length>0&&filtered.every(r=>selectedIds.includes(r.id))} onChange={e=>selectVisible(e.target.checked)}/> Pilih semua</label><button onClick={()=>void deleteSelected()} disabled={!selectedIds.length||saving} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 disabled:opacity-40"><Trash2 size={14} className="mr-1 inline"/> Hapus ({selectedIds.length})</button><FileSpreadsheet size={19} className="text-slate-400"/></div></div><div className="overflow-x-auto">
      <table className="w-full min-w-[1150px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3 font-semibold"><input type="checkbox" aria-label="Pilih semua karyawan" checked={filtered.length>0&&filtered.every(r=>selectedIds.includes(r.id))} onChange={e=>selectVisible(e.target.checked)}/></th><th className="px-4 py-3 font-semibold">NPK</th><th className="px-4 py-3 font-semibold">Nama Karyawan</th><th className="px-4 py-3 font-semibold">Departemen</th><th className="px-4 py-3 font-semibold">Jabatan</th><th className="px-4 py-3 font-semibold">Penempatan</th><th className="px-4 py-3 font-semibold">Jenis Penggajian</th><th className="px-4 py-3 font-semibold">Tanggal Masuk</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 text-right font-semibold">Aksi</th></tr></thead><tbody className="divide-y divide-slate-100">
        {loading?<tr><td colSpan={9} className="px-4 py-12 text-center text-slate-500">Memuat data karyawan...</td></tr>:filtered.length===0?<tr><td colSpan={9} className="px-4 py-12 text-center text-slate-500">{error?"Tidak ada data yang dapat ditampilkan.":"Belum ada data karyawan atau tidak ada hasil pencarian."}</td></tr>:filtered.map(row=><tr key={row.id} className="hover:bg-slate-50"><td className="px-4 py-3"><input type="checkbox" checked={selectedIds.includes(row.id)} onChange={e=>toggleSelected(row.id,e.target.checked)} aria-label={"Pilih "+row.full_name}/></td><td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-800">{row.npk}</td><td className="px-4 py-3"><p className="font-medium text-slate-800">{row.full_name}</p><p className="mt-0.5 text-xs text-slate-400">{row.email||row.phone||"—"}</p></td><td className="px-4 py-3 text-slate-600">{relationName(row.departments)||"—"}</td><td className="px-4 py-3 text-slate-600">{relationName(row.positions)||"—"}</td><td className="px-4 py-3 text-slate-600">{row.placement||"—"}</td><td className="px-4 py-3 text-slate-600">{row.employment_type==="DAILY"?"Harian":row.employment_type==="MONTHLY"?"Bulanan":row.employment_type||"—"}</td><td className="whitespace-nowrap px-4 py-3 text-slate-600">{row.join_date?new Date(row.join_date+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"2-digit",year:"numeric"}).replace(/\//g,"-"):"—"}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${row.employment_status==="ACTIVE"?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-600"}`}>{statusLabels[row.employment_status]}</span></td><td className="px-4 py-3 text-right"><button onClick={()=>openEdit(row)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-emerald-300 hover:text-emerald-700"><Pencil size={13}/> Edit</button></td></tr>)}
      </tbody></table>
    </div></div>

      </>:<div className="overflow-hidden">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center">
          <div><h2 className="font-semibold text-slate-900">Data Identitas Karyawan</h2><p className="mt-1 text-xs text-slate-500">Informasi NIK dan alamat lengkap karyawan. Perubahan disimpan ke master data karyawan yang sama.</p></div>
          <span className="text-xs text-slate-500">{filtered.length} karyawan</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
          <button onClick={()=>void downloadIdentityTemplate()} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Download size={14}/> Unduh Template Identitas</button>
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#176044] px-3 text-xs font-semibold text-white hover:bg-[#124d37]"><Upload size={14}/> Import Data Identitas<input type="file" accept=".xlsx,.xls" className="hidden" onChange={e=>{void previewIdentityImport(e.target.files?.[0]||null);e.currentTarget.value="";}}/></label>
          <span className="text-xs text-slate-500">Cocokkan dengan NPK; tidak menambah atau mengubah data pekerjaan.</span>
        </div>
        {identityImportFile&&<div className="border-b border-slate-100 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-slate-800">Pratinjau Import Identitas</p><p className="text-xs text-slate-500">{identityImportFile.name} · {identityImportRows.length} baris</p></div><button onClick={()=>{setIdentityImportFile(null);setIdentityImportRows([]);setIdentityImportMessage("");}} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600">Batalkan</button></div>
          {identityImportMessage&&<p className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-700">{identityImportMessage}</p>}
          {identityImportRows.length>0&&<><div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4"><div className="rounded-lg border border-emerald-100 bg-emerald-50 p-3"><p className="text-xs text-emerald-700">Siap diperbarui</p><p className="mt-1 text-lg font-semibold text-emerald-900">{identityImportRows.filter(r=>!r.issue&&!r.skip).length}</p></div><div className="rounded-lg border border-amber-100 bg-amber-50 p-3"><p className="text-xs text-amber-700">Dilewati</p><p className="mt-1 text-lg font-semibold text-amber-900">{identityImportRows.filter(r=>r.skip).length}</p></div><div className="rounded-lg border border-rose-100 bg-rose-50 p-3"><p className="text-xs text-rose-700">Perlu diperiksa</p><p className="mt-1 text-lg font-semibold text-rose-900">{identityImportRows.filter(r=>r.issue).length}</p></div><div className="rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs text-slate-600">Total baris</p><p className="mt-1 text-lg font-semibold text-slate-900">{identityImportRows.length}</p></div></div><div className="mt-3 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white"><table className="w-full min-w-[1050px] text-left text-xs"><thead className="sticky top-0 bg-slate-100 text-slate-600"><tr><th className="p-2">Baris</th><th className="p-2">NPK</th><th className="p-2">NIK</th><th className="p-2">Alamat</th><th className="p-2">Kelurahan</th><th className="p-2">Kecamatan</th><th className="p-2">Kabupaten/Kota</th><th className="p-2">Provinsi</th><th className="p-2">Status</th></tr></thead><tbody>{identityImportRows.map(r=><tr key={r.line} className="border-t border-slate-100"><td className="p-2">{r.line}</td><td className="p-2 font-semibold">{r.npk||"—"}</td><td className="p-2">{r.nik||"—"}</td><td className="p-2">{r.address||"—"}</td><td className="p-2">{r.kelurahan||"—"}</td><td className="p-2">{r.kecamatan||"—"}</td><td className="p-2">{r.kabupaten_kota||"—"}</td><td className="p-2">{r.provinsi||"—"}</td><td className={"p-2 font-medium "+(r.issue?"text-rose-700":r.skip?"text-amber-700":"text-emerald-700")}>{r.issue||"Siap diperbarui"}</td></tr>)}</tbody></table></div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-slate-600">{identityImportRows.filter(r=>!r.issue&&!r.skip).length} siap diperbarui · {identityImportRows.filter(r=>r.skip).length} dilewati/perlu diperiksa</p><button onClick={()=>void saveIdentityImport()} disabled={identityImportBusy||!identityImportPreviewed||!identityImportRows.some(r=>!r.issue&&!r.skip)} className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#176044] px-4 text-xs font-semibold text-white disabled:opacity-40"><Save size={14}/>{identityImportBusy?"Menyimpan...":"Simpan Data Identitas"}</button></div></>}
        </div>}
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-3">
          <div className="min-w-56 flex-1">
            <label htmlFor="identity-completeness-filter" className="mb-1 block text-xs font-medium text-slate-600">Filter kelengkapan data</label>
            <select id="identity-completeness-filter" value={identityCompletenessFilter} onChange={e=>setIdentityCompletenessFilter(e.target.value as typeof identityCompletenessFilter)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-emerald-500">
              <option value="ALL">Semua karyawan ({rows.length})</option>
              <option value="INCOMPLETE">Data identitas masih kosong ({identityIncompleteCount})</option>
              <option value="MISSING_NIK">NIK belum diisi ({rows.filter(r=>!r.nik?.trim()).length})</option>
              <option value="MISSING_ADDRESS">Alamat belum diisi ({rows.filter(r=>!r.address?.trim()).length})</option>
              <option value="MISSING_REGION">Wilayah belum lengkap ({rows.filter(r=>!r.kelurahan?.trim()||!r.kecamatan?.trim()||!r.kabupaten_kota?.trim()||!r.provinsi?.trim()).length})</option>
            </select>
          </div>
          <div className="text-xs text-slate-500">
            Menampilkan <span className="font-semibold text-slate-800">{identityFiltered.length}</span> dari {rows.length} karyawan.
            {identityCompletenessFilter!=="ALL"&&<button onClick={()=>setIdentityCompletenessFilter("ALL")} className="ml-2 font-semibold text-emerald-700 hover:underline">Hapus filter</button>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1250px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr>
              <th className="px-4 py-3 font-semibold">NPK</th>
              <th className="px-4 py-3 font-semibold">Nama Karyawan</th>
              <th className="px-4 py-3 font-semibold">NIK</th>
              <th className="px-4 py-3 font-semibold">Alamat</th>
              <th className="px-4 py-3 font-semibold">Kelurahan/Desa</th>
              <th className="px-4 py-3 font-semibold">Kecamatan</th>
              <th className="px-4 py-3 font-semibold">Kabupaten/Kota</th>
              <th className="px-4 py-3 font-semibold">Provinsi</th>
              <th className="px-4 py-3 text-right font-semibold">Aksi</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {loading?<tr><td colSpan={9} className="px-4 py-12 text-center text-slate-500">Memuat data identitas...</td></tr>:identityFiltered.length===0?<tr><td colSpan={9} className="px-4 py-12 text-center text-slate-500">{identityCompletenessFilter==="ALL"?"Tidak ada data karyawan.":"Tidak ada karyawan yang sesuai filter kelengkapan ini."}</td></tr>:identityFiltered.map(row=><tr key={row.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-800">{row.npk}</td>
                <td className="px-4 py-3 font-medium text-slate-800">{row.full_name}</td>
                <td className="px-4 py-3 text-slate-600">{row.nik||"—"}</td>
                <td className="max-w-64 px-4 py-3 text-slate-600">{row.address||"—"}</td>
                <td className="px-4 py-3 text-slate-600">{row.kelurahan||"—"}</td>
                <td className="px-4 py-3 text-slate-600">{row.kecamatan||"—"}</td>
                <td className="px-4 py-3 text-slate-600">{row.kabupaten_kota||"—"}</td>
                <td className="px-4 py-3 text-slate-600">{row.provinsi||"—"}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right"><button onClick={()=>openEdit(row)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-emerald-300 hover:text-emerald-700"><Pencil size={13}/> Edit Identitas</button></td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Gunakan filter kelengkapan untuk menemukan data yang masih kosong, lalu klik Edit Identitas pada baris karyawan terkait. Data tidak dibuat pada tabel terpisah.</div>
      </div>}
    </div>
    {modal&&<div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"><div className="my-6 w-full max-w-3xl rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">{editingId?"Edit Karyawan":"Tambah Karyawan"}</h2><p className="mt-1 text-xs text-slate-500">Lengkapi informasi dasar karyawan.</p></div><button onClick={()=>setModal(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18}/></button></div><div className="grid gap-4 p-5 sm:grid-cols-2">
      <label className={label}>NPK *<input value={draft.npk} onChange={e=>setDraft({...draft,npk:e.target.value.toUpperCase()})} className={field} placeholder="Contoh: APP001" maxLength={30} autoComplete="off"/>{editingId&&<span className="mt-1 block text-[11px] font-normal text-slate-500">NPK dapat dikoreksi. Pastikan NPK baru sesuai dokumen resmi dan belum digunakan karyawan lain.</span>}</label>
      <label className={label}>Nama lengkap *<input value={draft.full_name} onChange={e=>setDraft({...draft,full_name:e.target.value})} className={field} placeholder="Nama sesuai identitas"/></label>
      <label className={label}>Email<input type="email" value={draft.email} onChange={e=>setDraft({...draft,email:e.target.value})} className={field}/></label>
      <label className={label}>Nomor telepon<input value={draft.phone} onChange={e=>setDraft({...draft,phone:e.target.value})} className={field}/></label>
      <label className={label}>Lokasi (Penempatan)<select value={draft.placement} onChange={e=>setDraft({...draft,placement:e.target.value})} className={field}><option value="">Pilih lokasi</option><option value="Plant 1">Plant 1</option><option value="Plant 2">Plant 2</option></select></label>
      <label className={label}>Jarak transport (km)<input type="number" min="0" max="500" step="0.1" value={draft.transport_distance_km} onChange={e=>setDraft({...draft,transport_distance_km:e.target.value})} className={field} placeholder="Contoh: 8.5"/><span className="mt-1 block text-[11px] font-normal text-slate-500">Jarak satu arah dari rumah ke tempat kerja. Kosong berarti perlu validasi HRD.</span></label>
       <label className={label}>Tempat lahir<input value={draft.birth_place} onChange={e=>setDraft({...draft,birth_place:e.target.value})} className={field} placeholder="Kota kelahiran"/></label>
      <label className={label}>Tanggal lahir<input type="date" value={draft.birth_date} onChange={e=>setDraft({...draft,birth_date:e.target.value})} className={field}/></label>
      <label className={label}>NIK<input value={draft.nik} onChange={e=>setDraft({...draft,nik:e.target.value})} className={field} placeholder="Nomor Induk Kependudukan" maxLength={16}/></label>
      <label className={label+" sm:col-span-2"}>Alamat / Jalan<input value={draft.address} onChange={e=>setDraft({...draft,address:e.target.value})} className={field} placeholder="Nama jalan, nomor rumah, RT/RW"/></label>
      <label className={label}>Kelurahan / Desa<input value={draft.kelurahan} onChange={e=>setDraft({...draft,kelurahan:e.target.value})} className={field}/></label>
      <label className={label}>Kecamatan<input value={draft.kecamatan} onChange={e=>setDraft({...draft,kecamatan:e.target.value})} className={field}/></label>
      <label className={label}>Kabupaten / Kota<input value={draft.kabupaten_kota} onChange={e=>setDraft({...draft,kabupaten_kota:e.target.value})} className={field}/></label>
      <label className={label}>Provinsi<input value={draft.provinsi} onChange={e=>setDraft({...draft,provinsi:e.target.value})} className={field}/></label>
      <label className={label}>Departemen<select value={draft.department_id} onChange={e=>setDraft({...draft,department_id:e.target.value})} className={field}><option value="">Pilih departemen</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label className={label}>Jabatan<select value={draft.position_id} onChange={e=>{const selected=positions.find(p=>p.id===e.target.value);setDraft({...draft,position_id:e.target.value,employment_type:selected?.default_employment_type||draft.employment_type});}} className={field}><option value="">Pilih jabatan</option>{positions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className={label}>Jenis penggajian<select value={draft.employment_type} onChange={e=>setDraft({...draft,employment_type:e.target.value})} className={field}><option value="DAILY">Harian</option><option value="MONTHLY">Bulanan</option></select></label>
      <label className={label}>Status<select value={draft.employment_status} onChange={e=>setDraft({...draft,employment_status:e.target.value as Draft["employment_status"]})} className={field}><option value="ACTIVE">Aktif</option><option value="INACTIVE">Tidak Aktif</option><option value="RESIGNED">Resign</option><option value="CONTRACT_ENDED">Kontrak Berakhir</option></select></label>
      <label className={label}>Tanggal masuk *<input type="date" value={draft.join_date} onChange={e=>setDraft({...draft,join_date:e.target.value})} className={field}/></label>
      <label className={label}>Tanggal akhir kerja{draft.employment_status!=="ACTIVE"&&<span className="text-rose-600"> *</span>}<input type="date" value={draft.end_date} onChange={e=>setDraft({...draft,end_date:e.target.value})} className={field}/></label>
      {notice&&<p className="sm:col-span-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{notice}</p>}
    </div><div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:justify-end"><button onClick={()=>setModal(false)} className="h-10 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-600">Batal</button><button onClick={()=>void save()} disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white disabled:opacity-50"><Save size={15}/>{saving?"Menyimpan...":"Simpan Karyawan"}</button></div></div></div>}
  </div>;
}
