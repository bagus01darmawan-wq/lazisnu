# Laporan Eksekusi — Penyatuan Penjemputan dan Status Masa Jeda

**Tanggal:** 2026-11-18
**Branch kerja:** `staging`
**Status:** Perubahan kode selesai di working tree; **belum di-commit, belum di-push, belum dimigrasikan ke staging/produksi**.
**Rencana acuan:** `docs/rencana-penyatuan-penjemputan-masa-jeda-2026-11-18.md`

Laporan ini mencatat apa yang benar-benar dikerjakan dan apa yang sudah diuji.
Butir yang belum punya bukti ditandai eksplisit, bukan dianggap selesai.

## 1. Ringkasan hasil

| Area | Status | Bukti |
|---|---|---|
| Identitas tugas logis per kaleng/periode | Selesai di kode | Migrasi `0025_unify_period_tasks.sql`, `periodTaskService.ts` |
| Semua tugas baru memakai satu jenis operasional | Selesai di kode | `assignmentGenerator.ts`, `periodDrafts.ts`, `scheduler.ts`, `admin/assignments.ts` |
| Aktif + Masa jeda masuk target; Nonaktif keluar | Selesai + diuji | `unified-result.integration.test.ts` (kandidat tugas) |
| Kosong eksplisit pada koleksi, bukan input Rp0 | Selesai + diuji | `collectionSubmission.ts`, `schemas.ts`, `unified-result.integration.test.ts` |
| Kosong Masa jeda tidak menambah streak dan tidak mengaktifkan | Selesai + diuji | `conditionRules.ts`, `conditionProposalService.ts`, tes integrasi |
| Koreksi Kosong → Berisi mengaktifkan lewat event baru | Selesai + diuji | `resubmitCollection`, tes integrasi |
| Koreksi lama tidak mengaktifkan bila ada hasil lebih baru | Selesai + diuji | tes integrasi |
| Admin wajib konfirmasi fisik kembali sebelum Nonaktif | Selesai + diuji | `admin/cans.ts`, tes integrasi |
| Label Masa jeda / Nonaktif konsisten | Selesai di web, mobile, backend | `conditionRules.ts`, `format.ts`, `TaskItem.tsx`, halaman kaleng |
| Laporan produktivitas satu kelompok hasil | Selesai di kode + tes web/backend | `productivityService.ts`, halaman produktivitas |
| Preflight data read-only | Tersedia, belum dijalankan ke staging | `apps/backend/scripts/preflight-unify-tasks.sql` |
| Migrasi di database test lokal | Dijalankan | `apply-migration-to-testdb.ts` |
| Verifikasi visual HP/emulator dan browser | **Belum** | Tidak ada runtime device/browser di sesi ini |
| Commit/push/deploy | **Belum** | Menunggu instruksi terpisah |

## 2. Perubahan model data

Migrasi additive `apps/backend/src/database/migrations/0025_unify_period_tasks.sql`:

- Membuat tabel `period_can_tasks` (satu baris per `can_id`, `period_year`, `period_month`) dan indeks uniknya.
- Menambahkan `assignments.task_id` dan membackfill seluruh assignment lama.
- Menambahkan indeks:
  - `assignments_task_active_unq` — maksimal satu segmen ACTIVE per tugas logis.
  - `assignments_task_period_idx`.
- Menghapus indeks lama `assignments_visit_period_unq` dan `assignments_kind_period_idx`; `kind` tetap disimpan sebagai provenance historis, bukan cabang bisnis.
- Menambahkan kolom koleksi:
  - `result_outcome` (`BERISI`/`KOSONG`),
  - `physical_condition`,
  - `lifecycle_status_at_collection`,
  - `empty_streak_eligible`.
- Menambahkan `can_visits.reason_code`.
- Backfill: nominal 0 lama menjadi `KOSONG`; nominal positif menjadi `BERISI`.

Migrasi sudah diterapkan ke database test lokal lewat `scripts/apply-migration-to-testdb.ts`.
**Belum dijalankan ke staging/produksi.**

## 3. Perubahan perilaku utama

### 3.1 Tugas

- `findCansWithoutAssignment` sekarang mengambil semua kaleng `is_active = true` dan `condition <> 'DIKEMBALIKAN'`. Aktif, Masa jeda, Rusak, dan Hilang masuk target yang sama.
- Generator, draft, scheduler, assign manual/bulk, transfer, `ensure-assignment`, dan sync batch semuanya mengisi `task_id` lewat `ensurePeriodCanTask` / `insertAssignments`.
- Transfer menyalin `task_id` dan `kind` baris lama, sehingga segmen REASSIGNED tetap jejak historis dan tidak menambah target.
- `assignmentKindService` dihapus. Penggantinya `assignmentLifecycleService` hanya menutup tugas aktif saat kaleng menjadi Nonaktif.

### 3.2 Hasil

- Kontrak baru koleksi menerima `result_outcome: BERISI | KOSONG`.
- `KOSONG` disimpan dengan nominal internal 0. Kontrak baru tidak memerlukan field nominal; bentuk transisi lama `KOSONG + nominal 0` tetap diterima. `BERISI` wajib nominal bulat positif. Rincian penanganan temuan ada di `laporan-penanganan-temuan-penyatuan-penjemputan-2026-11-19.md`.
- Kosong pada Masa jeda menyimpan:
  - `lifecycle_status_at_collection = NON_AKTIF`,
  - `empty_streak_eligible = false`,
  - kondisi fisik observasi,
  - event ledger `COLLECTION` meskipun dimensi keadaan tidak berubah.
- Berisi pada Masa jeda memulihkan lifecycle ke Aktif dengan kondisi fisik yang dipilih.
- Koreksi hanya menerima nominal positif. Koreksi Kosong → Berisi yang merupakan hasil efektif terbaru dan kaleng masih Masa jeda menulis event `AUTO_RESTORE_ACTIVE` dengan alasan `KOREKSI_NOMINAL`; event admin lama tidak dihapus.
- Hash idempotensi lama dipertahankan bila payload tidak membawa `result_outcome`, agar replay antrean APK lama tidak menjadi konflik palsu.

### 3.3 Mobile

- Daftar tugas menjadi satu daftar; tab Aktif/Non-Aktif dihapus.
- Label status: `NON_AKTIF` → **Masa jeda**, `DIKEMBALIKAN` → **Nonaktif**. Kata **Dikembalikan** tetap dipakai untuk hasil pengembalian fisik.
- Detail tugas:
  - Aktif: Tidak Dijemput + Lanjutkan.
  - Masa jeda: Kaleng Isi, Kosong, Dikembalikan (dengan dialog konfirmasi), Tidak Dikunjungi (dengan alasan).
- Halaman input nominal:
  - Tombol **Kosong** di samping **Simpan Penjemputan**.
  - Rp0 pada Simpan ditolak; Kosong membuka konfirmasi kondisi fisik langsung tanpa dialog Kosong kedua.
  - Mengirim `result_outcome` eksplisit.
- Scan memakai aksi yang sama dan dialog konfirmasi pengembalian.
- Antrean offline naik ke skema v4 dan menyimpan `result_outcome`; aksi Tidak Dikunjungi menyimpan `reason_code`.
- Riwayat koleksi menampilkan chip **Kosong** dan tetap membuka koreksi nominal.

### 3.4 Web admin

- Panel antrean kunjungan terpisah dihapus; `GET /admin/assignments/visit-queue` dan `VisitQueuePanel` tidak dipakai lagi.
- Kaleng Masa jeda masuk antrean kerja biasa.
- Produktivitas menjadi satu baris per PPK: Target, Berisi, Kosong, Dikembalikan, Tidak Dijemput, Belum Selesai.
- Kartu wilayah memakai satu definisi taskable; label Nonaktif untuk `DIKEMBALIKAN`.
- Halaman kaleng memakai label Masa jeda/Nonaktif dan mengirim `physical_returned: true` setelah admin mengonfirmasi fisik sudah kembali.

## 4. Tes dan pemeriksaan yang dijalankan

Semua perintah dijalankan di mesin lokal pada 2026-11-18.

| Pemeriksaan | Hasil |
|---|---|
| `pnpm --filter lazisnu-backend typecheck` | Lulus |
| `pnpm --filter lazisnu-collector-app typecheck` | Lulus |
| `pnpm --filter web typecheck` | Lulus |
| `pnpm --filter web lint` | 0 error, 2 warning lama (`window.location.href`) |
| `pnpm --filter lazisnu-collector-app lint` | 0 error, warning lama di mock/config; warning baru dari sesi ini sudah dibersihkan |
| `pnpm --filter lazisnu-backend db:check-orphans` | Lulus, 26 file SQL terdaftar |
| `git diff --check` | Bersih |
| Prettier berkas mobile yang berubah | Lulus |
| `unified-result.integration.test.ts` | 5/5 lulus |
| `conditionRules.test.ts` | Lulus |
| `productivity.integration.test.ts` | Lulus |
| `collectionSubmission.integration.test.ts` | Lulus |
| `assignmentGenerator.test.ts` | Lulus |
| `assignmentWorkQueueService.integration.test.ts` | 11/11 lulus |
| `regionCardService.integration.test.ts` | Lulus |
| `assignments-bulk-cans.integration.test.ts` | Lulus |
| `assignments-integrity.integration.test.ts` | Lulus |
| `periodDrafts.integration.test.ts` | Lulus |
| `nonaktif-visit.integration.test.ts` | Lulus |
| `schemas.test.ts` (mobile) | Lulus |
| `mobileSyncService.test.ts` | Lulus |
| `overviewAttribution.integration.test.ts` | Lulus |
| `overviewAttributionWriters.integration.test.ts` | Lulus |
| `overviewCanChangeSummary.integration.test.ts` | Lulus |
| `overviewReturnedCounts.test.ts` | Lulus |
| `mobile-stats-range.integration.test.ts` | Lulus |
| `assignment-reopen.integration.test.ts` | Lulus |
| Tes mobile terarah: CollectionScreen, TaskDetailScreen, HistoryItem, sync, actionQueueVisit, queueSchemaUpgrade, uncollected, offlineFlowRegression, VisualStateAudit | Lulus |
| Tes web terarah: produktivitas, RegionCards, ConditionBreakdown, overview-format | 29/29 lulus |

Catatan: suite backend penuh tidak dijalankan sebagai satu blok. Baseline repo mencatat suite penuh tidak pernah hijau penuh dan order-dependent; angka yang dipakai adalah hasil tes terarah di atas.

## 5. Yang belum dilakukan / belum terbukti

1. **Preflight staging belum dijalankan.** Skrip `preflight-unify-tasks.sql` perlu dieksekusi read-only terhadap salinan staging sebelum migrasi 0025. Keluaran Q1–Q9 harus bersih atau masuk daftar rekonsiliasi.
2. **Migrasi staging/produksi belum dijalankan.** Migrasi baru hanya diuji di database test lokal.
3. **Verifikasi visual belum dilakukan.** Belum ada pemeriksaan layar mobile nyata/emulator atau browser untuk daftar tugas, scan, dialog Dikembalikan, alur offline, riwayat/koreksi, dan halaman admin.
4. **APK lama belum diuji end-to-end.** Kontrak lama tetap diterima di backend (Rp0, `visit_outcome: ISI`, `can_visits.KOSONG`), termasuk endpoint `visits-filled` yang kini memakai writer hasil terpadu, tetapi belum diuji dengan APK yang benar-benar beredar.
5. **Rekonsiliasi finansial pra/pasca-migrasi belum dilakukan.** Belum ada perbandingan total setoran/BA sebelum dan sesudah backfill.
6. **Belum di-commit atau di-push.** Working tree berisi perubahan ini; keputusan commit/push menunggu instruksi.
7. **Data hasil audit preflight migrasi 0015 tidak diverifikasi ulang.** Skrip preflight disiapkan untuk itu, bukan diasumsikan bersih.

## 6. Urutan cutover yang disarankan

1. Jalankan `preflight-unify-tasks.sql` read-only ke staging; selesaikan Q1/Q2/Q4/Q6/Q8/Q9.
2. Uji migrasi 0025 pada salinan database staging.
3. Bandingkan jumlah tugas logis, setoran/BA, dan hasil efektif sebelum vs sesudah.
4. Lakukan write-pause/drain scheduler, kedua warna backend, admin, dan sync batch.
5. Jalankan migrasi, lalu aktifkan writer/reader baru.
6. Uji APK lama dan baru terhadap backend baru.
7. Rollback hanya lewat forward-fix setelah writer baru menerima data.
8. Deployment produksi menunggu persetujuan terpisah.
