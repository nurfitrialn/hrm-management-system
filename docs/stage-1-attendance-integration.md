# Tahap 1 — Integrasi Absensi dan Fingerprint

## Tujuan
Menyatukan impor Excel Solution, pencocokan ID mesin ke NPK, pembentukan draft absensi, verifikasi HRD, dan penguncian data.

## Alur yang ditetapkan
1. HRD mengimpor file asli Solution atau template yang kompatibel.
2. Sistem memvalidasi header, format tanggal/waktu, baris kosong, duplikasi dalam file, dan file yang pernah diimpor.
3. Identitas mesin dicocokkan melalui tabel `fingerprint_employee_mappings`. ID mesin tidak dianggap sama dengan NPK tanpa pemetaan eksplisit.
4. Baris yang tidak memiliki pemetaan atau bentrok ditahan untuk review HRD.
5. Raw logs yang berhasil dipasangkan disimpan apa adanya bersama payload asli.
6. Pembentukan absensi menghasilkan draft yang belum diverifikasi.
7. HRD meninjau anomali, memperbaiki status/jam bila perlu, lalu memverifikasi dan mengunci.
8. Hanya data absensi yang sudah diverifikasi/terkunci yang boleh menjadi input tahap payroll.

## Status yang perlu ditampilkan HRD
- Matched: pemetaan ID mesin berhasil.
- Review: ada identitas ambigu, status scan tidak dikenali, atau duplikasi.
- Unmatched: belum ada pemetaan mesin ke karyawan.
- Draft: rangkaian scan membentuk kandidat absensi, belum final.
- Verified: diperiksa dan disahkan HRD.
- Locked: dikunci dan tidak dapat diedit melalui alur normal.

## Ketentuan keselamatan data
- Jangan menghapus raw logs setelah membentuk attendance record.
- Jangan menimpa attendance yang sudah VERIFIED atau LOCKED ketika regenerasi draft.
- Jangan menganggap karyawan tanpa scan otomatis alfa; HRD perlu meninjau daftar karyawan terjadwal dan cuti/libur.
- Jangan menetapkan scan masuk/pulang dari urutan scan semata ketika kode status mesin tidak dikenal.
- Shift malam dan lintas tanggal perlu diuji dengan ekspor Solution nyata sebelum aturan otomatis dinyatakan final.
- Setiap koreksi harus memiliki aktor, waktu, dan catatan.

## Migrasi
Jalankan `supabase/migrations/028_fingerprint_employee_mappings.sql` di Supabase SQL Editor sebelum menggunakan pemetaan ID mesin.

## Uji penerimaan
- ID mesin telah dipetakan ke karyawan yang tepat.
- ID mesin tidak dikenal tidak tersimpan sebagai log karyawan yang salah.
- File sama ditolak berdasarkan hash.
- Duplikasi dalam file ditahan.
- Scan masuk/keluar tak dikenal tidak dipaksakan menjadi hadir.
- Regenerasi draft tidak mengubah absensi VERIFIED/LOCKED.
- Tidak ada scan tidak otomatis berarti alfa.
- Seluruh alur hanya dapat dikelola peran HRD/SUPER_ADMIN.
