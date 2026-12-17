# Rencana Implementasi Tahap 6 — Kapasitas 15–20 Ranting dan Integrasi OTP

Tanggal: 4 Desember 2026

Dokumen induk: [`RENCANA-INTEGRASI-MONITORING-STAGING.md`](./RENCANA-INTEGRASI-MONITORING-STAGING.md)

Prasyarat jalur kapasitas: [Tahap 1 — audit lokal](./RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md), [Tahap 2 — persiapan staging](./RENCANA-IMPLEMENTASI-TAHAP-2-PERSIAPAN-STAGING.md), [Tahap 3 — cutover](./RENCANA-IMPLEMENTASI-TAHAP-3-CUTOVER-STAGING.md), [Tahap 4 — uji end-to-end](./RENCANA-IMPLEMENTASI-TAHAP-4-UJI-END-TO-END.md), dan [Tahap 5 — gangguan/rollback](./RENCANA-IMPLEMENTASI-TAHAP-5-GANGGUAN-ROLLBACK.md) selesai dan ditinjau.

Prasyarat jalur OTP: audit Tahap 1 ditinjau; desain keamanan dan kontrak OTP disetujui. Sebelum uji OTP staging, infrastruktur serta operasi gateway yang relevan dari Tahap 2–3 juga harus lulus dan mendapat persetujuan tersendiri. OTP tidak bergantung pada kelulusan uji kapasitas.

**Peta lanjut:** jalur kapasitas dimulai hanya sesudah Tahap 5. Untuk OTP, bagian desain dapat dimulai setelah audit Tahap 1, sedangkan implementasi dan uji staging mengikuti gerbang pada Jalur B di bawah. Kedua jalur tetap berada di luar produksi.

> Ini rencana untuk dua pekerjaan terpisah: perluasan kapasitas notifikasi penjemputan dan desain/integrasi OTP. Dokumen ini bukan izin mengubah staging/produksi atau mengirim pesan.

## Tujuan dan pemisahan lingkup

1. **Kapasitas:** ukur apakah jalur notifikasi penjemputan yang telah diuji di satu ranting tetap andal saat bertambah hingga sekitar 15–20 ranting, tanpa mengirim pesan massal ke penerima nyata.
2. **OTP:** rancang jalur OTP tersendiri yang mempertahankan TTL, rate limit, verifikasi, dan kerahasiaan kode. Jangan menganggap dukungan `kind: 'otp'` pada antrean gateway sebagai bukti integrasi OTP siap.

Notifikasi staf tetap hanya melalui aplikasi dan tidak masuk antrean WhatsApp. Keberhasilan satu pesan staging tidak membuktikan kapasitas multi-ranting atau kesiapan OTP.

## Kondisi kode yang harus menjadi baseline audit

- `POST /auth/request-otp` saat ini membuat OTP, menyimpannya melalui `otpService`, lalu memanggil `sendOtpMessage` langsung ke provider Meta/Fonnte. Jalur ini belum memakai gateway.
- OTP berlaku lima menit. Rate limit route dan service memiliki jendela berbeda; `otpService` dapat memakai fallback memori dan melewati rate limit ketika Redis gagal. Kode OTP saat ini dibuat dengan `Math.random()`.
- `sendOtpMessage` tidak memasukkan kode ke tabel `notifications`, tetapi OTP dikirim melalui provider langsung. Respons provider `SENT` bukan tanda bahwa perangkat penerima sudah menerima atau membaca kode.
- Gateway menerima `kind: 'otp'` dan memprioritaskannya di antrean, tetapi payload pesan disimpan dalam berkas antrean terenkripsi yang memiliki batas jumlah/ukuran dan belum memiliki retensi otomatis. Expiry tugas saja tidak menghapus riwayat payload.
- Worker backend saat ini menangani notifikasi koleksi, bukan OTP. Gateway mengirim melalui pemetaan per ranting; cara memperoleh ranting pemilik nomor OTP harus ditentukan dari data otoritatif server, bukan dari input ranting oleh klien.
- Worker memiliki concurrency dan limiter yang perlu diukur bersama antrean gateway. Belum ada hasil uji kapasitas 15–20 ranting atau jumlah sesi utama/cadangan tersebut.

Temuan ini adalah kondisi kode yang perlu ditinjau pada tahap audit, bukan keputusan bahwa perilaku sekarang boleh digunakan untuk integrasi OTP.

## Jalur A — Perluasan kapasitas notifikasi penjemputan

### Gerbang

- Tahap 1–5 lulus untuk staging dan tidak ada backlog/job dengan hasil belum pasti.
- Tetapkan sebelum uji: jumlah ranting, jumlah nomor utama/cadangan yang benar-benar akan aktif bersamaan, jam puncak, laju pesan yang diharapkan, durasi uji, ambang penghentian, dan SLO yang disetujui operator.
- Asumsi perencanaan maksimum adalah 15–20 ranting; jika setiap ranting memakai kedua slot, beban koneksi berpotensi mencapai 30–40 sesi tertaut. Ukur berdasarkan konfigurasi nyata, jangan menganggap semua backup selalu aktif.
- Gunakan hanya sesi dan penerima staging yang dimiliki/dikendalikan pengguna. Tidak ada socket WhatsApp palsu. Pesan nyata dibatasi, disetujui sebelumnya, dan tidak dikirim massal.

### Urutan peningkatan

1. **Tetapkan baseline satu ranting.** Catat versi, jumlah sesi utama/cadangan aktif, antrean awal, resource container, penggunaan disk, latency backend/gateway, reconnect, status `unknown`, dan receipt yang benar-benar terlihat.
2. **Tambahkan cohort kecil (misalnya 3–5 ranting).** Verifikasi pemetaan dan koneksi untuk setiap sesi. Bila pengiriman diperlukan untuk mengukur jalur, gunakan paling banyak satu pesan per penerima uji yang dikendalikan dan minta persetujuan terpisah sebelum mengirim.
3. **Tinjau hasil sebelum menambah cohort.** Periksa kegagalan koneksi, waktu antre, retry, job `blocked`/`unknown`, receipt, beban Redis, database, CPU/memori, event loop, disk, dan request status per ranting. Jangan lanjut jika belum memenuhi ambang yang telah disepakati.
4. **Naikkan bertahap menuju 15–20 ranting.** Tambahkan sesi nyata sesuai jumlah slot yang memang akan dioperasikan; pantau dampak pada host dan layanan staging bersama. Jangan membuat burst atau volume pesan yang melampaui pola bisnis yang disetujui.
5. **Ukur status-monitoring.** Hitung request gateway per refresh halaman, ukuran respons dan lama pembacaan; verifikasi batas status per ranting, status stale, serta akses pengguna lintas-ranting.
6. **Evaluasi penyimpanan dan retensi.** Antrean gateway saat ini memiliki batas 1.000 tugas/8 MiB tanpa penghapusan otomatis. Tentukan retensi, arsip, dan alarm kapasitas sebelum meningkatkan volume. Jangan menghapus antrean atau bukti job yang hasilnya belum pasti.
7. **Putuskan go/no-go.** Bandingkan metrik dengan SLO yang ditetapkan sebelum uji. Catat jumlah ranting/sesi yang benar-benar diuji, periode observasi, batas, serta hasil; jangan mengklaim skala maksimum bila jumlah sesi atau volume nyata belum diuji.

### Metrik kapasitas

- Jumlah sesi terpetakan/connected dan perubahan status per slot utama/cadangan.
- Job BullMQ dan gateway per status, kedalaman antrean, usia job tertua, retry, `unknown`, `blocked`, expired, serta konflik ID.
- Waktu dari backend enqueue → gateway accept → `server` → `delivered`/`read` bila receipt tersedia.
- Latency/error/timeout backend–gateway dan backend–direktori; jumlah request status saat WA Monitor dibuka/refresh.
- CPU, memori, restart, file descriptor, I/O dan pertumbuhan volume gateway; Redis, database, dan worker saturation.
- Duplikasi pesan yang teramati, kegagalan pemetaan ranting, dan penolakan otorisasi.

Nilai ambang tidak ditetapkan oleh satu pesan uji; sepakati dengan operator sebelum cohort berikutnya.

## Jalur B — Desain dan integrasi OTP

### Keputusan desain sebelum coding

1. **Pertahankan batas bisnis.** OTP hanya untuk login petugas; pesan OTP tidak menjadi notifikasi koleksi, tidak masuk tabel/log WA Monitor, dan tidak melewati klien. Backend tetap satu-satunya pemegang token layanan gateway.
2. **Turunkan ranting di server.** Telusuri hubungan petugas/nomor ke ranting dari sumber data backend. Jangan menambahkan `branchId` yang dapat dipercaya dari request publik tanpa validasi kepemilikan.
3. **Sepakati semantik status.** `submitted`/penerimaan gateway bukan receipt perangkat. `unknown` tidak boleh memicu kirim ulang otomatis karena kode sebelumnya mungkin sudah tiba. Tentukan respons publik yang tidak mengungkap apakah nomor terdaftar dan kebijakan ketika provider/gateway tidak dapat memastikan hasil.
4. **Jaga TTL dan resend.** Masa berlaku gateway tidak boleh melampaui TTL OTP lima menit. Resend harus membatalkan/meniadakan permintaan OTP terdahulu agar kode lama tidak terkirim setelah kode baru aktif. Jangan menjadwalkan retry yang dapat mengirim OTP kedaluwarsa.
5. **Lindungi payload.** Jangan simpan kode di BullMQ umum, `notifications`, audit, log, error tracker, atau WA Monitor. Jika pengiriman memerlukan antrean gateway, desain penyimpanan sementara terenkripsi dengan TTL dan penghapusan/redaksi payload setelah terminal/expired. Riwayat gateway sekarang tidak dihapus otomatis, sehingga mode OTP tidak boleh memakai perilaku retensi generik tanpa perubahan dan bukti penghapusan yang sesuai.
6. **Tinjau keamanan OTP yang sudah ada.** Evaluasi secure random, normalisasi nomor yang konsisten untuk lookup/rate-limit/store/verify/send, kegagalan Redis, limit per nomor/IP/perangkat, jumlah percobaan verifikasi, perilaku ketika send gagal, dan logging. Perubahan kebijakan tersebut ditinjau sebagai bagian keamanan autentikasi; jangan melemahkan rate limit agar gateway lebih mudah diuji.
7. **Pilih kontrak gateway khusus.** Bandingkan:
   - antrean `kind: 'otp'` yang ada: prioritas sudah tersedia, tetapi retry/retensi payload perlu diubah agar cocok dengan TTL dan kerahasiaan OTP;
   - endpoint pengiriman OTP langsung dengan ID korelasi, deadline ketat, dan hasil `submitted`/`unknown`, tanpa persistensi kode berumur panjang.

   Endpoint pesan langsung generik saat ini juga mencatat payload ke antrean internal; jangan menggunakannya untuk OTP sampai retensi dan semantik ketidakpastiannya ditinjau. Pilih kontrak serta kebijakan retry sebelum implementasi.

### Urutan implementasi dan validasi OTP

1. Buat threat model dan kontrak request/response; tetapkan data yang boleh disimpan dan kapan payload harus hilang.
2. Perbaiki/prasyarat lifecycle OTP yang disetujui (randomness, canonical phone, Redis/rate limit, invalidasi/resend, dan logging) tanpa pernah menulis kode OTP ke log.
3. Implementasikan kontrak gateway terautentikasi internal dan status korelasi minimum. Validasi branch mapping di backend; jangan mengirim token gateway ke aplikasi mobile.
4. Uji fungsi TTL, idempotensi, pemetaan error, sanitasi log, otorisasi, dan penghapusan payload dengan tes yang **tidak** membuat koneksi WhatsApp palsu.
5. Tinjau dependency/API security dan pemulihan saat backend atau gateway restart sebelum staging.
6. Setelah semua pemeriksaan kode lulus dan ada persetujuan terpisah, uji satu OTP staging ke akun uji yang dikendalikan. Verifikasi menerima dan memverifikasi kode sebelum TTL, resend tidak mengirim kode lama, nilai OTP tidak muncul pada log/DB/WA Monitor, dan hasil `unknown` tidak mengirim ulang otomatis.
7. Tinjau metrik kegagalan/TTL dan putuskan go/no-go terpisah dari jalur pesan koleksi. Jangan beralih OTP di produksi pada tahap ini.

## Kriteria selesai

### Kapasitas

- Cohort, jumlah sesi aktif, durasi, volume uji, dan SLO tercatat; kapasitas yang dinyatakan tidak melampaui bukti.
- Tidak ada duplikasi, backlog yang tidak diketahui, kebocoran akses ranting, atau pertumbuhan antrean tanpa batas yang belum ditangani.
- Ada keputusan jelas tentang retensi antrean sebelum operasi multi-ranting.

### OTP

- Kontrak, mapping ranting, TTL, rate limit, idempotensi, retry/unknown, dan retensi payload disetujui.
- Kode OTP tidak disimpan pada log koleksi atau WA Monitor, tidak tercetak pada log/error tracker, dan tidak bertahan di antrean melampaui kebijakan yang disetujui.
- Satu uji staging yang disetujui dapat menyelesaikan alur request → kirim → verifikasi tanpa mengirim ulang otomatis.

Kedua jalur dapat dinyatakan selesai secara terpisah. Kelulusan kapasitas pesan koleksi tidak otomatis meluluskan OTP, dan kelulusan satu OTP tidak membuktikan kapasitas 15–20 ranting.

## Status kalibrasi — 5 Desember 2026

Pada 5 Desember, Tahap 6 **belum dimulai**. Belum ada uji cohort 15–20 ranting, metrik kapasitas, keputusan retensi antrean, threat model OTP, uji TTL/resend, atau satu uji OTP staging. Dukungan `kind: 'otp'` pada gateway tidak membuktikan integrasi OTP siap. Rincian: [STATUS-KALIBRASI-2026-12-05.md](./STATUS-KALIBRASI-2026-12-05.md).

**Pembaruan 11 Desember 2026.** [Draf GW-15 dan hasil pilot penyimpanan](RENCANA-UJI-KAPASITAS-GW-15.md) tersedia. Target 15–20 ranting dengan dua slot
online ialah 30–40 sesi. Pengukuran beban pada jam sibuk dan uji WA Monitor
di lab masih terbuka. Uji kapasitas live menunggu
[gerbang GW-14](RUNBOOK-GW-14-STAGING.md#status-penutupan). Untuk jalur OTP,
integrasi GW-10 sudah ter-deploy ke staging melalui [PR #223](https://github.com/bagus01darmawan-wq/lazisnu/pull/223).
Verifikasi alur OTP dengan nomor uji terkendali masih tercatat pada
[daftar kerja](../WORKFLOW-GATEWAY-WHATSAPP.md#5-daftar-kerja-awal).
