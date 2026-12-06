# Gateway WhatsApp — integrasi notifikasi pemilik

Gateway menerima pesan WhatsApp untuk pemilik kaleng setelah penjemputan. Notifikasi staf tetap push-only dan tidak dikirim lewat WhatsApp.

## Alur integrasi

```text
penjemputan online/offline
→ job BullMQ berisi ID ranting
→ backend menyimpan request ID dan hash payload yang stabil
→ worker backend mengirim job ke gateway
→ gateway memilih nomor utama/cadangan yang tersedia
→ receipt gateway ditampilkan di WA Monitor
```

Backend, worker, dan gateway harus memakai nilai token antrean yang sama dengan token administrasi gateway (`WA_GATEWAY_TOKEN`); lihat bagian Konfigurasi layanan. Token direktori ranting adalah kredensial terpisah dan hanya memberi akses baca. Rincian respons `GET /admin/wa/logs` ada di [`docs/API_DOCUMENTATION.md`](../../docs/API_DOCUMENTATION.md).

`202` berarti gateway menerima job, bukan bukti pesan terkirim. `submitted` berarti permintaan kirim selesai; hanya `server`, `delivered`, dan `read` yang merupakan receipt WhatsApp. Hasil yang belum dapat dipastikan ditandai `unknown`, bukan dianggap berhasil. Request ID dan isi payload harus tetap sama saat retry.

Antrean gateway tersimpan terenkripsi, dibatasi 1.000 job dan 8 MiB, serta
belum memiliki retensi/penghapusan otomatis; tinjau pengelolaan riwayat sebelum
penggunaan produksi.

## Build dan tes

Paket memerlukan Node.js 22 atau lebih baru:

```sh
npm ci --ignore-scripts --legacy-peer-deps --omit=optional --no-audit --no-fund
npm run build
npm test
```

Build memverifikasi atau menerapkan patch Baileys yang dipatok. Tes otomatis memakai penyimpanan dummy dan adapter deterministik; hasilnya bukan bukti koneksi WhatsApp nyata.

## Konfigurasi layanan

Gateway membutuhkan `WA_SESSION_DIR`, `WA_SESSION_KEY`, dan `WA_GATEWAY_TOKEN`. Untuk direktori ranting, set `WA_GATEWAY_DIRECTORY_URL` dan `WA_GATEWAY_DIRECTORY_TOKEN` bersama-sama. Backend dan worker membutuhkan `WA_GATEWAY_QUEUE_URL` dan `WA_GATEWAY_QUEUE_TOKEN` bersama-sama. Nilai `WA_GATEWAY_QUEUE_TOKEN` harus sama dengan `WA_GATEWAY_TOKEN` pada gateway — nama variabelnya berbeda, rahasianya sama — karena gateway memeriksa semua endpoint `/v1` dengan satu token administrasi. Token direktori (`WA_GATEWAY_DIRECTORY_TOKEN`) adalah rahasia terpisah dan tidak boleh sama dengan token administrasi; gateway menolak konfigurasi yang melanggarnya. Pemisahan token antrean menjadi kredensial tersendiri dengan cakupan endpoint jobs adalah hardening terjadwal sebelum produksi, bukan perilaku saat ini.

`WA_GATEWAY_EXPERIMENTAL_SOCKET` tetap nonaktif secara default. Overlay
`docker-compose.gateway-staging.yml` secara eksplisit mengaktifkan socket ini;
jika dijalankan, gateway dapat mencoba reconnect sesi yang dipetakan dan
memproses pesan pemilik. File itu masih draft dan tidak dijalankan dalam PR
ini. Persiapan secret, migrasi database, pairing, reconnect, dan uji staging
memerlukan tinjauan serta persetujuan terpisah. Gateway belum dinyatakan siap
produksi.
