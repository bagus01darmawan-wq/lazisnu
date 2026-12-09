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

Backend dan gateway harus memakai token antrean yang sama. Token direktori ranting adalah kredensial terpisah dan hanya memberi akses baca. Rincian respons `GET /admin/wa/logs` ada di [`docs/API_DOCUMENTATION.md`](../../docs/API_DOCUMENTATION.md).

`202` berarti gateway menerima job, bukan bukti pesan terkirim. `submitted` berarti permintaan kirim selesai; hanya `server`, `delivered`, dan `read` yang merupakan receipt WhatsApp. Hasil yang belum dapat dipastikan ditandai `unknown`, bukan dianggap berhasil. Request ID dan isi payload harus tetap sama saat retry.

Antrean gateway tersimpan terenkripsi, dibatasi 10.000 job dan 32 MiB.
Job terminal dipangkas bertahap dari yang tertua: job teks 60 hari
sesudah `expires_at`, job OTP 5 detik sesudah kedaluwarsa. Job aktif
tidak pernah dipangkas oleh retensi ini.

Jalur antrean memakai retry maksimum 3 percobaan terhitung per pengirim
per siklus, jeda 60 detik untuk hasil `unknown` saat pengirim masih
terhubung, dan langsung memakai cadangan bila utama terputus/habis —
tanpa menukar slot utama/cadangan. Bila kedua nomor habis, job menunggu
perubahan relevan dengan jeda minimum 5 menit. Endpoint direct
`POST /v1/branches/:id/messages` bersifat sinkron satu percobaan per
pengirim untuk uji/dashboard, bukan jalur retry antrean, dan juga tidak
menukar slot (`used_backup`/`previous_unknown`).

Penerima dapat membalas `BERHENTI` lalu `SETUJU` pada pesan pribadi untuk
menghentikan notifikasi ranting itu, dan `AKTIFKAN` untuk memulihkannya.
Status berhenti disimpan per nomor+ranting di file antrean yang sama,
diperiksa atomik sebelum percobaan teks berikutnya, membatalkan job teks
tertunda saat SETUJU berlaku, dan tidak memengaruhi OTP/balasan layanan.
Balasan verifikasi/petunjuk dikirim sebagai job layanan internal dengan
kedaluwarsa 24 jam.

## Build dan tes

Paket memerlukan Node.js 22 atau lebih baru:

```sh
npm ci --ignore-scripts --legacy-peer-deps --omit=optional --no-audit --no-fund
npm run build
npm test
```

Build memverifikasi atau menerapkan patch Baileys yang dipatok. Tes otomatis memakai penyimpanan dummy dan adapter deterministik; hasilnya bukan bukti koneksi WhatsApp nyata.

## Konfigurasi layanan

Gateway membutuhkan `WA_SESSION_DIR`, `WA_SESSION_KEY`, dan `WA_GATEWAY_TOKEN`. Untuk direktori ranting, set `WA_GATEWAY_DIRECTORY_URL` dan `WA_GATEWAY_DIRECTORY_TOKEN` bersama-sama. Backend membutuhkan `WA_GATEWAY_QUEUE_URL` dan `WA_GATEWAY_QUEUE_TOKEN` bersama-sama; token ini berbeda dari token direktori dan token administrasi gateway.

`WA_GATEWAY_EXPERIMENTAL_SOCKET` tetap nonaktif secara default. Overlay
`docker-compose.gateway-staging.yml` secara eksplisit mengaktifkan socket ini;
jika dijalankan, gateway dapat mencoba reconnect sesi yang dipetakan dan
memproses pesan pemilik. File itu masih draft dan tidak dijalankan dalam PR
ini. Persiapan secret, migrasi database, pairing, reconnect, dan uji staging
memerlukan tinjauan serta persetujuan terpisah. Gateway belum dinyatakan siap
produksi.
