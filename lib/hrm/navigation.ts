export type HrmModule = {
  title: string;
  description: string;
  href: string;
  group: string;
};

export const hrmModules: HrmModule[] = [
  { title: "Data Karyawan", description: "Master data, status kerja, dan riwayat karyawan.", href: "/employees", group: "People" },
  { title: "Organisasi", description: "Departemen, jabatan, dan kelompok karyawan.", href: "/organization", group: "People" },
  { title: "Kontrak Kerja", description: "Pantau masa kontrak dan catat perpanjangan kerja karyawan.", href: "/contracts", group: "People" },
  { title: "Absensi Harian", description: "Pantau kehadiran dan status verifikasi absensi.", href: "/attendance", group: "Time Management" },
  { title: "Import Fingerprint", description: "Unggah dan validasi file dari mesin Solution.", href: "/attendance/import", group: "Time Management" },
  { title: "Shift & Jadwal", description: "Atur standar hari kerja, jam efektif, dan aturan shift fingerprint.", href: "/schedules", group: "Time Management" },
  { title: "Jadwal OFF / DAY OFF", description: "Atur jadwal istirahat fleksibel per karyawan dan departemen.", href: "/day-off", group: "Time Management" },
  { title: "Sakit", description: "Catat sakit dengan SKD dan kecelakaan kerja, bukti, serta verifikasi HRD.", href: "/sickness", group: "Time Management" },
  { title: "Cuti & Izin", description: "Permohonan, persetujuan, dan saldo cuti.", href: "/leave", group: "Time Management" },
  { title: "Lembur", description: "Pengajuan dan persetujuan jam lembur.", href: "/overtime", group: "Time Management" },
  { title: "Payroll", description: "Proses penggajian harian dan bulanan.", href: "/payroll", group: "Compensation" },
  { title: "Slip Gaji", description: "Dokumen slip gaji yang dipublikasikan.", href: "/payslips", group: "Compensation" },
  { title: "Laporan HR", description: "Rekap SDM, absensi, cuti, lembur, dan payroll.", href: "/reports", group: "Analytics" },
  { title: "Laporan Absensi", description: "Analisis kehadiran, keterlambatan, dan jam kerja.", href: "/reports/attendance", group: "Analytics" },
  { title: "Laporan Payroll", description: "Ringkasan biaya gaji, status pembayaran, dan rincian payroll.", href: "/reports/payroll", group: "Analytics" },
  { title: "Manajemen Akses", description: "Kelola akun pengguna dan persetujuan hak akses HRM.", href: "/access-management", group: "Administration" },
  { title: "Berkas & Nomor Dokumen", description: "Kelola berkas acuan kontrak dan pengaturan penomoran dokumen.", href: "/settings/contracts", group: "Administration" }
];
