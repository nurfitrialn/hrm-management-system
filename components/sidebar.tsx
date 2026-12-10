"use client";

import { useState } from "react";
import {
  LayoutDashboard, Users, CalendarCheck, Clock3, CalendarDays, Wallet,
  FileText, ChartNoAxesCombined, Settings, Menu, X, Building2, ChevronDown
} from "lucide-react";

const groups = [
  { title: "WORKSPACE", items: [
    { label: "Dashboard", icon: LayoutDashboard },
    { label: "Data Karyawan", icon: Users },
    { label: "Organisasi", icon: Building2 }
  ]},
  { title: "TIME MANAGEMENT", items: [
    { label: "Absensi Harian", icon: CalendarCheck },
    { label: "Import Fingerprint", icon: FileText },
    { label: "Shift & Jadwal", icon: Clock3 },
    { label: "Cuti & Izin", icon: CalendarDays },
    { label: "Lembur", icon: Clock3 }
  ]},
  { title: "COMPENSATION", items: [
    { label: "Payroll", icon: Wallet },
    { label: "Slip Gaji", icon: FileText }
  ]},
  { title: "ANALYTICS", items: [
    { label: "Laporan HR", icon: ChartNoAxesCombined }
  ]}
];

export function Sidebar() {
  const [active, setActive] = useState("Dashboard");
  const [open, setOpen] = useState(false);

  return <>
    <button aria-label="Buka menu" onClick={() => setOpen(!open)} className="fixed left-4 top-4 z-50 rounded-xl bg-navy-900 p-2 text-white shadow-lg lg:hidden">
      {open ? <X size={20}/> : <Menu size={20}/>}
    </button>
    {open && <button aria-label="Tutup menu" onClick={() => setOpen(false)} className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"/>}
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col bg-navy-950 text-slate-200 transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="border-b border-white/10 px-6 py-6">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 text-lg font-bold text-white">H</div>
          <div><p className="font-semibold tracking-wide text-white">HRM SYSTEM</p><p className="mt-0.5 text-[10px] tracking-[0.2em] text-slate-400">PEOPLE & OPERATIONS</p></div>
        </div>
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-6">
        {groups.map(group => <section key={group.title}>
          <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.18em] text-slate-500">{group.title}</p>
          <div className="space-y-1">{group.items.map(item => {
            const Icon = item.icon;
            const selected = active === item.label;
            return <button key={item.label} onClick={() => { setActive(item.label); setOpen(false); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${selected ? "bg-brand-600 font-medium text-white shadow" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}>
              <Icon size={17}/><span>{item.label}</span>{item.label === "Payroll" && <ChevronDown className="ml-auto" size={14}/>}
            </button>;
          })}</div>
        </section>)}
      </nav>
      <div className="border-t border-white/10 p-3">
        <button onClick={() => setActive("Pengaturan")} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm text-slate-400 hover:bg-white/5 hover:text-white"><Settings size={17}/> Pengaturan</button>
        <div className="mt-2 flex items-center gap-3 rounded-xl bg-white/5 p-3">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-brand-500 text-sm font-semibold text-white">HR</div>
          <div><p className="text-sm font-medium text-white">Administrator</p><p className="text-xs text-slate-400">HR Management</p></div>
        </div>
      </div>
    </aside>
  </>;
}