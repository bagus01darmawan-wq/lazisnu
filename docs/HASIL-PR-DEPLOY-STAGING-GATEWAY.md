# Hasil Implementasi PR Deploy Staging Gateway

Tanggal: 5 Desember 2026  
Rencana: [`RENCANA-PR-DEPLOY-STAGING-GATEWAY.md`](./RENCANA-PR-DEPLOY-STAGING-GATEWAY.md)  
Basis: `staging` `ffc9597` (sesudah PR #209). Branch kerja: `fix/staging-gateway-deploy`.  
PR: <https://github.com/bagus01darmawan-wq/lazisnu/pull/210> — **open, draft**, `MERGEABLE`, 7 berkas, +323/−20, head `3be3c17`.

## Perubahan yang dibuat

### Deploy staging (`.github/workflows/ci.yml`, job `deploy-staging`)
- **Preflight sebelum reset:** menolak deploy bila ada perubahan tracked di repo VM (`git status --porcelain --untracked-files=no`); memeriksa versi Compose, keterbacaan `.secrets/wa-gateway-*.env` dan direktori sesi/akun tanpa mencetak isinya.
- **Build image gateway di VM** dari revisi yang akan dideploy sebelum mengganti container. Job CI hanya membangun/menguji image gateway untuk PR dan belum mempublikasikannya, sehingga `--no-build` tanpa build bisa menjalankan kode lama.
- **Compose dasar + overlay dipakai bersamaan** pada `down` dan `up`, dengan `--force-recreate`, sehingga backend, worker, dan gateway mengikuti namespace backend baru. Tidak ada `--remove-orphans`, `down -v`, atau pembersihan volume/data.
- **Verifikasi terpisah** setelah `up`: `gateway_health`, `backend_ready` (`/health/ready`), dan `gateway_directory` dengan token harus `200`; jika ada yang gagal, deploy berhenti. Status sesi/report receipt tidak dicampurkan dengan health proses.
- **`docker image prune -af` dihapus dari deploy staging** agar image lama tetap tersedia untuk rollback. `docker builder prune -f` dipertahankan. Deploy produksi tidak diubah.

### Overlay (`docker-compose.gateway-staging.yml`)
- Backend staging mendapat healthcheck `GET /health/ready` (DB + Redis) dengan `start_period: 30s`.
- `worker-staging` dan `whatsapp-gateway-staging` kini menunggu `condition: service_healthy`, bukan hanya `service_started`.
- `WA_GATEWAY_EXPERIMENTAL_SOCKET: '1'` dipertahankan sesuai keputusan pemilik.

### Gateway (reconnect direktori)
- `apps/whatsapp-gateway/src/branch-directory.ts`: galat diberi kode — `DIRECTORY_CONFIG` (401/404/503/URL/token/peer tidak sah), `DIRECTORY_INVALID` (respons/format/ukuran), dan `DIRECTORY_UNAVAILABLE` (gangguan sementara). Token/rahasia tidak pernah masuk pesan galat.
- `apps/whatsapp-gateway/src/recovery.ts`: `reconnectMappedSessions` menerima opsi `waitForDirectory`, `signal`, `timeoutMs` (default 90 detik), `sleep`, dan `onStatus`. Penantian memakai jeda 1, 2, 4, 8, lalu maksimal 30 detik; berhenti saat shutdown; konfigurasi/respons invalid gagal segera tanpa retry agresif; setiap pemetaan dibaca ulang dan manager menolak socket kedua.
- `apps/whatsapp-gateway/src/index.ts`: startup memakai `AbortController` yang dibatalkan saat shutdown, melaporkan `Kesiapan direktori: <status>` terpisah dari `Sambungan nomor ranting`, serta membedakan `configuration_error`, `not_ready`, dan `cancelled`. Status `connected` tidak diklaim sebagai bukti pengiriman.

### Tes baru (`apps/whatsapp-gateway/test/recovery.test.mjs`)
Lima tes dengan store terenkripsi sementara, direktori/manager dummy, tanpa WhatsApp nyata:
1. direktori gagal sementara lalu siap → reconnect sekali, satu socket;
2. konfigurasi/token ditolak → `configuration_error`, `waits=0`, tanpa retry/pengiriman;
3. direktori tidak siap sampai batas → `not_ready`, tanpa sambungan;
4. pemetaan dilepas saat menunggu dan shutdown → `cancelled`/tidak menyambung;
5. sesi dengan penanda proses sebelumnya → tidak menerima socket kedua.

## Bukti verifikasi lokal

- `tsc -p apps/whatsapp-gateway/tsconfig.json` → `EXIT=0`.
- `node --test --test-name-pattern='direktori|pemetaan dilepas|sesi dengan penanda' test/recovery.test.mjs` (dengan shim WebCrypto karena Node lingkungan `v18.19.1`) → `tests 12 / pass 6 / fail 0 / skipped 6` — keenam tes baru lulus; tes lama yang tidak cocok pola dilewati.
- `test/branch-directory.test.mjs` → 1 lulus, 2 gagal karena `ERR_REQUIRE_ESM` (`cookie`/`light-my-request` pada `app.inject` di Node 18), bukan kegagalan logika kode baru.
- `docker compose -f docker-compose.staging.yml -f docker-compose.gateway-staging.yml config --no-env-resolution` pada salinan file dengan env dummy → `CONFIG_EXIT=0`; gabungan menampilkan `condition: service_healthy`, healthcheck backend, `network_mode: service:backend-staging`, dan flag eksperimental `1`.
- Parsing YAML `ci.yml` di VM → `CI YAML OK`.
- `git diff --check` → bersih.
- Push berhasil (`gh auth setup-git` dengan `GH_CONFIG_DIR` ke konfigurasi pemilik), PR #210 dibuat sebagai draft. Checks pada head saat pemeriksaan: `changes`, `Dependency review`, `Deteksi perubahan dependensi` → `success`; `Verify`, `CodeQL`, `Build and smoke test gateway image` masih `in_progress`; `pnpm audit` → `skipped`. Status `skipped` bukan bukti lulus dan belum ada keputusan merge.

## Batas dan gerbang

- PR sengaja **draft**. Membuat PR dan menjalankan tes terisolasi **bukan** izin deploy. Merge ke `staging` dapat memicu deploy otomatis dengan recreate, reconnect, dan pemrosesan antrean; itu memerlukan persetujuan operasional eksplisit.
- Tidak ada migrasi baru, pairing, pengiriman pesan uji, penghapusan data, atau perubahan produksi dalam PR ini. Notifikasi staf tetap push-only; posisi utama/cadangan tidak diubah.
- Suite gateway lengkap belum dijalankan pada Node 22; hasil lokal Node 18 tidak layak dijadikan gerbang. Audit Security pasca-PR #209 (5 advisory, 3 high) ditangani terpisah, bukan dengan mengubah basis audit.
- Rollback memakai image lama dan kedua file Compose; pelaksanaannya tetap memerlukan persetujuan tersendiri.
