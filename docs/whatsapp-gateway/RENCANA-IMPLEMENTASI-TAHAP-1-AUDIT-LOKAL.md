# Rencana Implementasi Tahap 1 — Audit Lokal Integrasi Gateway

Tanggal: 4 Desember 2026

Dokumen induk: [`RENCANA-INTEGRASI-MONITORING-STAGING.md`](./RENCANA-INTEGRASI-MONITORING-STAGING.md)

## Posisi dalam urutan

Ini adalah gerbang pertama untuk rollout staging. Bukti receipt nyata dari dashboard gateway lokal sudah dikonfirmasi pengguna; audit ini tidak perlu mengirim ulang pesan. Bukti tersebut berbeda dari alur backend end-to-end yang direncanakan untuk diuji pada [Tahap 4](./RENCANA-IMPLEMENTASI-TAHAP-4-UJI-END-TO-END.md).

**Berikutnya:** setelah hasil audit ditinjau dan gap pemblokir staging ditutup atau diterima secara eksplisit, lanjutkan ke [Tahap 2 — persiapan staging](./RENCANA-IMPLEMENTASI-TAHAP-2-PERSIAPAN-STAGING.md). Tahap ini sendiri tidak memberi izin mengakses VM atau staging.

## Tujuan

Tetapkan gambaran akurat tentang kontrak dan kesiapan integrasi lokal sebelum menyiapkan staging. Tahap ini menghasilkan peta alur, matriks bukti, dan daftar gap; bukan perubahan perilaku gateway.

## Batas tahap

Pemeriksaan kode dan dokumen lokal saja:

- Tidak mengubah konfigurasi atau rahasia, dan tidak menjalankan migrasi.
- Tidak membangun atau menyalakan container staging, serta tidak mengakses VM/produksi.
- Tidak mengirim pesan atau menjalankan koneksi WhatsApp palsu.
- Perubahan yang belum dikenal diperlakukan sebagai pekerjaan pengguna; jangan ditimpa atau dibuang.

## Langkah audit

1. **Catat baseline.** Periksa status workspace dan perubahan pada berkas terkait. Tandai setiap temuan sebagai bukti uji nyata, implementasi lokal, rancangan, atau belum diverifikasi.
2. **Cocokkan kontrak gateway.** Catat request, response, dan autentikasi untuk:
   - `POST /v1/branches/:branchId/jobs` — `request_id`, `phone`, `text`, `kind`, `expires_at`. Respons `202` berarti tugas diterima gateway, bukan pesan diterima penerima.
   - `GET /v1/branches/:branchId/jobs` — status antrean dan receipt yang tersedia untuk dicocokkan dengan ID permintaan.
   - `GET /v1/internal/whatsapp-gateway/branches` — direktori ranting read-only dengan token terpisah.

   Cocokkan juga perilaku untuk ID dan isi yang sama, konflik isi (`409`), ranting yang tidak ditemukan, token tidak valid, serta gateway yang tidak tersedia.
3. **Telusuri identitas dan retry backend.** Ikuti notifikasi penjemputan dari pembuatan job BullMQ, pembuatan `request_id`, pencatatan log, persiapan payload, hingga worker menyerahkan payload ke gateway. Pastikan retry memakai ID dan isi yang sama. Dokumentasikan respons yang hilang setelah gateway menerima tugas dan status yang harus dianggap belum pasti. Bedakan keberhasilan submit dari receipt WhatsApp.
4. **Cocokkan penyimpanan dan pemetaan status.** Periksa migrasi aditif, kolom pada `notifications`, kompatibilitas status lama, urutan status yang tidak mundur, `checkedAt`/`stale`, serta pemetaan `submitted`, `server`, `delivered`, `read`, `rejected`, dan status antrean terminal. Log lama tanpa ID gateway tidak boleh diklaim telah diterima.
5. **Periksa batas otorisasi.** Verifikasi pembatasan log oleh ranting sebelum backend meminta status gateway, kecocokan `gatewayBranchId`, cakupan direktori ranting, serta pemisahan token antrean dari token direktori. Catat penggunaan token layanan lintas-ranting dan pastikan batas akses ditegakkan backend.
6. **Periksa pembacaan status dan beban permintaan.** Catat bahwa WA Monitor mengambil status saat endpoint log dibaca dan status terakhir dipertahankan bila gateway tidak tersedia. Periksa jumlah request per halaman, batas ukuran/jumlah data, dan batas riwayat antrean. Endpoint daftar tugas saat ini mengembalikan daftar per ranting tanpa pagination; batas antrean yang ada membatasi uji awal, tetapi retensi dan pembacaan yang lebih terarah perlu diputuskan sebelum skala operasional.
7. **Cocokkan UI dan rancangan staging.** Verifikasi status chip, refresh tanpa mengirim pesan, status stale, dan kompatibilitas log lama. UI harus mempertahankan target Android 360 px dan aturan web proyek. Jika audit berlanjut menjadi perubahan kode di `apps/web`, baca panduan Next.js dari versi terpasang terlebih dahulu. Untuk Compose, catat topologi namespace loopback, port, volume, masa hidup container, serta nama dan pemisahan token—tanpa membaca atau menyalin nilai rahasia.
8. **Selaraskan dokumentasi.** Perbarui bagian kondisi terkini pada dokumen integrasi dan `apps/whatsapp-gateway/README.md` bila diperlukan. Nyatakan bahwa uji receipt nyata melalui dashboard gateway telah dikonfirmasi pengguna, tetapi alur pesan dari backend hingga WA Monitor belum dibuktikan. Bedakan status pada saat audit dari deploy backend staging sesudah PR #204–#207; jangan menganggap overlay gateway sudah dijalankan atau status individual migrasi 0025 sudah diverifikasi.

## Hasil dan kriteria selesai

Tahap ini selesai bila tersedia:

- Peta alur backend → gateway → receipt → WA Monitor beserta kontrak API aktual.
- Matriks per komponen: **ada di kode lokal / hanya rancangan / bukti nyata / belum diuji**.
- Daftar gap berprioritas: sebelum uji backend lokal, sebelum staging, dan sebelum penggunaan operasional.
- Dokumentasi yang konsisten dan memisahkan uji receipt gateway langsung dari uji end-to-end yang berasal dari backend.

Tidak ada deployment atau pesan uji sebagai keluaran tahap ini. Setelah hasil audit ditinjau, tahap berikutnya dapat menutup gap lokal yang disepakati dan menyiapkan konfigurasi staging secara terisolasi.

## Status kalibrasi — 5 Desember 2026

Bagian di atas tetap merupakan hasil audit historis. Audit Tahap 1 **selesai sebagai pemetaan dan matriks bukti**, tetapi tidak semua gapnya tertutup: 15 tes gateway masih gagal, status individual migrasi `0025` belum diverifikasi, dan alur backend → receipt → WA Monitor belum dibuktikan. Penelusuran lanjutan menutup lima advisory `pnpm audit` dan menjelaskan kelompok kegagalan tes, bukan memperbaiki semuanya. Rincian: [STATUS-KALIBRASI-2026-12-05.md](./STATUS-KALIBRASI-2026-12-05.md).

**Pembaruan 11 Desember 2026.** Audit awal tetap menjadi bukti historis. Temuan kegagalan suite ditindaklanjuti di [GW-17](HASIL-VERIFIKASI-GW-17.md), dan alur normal staging sampai WA Monitor API dibuktikan di [GW-13](../HASIL-VERIFIKASI-GW-13-2026-12-10.md).
