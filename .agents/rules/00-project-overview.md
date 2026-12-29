---
trigger: manual
---

# Rule: Project Overview
# Scope: All agents / all tasks
# Read this file first before other rules files.

---

## Project Identity

**Name**: Lazisnu Infaq Collection System
**Goal**: Digital system for infaq/sodaqoh collection for Lazisnu institution.
**Main Users**: ~100 field officers who collect money from infaq cans/boxes at donor homes.

---

## Three Main Pillars — Never Violate

```
1. IMMUTABLE AUDIT TRAIL
   Collection data must not be deleted or changed; corrections only via
   re-submit (INSERT new record, submit_sequence + 1). Enforcement is
   narrower than the policy: migration 0004_immutable_rule.sql only blocks
   DELETE and UPDATE that changes nominal at the database level — updates
   to other columns are not blocked by that rule. There is no is_latest
   exception (column dropped in migration 0002). The migrate/db:push
   scripts run `drizzle-kit push`, which can skip migration files, so the
   rule's presence in a deployed database is not proven by this repo.
   Detail: 02-arsitektur-database.md / 04-business-rules.md BR-01.

2. WHATSAPP AS EXTERNAL VERIFICATION
   Collection submission with nominal > 0 (BERISI) and an available owner WhatsApp
   recipient triggers a WA notification with the actual nominal via the Baileys
   gateway. KOSONG (nominal internal 0) and non-visit results are recorded in the
   system without sending a WA message to the owner. Verified in
   routes/mobile/collections.ts and services/mobileSyncService.ts.

3. OFFLINE-FIRST (with online exceptions)
   Officers operate in areas without signal, so recording/sync must queue
   offline and sync automatically when connected. Not every operation is
   offline: QR scan validation is an online call (GET /v1/mobile/scan/:qrCode).
```

---

## Core Workflow (Happy Path)

```
Officer opens app
  → Tap can task from list
  → Scan QR code on the can
  → System validates QR (valid can? active assignment? not submitted this period?)
  → Input hasil: BERISI dengan nominal ≥ 1, atau KOSONG tanpa nominal (BR-06)
  → Review & confirm (cannot be cancelled after this)
  → Submit → bila nominal > 0 dan nomor WA penerima tersedia, job WA ke pemilik diantrekan lewat Baileys (KOSONG/nominal 0 tidak mengirim WA)
  → Task marked as completed
```

---

## Compact Tech Stack

| Layer | Technology |
|---|---|
| Mobile (APK) | React Native + TypeScript (Android) |
| PWA Petugas | React + Vite + TypeScript (`apps/pwa`, target iPhone) |
| Web Dashboard | Next.js 16 App Router + TypeScript + Tailwind CSS 4 |
| Backend API | Node.js + Fastify + TypeScript |
| Database | PostgreSQL 16 |
| Cache & Queue | Redis 7 + BullMQ |
| Storage | Cloudflare R2 (QR PDF) |
| Push Notif | Firebase Cloud Messaging |
| WhatsApp | Gateway Baileys self-hosted (`apps/whatsapp-gateway`) — satu-satunya jalur WA; Fonnte/Meta Graph akan dihapus pada batch kode terpisah, jangan tambah pemakaian baru |

---

## Auth & Session Architecture

| Layer | Detail |
|---|---|
| Access Token | JWT, TTL 15 menit, signed with `JWT_ACCESS_SECRET` |
| Refresh Token | JWT, TTL 365 hari (semua role), signed with `JWT_REFRESH_SECRET` |
| Session Model | Multi-device — login ulang di perangkat sama menimpa key lama |
| Revocation | Per-device via Redis key + `revokedAt` di `user_sessions` |
| Redis Fallback (sesi) | Fail-open untuk denylist sesi perangkat (D-30, `services/tokenService.ts`): Redis down/error tidak memutus sesi (hanya warning log); logout hanya karena penolakan bisnis eksplisit (`REFRESH_REVOKED`, `ACCOUNT_DISABLED`, `OFFICER_DISABLED`). Tidak berlaku umum untuk semua fitur Redis: gerbang pembuatan OTP (`otpService.checkGenerationAllowed`) menolak dengan 503 bila perintah Redis error, dan memakai penyimpanan memori lokal bila instance Redis null (sumber `services/otp.ts`). |
| Biometrik Mobile | Opsional — sidik jari sebagai gate ke refresh token di Keystore |
| OTP Login | Dikirim via WhatsApp melalui gateway Baileys (satu-satunya jalur WA; Fonnte/Meta akan dihapus pada batch kode) |
| Blacklist AT | Tidak digunakan — terima window revoke 15 menit (D-07) |

## Container Architecture

| Service | Port | Deskripsi |
|---|---|---|
| `redis` | 6379 | Cache & queue (Redis 7-alpine, `volatile-lru`) |
| `backend` | 3001 | Fastify API server |
| `worker` | — | WhatsApp worker (BullMQ, proses terpisah) |
| `web` | 3000 | Next.js dashboard |
| `nginx` | 80/443 | Reverse proxy + SSL termination |

**Environments (model dua jalur, lihat kontrak di `.github/workflows/ci.yml`):**
- **`staging` = dapur**: jalur integrasi; CI otomatis pada push/PR, deploy ke VM staging manual via workflow_dispatch pada ref `staging` (`docker-compose.staging.yml`, port 4000/4001)
- **`main` = produksi**: hanya menerima merge PR dari `staging` yang sudah dicek dengan status `CI status` hijau; push ke `main` men-deploy produksi otomatis (port 80/443). Tag `v*` memicu rilis APK via `release.yml`, bukan deploy produksi langsung.

**Mobile build** (runner GitHub Actions — EAS dihapus 2026-09-02):
- Tag `v*` → `release.yml`: matriks 2 APK per-ABI (arm64-v8a dan armeabi-v7a; tanpa universal/x86) → R2 `apk.lazisnu.site`
- API origin: fallback `https://api.lazisnu.site` (`apps/mobile/src/services/api.ts`); override lokal via env `API_URL` (emulator AVD: `http://10.0.2.2:3001`)

## User Roles

Sumber kebenaran: enum `UserRole` di `packages/shared-types/src/index.ts` (5 role; `BENDAHARA` dihapus lewat D-11).

| Role | Platform | Access |
|---|---|---|
| `ADMIN_KECAMATAN` | Mobile, PWA, Web | Rekap MWC + dashboard web penuh (all branches) |
| `ADMIN_RANTING` | Mobile, PWA, Web | Rekap ranting + dashboard web wilayahnya sendiri |
| `PETUGAS` | Mobile (APK) + PWA | Tugas jemput, scan, setoran + TTD pertama BA |
| `STAF_PENGUMPULAN` | Mobile + PWA | Persetujuan draf periode |
| `STAF_KEUANGAN` | Mobile + PWA | Tanda tangan kedua BA, laporan + unduh PDF |

Catatan: web hanya punya menu untuk admin; `PETUGAS` dan kedua `STAF_*` diarahkan ke `/dashboard/aplikasi`.

---
*Lazisnu Infaq Collection System — rules/00-project-overview.md*