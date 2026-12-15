# GW-19 — Rencana penghapusan `owner_phone`

**Keputusan pemilik: tidak ada APK yang sedang dipakai.** Tidak perlu alias API, fallback cache lama, uji upgrade APK, atau menunggu adopsi. Kerjakan di **staging**. Produksi nanti mengikuti merge dari staging; tidak ada jalur perubahan produksi terpisah dalam rencana ini.

## Status cutover — 11 Desember 2026

- [PR #239](https://github.com/bagus01darmawan-wq/lazisnu/pull/239) (`e21a3d0`) mendeploy perubahan API dan kode APK yang memakai
  `owner_whatsapp`. Audit sebelum penghapusan kolom mencatat 113 kaleng,
  nol perbedaan nomor lama nonkosong, nol nomor kanonis kosong/placeholder,
  dan nol dependensi katalog pada kolom lama.
- [PR #240](https://github.com/bagus01darmawan-wq/lazisnu/pull/240) (`75896d9`) menghapus `cans.owner_phone` melalui migrasi `0030`.
  [Deploy staging](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48616308689/job/149406156948) mengonfirmasi migrasi selesai.
  Migrasi FCM pada [PR #236](https://github.com/bagus01darmawan-wq/lazisnu/pull/236) diurutkan setelah `0030` sebagai `0031`.
  [Deploy staging berikutnya](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48621660927/job/149425758843) dan
  [build APK staging `91e4b49`](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48621660927/job/149422868472) lulus.
- Bukti offline berasal dari regresi lokal. Promosi produksi tetap mengikuti
  keputusan pemilik melalui merge dari staging.

## 1. Samakan kode di staging

| Bagian | Perubahan |
| --- | --- |
| API mobile | Ganti `owner_phone` dengan `owner_whatsapp` pada tugas, scan, dan riwayat. Jangan kirim dua nama. |
| Kode APK | Pakai `owner_whatsapp` pada tipe bersama, tampilan, dan mapper riwayat/tugas. Tidak perlu membuat fallback atau migrasi cache hanya untuk nama lama. Hapus janji bahwa pesan pasti dikirim ke nomor profil yang tampil di layar sukses. |
| Admin dan bendahara | Gunakan `owner_whatsapp` untuk input dan detail laporan. Pertahankan `ownerWhatsapp` pada respons admin yang memang menggunakan camelCase. Hapus `ownerPhone` dari keluaran admin; tolak input `owner_phone` dengan jelas supaya edit tidak diam-diam diabaikan. Form dan impor web sudah memakai nomor kanonis. |
| Backend dan ORM | Hentikan penulisan ganda pada create/edit/import dan hilangkan referensi kolom lama, termasuk yang dipilih secara implisit oleh ORM. Refaktor lokal GW-09 sudah memakai nomor profil kanonis; aturan tujuan historis per ranting tetap berlaku. |

## 2. Hapus kolom lama di staging

**Deploy kode dulu tanpa migrasi.** Setelah backend staging yang tidak bergantung pada kolom lama aktif dan sehat, ajukan PR terpisah untuk migrasi penghapusan `cans.owner_phone`. Sebelum menjalankannya, periksa apakah masih ada dependensi lain atau data yang hanya tersimpan di kolom lama. Jika ada nomor yang berbeda, jangan salin atau timpa otomatis. Pastikan tersedia pemulihan yang tidak bergantung pada image backend lama yang masih membutuhkan kolom tersebut. Rujukan operasi: [checklist cutover staging](../ci/checklist-staging-cutover-nomor-pemilik.md).

**Tidak berubah:** snapshot tujuan pesan, log WA, transaksi, antrean offline, nomor petugas, dan OTP. Mengganti nama field atau menghapus kolom profil tidak mengalihkan atau mengirim ulang pesan lama.

## Catatan penjajakan

- Pada `origin/staging` `56a1c7e`, tugas, scan, riwayat, pencarian dan detail bendahara sudah membaca `owner_whatsapp`. Nama `owner_phone` pada jalur itu hanya alias. Kolom fisik masih ikut ditulis. Riwayat menyimpan tujuan WA secara terpisah dari nomor profil.
- Pada `origin/main` `a2b3394`, penyatuan `ef1102a` belum masuk. Kode main masih membaca kolom lama pada tugas, scan, pencarian dan detail bendahara. Ini temuan dari repo, bukan hasil audit data produksi. Rencana tetap mengikuti keputusan pemilik: produksi nanti lewat merge dari staging.
- Tiga rangkaian regresi yang sudah dijalankan sebelumnya: 18 tes mobile, 7 tes integrasi koleksi, dan 8 tes direktori gateway/WA Monitor. Lihat [hasil audit GW-19](HASIL-AUDIT-GW-19.md). Migrasi `0030_gw19_drop_owner_phone.sql` berhenti bila masih ada nomor lama nonkosong yang berbeda. Verifikasi lokal: 35 tes mobile, 41 tes backend (termasuk satu suite yang dijalankan ulang), typecheck kedua aplikasi, serta migrasi dari skema lama dan database kosong. Pada fixture nomor yang berbeda, migrasi berhenti dan kolom lama tetap ada.
