# Rencana Implementasi Tahap 2 — Persiapan Infrastruktur Staging

Tanggal: 4 Desember 2026

Dokumen induk: [`RENCANA-INTEGRASI-MONITORING-STAGING.md`](./RENCANA-INTEGRASI-MONITORING-STAGING.md)

Prasyarat: tahap 1, [audit lokal integrasi gateway](./RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md), selesai dan hasilnya ditinjau.

**Berikutnya:** setelah kriteria tahap ini lulus, lanjutkan ke [Tahap 3 — cutover worker staging](./RENCANA-IMPLEMENTASI-TAHAP-3-CUTOVER-STAGING.md). Persiapan ini tidak mengalihkan worker, menerapkan migrasi, atau mengirim pesan.

## Tujuan

Menyiapkan rancangan dan pemeriksaan infrastruktur staging yang terisolasi agar backend, worker, gateway, dan direktori ranting dapat berkomunikasi melalui jalur internal yang terautentikasi—tanpa mengaktifkan pengiriman notifikasi dari backend.

## Batas dan gerbang persetujuan

Dokumen ini adalah rencana, bukan izin untuk menjalankannya. Sebelum ada pekerjaan di VM atau staging, minta persetujuan eksplisit dan pastikan hasil audit tahap 1 sudah ditinjau.

Pemilik telah memutuskan flag pada **overlay final** tetap
`WA_GATEWAY_EXPERIMENTAL_SOCKET=1`. Pemeriksaan persiapan tanpa socket di
bawah menggunakan konfigurasi terpisah sementara; ini bukan perubahan
keputusan atas overlay dan belum disetujui untuk dijalankan.

Pada tahap persiapan:

- Tidak mengubah worker agar mengirim ke gateway, tidak menerapkan migrasi database, dan tidak mengirim pesan.
- Tidak menggunakan akun, kredensial, volume, jaringan, atau konfigurasi produksi/PoC.
- Tidak mengaktifkan socket WhatsApp. Pengujian kesehatan dan jaringan harus memakai gateway dengan socket eksperimental nonaktif serta tanpa sesi tertaut.
- Nilai rahasia hanya dibuat/disalurkan melalui mekanisme rahasia yang disetujui; jangan menuliskannya ke dokumen, log, chat, atau command line.
- Jangan menjalankan `docker-compose.gateway-staging.yml` apa adanya sebelum ditinjau: overlay tersebut mengisi `WA_GATEWAY_QUEUE_URL` pada backend dan worker sehingga dapat langsung mengalihkan notifikasi penjemputan ke gateway.

## Topologi rancangan

Overlay saat ini mengusulkan backend, worker, dan gateway berbagi network namespace milik `backend-staging`:

```text
worker-staging ── HTTP + token antrean ──> 127.0.0.1:3100 gateway-staging
gateway-staging ── HTTP + token direktori ──> 127.0.0.1:4001 backend-staging
```

Topologi ini mempertahankan bind loopback pada kedua layanan, tetapi membuat worker dan gateway bergantung pada namespace serta lifecycle container backend. Sebelum dipilih, buktikan perilaku saat backend direstart/dibuat ulang, akses Redis worker, healthcheck, dan pemulihan layanan. Pastikan jaringan backend staging tidak memberi jalur tak sengaja ke layanan produksi.

Alternatif berupa Docker network internal dengan nama layanan tidak dapat langsung dipakai oleh kode saat ini: gateway dan direktori backend membatasi akses ke loopback. Perubahan bind/peer-auth untuk alternatif tersebut memerlukan tinjauan keamanan terpisah; jangan mengubah batas itu hanya demi mempermudah koneksi.

Port sesuai draft:

- `3100`: API internal gateway; tidak dipublikasikan ke host atau internet.
- `4001`: API backend/direktori internal; verifikasi port aktual pada konfigurasi staging.
- `3175`: dashboard gateway yang saat ini hanya loopback. Jalur administrasi staging belum disiapkan; jangan membuka port ini langsung. Sebelum pairing, tentukan dan uji akses admin yang disetujui, atau biarkan dashboard tidak diaktifkan.

## Rahasia dan penyimpanan

| Nilai konfigurasi | Pemakai | Aturan |
| --- | --- | --- |
| `WA_GATEWAY_QUEUE_TOKEN` / `WA_GATEWAY_TOKEN` | Backend/worker dan API gateway | Nilai yang sama untuk autentikasi antrean; hanya dibagikan kepada komponen tersebut. |
| `WA_GATEWAY_DIRECTORY_TOKEN` | Backend directory dan gateway | Token read-only terpisah dari token antrean. |
| `WA_SESSION_KEY` | Gateway | Kunci 32 byte base64 untuk sesi; khusus staging. |
| `WA_DASHBOARD_KEY` | Dashboard gateway | Kunci 32 byte base64 berbeda dari `WA_SESSION_KEY`; hanya bila dashboard diaktifkan. |

Simpan file sesuai nama yang dirujuk overlay, di luar Git, dengan izin minimal. Buat direktori sesi dan akun terpisah dari semua lingkungan lain; pastikan pemilik/izin cocok dengan user `node` di container. Siapkan prosedur backup/restore yang menjaga kerahasiaan dan konsistensi data. Inisialisasi akun dashboard secara privat hanya setelah jalur administrasinya disetujui.

## Rencana pelaksanaan

1. **Tinjau konfigurasi dasar dan isolasi.** Identifikasi project Compose staging, jaringan, port, layanan Redis, user container, mekanisme rahasia, serta status job worker. Jangan mengubah layanan atau job yang berjalan pada pemeriksaan ini.
2. **Buat konfigurasi persiapan tanpa cutover.** Siapkan override/profile staging khusus untuk membangun image dan memeriksa health/direktori, tetapi jangan memasukkan `WA_GATEWAY_QUEUE_URL` atau token antrean ke backend/worker. Pertahankan `WA_GATEWAY_EXPERIMENTAL_SOCKET=0`; jangan gunakan overlay final mentah untuk langkah ini.
3. **Validasi statis.** Periksa hasil `docker compose config` dengan konfigurasi staging yang aman dan tanpa menampilkan nilai rahasia. Pastikan tidak ada port yang dipublikasikan, tidak ada volume bersama dengan produksi/PoC, environment gateway dan backend cocok, dan worker tidak berpindah jaringan tanpa alasan.
4. **Bangun image tanpa menjalankan koneksi.** Pastikan build memakai versi Baileys dan backport offline-batch yang telah ditinjau serta memverifikasi hash source. Build image bukan bukti konektivitas, lifecycle, atau kesiapan WhatsApp.
5. **Uji kesehatan dan direktori tanpa socket.** Setelah ada persetujuan menjalankan container staging, uji `/health/live`, autentikasi direktori, bentuk/ukuran daftar ranting, timeout, dan penolakan akses non-loopback. Jangan memanggil endpoint submit job. Catat apakah konfigurasi tersebut mempertahankan pemisahan staging dari produksi.
6. **Uji lifecycle pada lingkungan terisolasi.** Verifikasi start, stop, restart, dan recreate backend namespace; pastikan gateway/worker pulih dengan urutan yang jelas, volume tetap utuh, healthcheck mencerminkan kondisi yang dimaksud, dan akses Redis worker tidak hilang. Bila uji ini berisiko memengaruhi layanan staging yang sudah berjalan, hentikan dan siapkan replika staging terisolasi terlebih dahulu.
7. **Rancang jalur dashboard dan aktivasi.** Putuskan cara admin mengakses dashboard tanpa bind publik. Dokumentasikan prasyarat sebelum `WA_GATEWAY_EXPERIMENTAL_SOCKET=1`, pemetaan nomor staging, cara memverifikasi koneksi, dan kontrol agar worker belum mengirim job ke gateway pada fase ini.
8. **Siapkan runbook cutover dan rollback untuk tahap berikutnya.** Sebelum perubahan pengiriman, inventarisasi job BullMQ aktif/tertunda dan antrean gateway. Rollback harus menghentikan job baru, menahan dan memeriksa hasil yang belum pasti, mengembalikan konfigurasi backend/worker sebelumnya, lalu menghentikan gateway tanpa menghapus volume. Jangan mengirim ulang job yang hasilnya belum pasti secara otomatis.

## Hasil dan kriteria selesai

Tahap persiapan selesai bila tersedia:

- Topologi jaringan yang dipilih beserta bukti isolasi, port internal, dan dependency lifecycle.
- Image gateway berhasil dibangun dengan dependency/backport yang tepat; belum ada socket WhatsApp atau pengiriman pesan.
- Pemeriksaan health dan direktori lulus di lingkungan staging yang disetujui.
- Spesifikasi rahasia, izin volume, backup/restore, dan jalur akses admin terdokumentasi tanpa nilai rahasia.
- Runbook aktivasi/rollback siap, termasuk penanganan job aktif dan hasil tidak pasti.
- Tahap persiapan ini tidak mengarahkan backend/worker ke gateway atau
  menjalankan migrasi tambahan. Catat kondisi aktual sebelum dan sesudah;
  migrator staging pernah dilaporkan selesai, tetapi status individual 0025
  masih perlu diverifikasi.

Setelah hasil tahap ini ditinjau, perubahan jaringan atau aktivasi socket hanya dilakukan dengan persetujuan terpisah. Pengalihan worker, penerapan migrasi, dan uji notifikasi yang benar-benar berasal dari backend termasuk tahap selanjutnya, bukan keluaran dokumen ini.

## Status kalibrasi — 5 Desember 2026

Infrastruktur staging sudah banyak disiapkan dan diverifikasi: overlay Compose, namespace loopback, token terpisah, validasi konfigurasi tanpa rahasia, build image, tes recreate Compose dummy, serta health dan direktori pada deploy. Pemilik secara eksplisit memilih `WA_GATEWAY_EXPERIMENTAL_SOCKET=1` untuk overlay final, dan nilai itu dipertahankan saat deploy. Rencana awal juga membedakan preflight sementara dengan socket `0`; preflight terpisah itu tidak dilakukan. Hal tersebut **bukan** berarti pilihan final `1` belum jelas atau harus diubah. Jika preflight tanpa socket masih dianggap perlu, putuskan sebagai pemeriksaan terpisah—jangan menyimpulkannya sebagai kewajiban atau menjalankannya tanpa persetujuan. Status Tahap 2 tetap **sebagian** karena jalur akses admin dashboard dan inventaris antrean awal belum terdokumentasi. Rincian: [STATUS-KALIBRASI-2026-12-05.md](./STATUS-KALIBRASI-2026-12-05.md).

**Pembaruan 11 Desember 2026.** Overlay dan probe deploy dipakai di staging. [GW-12](../HASIL-VERIFIKASI-GW-12-2026-12-09.md) mencatat bukti akses dashboard dan penautan, dengan QR nyata masih ditunda. [GW-14](RUNBOOK-GW-14-STAGING.md) mencatat inventaris antrean pada 10 Desember, diagnostik global, dan verifikasi operasi yang masih terbuka.
