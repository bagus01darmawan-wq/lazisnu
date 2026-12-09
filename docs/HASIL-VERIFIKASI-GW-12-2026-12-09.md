# Hasil verifikasi GW-12 — 9 Desember 2026

**Cakupan:** penautan, akun, dan dashboard gateway (PRD FR-01–FR-02) pada
`fix/gw12-pairing-dashboard` yang digabung melalui PR #227 (merge `bd41505`)
dan ter-deploy ke staging, diverifikasi ulang pada staging yang sama yang
sudah memuat PR #228. Verifikasi ini tidak melakukan penautan WhatsApp nyata,
tidak memakai kredensial akun apa pun, dan tidak mengubah tampilan dashboard
di luar persetujuan pemilik untuk gambar QR.

## FR-01 — akun dan akses dashboard

- Pembatasan per ranting ditegakkan di server: akun `branch` ditolak `403`
  untuk ranting lain di semua endpoint dashboard, dan operasi penting
  dijalankan lewat `runAuthorized` yang memeriksa ulang akun aktif, versi
  akun, dan ranting pemilik saat operasi berjalan.
- Ganti sandi pertama, proteksi admin terakhir, CSRF, pemeriksaan
  Origin/Host loopback, dan pencabutan sesi saat akun dinonaktifkan ter-cover tes
  dashboard yang ada dan lulus di CI.
- Pemeriksaan live tanpa login pada dashboard staging: `/api/me` dan
  endpoint QR tanpa sesi sama-sama menjawab `401 session_expired`.

## FR-02 — penautan dan pemetaan nomor

- Dua jalur penautan kini tersedia di backend dashboard: kode penautan
  (alur lama) dan QR (baru). QR hanya disimpan di memori slot pairing,
  hanya diberikan kepada pembuat sesi pairing atau admin pusat, berputar
  mengikuti QR WhatsApp, dan dibersihkan setelah terhubung/gagal. Payload
  QR tidak disimpan ke disk, tidak dicatat di log, dan tidak muncul sebagai
  teks pada respons SVG.
- Dashboard UI menampilkan gambar QR (SVG dari gateway) di samping alur
  kode, dan memperbarui gambar mengikuti rotasi QR selama pairing berjalan.
- Finish manual bersifat idempotent: bila penyimpanan otomatis sudah
  memetakan sesi lebih dahulu, finish manual menjawab sukses, bukan `404`.
  Ini menutup temuan simulasi pada dokumen kalibrasi.
- Keunikan sesi dan nomor per ranting ditegakkan `setBranchMapping` dalam
  satu kunci store (ownership sesi + nomor ternormalisasi + satu sesi per
  slot), termasuk untuk perubahan bersamaan.
- Perpindahan nomor antar-ranting: **by design tidak pernah ada** —
  keputusan pemilik 9 Desember 2026. Pemilik kaleng yang pindah ranting
  didata baru pada ranting baru; data ranting lama dibekukan/diarsipkan dan
  sesi/nomor tidak pernah diambil alih diam-diam.

## Perbaikan yang ditemukan selama verifikasi

- Semantik `close()` koneksi: sesi yang gagal dan sudah berhenti bersih
  sebelumnya membuat shutdown selalu resolve. Kini `close()` menolak bila
  masih ada sesi `failed` yang perlu pemeriksaan, selaras dengan sinyal
  shutdown pada `index.ts`.
- Harness tes dashboard-ui tidak mengikuti kontrak asli (timer polling
  1,5 dtk vs antrean 2 dtk dan field `primary/backup` pada respons
  `/jobs`); harness diperbaiki tanpa mengubah perilaku produk selain
  penyelarasan kalimat hasil `unknown` pada satu asersi tes.

## Bukti

- Lokal (worktree GW-12, Node 24): build resmi gateway (`npm run build`,
  termasuk patch Baileys offline-sync) sukses; suite gateway penuh
  berurutan **161/161 lulus**; daftar terpilih CI yang sekarang mencakup
  adapter/pairing/dashboard/dashboard-ui/safe-operation **121/121 lulus**
  berurutan.
- CI PR #227: seluruh check hijau, termasuk gateway regressions dan image
  smoke yang kini menjalankan tes pairing/dashboard yang baru ditambahkan.
- Live staging (read-only, tanpa kredensial): container backend/worker/
  gateway healthy; `/health/ready` = `ready`; gateway `/health/live`
  menjawab `live`; daftar job gateway tanpa token `401`; dashboard
  `/api/me` dan endpoint QR tanpa sesi `401`; `dashboard.js` yang dilayani
  gateway staging memuat UI QR.

Catatan lingkungan: menjalankan suite penuh secara paralel di sandbox
pengembangan sempat menunjukkan 1–2 kegagalan timing pada tes dashboard/
antrean; berkas yang sama lulus bila dijalankan sendiri maupun berurutan,
dan daftar terpilih berjalan hijau di CI runner.

## Sisa yang disengaja ditunda

- **Pengingat pemilik:** bukti pindai QR nyata dengan nomor uji terkendali
  di staging dilewati dulu atas keputusan pemilik 9 Desember 2026 agar
  tidak lupa. GW-12 dinyatakan selesai untuk cakupan kode dan CI; bukti
  nyata itu adalah satu-satunya sisa.
- Tampilan QR di UI sudah disetujui dan diterapkan; perubahan tampilan
  dashboard lain di luar QR tetap ditunda sampai diminta.
