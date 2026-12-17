# Runbook staging HTTPS PWA Lazisnu

PWA dilayani di **root satu origin HTTPS yang stabil**, bukan subpath. Antrean IndexedDB v5 dan sesi terkait origin serta akun. Dokumen ini tidak mengaktifkan DNS, TLS, VM, akun, monitor, atau deployment. Jangan pakai akun/data produksi pada pilot.

## Peta fitur dan gerbang

| Jalur | Kontrak yang perlu diverifikasi di staging | Bukti lokal |
| --- | --- | --- |
| Petugas: tugas, penjemputan, kunjungan dan Tidak Dijemput | Periode aksi server, identitas offline, review permanen, replay aman | `apps/pwa/test/{offline,sync-recovery,field-workflows}.test.mjs`; suite backend reopen/penutupan |
| Reopen dan Selesai Periode | Hanya online; rekonsiliasi setelah ACK hilang; tugas lama dalam cakupan penutupan; FINAL menolak mutasi tugas terkait | `field-workflows.test.mjs`; `assignment-reopen.integration.test.ts`; `periodComplete.integration.test.ts` |
| Detail/usulan/pengingat dan koreksi | Akses tugas/wilayah, detail tidak di-cache, koreksi nominal versi terakhir, kontrak koreksi kontak | `field-information.test.mjs`, `service-worker.test.mjs`, `server.test.mjs`; `docs/API_DOCUMENTATION.md` |
| Setoran, tanda tangan dan BA/PDF | Petugas sign, Keuangan countersign; cek URL/unduhan PDF, versi BA, consent, `expected_version`, dan payload tanda tangan realistis | Proxy/Nginx HTTPS lokal: JSON 65.836 byte dengan PNG sintetis, BA, URL PDF dan versi fixture. Backend DB lokal merender PDF nyata dari tanda tangan yang disimpan di mock R2 (`mobileRoles.integration.test.ts`); bukan unduh object storage live. |
| Upgrade dan rollback | Worker versi lama/baru, IndexedDB v5; jaga antrean dan cegah bundle lama mengulang mutasi setelah reopen | `rollback-v5.test.mjs` mensimulasikan aktivasi worker dan menjaga empat antrean. `visit-bundle-compat.mjs` membangun jalur sync/storage dari ref `1922b49` dan kode baru, lalu keduanya mengakses IndexedDB v5 serta backend/PostgreSQL nyata. Ini tes modul bundle di Node, bukan penerimaan browser/iPhone. |

## 1. Validasi tanpa deploy

1. Di repo bersih, gunakan ref yang ditinjau. Pastikan backend staging yang dipasangkan punya migrasi `0036_assignments_skip_operation` dan `0037_assignment_reopen_revision_guard`, serta kontrak reopen/close, `field-state`, `proposal-status`, `can-details` serta koreksi kontak. Jangan migrasikan DB produksi.
2. Pada host atau runner **uji** dengan Docker, Compose v2+, Node 24, OpenSSL dan curl, jalankan:

   ```sh
   revision=$(git rev-parse HEAD)
   docker build -f apps/pwa/Dockerfile --build-arg PWA_REVISION="$revision" -t lazisnu-pwa:smoke .
   bash scripts/test-pwa-staging-image.sh lazisnu-pwa:smoke "$revision"
   ```

   Smoke memakai network sementara dan backend fixture sendiri, memeriksa resolusi Docker DNS `backend-staging`/`pwa-staging`, aset `/health`, probe backend `/health/ready` terpisah, HTTPS melalui Nginx dengan sertifikat sintetis, redirect HTTP, cookie `Secure`/`HttpOnly`/`SameSite=Strict`, penolakan Origin asing, serta sign/countersign PNG mendekati batas dan respons BA/PDF/versi fixture. Tidak membutuhkan kredensial atau akses staging. `docker compose ... config --quiet` saja tidak membuktikan container sehat.
3. Untuk mengulang bukti kompatibilitas sinkronisasi bundle lama/baru, gunakan DB/PostgreSQL dan Redis uji dengan migrasi terkini, lalu jalankan dari root repo:

   ```sh
   snapshot=$(mktemp -d)
   git archive 1922b49 apps/pwa/src | tar -x -C "$snapshot"
   PWA_BASE_SOURCE_DIR="$snapshot/apps/pwa/src" pnpm --filter lazisnu-backend exec jest --runInBand assignment-reopen.integration.test.ts -t 'stale offline visit from device A'
   ```

   Tes menjalankan dua bundle modul terhadap Fastify dan DB lokal. Bundle lama memperoleh ACK yang sudah commit, tetapi catatan kunjungan lama tanpa revisi pada tugas yang pernah dibuka kembali masuk review tanpa mutasi server. Bundle baru menyimpan kunjungan valid dan mengulangi ACK hilang secara idempoten.
4. Workflow **PWA staging image** membangun dan menguji image pada PR; tidak push pada PR. `workflow_dispatch` pada `staging` menjalankan smoke lalu menerbitkan image yang diuji ke `ghcr.io/<owner>/<repo>/pwa:sha-<commit>`. Ambil digest dari summary untuk manual deploy. Workflow tidak menghubungi VM/deploy. Jangan pakai `latest` atau tag mutable sebagai pin operasional.

## 2. Aktivasi staging — hanya setelah disetujui

- Tetapkan hostname khusus staging dan origin kanonis **tanpa path**, mis. `https://pwa-staging.example.invalid` sebagai placeholder; ganti nilai itu sebelum aktivasi. Periksa kepemilikan DNS, sertifikat, VM, akses registry, akun petugas dan Keuangan uji, database/Redis uji, firewall, log dan dua monitor terpisah. Jangan log token, cookie, nomor, alamat, payload tanda tangan, atau tautan PDF bertanda tangan sebagai bukti.
- `docker-compose.pwa-staging.yml` terpisah dari workflow deploy backend/web saat ini. Tidak mem-publish port ke host; Nginx, `pwa-staging` dan `backend-staging` terhubung ke `lazisnu_default`. Upstream internal PWA selalu `http://backend-staging:4001`; jangan arahkan ke backend produksi. Compose menolak start jika origin bukan HTTPS kanonis. Validasi server mengizinkan HTTP upstream hanya untuk nama service internal satu label (mis. `backend-staging`); host publik dan IP tetap wajib HTTPS atau loopback. Verifikasi `docker network inspect lazisnu_default`, nama/port service, dan bahwa platform image CI cocok dengan VM (runner Ubuntu saat ini membangun Linux amd64).
- Siapkan env nonrahasia setempat untuk Compose (jangan commit nilai operasional):

   ```dotenv
   PWA_STAGING_ORIGIN=https://<hostname-staging-yang-disetujui>
   PWA_STAGING_IMAGE=ghcr.io/<owner>/<repo>/pwa@sha256:<digest-yang-disetujui>
   ```

- Simpan digest PWA sebelumnya serta salinan konfigurasi Nginx efektif. Validasi `docker compose --env-file <env-pwa> -f docker-compose.pwa-staging.yml config --quiet`, lalu operator yang disetujui boleh menjalankan `pull` dan `up -d --wait` pada Compose yang sama. Jangan jalankan `down` untuk stack web/backend sebagai bagian rollout PWA.
- Adaptasi `nginx/pwa-staging.conf.example` ke blok `http {}` Nginx yang benar-benar dimuat. Konfigurasi repo memakai bind mount `nginx/nginx.conf`; menaruh file di repo saja tidak mengaktifkannya. Pasang hostname/cert yang cocok, verifikasi resolver Docker dan webroot ACME, gunakan blok TLS hanya setelah cert terpasang. Simpan kandidat, jalankan `nginx -t` pada konfigurasi efektif, baru reload Nginx menurut prosedur operator. Jangan membuka vhost staging tanpa TLS/Origin yang tepat atau mengganti vhost produksi.
- Validasi setelah aktivasi: `curl --fail --show-error https://<hostname-pwa>/health` harus memberi `data.status=ready` dan revisi commit yang diharapkan. PWA `/health` hanya memeriksa aset. Secara **terpisah**, dari network yang sama periksa `http://backend-staging:4001/health/ready` (DB/Redis; `status=ready`) dan lakukan login fixture/akun uji melalui PWA. Pantau sertifikat, dua probe dan error backend/proxy tanpa cookie atau data sensitif.

## 3. Rollback tanpa menghapus antrean

1. Hentikan pilot atau minta petugas berhenti menulis sementara; catat digest aktif, fitur yang terganggu dan jumlah queued/review (tanpa isi). Jangan meminta pengguna menghapus data situs/service worker, logout paksa, pindah hostname, memasang ulang aplikasi, atau memakai akun lain untuk mengakses antrean.
2. Pilih image sebelumnya dengan **origin yang sama** dan baca/tulis IndexedDB **v5** serta kompatibilitas payload dan API yang sudah terbukti. Jangan rollback ke build v4 atau downgrade migrasi backend sebagai bagian rollback UI. Pertahankan backend dengan guard `0037`; bundle v5 lama dapat membaca antrean dan memperoleh ACK, tetapi kunjungan offline baru tanpa revisi pada tugas yang pernah dibuka kembali akan masuk review. Pakai bundle yang mengirim revisi sebelum petugas melanjutkan penulisan untuk tugas tersebut. Jika tidak ada image rollback yang kompatibel, tahan rollout dan siapkan perbaikan maju yang menjaga antrean.
3. Kembalikan pin digest Compose saja (serta Nginx lama jika konfigurasi proxy memang penyebabnya). Validasi `config`, `up -d --wait`, `nginx -t` bila perlu dan ulangi kedua probe. Worker baru menunggu aktivasi dari UI; selesaikan aktivitas yang sedang berjalan sebelum memilih **Muat ulang**. Jangan hapus cache situs untuk mempercepat pergantian.
4. Buktikan pada iPhone uji bahwa antrean v5 sebelum upgrade masih ada setelah upgrade **dan rollback**, termasuk item `review` dan penanganan ACK hilang; cocokkan jumlah/status server dan perangkat tanpa submit atau skip ganda.

## 4. Matriks penerimaan sebelum pilot

Catat ref/digest PWA+backend, revisi worker, iOS/perangkat, konteks Safari/Layar Utama, peran (tanpa PII), langkah, hasil aktual, bukti yang disamarkan, dan penanggung jawab. Semua baris live awalnya **belum diuji**.

| Gerbang | Kasus penerimaan | Status awal |
| --- | --- | --- |
| Origin, DNS, TLS, probe | HTTPS valid; HTTP redirect; aset/revisi benar; health backend terpisah; Secure/cookie scoping benar; Origin asing ditolak | Belum diuji di staging |
| Perangkat fisik | Safari dan PWA dari Layar Utama iPhone: login, QR, mode pesawat, tutup/buka ulang, reconnect, akun berbeda tanpa kebocoran antrean | Belum diuji |
| Dua perangkat & kegagalan | APK/perangkat lain menandai tugas; reopen dari riwayat server; uji ACK hilang, skip usang dan penolakan permanen; catatan tidak hilang dan tidak dikirim ganda | Belum diuji |
| Penutupan periode/FINAL | Cakupan periode sebelumnya terlihat, semua antrean lokal yang relevan menahan aksi; peran dan wilayah salah ditolak | Belum diuji |
| BA/PDF/tanda tangan | PPK sign dan Keuangan countersign pada periode aksi; salah peran/versi tidak boleh; consent dan ukuran tanda tangan realistis; BA terbaru dan arsip PDF dapat dibuka | Belum diuji |
| Worker dan rollback | Upgrade worker, tutup/buka, rollback v5 pada origin yang sama; queued/review tetap utuh dan dapat direkonsiliasi | Belum diuji |

Gate rilis: jangan mulai pilot dengan kegagalan data/otorisasi, TLS/Origin, BA/PDF atau rollback. Catat PR pengganti dan backlog terpisah sebelum menutup #241 sebagai digantikan; bukan sebagai bukti seluruh fitur sudah dirilis.
