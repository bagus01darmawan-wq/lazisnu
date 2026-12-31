---
trigger: manual
---

# Rule: Environment Variables
# Scope: Semua agent — referensi saat membuat config, Dockerfile, atau CI/CD

Sumber kebenaran nama variabel adalah kode yang membacanya (mis.
`apps/backend/src/config/env.ts` untuk backend), bukan berkas aturan ini.
Bila daftar di sini berbeda dari kode atau dari `.env.example` aplikasi
terkait, ikuti kode dan perbarui dokumen ini.

---

## ⚠️ Aturan Keamanan

```
DILARANG commit file .env ke git.
File .env sudah ada di .gitignore — pastikan tidak dihapus dari .gitignore.

Yang boleh di-commit: .env.example (tanpa nilai asli, hanya key dan komentar)
Yang TIDAK boleh di-commit: .env, .env.local, .env.production, .env.staging
```

---

## apps/backend/.env

Nama-nama berikut mengikuti `apps/backend/src/config/env.ts`.

```bash
# ── App Config ───────────────────────────────────────────────────
NODE_ENV=development
# nilai: development | staging | production | test
PORT=3001

# ── Database ─────────────────────────────────────────────────────
DATABASE_URL=postgresql://pengguna:sandi@localhost:5432/lazisnu_db

# ── Redis ────────────────────────────────────────────────────────
REDIS_URL=redis://localhost:6379
# Opsional di skema env; dibutuhkan fitur antrean/worker.

# ── JWT ──────────────────────────────────────────────────────────
JWT_ACCESS_SECRET=ganti_dengan_random_string_min_64_karakter
JWT_REFRESH_SECRET=ganti_dengan_random_string_lain_min_64_karakter
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=365d
JWT_REFRESH_TTL_PETUGAS=365d
# JANGAN gunakan secret yang sama untuk access dan refresh.
# Nama lama JWT_ACCESS_EXPIRY/JWT_REFRESH_EXPIRY sudah tidak dipakai.
# JWT_SECRET dan JWT_EXPIRES_IN masih diterima kode sebagai jalur
# deprecated — jangan dipakai untuk konfigurasi baru.

# ── CORS & API ───────────────────────────────────────────────────
CORS_ORIGINS=*
API_BASE_URL=http://localhost:3001

# ── WhatsApp (gateway Baileys, satu-satunya jalur) ───────────────
# Keputusan pemilik 29 Des 2026 (D-32): hanya gateway Baileys self-hosted
# (apps/whatsapp-gateway) yang dipakai. Provider Fonnte dan Meta Graph
# sudah dihapus sampai ke akar dari kode di Batch 13; variabel provider
# lama (WA_PROVIDER, WA_BUSINESS_API_URL, WA_PHONE_NUMBER_ID,
# WA_ACCESS_TOKEN, WA_TEMPLATE_*) tidak dibaca lagi oleh env.ts dan
# jangan dipakai untuk konfigurasi baru. Bersihkan dan cabut token lama
# di luar repo setelah rollout.
# WA_GATEWAY_QUEUE_URL=http://localhost:3100
# WA_GATEWAY_QUEUE_TOKEN=
# URL dan token antrean wajib diisi berpasangan (keduanya atau tidak sama
# sekali); token 43 karakter base64url, yang sama diisi di sisi gateway
# (apps/whatsapp-gateway/.env.example). Contoh dikomentari agar salinan
# langsung lolos validasi env — cerminan apps/backend/.env.example.
WA_GATEWAY_DIRECTORY_TOKEN=
# Token direktori ranting opsional (kosong = nonaktif); pasangan di sisi
# gateway adalah WA_GATEWAY_DIRECTORY_URL + WA_GATEWAY_DIRECTORY_TOKEN.
WA_MONITOR_RETENTION_ENABLED=false
WHATSAPP_WORKER_ENABLED=
# Kosong = worker WhatsApp nyala hanya di luar development.

# ── Internal ─────────────────────────────────────────────────────
INTERNAL_API_KEY=ganti_dengan_kunci_internal

# ── Cloudflare R2 ────────────────────────────────────────────────
R2_ACCOUNT_ID=isi_dari_cloudflare_dashboard
R2_ACCESS_KEY_ID=isi_dari_cloudflare_dashboard
R2_SECRET_ACCESS_KEY=isi_dari_cloudflare_dashboard
R2_BUCKET_NAME=lazisnu-qr-pdf
# Nama lama CLOUDFLARE_R2_* sudah tidak dipakai kode.

# ── Firebase (untuk FCM push notification) ───────────────────────
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
# Private key dari Firebase Admin SDK service account JSON.

# ── Web Push (VAPID, opsional) ───────────────────────────────────
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=
# Public dan private key wajib diisi berpasangan.

# ── Error Monitoring (Rollbar) ───────────────────────────────────
ROLLBAR_ACCESS_TOKEN=
```

Catatan: `apps/backend/.env.example` belum memuat semua nama di atas
(mis. `R2_*` dan `WA_GATEWAY_*`); bila ragu, `env.ts` yang menang.

---

## Konfigurasi build-time apps/mobile

```bash
# ── API ───────────────────────────────────────────────────────────
API_URL=http://10.0.2.2:3001
# API_URL di-inline oleh Babel ketika Metro/build berjalan.
# Untuk staging jalankan `pnpm start:mobile:staging` dari root repo.
# Development: http://10.0.2.2:3001 (alias localhost di emulator AVD)
# Staging: https://staging-api.lazisnu.site
# Production: https://api.lazisnu.site
```

Google Play Integrity belum terimplementasi; tidak ada secret Play
Integrity yang perlu (atau boleh) ditaruh di konfigurasi build mobile.

---

## apps/web/.env.local

```bash
# ── API ───────────────────────────────────────────────────────────
NEXT_PUBLIC_API_URL=http://localhost:3001
# NEXT_PUBLIC_ prefix agar bisa diakses di client-side component
# Staging: https://staging-api.lazisnu.site
# Production: https://api.lazisnu.site

API_URL=http://localhost:3001
# Tanpa NEXT_PUBLIC_ — hanya untuk server-side fetch (Server Components)
# Ini bisa berbeda dengan NEXT_PUBLIC_API_URL di production (internal network)

# ── App ───────────────────────────────────────────────────────────
NEXT_PUBLIC_APP_NAME=Lazisnu Infaq System
```

Variabel web lain (Sentry, Firebase client) mengikuti
`apps/web/.env.example`; jangan menyalin daftarnya ke sini.

---

## apps/pwa (server.mjs)

Contoh lengkap: `apps/pwa/.env.example`. Variabel dibaca
`apps/pwa/server.mjs` saat runtime, bukan di-inline ke bundle.

```bash
PORT=4173
PWA_HOST=127.0.0.1
PWA_ORIGIN=http://127.0.0.1:4173
PWA_REQUIRE_HTTPS=0
PWA_REVISION=
LAZISNU_API_URL=http://127.0.0.1:3001
# LAZISNU_API_URL wajib: origin backend yang diproksi server PWA.
```

---

## apps/whatsapp-gateway (gateway Baileys)

Contoh lengkap: `apps/whatsapp-gateway/.env.example`. Variabel dibaca
`apps/whatsapp-gateway/src/index.ts` (dan skrip dashboard/exporter).

```bash
WA_SESSION_DIR=/data/sessions
WA_SESSION_KEY=
# Kunci sesi: base64 dari 32 byte acak. Jangan commit nilai asli.
WA_GATEWAY_TOKEN=
WA_GATEWAY_PORT=3100
WA_GATEWAY_QUEUE_TOKEN=
# Sama dengan WA_GATEWAY_QUEUE_TOKEN di backend.
WA_GATEWAY_DIRECTORY_URL=
WA_GATEWAY_DIRECTORY_TOKEN=
# URL dan token direktori wajib berpasangan; token sama dengan
# WA_GATEWAY_DIRECTORY_TOKEN di backend.
WA_GATEWAY_EXPERIMENTAL_SOCKET=0
WA_GATEWAY_AUTO_RECOVER=0
WA_GATEWAY_MONITOR_ENV=
# staging | production, bila monitoring dipakai.
WA_DASHBOARD_PORT=
WA_DASHBOARD_DIR=
WA_DASHBOARD_KEY=
# Dashboard opsional: ketiga variabel wajib diisi bersama atau tidak
# sama sekali; WA_DASHBOARD_KEY base64 32 byte, berbeda dari
# WA_SESSION_KEY.
```

---

## Perbedaan Environment per Stage

| Variable | Development | Staging | Production |
|---|---|---|---|
| `DATABASE_URL` | PostgreSQL lokal | PostgreSQL staging | PostgreSQL production |
| `NODE_ENV` | development | staging | production |
| `API_URL` | 10.0.2.2:3001 | `staging-api.lazisnu.site` | `api.lazisnu.site` |
| `WA_GATEWAY_QUEUE_TOKEN` | Token lokal/dev | Token staging | Token production |

---

## Cara Generate Secret yang Aman

```bash
# Di terminal WSL2 atau Linux:
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"

# Gunakan output berbeda untuk setiap secret:
# JWT_ACCESS_SECRET, JWT_REFRESH_SECRET
# JANGAN pakai string pendek atau mudah ditebak
```

---

*Lazisnu Infaq Collection System — rules/09-environment-variables.md*
