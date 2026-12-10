# GW-19 — Rencana penghapusan `owner_phone`

**Keputusan pemilik: tidak ada APK yang sedang dipakai.** Tidak perlu alias API, fallback cache lama, uji upgrade APK, atau menunggu adopsi. Kerjakan di **staging**. Produksi nanti mengikuti merge dari staging; tidak ada jalur perubahan produksi terpisah dalam rencana ini.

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
- Tiga rangkaian regresi yang sudah dijalankan sebelumnya: 18 tes mobile, 7 tes integrasi koleksi, dan 8 tes direktori gateway/WA Monitor. Lihat [hasil audit GW-19](HASIL-AUDIT-GW-19.md). Implementasi lokal memakai migrasi `0030_gw19_drop_owner_phone.sql`, yang berhenti bila masih ada nomor lama nonkosong yang berbeda. Nomor `0029` dipakai oleh perubahan FCM di PR #236 yang terpisah; selaraskan urutan jurnal jika PR itu masuk sebelum GW-19. Verifikasi lokal: 35 tes mobile, 41 tes backend (termasuk satu suite yang dijalankan ulang), typecheck kedua aplikasi, serta migrasi dari skema lama dan database kosong. Pada fixture nomor yang berbeda, migrasi berhenti dan kolom lama tetap ada. Deploy kode saja ke staging berhasil melalui PR #239 (`e21a3d0`). Pra-migrasi baca-saja staging: 113 kaleng, nol perbedaan nomor lama nonkosong, nol nomor kanonis kosong/placeholder, dan nol dependensi katalog pada kolom lama. Jurnal staging masih sampai `0028`. PR #236 tidak ikut dirilis; bila `0030` diterapkan dahulu, migrasi FCM yang belum pernah diterapkan harus diberi nomor dan timestamp baru setelah `0030` sebelum PR #236 bisa di-merge.
