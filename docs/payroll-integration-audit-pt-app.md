# Audit Integrasi HRM PT Abdi Putra Pratama

## Kebijakan payroll yang telah dikonfirmasi
- Basis gaji: kombinasi harian dan bulanan (MIXED).
- Periode: tanggal 29 bulan sebelumnya sampai tanggal 28 bulan berjalan.
- Pembayaran: tanggal 5 setelah periode berakhir.
- Lembur: kebijakan perusahaan dengan metode tarif per jam. Nilai tarif nominal dan aturan perhitungan masih menunggu konfirmasi HRD/Manajemen.
- PPh 21: akan dihitung di HRM setelah total penghasilan bruto ditentukan. Metode dan data wajib pajak per karyawan masih perlu dilengkapi dan diverifikasi sebelum mesin pajak diaktifkan.

Migration `025_company_payroll_policy_baseline.sql` menyimpan kebijakan dasar, `026_confirm_hourly_overtime_method.sql` mencatat metode lembur tarif per jam, dan `027_confirm_pph21_after_gross.sql` mencatat pilihan PPh 21 dihitung setelah penghasilan bruto. Perubahan konfigurasi ini tidak mengaktifkan mesin payroll atau pajak; tarif lembur, formula gaji, dan parameter pajak tetap harus divalidasi.

## Audit berdasarkan kode yang diperiksa

| Area | Status | Bukti / catatan |
|---|---|---|
| Master karyawan dan organisasi | Terhubung sebagian | employees memiliki department_id dan position_id; user_profiles dapat dihubungkan melalui employee_id. |
| Fingerprint ke absensi | Parsial | attendance_raw_logs dapat dibentuk menjadi draft attendance_records; draft belum diverifikasi dan tidak otomatis menjadi final. |
| Shift dan jadwal | Parsial | shifts dan work_rule_settings ada; kode aturan shift menyatakan identifikasi otomatis belum final sampai penanda masuk/pulang pada file Solution dikonfirmasi. |
| Cuti dan izin | Parsial | leave_requests memiliki status persetujuan; perlu memastikan saldo cuti, kalender kerja dan dampak payroll dihitung konsisten. |
| Lembur | Parsial | overtime_records menyimpan approved_minutes dan status; belum ada konversi jam menjadi nominal payroll. |
| Kompensasi | Terhubung untuk setup | employee_compensation mendukung DAILY/MONTHLY; employee_salary_components menyimpan tunjangan berdasarkan masa berlaku. |
| Payroll | Belum diimplementasikan | PayrollManagement masih menampilkan "Mode persiapan payroll" dan tidak membuat payroll_runs/payroll_details/payroll_line_items hasil kalkulasi. |
| Laporan payroll | Pembaca hasil tersimpan | PayrollAnalysis membaca payroll_periods, payroll_runs, payroll_details, payroll_line_items; tidak menghitung gaji. |
| Slip gaji | Parsial | PayslipManagement membaca payroll_details dan dapat membuat/memperbarui publikasi; belum menghasilkan file PDF permanen ke Storage. |
| Laporan absensi | Pembaca attendance_records | Catatan laporan menyebut kode harian Excel seperti H/O/C/C1/S/S1/I/A tidak otomatis dikonversi ke database. |

## Data perusahaan yang masih diperlukan sebelum payroll engine diaktifkan

### A. Wajib untuk gaji harian dan bulanan
1. Daftar karyawan yang memakai gaji harian vs bulanan; validasi terhadap data employee_compensation.
2. Rumus gaji bulanan prorata: pembagi hari kalender, hari kerja terjadwal, atau ketentuan lain.
3. Perlakuan hari libur nasional, hari libur perusahaan, off, mangkir/alfa, izin, sakit, dan cuti berbayar/tidak berbayar.
4. Komponen penghasilan dan potongan yang berlaku, nilai, frekuensi, masa berlaku, serta aturan pembulatan.
5. Apakah ada uang makan/transport berdasarkan kehadiran atau nominal tetap; daftar kode komponen yang sah.

### B. Wajib untuk lembur tarif per jam
Metode yang dipilih adalah tarif per jam. HRD/Manajemen masih harus mengonfirmasi:
1. Nominal tarif lembur per jam (dapat berbeda menurut jabatan/golongan atau tidak).
2. Apakah tarif sama untuk hari kerja biasa, hari istirahat mingguan, dan hari libur nasional/perusahaan.
3. Jika berbeda, tabel tarif per kondisi hari dan jam.
4. Cara konversi menit yang disetujui menjadi jam dibayar serta aturan pembulatan.
5. Batas minimum/maksimum dan otorisasi jam lembur.
6. Apakah approved_minutes dari overtime_records merupakan sumber final atau perlu verifikasi tambahan.
7. Apakah lembur dibayar di payroll periode yang sama atau periode berikutnya.

### C. PPh 21 — dihitung setelah penghasilan bruto
1. Konfirmasi status pegawai untuk keperluan pajak (pegawai tetap/tidak tetap) dan masa pajak.
2. Data NPWP/NIK dan status PTKP/tanggungan per karyawan yang tervalidasi.
3. Konfirmasi komponen yang termasuk penghasilan bruto kena pajak, termasuk tunjangan, lembur, natura/kenikmatan, serta premi yang dibayar perusahaan bila berlaku.
4. Konfirmasi metode yang dipakai untuk setiap kategori pegawai dan periode: TER bulanan/harian bila sesuai, serta rekonsiliasi masa pajak terakhir sesuai ketentuan.
5. Data akumulasi penghasilan dan PPh 21 yang telah dipotong pada tahun berjalan, termasuk penghasilan/potongan pemberi kerja sebelumnya bila relevan.
6. Perlakuan iuran/pengurang yang diperbolehkan, pembulatan, dan proses bukti potong.
7. Tentukan apakah HRM hanya menghitung estimasi payroll atau menjadi sumber resmi pemotongan dan bukti potong.

PPh 21 tidak boleh dihitung sebagai persentase tetap dari total gross tanpa parameter pajak yang benar. DJP menjelaskan bahwa untuk pegawai tetap, masa selain masa pajak terakhir menggunakan penghasilan bruto bulanan dikalikan TER bulanan, sedangkan masa pajak terakhir memakai rekonsiliasi pajak setahun dikurangi pemotongan sebelumnya. Rujukan: PMK 168/2023 dan panduan DJP.

### D. Proses dan otorisasi
1. Siapa pemeriksa payroll, pemberi persetujuan akhir, dan petugas pencatat pembayaran.
2. Apakah status pembayaran dicatat sebagai tanggal/referensi transfer dan siapa yang boleh mengubahnya.
3. Prosedur koreksi payroll setelah APPROVED/PAID/CLOSED.
4. Kapan periode boleh dikunci dan apakah payroll run ulang diperbolehkan.

## Urutan implementasi yang aman
1. Selesaikan rekonsiliasi fingerprint -> draft absensi -> verifikasi -> lock.
2. Pastikan jadwal, cuti, izin dan lembur disetujui dan dapat direkap per employee_id/periode.
3. Validasi semua data kompensasi dan komponen gaji yang efektif pada periode.
4. Bangun kalkulasi payroll sebagai transaksi atomik dengan snapshot sumber dan hasil; cegah run ganda.
5. Tambahkan workflow review -> approval -> paid -> closed dengan kontrol transisi status.
6. Buat PDF slip permanen setelah payroll disahkan, simpan di private Storage dan terapkan RLS per karyawan.
7. Validasi laporan absensi/payroll terhadap data sumber dan lakukan uji coba paralel sebelum operasional.

## Prinsip keselamatan data
- Jangan menghapus atau menimpa payroll historis yang sudah ada.
- Perubahan aturan kompensasi berlaku berdasarkan effective_from/effective_to.
- Payroll yang telah disahkan harus memakai snapshot dan hanya dapat dikoreksi melalui prosedur adjustment yang tercatat.
- Payroll engine tetap nonaktif sampai seluruh data wajib di atas disetujui perusahaan.
