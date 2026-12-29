---
trigger: manual
---

# Rule: Project Folder Architecture
# Scope: All agents — reference when creating new files or navigating code

---

## Monorepo Structure

Project ini adalah monorepo PNPM. Gunakan struktur aktual berikut sebagai acuan utama saat membuat file baru atau memindahkan kode.

```
lazisnu/                       ← root project
├── apps/
│   ├── mobile/                ← React Native (APK Android) collector app
│   ├── pwa/                   ← React + Vite PWA (target iPhone)
│   ├── web/                   ← Next.js Web Dashboard
│   ├── backend/               ← Fastify API Server
│   └── whatsapp-gateway/      ← Gateway WhatsApp Baileys self-hosted
├── packages/
│   └── shared-types/          ← Shared TypeScript types/API contracts
├── .agents/
│   ├── rules/                 ← Project rules
│   └── skills/                ← Triggered agent skills
├── pnpm-workspace.yaml        ← Workspace: apps/* dan packages/*
├── package.json               ← Root scripts untuk dev/build
└── AGENTS.md                  ← Summary entry point untuk AI
```

Catatan:
- `packages/shared-utils/` belum dianggap package aktif. Buat hanya jika benar-benar ada util lintas app yang dipakai oleh minimal dua app.
- Jangan membuat package baru hanya untuk satu fungsi kecil. Mulai dari lokasi app terkait, lalu ekstrak ke package bersama jika sudah ada kebutuhan nyata.

---

## apps/mobile/ — React Native (APK Android)

```
apps/mobile/src/
├── screens/             ← layar aplikasi petugas
├── navigation/          ← navigator dan route typing
├── roles/               ← pemetaan role (roleMap.ts)
├── services/            ← API calls: auth, collections, tasks, sync, offline/
├── stores/              ← Zustand stores dan MMKV-backed state
├── components/          ← shared UI components mobile
├── signature/           ← tanda tangan BA
├── theme/               ← tema visual
├── config/              ← konfigurasi mobile
├── assets/              ← aset statis
├── hooks/               ← reusable state/data hooks
└── utils/               ← formatRupiah, date helpers, parser, offline helpers
```

Prioritas mobile:
- APK Android (`apps/mobile`); petugas iPhone memakai PWA (`apps/pwa`).
- Offline-first.
- MMKV untuk storage utama.
- Jangan menambahkan kode iOS native; target iPhone ditangani PWA.

---

## apps/web/ — Next.js Dashboard

```
apps/web/src/
├── app/                 ← App Router pages/layouts
├── components/          ← UI dan komponen domain dashboard
├── lib/                 ← API client, auth helpers, utils web
├── hooks/               ← SWR/client-side hooks jika diperlukan
├── store/               ← state web
├── styles/              ← gaya global
└── __tests__/           ← tes web
```

Gunakan `packages/shared-types` untuk kontrak data yang dipakai lintas backend, web, dan mobile. Jangan menduplikasi tipe lintas app di `apps/web`.

---

## apps/backend/ — Fastify API

```
apps/backend/src/
├── routes/              ← endpoint per domain: admin/, mobile/, auth.ts,
│                          laporan.ts, scheduler.ts, verify.ts, health.ts, dll.
│                          (registrasi + prefix di src/app.ts, index.ts per folder)
├── services/            ← business logic (termasuk queues.ts, mobileRoles.ts)
├── database/            ← schema.ts (sumber kebenaran skema), migrations/, seed
├── middleware/          ← auth.ts, ownership.ts, audit-logger.ts, correlationId.ts
├── workers/             ← BullMQ worker WhatsApp (whatsapp.worker.ts)
├── utils/               ← helper backend (errorCatalog.ts, role-scope.ts, scope.ts, dll.)
├── config/              ← environment/config loading (env.ts, database.ts, redis.ts)
├── scripts/             ← skrip backend
└── assets/              ← font/template (mis. PDF BA)
```

Backend pattern:
- Route handler tipis.
- Business logic di service.
- Validasi input di boundary API.
- Queue/worker untuk pekerjaan async seperti WhatsApp.

---

## apps/pwa/ — React + Vite PWA (target iPhone)

```
apps/pwa/
├── src/                 ← berkas datar (tanpa subfolder): main.tsx, auth.tsx,
│                          field-tasks.tsx, approvals.tsx, setoran.tsx,
│                          admin-recap.tsx, scanner.tsx, api.ts, dll.
├── public/              ← aset publik / manifest
├── test/                ← tes PWA
└── e2e/                 ← tes end-to-end
```

Ikuti pola datar yang ada; jangan membuat subfolder baru tanpa kebutuhan nyata.

---

## apps/whatsapp-gateway/ — Gateway Baileys

Satu-satunya jalur WhatsApp (keputusan pemilik 2026-12-29; provider Fonnte
dan Meta Graph sudah dihapus dari kode di Batch 13 — jangan tambah jalur
atau pemakaian baru).

```
apps/whatsapp-gateway/
├── src/                 ← berkas datar: index.ts, app.ts, baileys-transport.ts,
│                          connection-manager.ts, message-queue.ts, dashboard*.ts, dll.
├── test/                ← tes gateway
├── scripts/             ← skrip gateway
└── audit/               ← bahan audit gateway
```

---

## packages/shared-types

Gunakan untuk:
- API request/response yang dipakai lebih dari satu app.
- enum/domain type lintas app.
- kontrak data yang harus konsisten antara backend, web, dan mobile.

Jangan gunakan untuk:
- state UI lokal;
- tipe form yang hanya ada di satu halaman;
- tipe internal database yang tidak keluar dari backend.

---

## Rule Penamaan File Baru

Sebelum membuat file baru, agent harus menjawab:

1. File ini milik app mana?
2. Apakah dipakai lintas app?
3. Apakah ini UI, service, route, hook, type, atau utility?
4. Apakah sudah ada folder sejenis?
5. Apakah perubahan ini perlu update shared types atau dokumentasi?

---

*Lazisnu Infaq Collection System — rules/01-arsitektur-folder.md*
