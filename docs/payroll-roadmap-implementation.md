# Roadmap Implementasi Payroll PT APP

## Kebijakan utama
- Periode: 29 sampai 28.
- Pembayaran: tanggal 5.
- Basis gaji: harian dan bulanan.
- Gaji harian: tarif harian x (hari kerja terjadwal - hari tidak dibayar sesuai kebijakan).
- Gaji bulanan: gaji bulanan dengan prorata 22/25 sesuai konfigurasi karyawan; formula periode parsial tetap mengikuti tanggal efektif dan kebijakan prorata yang disetujui.
- Tunjangan jabatan: komponen tetap terpisah dari gaji pokok, ditampilkan di rincian bruto.
- Transport dan makan: komponen terpisah; nominal dan frekuensi perlu direkonsiliasi dengan kebijakan efektif.
- BPJS: hanya bagi karyawan yang ditetapkan; metode nominal/persentase tersimpan tetapi basis dan tarif harus diverifikasi.
- Lembur: metode tarif per jam; nilai tarif dan aturan kondisi hari belum divalidasi untuk kalkulasi.
- PPh 21: di luar lingkup kalkulasi versi awal sesuai keputusan terdahulu, perlu tahap implementasi pajak tersendiri sebelum payroll resmi bila kebijakan berubah.

## Tahap 1-10
1. Master payroll: periode, karyawan aktif, kompensasi harian/bulanan, komponen dan versi kebijakan.
2. Tunjangan dan potongan: jabatan, transport, makan, BPJS, absensi, kasbon, denda, potongan lainnya.
3. Integrasi waktu kerja: jadwal SCHEDULED/OFF/HOLIDAY, absensi VERIFIED/LOCKED, cuti dan sakit yang disetujui.
4. Calculation Engine: hari kerja terjadwal dikurangi hari tidak dibayar untuk gaji harian; rumus bulanan dan transport perlu persetujuan kebijakan.
5. Lembur: konversi menit disetujui menjadi nilai berdasarkan tarif dan kategori hari yang dikonfirmasi.
6. Preview: validasi per karyawan, penanda data hilang/ambigu, audit item dan export.
7. Processing: buat payroll_runs, payroll_details dan payroll_line_items secara atomik; snapshot semua input dan formula.
8. Approval: transisi status, pemisahan pembuat/pemeriksa/pemberi persetujuan, penguncian dan koreksi melalui adjustment run.
9. Payment and payslip: pencatatan pembayaran, publikasi slip, penyimpanan PDF aman.
10. Reports: rekap periode, departemen, komponen pendapatan/potongan, lembur dan biaya tenaga kerja.

## Status implementasi
- Tahap 1-3: fondasi database dan konfigurasi tersedia, tetapi data operasional perlu direkonsiliasi.
- Tahap 4: kalkulasi awal gaji harian berbasis jadwal tersedia pada preview; belum dihitung/ditinjau per setiap jenis ketidakhadiran dan belum diaktifkan untuk hasil final. Gaji bulanan belum diaktifkan.
- Tahap 5: belum aktif, tarif dan formula belum disahkan.
- Tahap 6: preview audit tersedia, masih menandai sejumlah komponen pending.
- Tahap 7: schema tabel tersedia, proses penyimpanan payroll run belum dibuat.
- Tahap 8: status period tersedia, workflow approval dan lock run belum lengkap.
- Tahap 9: tampilan slip dan publikasi tersedia, pembuatan PDF permanen belum selesai.
- Tahap 10: pembaca laporan payroll tersedia, bergantung pada payroll run tersimpan.

## Gerbang keselamatan
Jangan membuat payroll run final jika:
- Jadwal SCHEDULED kosong atau bertabrakan dengan absensi.
- Ada kategori ketidakhadiran tanpa kebijakan efektif.
- Data cuti rentang tanggal tidak bisa dipetakan aman ke hari kerja.
- Formula prorata bulanan belum ditetapkan.
- Lembur atau BPJS memerlukan tarif/basis yang belum disahkan.
- Ada persentase komponen yang tidak punya basis perhitungan.
