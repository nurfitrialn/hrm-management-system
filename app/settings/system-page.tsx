"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Save, Clock3, CalendarDays, Fingerprint, Globe2, CheckCircle2, Info } from "lucide-react";
import { Sidebar } from "@/components/sidebar";

type SystemSettings = {
  attendanceSource: string; shift1Start: string; shift1End: string; shift2Start: string; shift2End: string;
  breakMinutes: number; payrollCutoffStart: number; payrollCutoffEnd: number; paymentDay: number;
  timezone: string; currency: string;
};
const KEY = "hrm-system-settings-v1";
const DEFAULTS: SystemSettings = {
  attendanceSource: "Fingerprint Solution", shift1Start: "08:00", shift1End: "16:00",
  shift2Start: "16:00", shift2End: "00:00", breakMinutes: 50,
  payrollCutoffStart: 29, payrollCutoffEnd: 28, paymentDay: 5, timezone: "Asia/Jakarta", currency: "IDR"
};

export default function SystemSettingsPage() {
  const [settings,setSettings]=useState<SystemSettings>(DEFAULTS);
  const [notice,setNotice]=useState("");
  useEffect(()=>{try{const saved=localStorage.getItem(KEY);if(saved)setSettings({...DEFAULTS,...JSON.parse(saved)});}catch{setNotice("Pengaturan tersimpan tidak dapat dibaca. Nilai awal digunakan.");}},[]);
  function update<K extends keyof SystemSettings>(key:K,value:SystemSettings[K]) { setSettings(current=>({...current,[key]:value})); }
  function save() {
    if(settings.breakMinutes<0||settings.breakMinutes>240||settings.paymentDay<1||settings.paymentDay>31||settings.payrollCutoffStart<1||settings.payrollCutoffStart>31||settings.payrollCutoffEnd<1||settings.payrollCutoffEnd>31){setNotice("Periksa kembali angka istirahat dan tanggal payroll.");return;}
    localStorage.setItem(KEY,JSON.stringify(settings));window.dispatchEvent(new Event("hrm-system-settings-changed"));setNotice("Pengaturan berhasil disimpan pada browser ini.");
  }
  const field="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-600";
  const label="block text-xs font-medium text-slate-600";
  return <div className="min-h-screen bg-[#f5f7fb]"><Sidebar userName="Pengaturan" userRole="Konfigurasi workspace" authenticated={false}/><main className="min-h-screen px-5 py-8 lg:pl-[304px] lg:pr-10"><div className="mx-auto max-w-5xl">
    <Link href="/settings" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-700"><ArrowLeft size={16}/> Kembali ke pengaturan</Link>
    <div className="mb-7 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><Clock3 size={24}/></span><div><p className="text-xs font-semibold tracking-[0.16em] text-emerald-700">SYSTEM CONFIGURATION</p><h1 className="text-3xl font-semibold tracking-tight text-slate-900">Informasi Sistem</h1><p className="mt-1 text-sm text-slate-500">Atur nilai operasional yang ditampilkan pada dashboard HRM.</p></div></div>
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex items-center gap-3"><Fingerprint className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Sumber Absensi</h2><p className="text-xs text-slate-400">Perangkat sumber data kehadiran</p></div></div><label className={label}>Sumber absensi<input className={field} value={settings.attendanceSource} onChange={e=>update("attendanceSource",e.target.value)}/></label></section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex items-center gap-3"><Clock3 className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Jam Kerja & Shift</h2><p className="text-xs text-slate-400">Jam mulai, selesai, dan istirahat</p></div></div>
        <div className="space-y-4"><div><p className="mb-2 text-xs font-semibold text-slate-700">Shift 1</p><div className="grid grid-cols-2 gap-3"><label className={label}>Mulai<input type="time" className={field} value={settings.shift1Start} onChange={e=>update("shift1Start",e.target.value)}/></label><label className={label}>Selesai<input type="time" className={field} value={settings.shift1End} onChange={e=>update("shift1End",e.target.value)}/></label></div></div><div><p className="mb-2 text-xs font-semibold text-slate-700">Shift 2</p><div className="grid grid-cols-2 gap-3"><label className={label}>Mulai<input type="time" className={field} value={settings.shift2Start} onChange={e=>update("shift2Start",e.target.value)}/></label><label className={label}>Selesai<input type="time" className={field} value={settings.shift2End} onChange={e=>update("shift2End",e.target.value)}/></label></div></div><label className={label}>Istirahat (menit)<input type="number" min="0" max="240" className={field} value={settings.breakMinutes} onChange={e=>update("breakMinutes",Number(e.target.value))}/></label></div>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex items-center gap-3"><CalendarDays className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Periode Payroll</h2><p className="text-xs text-slate-400">Batas periode dan tanggal pembayaran</p></div></div><div className="grid grid-cols-2 gap-3"><label className={label}>Cut-off mulai tanggal<input type="number" min="1" max="31" className={field} value={settings.payrollCutoffStart} onChange={e=>update("payrollCutoffStart",Number(e.target.value))}/></label><label className={label}>Cut-off sampai tanggal<input type="number" min="1" max="31" className={field} value={settings.payrollCutoffEnd} onChange={e=>update("payrollCutoffEnd",Number(e.target.value))}/></label><label className={label+" col-span-2"}>Tanggal pembayaran<input type="number" min="1" max="31" className={field} value={settings.paymentDay} onChange={e=>update("paymentDay",Number(e.target.value))}/></label></div></section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex items-center gap-3"><Globe2 className="text-emerald-700"/><div><h2 className="font-semibold text-slate-900">Regional</h2><p className="text-xs text-slate-400">Zona waktu dan mata uang</p></div></div><div className="grid gap-4"><label className={label}>Zona waktu<select className={field} value={settings.timezone} onChange={e=>update("timezone",e.target.value)}><option value="Asia/Jakarta">WIB — Asia/Jakarta</option><option value="Asia/Makassar">WITA — Asia/Makassar</option><option value="Asia/Jayapura">WIT — Asia/Jayapura</option></select></label><label className={label}>Mata uang<select className={field} value={settings.currency} onChange={e=>update("currency",e.target.value)}><option value="IDR">Rupiah (IDR)</option></select></label></div></section>
    </div>
    <div className="mt-5 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"><Info size={18} className="shrink-0 text-amber-700"/><p className="text-xs leading-5 text-amber-800">Tahap prototipe: pengaturan disimpan di browser ini dan hanya mengubah informasi dashboard. Belum menjadi konfigurasi database bersama, belum mengubah perhitungan absensi/payroll, dan belum dibatasi berdasarkan peran administrator.</p></div>
    <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-slate-500">Nilai awal mengikuti konfigurasi operasional yang sudah ditetapkan.</p><button onClick={save} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#176044] px-5 text-sm font-semibold text-white hover:bg-[#124d37]"><Save size={16}/> Simpan Pengaturan</button></div>
    {notice&&<p role="status" className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={16}/>{notice}</p>}
  </div></main></div>;
}
