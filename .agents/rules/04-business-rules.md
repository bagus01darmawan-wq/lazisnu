---
trigger: manual
---

# Rule: Critical Business Rules
# Scope: All agents — READ THIS before writing any logic touching collections, QR, WA, or roles

---

## BR-01: Immutable Collections (policy vs enforcement)

```
POLICY (must hold in all code):
  FORBIDDEN:
    DELETE FROM collections WHERE ...
    UPDATE collections SET nominal = ...
    UPDATE collections SET officer_id = ...   (or other transaction identity)

  Corrections only via re-submit: INSERT a new record with
  submit_sequence + 1. There is NO is_latest exception — that column was
  dropped in migration 0002_great_virginia_dare.sql.

DATABASE ENFORCEMENT (narrower — do not overclaim):
  Migration 0004_immutable_rule.sql only blocks DELETE and UPDATE that
  changes nominal (PostgreSQL RULE ... DO INSTEAD NOTHING). Updates to
  other columns pass the database rule and are forbidden by policy only.
  The backend `migrate`/`db:push` scripts run `drizzle-kit push`, which can
  skip migration files, so the rule's presence in a deployed database is
  not proven by this repo. Strengthening the fence is deferred
  (owner decision 2026-12-29).

REASON: Collection data is financial proof that must be fully auditable.
```

---

## BR-02: QR Code — Authenticated Exact Match

Validasi scan adalah panggilan online: `GET /v1/mobile/scan/:qrCode`.
Jangan menyalin urutan validasi dari dokumen ini — sumber kebenarannya
handler scan di `apps/backend/src/routes/mobile/tasks.ts` dan klasifikasi
di `apps/backend/src/services/scanClassification.ts`. Ringkasan perilaku
aktual handler tersebut:

```
1. Akun harus petugas (user.officerId ada)     → jika tidak: 403 FORBIDDEN
2. Format qr_code valid (tanpa trim/konversi)  → jika tidak: 400 QR_INVALID
3. Kaleng ditemukan                            → jika tidak: 404 CAN_NOT_FOUND
4. Kaleng aktif                                → DIKEMBALIKAN: 400 CAN_RETURNED,
                                                 nonaktif lain: 400 QR_INVALID
5. Klasifikasi assignment MILIK petugas ini (lintas periode):
     bukan tugasnya        → 403 QR_NOT_ASSIGNED
     tugas periode lain    → 409 QR_WRONG_PERIOD
     periode terkunci      → 409 QR_PERIOD_CLOSED
     sudah terkumpul       → 409 QR_ALREADY_SUBMITTED
6. Lolos → detail tugas berbentuk assignment
```

Tidak ada pemeriksaan `isLatest` — kolom `is_latest` sudah dihapus
(migrasi 0002).

---

## BR-03: WhatsApp Notification — After BERISI (nominal > 0), Baileys Only

```
RULE (sesuai kode aktual, diverifikasi di PR #275):
  - Submit/batch penjemputan baru yang berhasil INSERT hanya mengantrekan job WA
    ke BullMQ bila nominal > 0 (BERISI) DAN nomor WA penerima tersedia
    (snapshot penerima transaksi, fallback can.ownerWhatsapp).
    Hasil KOSONG (nominal internal 0) TIDAK mengirim WA ke pemilik —
    cukup dicatat sistem (whatsappStatus = 'SKIPPED').
  - Resubmit/koreksi nominal hanya mengantrekan WA koreksi bila nominal > 0,
    nomor penerima tersedia, dan permintaan BUKAN replay idempoten (!replayed).
  - Pengiriman WA tidak memblokir transaksi: lewat antrean BullMQ; kegagalan
    mengantre/mengirim WA tidak membatalkan transaksi koleksi yang sudah sah.
    (Bila job gagal setelah percobaan maksimum, kegagalan dicatat dan dapat
    direkonsiliasi lewat mekanisme WA Monitor/reconciliation yang ada.)

SATU-SATUNYA JALUR WA: gateway Baileys self-hosted
(apps/whatsapp-gateway). Keputusan pemilik 2026-12-29 (D-32): provider Fonnte dan
Meta Graph akan dihapus sampai ke akar pada batch kode terpisah — jangan
menambah pemakaian baru, dan jangan menulis aturan/dokumen seolah keduanya
jalur resmi. (Kode provider lama di services/whatsapp.ts masih ada sampai
batch penghapusan itu berjalan.)

Sumber kebenaran (jangan menyalin struktur payload dari dokumen ini):
  - Syarat pemicu WA: apps/backend/src/routes/mobile/collections.ts (submit & resubmit)
    dan apps/backend/src/services/mobileSyncService.ts (sync batch).
  - Antrean BullMQ: addWhatsAppJob / sendWhatsAppNotification di
    apps/backend/src/services/queues.ts dan apps/backend/src/services/whatsapp.ts
    (queue 'whatsapp-notifications').

FLOW aktual:
  POST /v1/mobile/collections (atau sinkronisasi batch)
    → DB INSERT sukses & commit transaksi
    → bila nominal > 0 dan penerima WA ada: tambah job ke queue 'whatsapp-notifications'
       dan siapkan payload gateway (prepareGatewayNotification)
    → response API kembali tanpa menunggu WA diterima pemilik
  Worker apps/backend/src/workers/whatsapp.worker.ts:
    → job 'send-text' lama (pesan staf) dilewati (staf memakai push, staff_push_only)
    → ambil job → bila konfigurasi gateway terisi: POST ke antrean gateway Baileys
      ranting (/v1/branches/:branchId/jobs) lalu catat status penyerahan
    → di production/staging, gateway yang belum terkonfigurasi adalah kegagalan
      jelas (job gagal) — worker TIDAK jatuh ke provider langsung Fonnte/Meta
      (teruji di services/__tests__/whatsappWorkerDirectGate.test.ts).
```

---

## BR-04: Offline Queue & Sync Batch Contract

Jangan menyalin bentuk antrean/payload dari dokumen ini; keduanya berubah
mengikuti kontrak. Sumber kebenaran:

- Payload batch yang diterima server: `batchCollectionSchema` /
  `batchCollectionItemSchema` di
  `apps/backend/src/routes/mobile/schemas.ts` (strict — field tak dikenal
  ditolak).
- Antrean lokal mobile: `apps/mobile/src/services/offline/`
  (`queue.ts`, `actionQueue.ts`, `sync.ts`, `corrections.ts`) dan
  `apps/mobile/src/stores/useCollectionStore.ts`.
- Kontrak hasil BERISI/KOSONG pada payload: lihat BR-06.

---

## BR-05: Role Filtering — Mandatory

Jangan menyalin contoh filter dari dokumen ini; pakai helper yang ada:
`apps/backend/src/utils/role-scope.ts` (filter scope query list),
`apps/backend/src/utils/scope.ts` (ringkasan scope user), dan
`apps/backend/src/middleware/ownership.ts` (ownership per-record).

Prinsip yang tidak boleh dilanggar:

- `collections.officer_id` / `assignments.officer_id` menunjuk
  `officers.id`: filter petugas memakai `user.officerId` (dari record
  officers), **bukan** `user.id`.
- `collections` tidak punya kolom `branch_id`: scope ADMIN_RANTING untuk
  collections harus lewat join `cans`/`officers`/`assignments`, bukan
  filter `branch_id` langsung pada collections. Filter `branch_id` hanya
  untuk tabel yang memang punya kolom itu.

---

## BR-06: Kontrak Hasil BERISI / KOSONG dan Nominal

Sumber kebenaran: `apps/backend/src/routes/mobile/schemas.ts`
(`refineResultAndNominal`, `collectionSchema`, `batchCollectionItemSchema`,
`resubmitSchema`). Ringkasan kontrak aktual:

```
SUBMIT & BATCH (collectionSchema / batchCollectionItemSchema):
  - result_outcome = 'BERISI' → nominal WAJIB bilangan bulat positif (≥ 1).
  - result_outcome = 'KOSONG' → nominal TIDAK dikirim petugas; server
    menetapkan nominal internal 0. KOSONG yang membawa nominal > 0 ditolak.
  - Bentuk transisi lama tetap diterima agar antrean APK lama tidak
    terputus: KOSONG + nominal 0, atau tanpa result_outcome (nominal wajib
    diisi pada bentuk lama ini).
  - Nominal negatif selalu ditolak.

RESUBMIT (resubmitSchema) — koreksi nominal:
  - nominal WAJIB bilangan bulat ≥ 1 (min(1)); resubmit nominal 0 DITOLAK.
  - alasan_resubmit wajib (minimal 5 karakter).
  - Batas atas mengikuti konstanta bersama di @lazisnu/shared-types.

DATABASE: collections.nominal bigint NOT NULL tanpa CHECK (nominal > 0) —
baris KOSONG sah menyimpan 0; penegakan BERISI > 0 ada di schema API di
atas, bukan di CHECK database. Jangan menambahkan .positive()/CHECK > 0
yang menolak baris KOSONG, dan jangan melonggarkan resubmit menerima 0.

AUDIT VALUE: record KOSONG (nominal internal 0) membuktikan petugas
mengunjungi lokasi dan kaleng kosong/tidak ada donasi — berbeda dari
tidak ada record (petugas tidak pernah ke lokasi) dan dari BERISI
(nominal > 0, penjemputan normal).
```

---

*Lazisnu Infaq Collection System — rules/04-business-rules.md*
