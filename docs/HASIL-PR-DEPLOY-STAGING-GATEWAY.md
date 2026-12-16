# Hasil Implementasi PR Deploy Staging Gateway

> **Status 11 Desember 2026.** [PR #210](https://github.com/bagus01darmawan-wq/lazisnu/pull/210) dan tindak lanjut [#212](https://github.com/bagus01darmawan-wq/lazisnu/pull/212) sudah digabung, dan staging menjalankan overlay gateway. [GW-13](HASIL-VERIFIKASI-GW-13-2026-12-10.md) mencatat uji lintas layanan. Untuk gerbang rollback, restore, dan token scoped, gunakan [runbook GW-14](whatsapp-gateway/RUNBOOK-GW-14-STAGING.md).

Tanggal: 5 Desember 2026

Rencana kerja: `docs/RENCANA-PR-DEPLOY-STAGING-GATEWAY.md` di worktree utama;
file rencana tersebut belum termasuk dalam PR.

Basis: `staging` `ffc9597` (sesudah PR #209).
Branch kerja: `fix/staging-gateway-deploy`.
PR: <https://github.com/bagus01darmawan-wq/lazisnu/pull/210> — berstatus draft saat laporan awal dibuat.

## Perubahan yang dibuat

### Deploy staging (`.github/workflows/ci.yml`, job `deploy-staging`)
- **Sinkronisasi aman:** menolak perubahan tracked, lalu memakai checkout detached tanpa menimpa file untracked maupun ignored; jika tidak aman, deploy berhenti. Ini tetap dapat digunakan ketika riwayat staging dan produksi yang berbagi repo VM divergen. HEAD VM akan detached setelah deploy staging, sehingga perintah manual yang mengandalkan branch aktif perlu memperhatikan hal itu. Versi Compose, keterbacaan `.secrets/wa-gateway-*.env`, dan direktori sesi/akun diperiksa tanpa mencetak isinya. Sebelum pergantian layanan, `scripts/staging_gateway_config.py` juga memvalidasi token, URL, kunci, flag, dan namespace dari konfigurasi Compose yang dialirkan langsung tanpa mencetak nilainya.
- **Build image gateway di VM** dari revisi yang akan dideploy sebelum mengganti container. Job CI hanya membangun/menguji image gateway untuk PR dan belum mempublikasikannya, sehingga `--no-build` tanpa build bisa menjalankan kode lama.
- **Compose dasar + overlay dipakai bersamaan** pada `down` dan `up`, dengan `--force-recreate --no-build --wait` serta batas waktu health. Tidak ada `--remove-orphans`, `down -v`, atau pembersihan volume/data. Tes namespace memakai Compose dummy terisolasi; perilaku deploy VM belum diuji oleh revisi perbaikan ini.
- **Verifikasi terpisah** setelah `up`: health gateway, readiness backend, direktori berautentikasi, dan akses gateway berautentikasi dari backend serta worker. Probe memakai timeout dan retry terbatas; nginx di-reload sebelum probe, dengan percobaan reload juga jika pergantian gagal. Status sesi/receipt tidak dicampurkan dengan health proses.
- **Rollback:** image yang sedang digunakan backend, web, dan gateway diberi tag rollback lokal sebelum pull/build. Pembersihan otomatis image dan build cache dihapus dari deploy staging. Tag adalah persiapan rollback, bukan bukti rollback telah diuji; pembersihan image di luar workflow staging masih dapat menghapus image tersebut. Workflow deploy produksi tidak diubah.

### Overlay (`docker-compose.gateway-staging.yml`)
- Backend staging mendapat healthcheck `GET /health/ready` (DB + Redis) dengan `start_period: 30s`.
- `worker-staging` dan `whatsapp-gateway-staging` kini menunggu `condition: service_healthy`, bukan hanya `service_started`.
- `WA_GATEWAY_EXPERIMENTAL_SOCKET: '1'` dipertahankan sesuai keputusan pemilik.

### Gateway (reconnect direktori)
- `apps/whatsapp-gateway/src/branch-directory.ts`: `401/403/404` dan `503 not_configured` dilaporkan sebagai konfigurasi, `503 directory_too_large` sebagai respons tidak valid, dan `503` umum sebagai gangguan sementara. Respons dibatasi dan galat tidak memuat rahasia.
- `apps/whatsapp-gateway/src/recovery.ts`: satu putaran menunggu hingga 90 detik; supervisor melanjutkan putaran di latar belakang bila gangguan sementara berlanjut. Jeda bertahap dibatasi maksimal 30 detik. Pemetaan dibaca ulang, sesi yang sudah dikelola dilewati, dan pembatalan diperiksa setelah akses direktori serta selama startup socket.
- `apps/whatsapp-gateway/src/index.ts`: antrean dimulai tanpa menunggu retry direktori selesai. `AbortController` membatalkan pemulihan saat shutdown; kesiapan direktori dan status koneksi dilaporkan terpisah. Status `connected` tidak diklaim sebagai bukti pengiriman.

### Tes baru
Tes recovery menggunakan store terenkripsi sementara, direktori/manager dummy, tanpa WhatsApp nyata, termasuk:
1. direktori gagal sementara lalu siap → reconnect sekali, satu socket;
2. konfigurasi/token ditolak → `configuration_error`, `waits=0`, tanpa retry/pengiriman;
3. direktori tidak siap sampai batas → `not_ready`, tanpa sambungan;
4. pemetaan dilepas saat menunggu dan shutdown → `cancelled`/tidak menyambung;
5. sesi dengan penanda proses sebelumnya → tidak menerima socket kedua.
6. shutdown selama pembacaan direktori atau factory → tidak memulai ulang sesi;
7. gangguan melewati batas awal atau terjadi setelah direktori siap → retry
   berlanjut tanpa menggandakan sesi.

Tes deploy tambahan memakai mock Docker dan konfigurasi dummy untuk memeriksa
timeout/reload nginx, token tidak cocok, dan probe dari kedua consumer. Workflow
PR juga menjalankan Compose terisolasi dengan service palsu dan jaringan
loopback untuk memeriksa recreate dan namespace; bukan staging nyata.

## Bukti verifikasi lokal

- Node 24.15.0: build gateway dan enam berkas tes terarah lulus **27/27** dengan data dummy.
- Tes mock deploy/probe dan sinkronisasi Git lulus **8/8**; validasi konfigurasi dummy lulus **5/5**.
- Suite gateway lengkap pada Node 24.15.0: **122 lulus, 15 gagal dari 137**.
  Lima belas nama tes yang gagal sama dengan pemeriksaan baseline sebelumnya;
  penyebab seluruh kegagalan belum dipastikan dan suite belum dinyatakan lulus.
- Pada revisi awal, Compose config dengan env dummy dan parsing YAML dilaporkan berhasil. Revisi perbaikan belum dijalankan pada VM; hasil Compose terisolasi dan checks GitHub harus mengikuti workflow PR terbaru.
- Suite gateway lengkap dan hasil CI terbaru dilaporkan terpisah; status `skipped` bukan bukti lulus.

## Batas dan gerbang

- PR sengaja **draft**. Membuat PR dan menjalankan tes terisolasi **bukan** izin deploy. Merge ke `staging` dapat memicu deploy otomatis dengan recreate, reconnect, dan pemrosesan antrean; itu memerlukan persetujuan operasional eksplisit.
- Tidak ada migrasi baru, pairing, pengiriman pesan uji, atau penghapusan data dalam tes PR ini. Notifikasi staf tetap push-only; posisi utama/cadangan tidak diubah. Deploy staging tetap me-reload nginx yang dipakai bersama, termasuk percobaan reload bila pergantian gagal; perubahan ini tidak mengubah workflow deploy produksi.
- Repo VM dipakai bersama oleh deploy staging dan produksi, sedangkan grup concurrency workflow saat ini terpisah. Jangan menjalankan kedua deploy secara bersamaan; penyelarasan lintas workflow memerlukan tinjauan terpisah.
- Suite gateway lengkap belum lulus pada Node 24; hasil lokal Node 18 sebelumnya tidak layak dijadikan gerbang. Audit Security pasca-PR #209 (5 advisory, 3 high) ditangani terpisah, bukan dengan mengubah basis audit.
- Rollback memakai image lama dan kedua file Compose; pelaksanaannya tetap memerlukan persetujuan tersendiri.
