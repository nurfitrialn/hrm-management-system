import Link from "next/link";
import { ArrowLeft, Construction } from "lucide-react";

type Props = {
  title: string;
  description: string;
  phase?: string;
};

export function ModulePlaceholder({ title, description, phase = "Tahap pengembangan" }: Props) {
  return (
    <section className="mx-auto max-w-5xl">
      <div className="mb-6 flex items-center gap-2 text-sm text-slate-500">
        <Link href="/" className="inline-flex items-center gap-2 hover:text-brand-700"><ArrowLeft size={15}/> Dashboard</Link>
        <span>/</span><span className="text-slate-700">{title}</span>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
        <div className="mb-5 grid h-12 w-12 place-items-center rounded-2xl bg-amber-50 text-amber-700"><Construction size={23}/></div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">{phase}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600">{description}</p>
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5">
          <p className="text-sm font-medium text-slate-800">Fondasi modul sudah disiapkan.</p>
          <p className="mt-1 text-sm leading-6 text-slate-500">Formulir, tabel, validasi, alur persetujuan, dan koneksi database akan ditambahkan setelah aturan operasional modul ini selesai diverifikasi. Belum ada data yang dibuat atau diubah di database.</p>
        </div>
        <Link href="/" className="mt-7 inline-flex rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800">Kembali ke Dashboard</Link>
      </div>
    </section>
  );
}
