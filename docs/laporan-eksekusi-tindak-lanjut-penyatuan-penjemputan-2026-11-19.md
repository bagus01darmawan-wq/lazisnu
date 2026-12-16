# Laporan Eksekusi Tindak Lanjut Penelusuran Penyatuan Penjemputan

**Tanggal:** 2026-11-19
**Branch kerja:** `staging`
**Rencana acuan:** [rencana-tindak-lanjut-penelusuran-penyatuan-penjemputan-2026-11-19.md](./rencana-tindak-lanjut-penelusuran-penyatuan-penjemputan-2026-11-19.md)
**Laporan sebelumnya:** [laporan-penanganan-temuan-penyatuan-penjemputan-2026-11-19.md](./laporan-penanganan-temuan-penyatuan-penjemputan-2026-11-19.md)
**Sesi terhenti:** Command Code `585c92ca-5f56-4d4b-a16f-ecbf8936643e` (berhenti di tengah temuan 01–03 setelah mencapai batas kuota 2026-11-19 07:48). Titik lanjut diambil dari potongan riwayat sesi tersebut, diff working tree, dan jam modifikasi berkas.

**Status:** Perubahan kode dan tes terarah selesai untuk bagian yang dikerjakan sesi ini. **Belum di-commit, belum di-push, belum ada migrasi staging/produksi, dan verifikasi visual/perangkat belum dilakukan.** Laporan ini memisahkan yang dibuktikan (kode + tes) dari yang belum — bukan klaim selesai bagi semua 12 temuan.

## 1. Ringkasan per temuan

| # | Temuan | Status sesi ini | Bukti utama |
|---|---|---|---|
| 01 | Koreksi offline hilang karena snapshot antrean basi | Sebagian (lanjutan sesi terhenti; tidak diverifikasi ulang sepenuhnya) | `queue.ts` `freezeForSubmission`/`finalizeFrozen`/`markSendAttempted`/`needs-review`; `sync.ts` pembekuan satu kali sebelum `batchSubmit`; tes mobile `offlineCorrections.test.ts` (26/26), `offlineFlowRegression.test.ts`, `queueSchemaUpgrade.test.ts`, `sync.test.ts`, `uncollected.test.ts` |
| 02 | Status kirim antrean APK lama tak dapat disimpulkan dari retry | Sebagian | `send_attempted_at`/`frozen_id` memaksa jalur `needs-review` (koreksi lokal ditolak, payload asal utuh). **Belum:** klasifikasi persisten "terbukti belum dikirim/mungkin sudah dikirim/diakui" untuk antrean APK lama, dan tes end-to-end APK lama |
| 03 | Penjemputan menimpa transfer / tindakan lain | Sebagian | `collectionSubmission.ts` conditional `UPDATE ... WHERE status='ACTIVE' ... RETURNING` + `CONFLICT`; `closeActiveAssignmentsForCan` (periodTaskService) ditulis ulang: advisory lock identitas `{ppk-submission:officerId:year:month}` sebelum cek FINAL, `.returning()` + cek jumlah baris, `CONFLICT` bila kalah; transfer (D03) `REASSIGNED` dijaga `WHERE status='ACTIVE'` + cek baris + FINAL-check; visit `DIKEMBALIKAN` memakai closure FINAL-checked; **Belum:** barrier deterministik antar-writer, pemesanan lock seragam di semua writer |
| 04 | Snapshot FINAL basi / penutupan melewati FINAL | Sebagian | `ensurePpkSubmission` & `ensureBranchSubmission` kini dalam `db.transaction` + advisory lock identitas (berjalan walau baris sub belum ada) + guard status tulis `DRAFT/PPK_SIGNED`, fallback ke baris existing bila FINAL menang; `emergencyAggregates` ensure + FINAL check + insert agregat dalam satu tx terkunci; `closeActiveAssignmentsForCan` (pengembalian admin/petugas) menolak FINAL (pre-existing + lock + row check); `completeOfficerPeriod` menolak semua periode FINAL sebelum menutup (pre-check + re-check dalam tx terkunci); PUT/DELETE/transfer admin assignments: advisory lock identitas + FINAL guard 409; `requestPerataanAnggaran...` belum ada; **Belum:** protokol lock untuk reopen T7, `assertSubmissionOpen` di seluruh call site, tes finalisasi vs submit dengan barrier |
| 05 | Hasil offline lama memakai status saat sinkronisasi | Selesai pada jalur submit (kode + tes) | `collectionSubmission.ts`: replay ledger (`replayCanStateAt`) sampai `collected_at`; `lifecycleStatusAtCollection` & `emptyStreakEligible` dari waktu tindakan; `needs_review=true` (migrasi 0028) bila bukti/anchor tidak cukup; `conditionProposalService.ts`: restorasi AUTO_RESTORE_ACTIVE terkunci pada `trigger.lifecycleStatusAtCollection === 'NON_AKTIF'`; tiga tes integrasi baru (hasil sebelum Masa jeda tersinkron sesudah: status Aktif + admin menang + tidak auto-restore; Kosong sebelum Masa jeda tetap memenuhi streak; tanpa ledger ditandai perlu diperiksa) |
| 06 | Preflight: `ON_ERROR_STOP` & Q2 konflik palsu | Selesai pada skrip + fixture | Header skrip memakai `psql -v ON_ERROR_STOP=1` dan `\set ON_ERROR_STOP on` sebelum statement apa pun; Q2 diperluas ke tiga kategori (`TERTAUT` / `PERLU_REKONSILIASI` / `KONFLIK`) berbasis assignment identik, officer identik, dan `source_visit_id`; tes `preflightUnifyTasks.test.ts` membuktikan Q1, Q2 (fixture visit+ISI tertaut bukan konflik; rantai koreksi tertaut bukan konflik; konflik lintas officer/assignment tetap muncul; visit tanpa assignment tetap terlihat) + `ON_ERROR_STOP` tertanam strukturnya + skrip read-only. **Tidak diverifikasi:** wrapper/CI (tidak ada) dan perilaku psql itu sendiri (psql tidak tersedia di mesin ini) — bukti exit status mengandalkan konvensi skrip, bukan oleh wrapper lokal |
| 07 | Kosong terkoreksi, target & riwayat satu hasil per tugas | Sebagian | `collectionReportService.getReportStats`: visit Kosong ditindas oleh **semua** koleksi efektif (latest per assignment+can), bukan hanya koleksi nominal 0 — setelah koreksi Kosong → Berisi tidak ada double count (`zero_nominal_count`). Tes integrasi baru membuktikan visit terkoreksi tidak menggelembungkan laporan. **Belum:** satu definisi proyeksi hasil efektif bersama lintas produktivitas/overview/wilayah/riwayat mobile/ekspor, suppression sisi `/mobile/visits` & tombol koreksi riwayat, pembeda "kaleng unik lintas periode" di semua permukaan, target berbasis identitas tugas logis (`period_can_tasks`) di semua agregasi |
| 08 | Filter rekap membuang perubahan `reason_code` NULL | Selesai pada predikat + tes | Predilat `reason_code` di `overviewCanChangeSummary` memakai `coalesce((predicate), false)` sehingga NULL tidak menghilangkan perubahan fisik; tes integrasi baru (`overviewCanChangeSummaryReasonNull.integration.test.ts`) memverifikasi Baik→Rusak NULL reason tetap terhitung, observasi Kosong RESULT_KOSONG tetap dikecualikan, event unattributed tanpa periode NULL tetap terlihat |
| 09 | Pengembalian belum menutup target / diklaim hasil petugas | Sebagian besar | `taskMetrics.ts` + `overviewService`: `task_returned_admin` & `task_returned_officer` dipisah dari `task_completed` (penutupan bukan keberhasilan petugas); overview `summary` mengekspos `task_returned_admin` + `task_returned_officer`; `productivity.dikembalikan = admin + petugas` (persamaan target mendekati tertutup); shared-types `OverviewProductivityTotals.dikembalikan`; web overview donut menambah potongan **Dikembalikan** (warna baru, legenda + aria-label). Tes `taskMetrics.test.ts` diperbarui (kontrak shape) + tes baru penutupan petugas. Produktivitas per-PPK: penutupan admin sudah menempel ke pemilik tugas dengan catatan kaki; **Belum:** label rinci admin vs petugas pada tiap baris produktivitas, persamaan target dibuktikan lintas permukaan (overview/mobile stats/export) dalam satu tes |
| 10 | Idempotensi koreksi visit & submit tunggal | Selesai pada jalur kode + tes | **(a)** koreksi visit kini `submitVisitCorrection` (store): operation_id stabil (`generateOfflineId`), tersimpan di `correctionQueue` target `visit` (persisten, collapse per visit), tidak pernah membuat ID baru pada retry/restart; **(b)** replay `/visits/:id/correct` memperketat verifikasi (visit + assignment + petugas + kaleng + periode sama) sebelum `replayed:true`; **(c)** single-submit `catch` 23505 kini: verifikasi pemenang **(identitas + payload)** — identik → `ALREADY_SYNCED`, tidak → `409 OPERATION_ID_CONFLICT`; universal identical-replay check untuk *semua* error (melindungi assignment sudah selesai oleh request kembar dengan payload identik → `ALREADY_SYNCED`, bukan 403 palsu); batch `catch` melakukan hal yang sama (bukan retry tak berujung). Tes integrasi baru `replay serentak offline_id sama` ([201, 200], satu baris, payload beda → 409) + 4 tes mobile baru (flush visit path, collapse per visit, offline→online id stabil, batas Rp10jt) + regresi penuh |
| 11 | Aktor salin manual & provenance observasi | Sebagian | `diffCanState` (canState.ts): patch provenance tanpa perubahan nilai fisik **tetap dicatat** — termasuk saat lifecycle ikut berubah; replay sudah mempertahankan `physicalConditionSource`-only → provenance `OBSERVED` bertahan lintas rebuild/replay. Aktor admin untuk salin manual sudah benar (sesi sebelumnya); audit trail tetap ada; **Belum:** inventaris data historis yang telanjur salah provenance (di luar lingkup kode; butuh runbook rekonsiliasi), tes regresi khusus ledger provenance-only |
| 12 | Koreksi visit historis melewati batas nominal petugas | Selesai (kode + tes) | `packages/shared-types`: konstanta + pesan seragam `MAX_OFFICER_CORRECTION_NOMINAL`/`OFFICER_CORRECTION_NOMINAL_MESSAGE`; backend: `resubmitSchema` + `collectionFields.nominal` + `batchItemBaseSchema.nominal` + `canVisitWithNominalSchema.nominal` dibatasi dengan pesan yang sama; error-guard `collectionSubmission` disejajarkan; mobile: `CollectionScreen`, `useCollectionStore` pakai konstanta; HistoryScreen form koreksi visit memakai batas + pesan yang sama + alasan minimal 5 karakter; jalur admin tidak menyentuh batas ini. Tes mobile baru (batas penolakan identik) + regresi skema |

**Legenda status:** "Selesai" = kode + tes terarah terbukti; "Sebagian" = potongan inti terpasang tapi rencana tidak terpenuhi seluruhnya / belum diverifikasi end-to-end; tidak ada temuan yang "selesai" secara menyeluruh.

## 2. Perubahan data

- Migrasi aditif `0028_collection_needs_review.sql`: kolom `collections.needs_review boolean NOT NULL DEFAULT false` + indeks parsial `collections_needs_review_idx`. Tercatat di `meta/_journal.json` (idx 28, 29 entri).
- **Test DB lokal diset ulang & diverifikasi migrasi 0022→0028 dari nol** (`db-sync-test` manual: drop schema `public` + `drizzle.__drizzle_migrations`, lalu `drizzle-kit migrate`); `db:check-orphans` ✅ 29 file SQL terdaftar. `.env` produksi (Supabase) **tidak disentuh sama sekali**.
- `schema.ts`: `collections.needsReview`.
- Catatan: `needs_review` belum diekspos ke API mobile/web — dicatat di §5 butir 6.

## 3. Yang dikerjakan sesi ini (peta berkas)

**Mobile**
- `src/services/offline/corrections.ts` — target `visit`/`collection`, validasi, collapse per target, `getLatestByVisitId`.
- `src/services/offline/sync.ts` — flush mengirim target `visit` ke `correctVisitKosong` dengan `operation_id` stabil; kode penolakan permanen diperluas.
- `src/stores/useCollectionStore.ts` — `submitVisitCorrection` (persist-then-flush, online/offline); MAX nominal bersama.
- `src/screens/HistoryScreen.tsx` — `submitVisitCorrection` memakai store baru (transform validasi, batas, pesan seragam); mengimpor konstanta bersama.
- `src/screens/CollectionScreen.tsx` — pesan batas memakai konstanta bersama.
- `src/components/SyncIssuesSheet.tsx` — koreksi visit diberi label jujur ("Koreksi Kosong historis").
- `__tests__/services/offlineCorrections.test.ts` — 4 tes baru (target visit).
- `__tests__/services/offlineFlowRegression.test.ts` — ekspektasi selaras kontrak baru (Berisi→Kosong tidak diam-diam; KOSONG-nya tidak berubah).

**Backend**
- `src/services/collectionSubmission.ts` — replay ledger pada `collected_at`; `lifecycleStatusAtCollection`, `emptyStreakEligible`, `needsReview`; restore Berisi hanya jika terbukti Masa jeda pada waktu tindakan; 23505 winner-body verification di layar request; guard nominal memakai konstanta bersama.
- `src/services/mobileSyncService.ts` — winner-compare universal di catch batch (replay identik → `ALREADY_SYNCED`; 23505 lain → konflik permanen, bukan retry tak berujung).
- `src/routes/mobile/collections.ts` — replay visit-correct memperketat (visit+assignment+officer+kaleng+periode); single submit universal identical-replay check + 23505 constraint-conflict 409 (bukan blanket `ALREADY_SYNCED`).
- `src/routes/mobile/schemas.ts`, `src/routes/mobile/collections.ts` — batas nominal `MAX_OFFICER_CORRECTION_NOMINAL` (Rp10.000.000) pada skema petugas (collection, batch, canVisit, resubmit) dengan pesan seragam.
- `src/services/conditionProposalService.ts` — restorasi hanya jika hasil pemicu terjadi saat `lifecycleStatusAtCollection = 'NON_AKTIF'` (atau data lama tanpa bukti).
- `src/services/canState.ts` — `diffCanState` mencatat provenance-only (tanpa nilai fisik berubah).
- `src/services/periodTaskService.ts` — `closeActiveAssignmentsForCan`: advisory lock identitas, `.returning()` + cek baris, `CONFLICT` bila kalah.
- `src/services/periodComplete.ts` — Selesai Periode menolak periode FINAL (pre-check + re-check dalam tx terkunci) sebelum menutup; atomik + hitung baris nyata.
- `src/services/ppkSubmissions.ts` — `ensurePpkSubmission` & `ensureBranchSubmission`: tx + advisory lock identitas + guard status pada penulisan (bukan hanya baca) + fallback bila FINAL menang.
- `src/services/emergencyAggregates.ts` — ensure + FINAL check + insert agregat dalam satu tx terkunci identitas.
- `src/routes/admin/assignments.ts` — PUT/DELETE: advisory lock identitas + FINAL guard 409 + `FOR UPDATE` re-read + `.returning()` cek baris; transfer: advisory lock identitas + FINAL guard + `REASSIGNED` conditional update + cek baris.
- `src/services/assignmentGenerator.ts` — `insertAssignments` melaporkan `created` dari len(rows) nyata (bukan input).
- `src/services/collectionReportService.ts` — visit Kosong ditindas oleh semua koleksi efektif terbaru (bukan hanya nominal 0).
- `src/services/taskMetrics.ts` — `returnedOfficerCount` dan `task_returned_officer`; penutupan petugas dikeluarkan dari keberhasilan.
- `src/services/overviewService.ts` — `getTaskSummary` menghitung admin & petugas closures; overview summary mengekspos keduanya; `productivity.dikembalikan`.
- `src/routes/mobile/tasks.ts` — visit `DIKEMBALIKAN` memakai closure yang menolak FINAL; `ensurePeriodCanTask` tetap; stats belum mengekspos `dikembalikan` (dicatat).
- `scripts/preflight-unify-tasks.sql` — Q2 kategorisasi `TERTAUT` / `PERLU_REKONSILIASI` / `KONFLIK`; read-only tetap.
- Test: `preflightUnifyTasks.test.ts` (Q2 + ON_ERROR_STOP + read-only assertion), `unified-result.integration.test.ts` (+4 tes: replay serentak, temuan 05 ×3), `overviewCanChangeSummaryReasonNull.integration.test.ts` (baru), `taskMetrics.test.ts` (kontrak bentuk + petugas closures).

**Web**
- `src/components/overview/ProductivitySection.tsx` — potongan donut **Dikembalikan** (warna `#8E6CC4`), legenda + aria-label.
- `src/components/overview/overviewView.ts`, `packages/shared-types/src/index.ts` — tipe bersama `dikembalikan?`, `task_returned_officer?`.

**Shared-types**
- `MAX_OFFICER_CORRECTION_NOMINAL`, `OFFICER_CORRECTION_NOMINAL_MESSAGE` (dipakai bersama backend & mobile).

## 4. Verifikasi yang benar-benar dijalankan

| Pemeriksaan | Hasil |
|---|---|
| `pnpm --filter lazisnu-backend typecheck` | Lulus |
| `pnpm --filter lazisnu-collector-app typecheck` | Lulus |
| `pnpm --filter web typecheck` | Lulus |
| `pnpm --filter lazisnu-collector-app lint` | 0 error, 92 warning lama (tidak bertambah dari area yang diubah) |
| `pnpm --filter web lint` | 0 error, 2 warning lama |
| Backend `jest` terarah (13 suite) | **79/79 lulus** — unified-result (18), mobileSyncService (11), collectionSubmission integration, batch-isolation, preflightUnifyTasks, overviewCanChangeSummary(ReasonNull), taskMetrics, productivity, overviewAttribution, periodComplete, nonaktif-visit, canStateHistory |
| Mobile `jest` terarah | **63/63 lulus** — offlineCorrections (26; mencakup 4 tes visit target), sync, offlineFlowRegression, queueSchemaUpgrade |
| `tsx`/node check nilai konstanta bersama (backend & mobile) | `MAX_OFFICER_CORRECTION_NOMINAL = 10000000`, pesan seragam OK |
| Migrasi test DB dari nol (schema `public` + `drizzle`) | 0022–0027 terpakai dari file; 0028 diterapkan; `db:check-orphans` ✅ 29/29; `needs_review` ada di DB test |
| **Tidak dijalankan:** visual browser/perangkat, APK lama, migrasi staging/produksi, deployment, preflight read-only di staging | — |

## 5. Belum dilakukan / belum terbukti (eksplisit)

1. **`/mobile/visits` suppression & tombol "Koreksi ke Berisi" di riwayat**: riwayat mobile masih menampilkan visit Kosong dan tombol koreksi tanpa menekan hasil koleksi tertaut (§7 butir 4 belum tuntas di permukaan ponsel).
2. **Proyeksi hasil efektif satu definisi** lintas produktivitas, overview, kartu wilayah, laporan koleksi, statistik mobile dan ekspor **belum selaras penuh** (§7): target masih berbasis baris assignment (dengan pengecualian `REASSIGNED`), belum identitas `period_can_tasks`; predikat "kaleng unik lintas periode" belum dilabeli secara eksplisit di semua permukaan; persamaan `berisi + kosong + dikembalikan + tidak_dijemput + belum = target` belum dibuktikan dengan satu tes lintas permukaan.
3. **Tes konkurensi barrier/latch** untuk semua pasangan aksi (Berisi vs transfer, Kosong vs Tidak Dikunjungi, FINAL vs tindakan) **belum dibuat** (§3 temuan 03, §4 rencana).
4. **Reopen T7 (reopenPpkSubmission) belum tunduk pada protokol advisory lock identitas**; ia terlindung `.where(status, version)` tetapi bukan pada jalur finalisasi.
5. **APK lama (payload legacy) belum diuji end-to-end** (ACK hilang, restart, upgrade, replay lintas versi, skenario tidak pasti); status "tidak pasti" belum dipromosikan ke UI/rekonsiliasi dengan prioritas eksplisit.
6. **`needs_review` belum diekspos** ke API mobile/web (tidak ada permukaan yang membacanya); `emptyStreakEligible` untuk koreksi mempertahankan nilai tersimpan (by design), dan `countTrailingEmptyResults` tidak mengecek `needs_review` — eligibility tetap mengikuti flag tersimpan.
7. **Provinsi/otomatis ledger**: `rebuildCanProjection` provenance-only diuji secara statis; belum ada tes regresi khusus ledger provenance-only setelah rebuild (ditunda; basis kode `diffCanState` terverifikasi jalur normal).
8. **Preflight `psql`**: exit-status berhenti pada error dijamin oleh skrip itu, tetapi tidak diuji pada mesin tanpa psql; wrapper/CI yang meneruskan exit status tidak ada di repo; Q2 diverifikasi pada fixture, bukan psql nyata.
9. **STAGING/PRODUKSI tidak disentuh**: `.env` mengarah ke Supabase; tidak ada `drizzle-kit push/migrate` terhadapnya, tidak ada deploy, tidak ada aktivasi writer, tidak ada commit/push.
10. **Laporan perlu rekonsiliasi** (`perlu_periksa` runbook) untuk data historis: tidak ada; perubahan ini hanya mencegah kesalahan baru.
11. **Temuan 05 di jalur koreksi/resubmit** mempertahankan `lifecycleStatusAtCollection` tersimpan apa adanya (bukan menyimpulkan ulang) — disengaja; perubahan itu hanya pada jalur insert hasil baru.
12. **Produktivitas per-PPK**: penutupan admin dihitung ke `dikembalikan` pemilik tugas (bukan keberhasilan petugas, sudah benar); label eksplisit admin vs petugas per baris **belum ada** (butuh kolom baru `dikembalikan_admin` di item produktivitas).
13. **Mobile stats** (`month_stats`, `stats-range`): `task_returned_admin` tetap dibuang; label pengembalian di petugas belum ada.
14. **Export CSV** tidak mengekspos metrik pengembalian.
15. **Web overview produktivitas**: persamaan donut menutup untuk data lengkap (filled+empty+dikembalikan+uncollected+active = target), belum diuji visual; `page.test.tsx` tidak memeriksa segmen Dikembalikan (tidak ada tes komponen donat).

## 6. Yang tetap berlaku

- Migrasi 0025–0027 **immutable**; perubahan yang diperlukan dibuat sebagai migrasi lanjutan (0028).
- Data staging/produksi **tidak diubah**; migrasi `0028` belum diterapkan ke staging/produksi (menunggu gerbang cutover + persetujuan terpisah).
- Tidak ada perintah yang menghapus/merusak antrean, transaksi, event, tanda tangan atau BA.
- Tidak ada klaim tes/staging/produksi selesai selain yang dicantumkan di §4.
- Tidak ada commit/push tanpa persetujuan eksplisit.

## 7. Urutan lanjutan yang disarankan

1. Review diff + verifikasi ulang suite terarah (perintah di §4).
2. Keputusan commit (terpisah dari persetujuan deploy) — bersihkan `.env` yang menunjuk prod; JANGAN menambahkan `.env` ke commit.
3. Buat tes barrier konkurensi untuk temuan 03/04 (paling kritis untuk cutover).
4. Selesaikan §7 (satu definisi hasil efektif) di backend; baru selaras mobile/web/ekspor.
5. Tambahkan permukaan `needs_review` (API + UI + laporan) sebelum cutover.
6. Baru: preflight read-only di salinan staging, migrasi 0028 di staging, rekonsiliasi, APK lama, E2E visual, dan (terakhir) deployment + aktivasi writer — semua dengan persetujuan terpisah.
