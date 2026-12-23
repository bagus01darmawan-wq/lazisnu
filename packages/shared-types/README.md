# `@lazisnu/shared-types`

Kontrak tipe TypeScript bersama untuk monorepo **LAZISNU Collector**. Paket ini menjadi satu sumber kebenaran untuk enum, tipe union, interface payload API, dan konstanta batas bisnis yang dipakai lintas backend, dashboard web, dan aplikasi mobile Android.

- **Sumber kebenaran skema**: [`apps/backend/src/database/schema.ts`](../../apps/backend/src/database/schema.ts)
- **Konvensi penamaan**: `snake_case` agar cocok langsung dengan payload request/response API (pemetaan ke `camelCase` dilakukan di consumer bila diperlukan).
- **Dependency runtime**: tidak ada (hanya `devDependencies: typescript ^5.9.3`).

## Daftar isi

- [Struktur dan konfigurasi build](#struktur-dan-konfigurasi-build)
- [Consumer di monorepo](#consumer-di-monorepo)
- [Isi kontrak (`src/index.ts`)](#isi-kontrak-srcindexts)
- [Model kondisi kaleng dan catatan deprecated](#model-kondisi-kaleng-dan-catatan-deprecated)
- [Konstanta bersama](#konstanta-bersama)
- [Perintah dan alur perubahan](#perintah-dan-alur-perubahan)
- [Dampak pada CI dan Docker](#dampak-pada-ci-dan-docker)
- [Dokumentasi terkait](#dokumentasi-terkait)

## Struktur dan konfigurasi build

Seluruh definisi berada dalam satu berkas sumber:

```text
packages/shared-types/
├── package.json     # main: dist/index.js, types: dist/index.d.ts
├── tsconfig.json    # target: es2022, module: commonjs, declaration: true, strict: true
└── src/
    └── index.ts     # 1.211 baris: 12 enum, 63 interface, 14 type, 6 const
```

Paket dikompilasi ke **CommonJS** (`dist/index.js`) beserta deklarasi tipe (`dist/index.d.ts`).

## Consumer di monorepo

Ketiga consumer utama mendeklarasikan dependensi lokal `"@lazisnu/shared-types": "file:../../packages/shared-types"`:

| Consumer | File di `src/` | Catatan penggunaan |
| --- | --- | --- |
| [`apps/backend`](../../apps/backend/README.md) | 5 | Validasi & aturan kondisi (`conditionRules.ts`, `collectionSubmission.ts`, `routes/mobile/schemas.ts`, `routes/auth.ts`, `utils/response.ts`). **Pengecualian Jest**: [`apps/backend/jest.config.js`](../../apps/backend/jest.config.js) memetakan import langsung ke `src/index.ts`. |
| [`apps/mobile`](../../apps/mobile/README.md) | 28 | API client, store Zustand, navigasi, antrean offline, pembaruan in-app (`MobileVersionInfo`), dan layar fitur. |
| [`apps/web`](../../apps/web/) | 13 | Auth store, overview dashboard, produktivitas, WA monitor, master data, detail kaleng, audit log, resubmit, dan laporan. |

## Isi kontrak (`src/index.ts`)

| Domain | Enum / Type / Interface utama |
| --- | --- |
| **Peran & organisasi** | `UserRole` (`ADMIN_KECAMATAN`, `ADMIN_RANTING`, `PETUGAS`, `STAF_PENGUMPULAN`, `STAF_KEUANGAN`), `BranchKind` (`RANTING`, `PROGRAM_MWC`), `District`, `Branch`, `Dukuh`, `User`, `Officer` |
| **Kaleng & kondisi** | `CanCondition`, `CanLifecycleStatus`, `CanPhysicalCondition`, `CanPhysicalConditionSource`, `CanPhysicalConditionValue`, `Can`, `CanConditionProposal`, `CanProposalTriggerSource`, `CanProposalStatus`, `CanVisit`, `CanVisitPurpose`, `CanVisitOutcome` |
| **Penugasan & kode alasan** | `AssignmentStatus` (`ACTIVE`, `COMPLETED`, `REASSIGNED`, `UNCOLLECTED`), `AssignmentKind` (deprecated), `Assignment`, `SkipReasonCode`, `InactiveReasonCode`, `ReturnedReasonCode`, `Task`, `VisitTask`, `TaskListResponse` |
| **Setoran lapangan & offline** | `SyncStatus`, `CollectionResultOutcome` (`BERISI`, `KOSONG`), `Collection`, `DeviceInfo`, `OfflineCollection`, `BatchCollectionRequestItem`, `BatchItemResult`, `BatchSyncResponse`, `HistoryItem`, `HistoryResponse`, `CanVisitHistoryItem`, `ResubmitTrackerItem` |
| **Periode & draft penugasan** | `PeriodStatus` (`OPEN`, `TOLERANCE`, `LOCKED`, `DIBUKA_SEBAGIAN`), `PeriodDraftStatus` (`DRAFT`, `APPROVED`), `PeriodCalendar`, `PeriodDraft`, `PeriodDraftItem`, `PeriodRefView`, `PeriodPendingReason`, `PeriodWaitingFor`, `PeriodProgressView`, `PeriodStateView` |
| **Setoran bertingkat & BA** | `PpkSubmissionStatus` (`DRAFT`, `PPK_SIGNED`, `FINAL`), `BranchSubmissionStatus` (`DRAFT`, `FINAL`, `FINAL_NOL`), `VarianceReason`, `PpkSubmission`, `BranchSubmission`, `CollectionSummary`, `CollectionReport` |
| **Autentikasi & rilis mobile** | `AuthLoginResponse`, `MeResponse`, `PasswordStatusResponse`, `PasswordSetResponse`, `ProfileResponse`, `MobileVersionInfo` (`GET /v1/mobile/version` per-ABI) |
| **Dashboard & metrik** | `TodayStats`, `WeekStats`, `MonthStats`, `DashboardTaskItem`, `RecentCollectionSummary`, `DashboardResponse`, `RangeStatsResponse`, `ProposalStatusResponse`, `Notification`, `ApiResponse<T>`, `PaginatedResponse<T>` |
| **Overview & produktivitas** | `OverviewScope`, `OverviewPeriod`, `OverviewSummary`, `OverviewConditionBreakdownItem`, `OverviewCanStateSnapshot`, `OverviewCanChangeCompleteness`, `OverviewCanChangeDimensionCounts`, `OverviewCanChangeTaskPeriod`, `OverviewCanChangesByTaskPeriod`, `OverviewMonthlyTrendItem`, `OverviewBranchComparisonItem`, `OverviewProductivityTotals`, `ProductivityOfficerItem`, `ProductivityOfficersResponse`, `OverviewResponse` |

## Model kondisi kaleng dan catatan deprecated

1. **Dua dimensi independen (revisi 2026-11-13)**:
   - `lifecycle_status` (`CanLifecycleStatus`): `AKTIF`, `NON_AKTIF`, `DIKEMBALIKAN` (status operasional kaleng).
   - `physical_condition` (`CanPhysicalCondition`): `BAIK`, `RUSAK`, `HILANG` (kondisi fisik kaleng), dilengkapi provenance `physical_condition_source` (`OBSERVED`, `LEGACY_ASSUMPTION_BAIK`, `CUTOVER_BASELINE`).
   - Pada snapshot dashboard (`OverviewCanStateSnapshot`, `OverviewCanChangesByTaskPeriod`), kedua dimensi tersebut **tidak boleh dijumlahkan sebagai total kaleng**.
2. **Item `@deprecated` yang dipertahankan demi kompatibilitas APK lama**:
   - `AssignmentKind` dan `Task.kind` — jangan membuat cabang perilaku baru berdasarkan nilai ini.
   - `ASSIGNABLE_CONDITIONS` — gunakan `TASK_ELIGIBLE_CONDITIONS` untuk penugasan.
   - `Can.condition` — gunakan pasangan `lifecycle_status` + `physical_condition`.
   - `OfflineCollection.condition` dan `BatchCollectionRequestItem.condition` — alias legacy yang harus tetap konsisten dengan `physical_condition`.
3. **Metrik tunggal di server**: komentar pada bagian `Overview*` menegaskan agar metrik seperti `placement_coverage`, `lost_cans`, `action_required`, `task_closed`, `task_total`, dan `successful_collections` tidak dihitung ulang di browser.

## Konstanta bersama

| Konstanta | Nilai / Isi | Kegunaan |
| --- | --- | --- |
| `PLACEMENT_CONDITIONS` | `[AKTIF, NON_AKTIF, RUSAK]` | Kondisi yang masuk cakupan penempatan (`HILANG` memiliki cakupan terpisah). |
| `TASK_ELIGIBLE_CONDITIONS` | `[AKTIF, NON_AKTIF, RUSAK, HILANG]` | Kondisi target tugas bulanan (`DIKEMBALIKAN` dikecualikan). |
| `ASSIGNABLE_CONDITIONS` | `[AKTIF, RUSAK, HILANG]` | `@deprecated` — gunakan `TASK_ELIGIBLE_CONDITIONS`. |
| `ACTION_REQUIRED_CONDITIONS` | `[NON_AKTIF, RUSAK, HILANG]` | Kondisi yang menunggu keputusan/tindakan admin. |
| `MAX_OFFICER_CORRECTION_NOMINAL` | `10_000_000` | Batas maksimum nominal (Rupiah) per penjemputan/koreksi oleh petugas. |
| `OFFICER_CORRECTION_NOMINAL_MESSAGE` | `'Maksimal nominal per penjemputan adalah Rp10.000.000. Hubungi admin untuk penjemputan khusus.'` | Pesan error seragam di backend dan mobile. |

## Perintah dan alur perubahan

Karena consumer memakai `file:../../packages/shared-types` yang mengarah ke `dist/`, **selalu build ulang paket ini** setiap kali `src/index.ts` berubah:

```sh
# Dari root monorepo
pnpm build:shared

# Atau langsung dengan filter workspace
pnpm --filter @lazisnu/shared-types build
pnpm --filter @lazisnu/shared-types clean
```

Alur aman saat mengubah kontrak:

1. Perbarui sumber kebenaran bila terkait database ([`apps/backend/src/database/schema.ts`](../../apps/backend/src/database/schema.ts)).
2. Edit [`src/index.ts`](src/index.ts) — jaga kompatibilitas mundur (tambahkan field opsional `?` bila masih ada APK lama yang berjalan).
3. Jalankan `pnpm build:shared`.
4. Jalankan pengecekan tipe di seluruh consumer (`pnpm --filter lazisnu-backend typecheck`, `pnpm --filter lazisnu-collector-app typecheck`, dan `pnpm build:web` bila relevan).

## Dampak pada CI dan Docker

- **GitHub Actions ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml))**: perubahan pada `packages/shared-types/**` memicu filter `backend`, `web`, `mobile`, **dan** `mobile_code` (termasuk rebuild APK Android debug), serta menjalankan `pnpm build:shared` di awal job verifikasi, test, dan build.
- **Docker**:
  - [`apps/backend/Dockerfile`](../../apps/backend/Dockerfile) membangun `@lazisnu/shared-types` pada stage `build` dan menyalin `package.json` + `dist/` ke stage `runner`.
  - [`apps/web/Dockerfile`](../../apps/web/Dockerfile) menyalin `package.json` dan menjalankan `pnpm --filter @lazisnu/shared-types build` sebelum build Next.js.

## Dokumentasi terkait

- [README monorepo](../../README.md)
- [README backend](../../apps/backend/README.md)
- [README mobile](../../apps/mobile/README.md)
- [Kontrak API](../../docs/API_DOCUMENTATION.md)
- [Rancangan skema status kaleng](../../docs/audit/rancangan-skema-status-kaleng-2026-09-12.md)
