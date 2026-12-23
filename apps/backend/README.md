# LAZISNU Backend API (`lazisnu-backend`)

Backend API dan worker antrean untuk sistem pengumpulan infak kaleng **LAZISNU Collector**. Layanan ini menangani autentikasi, otorisasi berbasis peran dan wilayah, manajemen kaleng dan penugasan, sinkronisasi penjemputan offline/online, alur setoran beserta pembuatan PDF Berita Acara (BA), push notification staf (FCM), serta antrean bukti penjemputan ke WhatsApp pemilik melalui gateway.

## Daftar isi

- [Arsitektur dan alur request](#arsitektur-dan-alur-request)
- [Tech stack](#tech-stack)
- [Struktur direktori](#struktur-direktori)
- [Peran, autentikasi, dan otorisasi](#peran-autentikasi-dan-otorisasi)
- [Peta endpoint](#peta-endpoint)
- [Database, migrasi, dan zona waktu](#database-migrasi-dan-zona-waktu)
- [Worker dan integrasi eksternal](#worker-dan-integrasi-eksternal)
- [Variabel lingkungan](#variabel-lingkungan)
- [Menjalankan secara lokal](#menjalankan-secara-lokal)
- [Skrip dan pengujian](#skrip-dan-pengujian)
- [Docker dan produksi](#docker-dan-produksi)
- [Dokumentasi terkait](#dokumentasi-terkait)

## Arsitektur dan alur request

Backend memiliki dua entrypoint dari build yang sama:

- [`src/index.ts`](src/index.ts): server HTTP Fastify (`buildApp()` di [`src/app.ts`](src/app.ts)). Pada mode selain `development`, worker WhatsApp juga dijalankan di proses ini kecuali dimatikan lewat `WHATSAPP_WORKER_ENABLED=false`.
- [`src/worker.ts`](src/worker.ts): proses worker BullMQ terpisah untuk antrean WhatsApp. Di Docker Compose ([`docker-compose.yml`](../../docker-compose.yml) dan [`docker-compose.blue-green.yml`](../../docker-compose.blue-green.yml)), API dan worker dijalankan sebagai dua container terpisah dari image yang sama.

Urutan mekanisme lintas-request di [`src/app.ts`](src/app.ts):

1. **Trust proxy**: hanya mempercayai `X-Forwarded-For` dari jaringan Docker internal `172.18.0.0/16` agar `req.ip` tidak bisa dipalsukan dari loopback host.
2. **Correlation ID** (`onRequest`): [`correlationIdHook`](src/middleware/correlationId.ts) membaca/membuat `x-request-id` dan memantulkannya di response header.
3. **JSON body parser khusus**: body kosong dengan `Content-Type: application/json` diperlakukan sebagai `{}` (untuk kompatibilitas `POST` tanpa body dari klien mobile), sementara JSON rusak tetap ditolak `400`.
4. **CORS**: di `production` dibatasi ke `CORS_ORIGINS`; metode eksplisit `GET, HEAD, PUT, PATCH, POST, DELETE`.
5. **JWT**: `@fastify/jwt` dengan verifikasi algoritma `HS256` wajib (`verify.algorithms: ['HS256']`).
6. **Rate limit & pemutus arus**: batas per-IP **200 req/menit** (`@fastify/rate-limit`), diikuti system circuit breaker global **3.000 req/menit** ([`systemBreaker.ts`](src/utils/systemBreaker.ts)).
7. **Swagger UI**: aktif hanya di luar `production` dan `test` pada `/docs`.
8. **Hook `onResponse`**: pencatatan audit ([`auditLogger`](src/middleware/audit-logger.ts)) serta observasi metrik Prometheus (`http_request_duration_ms`, `http_requests_total`) dengan template route untuk mencegah cardinality explosion.
9. **Error handler terpusat**: memetakan `AppError`, `ZodError`, error validasi Fastify, `SyntaxError` JSON, `429` rate limit, error JWT, serta error constraint PostgreSQL ([`dbErrorMessages.ts`](src/utils/dbErrorMessages.ts)) ke respons JSON seragam `{ success: false, error: { code, message, ... } }`. Error tak dikenal dilaporkan ke Rollbar (jika dikonfigurasi) dan dijawab `500 INTERNAL_ERROR`.

```mermaid
flowchart LR
    Client["APK Android / PWA / Web Dashboard"] --> API["Fastify API (src/index.ts)"]
    Gateway["WhatsApp Gateway"] <-->|"/v1/internal/whatsapp-gateway (loopback)"| API
    Scheduler["Cron / Scheduler"] -->|"/v1/scheduler (x-internal-api-key)"| API
    API --> PG[(PostgreSQL · Drizzle ORM)]
    API --> Redis[(Redis · BullMQ & sesi)]
    API --> R2["Cloudflare R2 (BA & QR PDF)"]
    API --> FCM["Firebase Cloud Messaging (staf)"]
    Redis --> Worker["WhatsApp Worker (src/worker.ts)"]
    Worker --> Gateway
```

## Tech stack

| Bagian | Teknologi |
| --- | --- |
| Runtime & bahasa | Node.js `>=22` (`package.json`), Docker/CI memakai **Node.js 24**; TypeScript 5.4 (`moduleResolution: NodeNext`) |
| HTTP framework | Fastify 5 (`@fastify/cors`, `@fastify/jwt`, `@fastify/rate-limit`, `@fastify/swagger`, `@fastify/swagger-ui`) |
| Validasi | Zod 4 |
| Database & ORM | PostgreSQL (`postgres` / `postgres.js`), Drizzle ORM 0.45, `drizzle-kit` |
| Antrean & cache | Redis (`ioredis`), BullMQ 6 (`ioredis-mock` fallback di non-produksi bila `REDIS_URL` kosong) |
| Dokumen & QR | `pdf-lib`, `@pdf-lib/fontkit`, `qrcode` |
| Storage | Cloudflare R2 via `@aws-sdk/client-s3` & `@aws-sdk/s3-request-presigner` |
| Notifikasi & observability | Firebase Admin SDK (FCM modular API), Pino, `prom-client`, Rollbar |
| Paket bersama | `@lazisnu/shared-types` (`workspace` lokal `../../packages/shared-types`) |
| Pengujian | Jest 30, `ts-jest`, Supertest |

## Struktur direktori

```text
apps/backend/
├── Dockerfile              # Multi-stage build (base/build/runner, Node 24-alpine, TZ=Asia/Jakarta)
├── drizzle.config.ts       # Konfigurasi drizzle-kit (DIRECT_URL || DATABASE_URL)
├── jest.config.js          # Konfigurasi Jest (ts-jest, NodeNext .js mapper, forceExit)
├── package.json            # Nama paket workspace: lazisnu-backend
├── tsconfig.json
├── .env.example
├── scripts/                # Utilitas DB & operasional (reset DB test, cek orphan migrasi, cek/perbaiki nomor HP, SQL rekonsiliasi)
└── src/
    ├── index.ts            # Entrypoint server HTTP (+ worker opsional)
    ├── worker.ts           # Entrypoint worker WhatsApp mandiri
    ├── app.ts              # Perakitan instance Fastify, plugin, hook, error handler, dan registrasi route
    ├── assets/
    │   ├── fonts/          # Font Calibri untuk render PDF BA
    │   └── templates/      # Template kop PDF BA (ba-template-mwc.pdf)
    ├── config/             # env.ts (validasi Zod), database.ts, redis.ts, logger.ts, rollbar.ts
    ├── database/
    │   ├── schema.ts       # 24 tabel & 15 enum PostgreSQL
    │   ├── migrations/     # 37 file SQL migrasi + meta/_journal.json
    │   ├── migrate-cli.ts  # Migrator produksi memakai drizzle-orm (tanpa drizzle-kit)
    │   ├── seed.ts         # Data awal kecamatan, ranting, admin, dan petugas contoh
    │   ├── reset.ts
    │   └── fixtures/
    ├── middleware/         # auth.ts, ownership.ts, audit-logger.ts, correlationId.ts
    ├── routes/
    │   ├── auth.ts
    │   ├── bendahara.ts
    │   ├── health.ts
    │   ├── metrics.ts
    │   ├── scheduler.ts
    │   ├── verify.ts
    │   ├── whatsappGatewayDirectory.ts
    │   ├── admin/          # 19 sub-modul route admin
    │   └── mobile/         # 8 sub-modul route mobile (+ mobileRelease.json)
    ├── services/           # Logika bisnis (assignment, collection, cosign, BA PDF, period, WA, FCM, R2, dll.)
    ├── workers/            # whatsapp.worker.ts
    └── utils/              # AppError, errorCatalog, operationalTimeZone, phone, qr, scope, systemBreaker, dll.
```

## Peran, autentikasi, dan otorisasi

Backend mengenali 5 peran (`user_role` di [`schema.ts`](src/database/schema.ts)):

| Peran | Cakupan utama |
| --- | --- |
| `ADMIN_KECAMATAN` | Pengelolaan tingkat kecamatan (cabang/ranting, dukuh, akun pengguna, backup, log/retry WA kecamatan, laporan MWC). |
| `ADMIN_RANTING` | Operasional ranting (kaleng, petugas, penugasan, proposal kondisi, setoran ranting, dashboard ranting). |
| `PETUGAS` | Pengumpulan lapangan (daftar tugas, scan QR, penjemputan/kunjungan, sinkronisasi offline, setoran PPK). |
| `STAF_PENGUMPULAN` | Persiapan jadwal/draft periode dan pemantauan dalam scope ranting (tanpa kewenangan FINAL/kunci/ubah nominal). |
| `STAF_KEUANGAN` | Penanganan setoran/keuangan, co-sign/tanda tangan kedua, dan unduh PDF BA dalam scope ranting (tanpa ubah nominal). |

Mekanisme keamanan utama:

- **Dual token JWT**: access token (`JWT_ACCESS_SECRET`, default `15m`) dan refresh token (`JWT_REFRESH_SECRET`, default `365d` termasuk `JWT_REFRESH_TTL_PETUGAS`), keduanya membawa `did` (device ID) dan refresh token membawa `jti` untuk manajemen sesi di `/v1/auth/sessions`.
- **Verifikasi akun aktif**: middleware [`authenticate`](src/middleware/auth.ts) selalu mengecek keberadaan dan `isActive` user di database untuk setiap request terproteksi.
- **Ownership guard**: [`ownership.ts`](src/middleware/ownership.ts) menyediakan `assertBranchAccess`, `assertDistrictAccess`, `assertCollectionAccess`, dan `assertDukuhAccess` untuk menegakkan isolasi wilayah/kepemilikan data dan melempar `FORBIDDEN_SCOPE` bila dilanggar.
- **Audit log**: [`auditLogger`](src/middleware/audit-logger.ts) mencatat event keamanan (`401` → `AUTH_FAILED`, `403 FORBIDDEN_SCOPE` → `OWNERSHIP_DENIED`) dan mutasi sukses (`POST`/`PUT`/`PATCH`/`DELETE`) oleh user terautentikasi ke tabel `activity_logs`.
- **Redaksi log**: Pino dan Fastify menyensor field sensitif (`authorization`, `password`, `otp`, `token`, `accessToken`, `refreshToken`).

## Peta endpoint

Dokumentasi kontrak lengkap ada di [`docs/API_DOCUMENTATION.md`](../../docs/API_DOCUMENTATION.md) serta Swagger UI `/docs` pada mode non-produksi/non-test.

| Prefix / Path | Autentikasi | Keterangan |
| --- | --- | --- |
| `GET /health/live`, `GET /health` | Publik | Liveness check (selalu `200` bila proses hidup). |
| `GET /health/ready` | Publik | Readiness check: ping PostgreSQL (`SELECT 1`) dan Redis (`PING`); mengembalikan `503` jika salah satu gagal. |
| `GET /metrics` | Publik (internal) | Endpoint Prometheus (`prom-client` default metrics + metrik HTTP). |
| `GET /docs` | Non-prod & non-test | Swagger UI OpenAPI. |
| `/v1/auth/*` | Campuran | `/login`, `/request-otp`, `/verify-otp`, `/refresh`, `/logout`, `/me`, `/password/status`, `/password`, `/sessions`, `/sessions/:id`. |
| `GET /v1/mobile/version` | Publik | Info rilis APK Android dari [`mobileRelease.json`](src/routes/mobile/mobileRelease.json). |
| `GET /v1/verify/ba` | Publik (30 req/menit) | Verifikasi QR Berita Acara. Selalu mengembalikan `200 { valid: boolean }` tanpa membocorkan data nominal atau identitas. |
| `/v1/mobile/*` | Bearer JWT | Dashboard, konteks periode, daftar tugas, scan QR, ensure-assignment, skip/reopen, kunjungan (`visits`, `visits-filled`), penjemputan, koreksi (`visits/:id/correct`), resubmit, kontak WhatsApp pemilik, sinkronisasi batch offline (`/collections/batch`, `/sync/status`), setoran & co-sign (`/submissions/*`), BA & PDF, device token FCM, ringkasan staf & inbox keuangan. |
| `/v1/admin/*` | Bearer JWT | 19 sub-modul: `dashboard`, `district` (cabang/ranting), `dukuhs`, `cans`, `canProposals`, `officers`, `assignments`, `periodContext`, `periodDrafts`, `branchSubmissions`, `kunciPeriode`, `signatures`, `incidents` (`emergency-aggregates`, `collections/manual`), `laporanMwc`, `productivity`, `userAccounts`, `wa` (monitor/missing/failed/summary), `audit`, `backup`. |
| `/v1/bendahara/*` | Bearer JWT (`ADMIN_KECAMATAN`, `ADMIN_RANTING`) | Dashboard bendahara, daftar/detail/export koleksi, tracker resubmit, ringkasan dan statistik laporan. |
| `/v1/scheduler/*` | Header `x-internal-api-key` | Fallback/cron internal: `POST /generate-tasks`, `POST /prepare-draft`, `POST /calculate-summaries`, `GET /stats`, `POST /notifikasi-sapu`, `POST /cleanup-qr-pdfs`, `POST /rekonsiliasi-whatsapp`, `POST /retensi-whatsapp`. |
| `/v1/internal/whatsapp-gateway/*` | Loopback + Bearer `WA_GATEWAY_DIRECTORY_TOKEN` | Integrasi internal gateway: `GET /branches`, `POST /recipient-eligibility`, `POST /history-sync`. Header forwarded diabaikan dan peer langsung wajib loopback. |

## Database, migrasi, dan zona waktu

Skema Drizzle berada di [`src/database/schema.ts`](src/database/schema.ts) dengan **24 tabel** dan **15 enum** PostgreSQL:

- **Wilayah & akun**: `districts`, `branches` (`RANTING` / `PROGRAM_MWC`), `dukuhs`, `users`, `officers`, `user_sessions`.
- **Kaleng & operasional lapangan**: `cans`, `period_can_tasks`, `assignments`, `collections`, `can_condition_proposals`, `can_visits`, `can_state_history`.
- **Periode & draft penugasan**: `period_calendar`, `period_drafts`, `period_draft_items`, `collection_summaries`.
- **Setoran, Berita Acara & laporan darurat**: `ppk_submissions`, `branch_submissions`, `ppk_emergency_aggregates`, `ba_counters`, `ba_pdf_archives`.
- **Notifikasi & audit**: `notifications`, `activity_logs`.

Hal penting terkait database:

- **Migrasi**: terdapat **37 file SQL** di [`src/database/migrations/`](src/database/migrations/) yang dilacak oleh `meta/_journal.json`. Jalankan `pnpm --filter lazisnu-backend db:check-orphans` untuk memastikan tidak ada file SQL orphan yang belum terdaftar di journal.
- **Migrasi produksi**: image produksi di-install dengan `pnpm install --prod` tanpa `drizzle-kit`, sehingga migrasi dijalankan via [`src/database/migrate-cli.ts`](src/database/migrate-cli.ts) (`pnpm --filter lazisnu-backend db:migrate:prod` atau `node apps/backend/dist/database/migrate-cli.js`).
- **Supavisor / Supabase Pooler**: [`drizzle.config.ts`](drizzle.config.ts) dan `migrate-cli.ts` memprioritaskan `DIRECT_URL` sebelum `DATABASE_URL` karena transaction pooler (port `6543`) tidak mendukung prepared statements migrator. Pada runtime, [`src/config/database.ts`](src/config/database.ts) menggunakan pool `max: 20` dan otomatis menambahkan `prepare: false` saat mendeteksi URL `*.pooler.supabase.com:6543`.
- **Pengaman DB test**: [`scripts/db-sync-test.sh`](scripts/db-sync-test.sh) menolak berjalan bila `DATABASE_URL` di `.env.test` tidak mengandung `lazisnu_test`, dan memaksa `DIRECT_URL=$DATABASE_URL` agar migrasi lokal tidak pernah menyentuh produksi.
- **Zona waktu operasional (`Asia/Jakarta`)**: kolom timestamp memakai `timestamp without time zone` dan batas periode dihitung melalui [`operationalTimeZone.ts`](src/utils/operationalTimeZone.ts). Server/container **dan** sesi PostgreSQL (`SHOW timezone`) harus sama-sama selaras dengan `Asia/Jakarta`. Lihat [checklist verifikasi TZ](../../docs/implementation/C1-T12-CHECKLIST-VERIFIKASI-TZ-DEPLOY-2026-09-20.md).

## Worker dan integrasi eksternal

- **Antrean WhatsApp (`whatsapp-notifications`)**: didefinisikan di [`src/services/queues.ts`](src/services/queues.ts) dengan retry eksponensial (`10` percobaan, delay awal `3s` hingga ~25,5 menit total) dan `jobId` idempoten `collection-<collectionId>`.
- **Perilaku worker dev vs staging/prod**: [`src/config/env.ts`](src/config/env.ts) mematikan worker secara default saat `NODE_ENV=development` agar polling BullMQ tidak menguras kuota Redis berbatas (mis. Upstash). Set `WHATSAPP_WORKER_ENABLED=true` jika ingin menguji pemrosesan antrean di lokal.
- **Pengiriman lewat gateway vs provider langsung**: pada [`whatsapp.worker.ts`](src/workers/whatsapp.worker.ts), bila `WA_GATEWAY_QUEUE_URL` dan `WA_GATEWAY_QUEUE_TOKEN` aktif, worker mengirim job ke gateway (`POST /v1/branches/:branchId/jobs`) dengan `request_id` deterministik dan batas waktu `expires_at`. Status `202` hanya berarti job diterima gateway, bukan bukti pesan terkirim. Di `staging`/`production`, jalur provider langsung (`fonnte`/`meta`) dinonaktifkan. Job lama bernama `send-text` dilewati karena notifikasi staf bersifat push-only.
- **Firebase Cloud Messaging (FCM)**: [`src/services/fcm.ts`](src/services/fcm.ts) memakai API modular `firebase-admin/app` dan `firebase-admin/messaging` secara lazy untuk push notification staf Android.
- **Cloudflare R2**: [`src/services/r2.ts`](src/services/r2.ts) menyimpan berkas secara privat (`CacheControl: private` untuk TTD/BA). PDF Berita Acara dibuat secara *lazy* saat diunduh ([`baPdfService.ts`](src/services/baPdfService.ts)) menggunakan snapshot submission, dengan dua hash terpisah (`pdf_hash` SHA-256 berkas PDF dan `baContentHash` isi kanonis untuk QR). Penyapu `POST /v1/scheduler/cleanup-qr-pdfs` hanya membersihkan prefix `qr-pdfs/`, tidak pernah menyentuh `ba-pdfs/`.
- **Rollbar**: bersifat opsional; inisialisasi dilewati jika `ROLLBAR_ACCESS_TOKEN` tidak diset.

## Variabel lingkungan

Salin [`.env.example`](.env.example) ke `.env` dan sesuaikan nilainya. Skema validasi ada di [`src/config/env.ts`](src/config/env.ts).

| Variabel | Wajib | Default / Catatan |
| --- | --- | --- |
| `NODE_ENV` | Tidak | `development` (`development` \| `staging` \| `production` \| `test`) |
| `PORT` | Tidak | `3001` di `env.ts` & Dockerfile (catatan: `.env.example` masih menuliskan `3000`) |
| `DATABASE_URL` | Ya | URL PostgreSQL valid |
| `DIRECT_URL` | Tidak | Diprioritaskan oleh `drizzle.config.ts` & `migrate-cli.ts` untuk migrasi langsung (bypass pooler) |
| `REDIS_URL` | Wajib di prod | Opsional di dev/staging (fallback ke `ioredis-mock`); `production` berhenti jika kosong |
| `JWT_SECRET` | Ya | Min. 32 karakter (masih divalidasi wajib oleh Zod meski ditandai deprecated) |
| `JWT_ACCESS_SECRET` | Ya | Min. 32 karakter |
| `JWT_REFRESH_SECRET` | Ya | Min. 32 karakter |
| `JWT_EXPIRES_IN` | Tidak | `7d` |
| `JWT_ACCESS_TTL` | Tidak | `15m` |
| `JWT_REFRESH_TTL` | Tidak | `365d` |
| `JWT_REFRESH_TTL_PETUGAS` | Tidak | `365d` |
| `CORS_ORIGINS` | Tidak | `*` (daftar dipisah koma; ditegakkan saat `production`) |
| `API_BASE_URL` | Tidak | `http://localhost:3001` di `env.ts` (`.env.example`: `http://localhost:3000`) |
| `OPERATIONAL_TIMEZONE` | Tidak | `Asia/Jakarta` (dibaca langsung di `operationalTimeZone.ts`) |
| `WHATSAPP_WORKER_ENABLED` | Tidak | Kosong = aktif hanya di luar `development` |
| `WA_PROVIDER` | Tidak | `meta` (`meta` \| `fonnte`); hanya dipakai untuk jalur non-gateway di dev/test |
| `WA_BUSINESS_API_URL`, `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN` | Tidak | Kredensial provider langsung (`fonnte` tidak butuh `WA_PHONE_NUMBER_ID`) |
| `WA_GATEWAY_QUEUE_URL`, `WA_GATEWAY_QUEUE_TOKEN` | Berpasangan | Harus diset bersama atau dikosongkan bersama; token 43 karakter base64url (`[A-Za-z0-9_-]{43}`) |
| `WA_GATEWAY_DIRECTORY_TOKEN` | Tidak | Token terpisah (43 karakter base64url) untuk `/v1/internal/whatsapp-gateway/*` |
| `WA_MONITOR_RETENTION_ENABLED` | Tidak | `false` (retensi riwayat WA bersifat opt-in) |
| `INTERNAL_API_KEY` | Tidak | Kunci header `x-internal-api-key` untuk `/v1/scheduler/*` |
| `FIREBASE_PROJECT_ID`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL` | Tidak | Kredensial FCM; bila kosong, push notification dinonaktifkan |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | Tidak | Kredensial Cloudflare R2; bila kosong, storage dinonaktifkan |
| `ROLLBAR_ACCESS_TOKEN` | Tidak | Opsional untuk error tracking |

## Menjalankan secara lokal

Dari root monorepo (gunakan Node.js 24 seperti CI, pnpm `10.33.2`, PostgreSQL, dan Redis lokal):

```sh
pnpm install --frozen-lockfile
pnpm build:shared
cp apps/backend/.env.example apps/backend/.env
```

Isi minimal `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_ACCESS_SECRET`, dan `JWT_REFRESH_SECRET` (serta `PORT=3001` dan `API_BASE_URL=http://localhost:3001` jika dijalankan bersama `apps/web`).

```sh
# Terapkan migrasi ke database lokal/uji (JANGAN arahkan ke produksi)
pnpm --filter lazisnu-backend db:migrate

# Opsional: isi data awal kecamatan, 5 ranting, admin, dan petugas contoh
pnpm --filter lazisnu-backend seed

# Jalankan server development (hot reload via tsx watch)
pnpm dev:backend
```

Cek cepat:
- Liveness: `http://localhost:3001/health/live`
- Readiness (DB + Redis): `http://localhost:3001/health/ready`
- Dokumentasi interaktif: `http://localhost:3001/docs`

## Skrip dan pengujian

Semua perintah dijalankan dari root dengan `pnpm --filter lazisnu-backend <skrip>` (atau langsung di folder `apps/backend`):

| Skrip | Fungsi |
| --- | --- |
| `dev` / `dev:clean` | Menjalankan `src/index.ts` dengan `tsx watch` (`dev:clean` tanpa cache). |
| `build` | Kompilasi TypeScript (`tsc`) ke `dist/`. |
| `start` | Menjalankan `node dist/index.js`. |
| `lint` / `typecheck` | Pengecekan tipe (`tsc --noEmit`). |
| `test` | Menjalankan Jest (`src/**/*.test.ts` / `*.spec.ts`). |
| `test:unit` | Unit test di `src/(services|middleware|utils)/__tests__` (`--runInBand`, 99 file test). |
| `test:integration` | Integration test di `src/routes/__tests__` (`NODE_ENV=test`, `--runInBand`, 24 file test). |
| `test:all` | Seluruh test suite dengan `NODE_ENV=test --runInBand` (133 file test; mencakup 99 unit, 24 `routes/__tests__`, 4 `routes/admin/__tests__`, dan 6 `routes/mobile/__tests__`). |
| `db:generate` / `generate` | Membuat file migrasi baru dari perubahan `schema.ts`. |
| `db:migrate` | Menjalankan migrasi via `drizzle-kit migrate`. |
| `db:push` / `migrate` | Push skema langsung via `drizzle-kit push`. |
| `db:migrate:prod` | Menjalankan migrasi hasil build (`node dist/database/migrate-cli.js`). |
| `db:check-orphans` | Memastikan semua file `.sql` di `src/database/migrations/` terdaftar di `meta/_journal.json`. |
| `db:reset-test` | Menjalankan `scripts/db-sync-test.sh` untuk drop schema `public` DB test (`lazisnu_test`) lalu apply migrasi. |
| `seed` | Menjalankan `src/database/seed.ts`. |
| `db:cek-nomor` / `db:perbaiki-nomor` | Skrip audit & perbaikan format nomor HP timpang. |

Catatan pengujian:
- Jest otomatis memuat `.env.test` melalui [`src/test-setup.ts`](src/test-setup.ts).
- [`jest.config.js`](jest.config.js) memakai `forceExit: true` agar proses keluar bersih ketika BullMQ/`ioredis` tetap melakukan reconnect loop ke Redis setelah suite selesai (alasan rinci tertulis di komentar konfigurasi).
- Di CI ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)), selain `test:unit` dan `test:integration`, dijalankan juga 3 test kontrak PWA terhadap API mobile:
  ```sh
  pnpm --filter lazisnu-backend exec jest --runInBand --runTestsByPath \
    src/routes/mobile/__tests__/batch-isolation.integration.test.ts \
    src/routes/mobile/__tests__/nonaktif-visit.integration.test.ts \
    src/routes/mobile/__tests__/unified-result.integration.test.ts
  ```

## Docker dan produksi

[`Dockerfile`](Dockerfile) menggunakan multi-stage build berbasis `node:24-alpine` dengan `tzdata` dan `ENV TZ=Asia/Jakarta`:

- Stage `build`: menyalin seluruh monorepo, menjalankan `pnpm install --frozen-lockfile`, membangun `@lazisnu/shared-types`, lalu `lazisnu-backend`.
- Stage `runner`: menyalin hasil build (`dist/`), aset `src/assets` ke `dist/assets`, folder migrasi SQL, `drizzle.config.ts`, `patches/`, lalu memasang dependency produksi (`--prod --filter lazisnu-backend`).
- Port default: `3001`.
- Entrypoint API: `node apps/backend/dist/index.js`
- Entrypoint Worker: `node apps/backend/dist/worker.js`
- Migrasi rilis (tanpa `drizzle-kit`): `node apps/backend/dist/database/migrate-cli.js`

## Dokumentasi terkait

- [README monorepo](../../README.md)
- [Kontrak API](../../docs/API_DOCUMENTATION.md) dan [skema database referensi](../../docs/DATABASE_SCHEMA.sql)
- [README gateway WhatsApp](../whatsapp-gateway/README.md) dan [workflow gateway WhatsApp](../../docs/WORKFLOW-GATEWAY-WHATSAPP.md)
- [Runbook GW-14 staging](../../docs/whatsapp-gateway/RUNBOOK-GW-14-STAGING.md)
- [Rencana perbaikan trustProxy & rate limit](../../docs/rencana-perbaikan-trustproxy-2026-11-01.md)
- [Checklist verifikasi zona waktu deploy](../../docs/implementation/C1-T12-CHECKLIST-VERIFIKASI-TZ-DEPLOY-2026-09-20.md)
