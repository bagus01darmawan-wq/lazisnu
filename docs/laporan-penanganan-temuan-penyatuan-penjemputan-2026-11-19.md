# Laporan Penanganan Temuan Penyatuan Penjemputan

**Tanggal:** 2026-11-19
**Branch kerja:** `staging`
**Rencana acuan:** [Rencana penanganan temuan](./rencana-penanganan-temuan-penyatuan-penjemputan-2026-11-19.md)
**Status:** Perubahan kode dan tes terarah selesai di working tree. **Belum di-commit, belum di-push, belum ada migrasi staging/produksi, dan verifikasi visual perangkat belum dilakukan.**

## 1. Ringkasan per temuan

| Temuan | Status | Bukti utama |
|---|---|---|
| 01 — Koreksi Kosong offline meracuni batch | Selesai di kode + tes antrean/batch | `queue.ts` (`updateNominalBeforeSend`, `markSendAttempted`), `sync.ts`, `sync.ts` route isolasi item, `queueSchemaUpgrade.test.ts`, `batch-isolation.integration.test.ts` |
| 02 — Input manual tidak dapat menyimpan | Selesai + tes integrasi | `manualCollections.ts`, `admin/schemas.ts`, `incidents.ts`, tes salin manual Berisi/Kosong |
| 03 — Hash replay legacy palsu | Selesai + tes antrean | `payload_has_result_outcome`, hash server hanya menambah `result_outcome` bila dikirim, tes payload legacy |
| 04 — Koreksi positif mengaktifkan terlalu luas | Selesai + tes integrasi | Aktivasi hanya Kosong→Berisi, hasil terbaru lintas koleksi/visit, konflik waktu sama; tes Berisi→Berisi dan hasil lama |
| 05 — Tindakan Masa jeda melewati kepemilikan | Selesai + tes integrasi | Wajib assignment; fallback legacy hanya satu tugas aktif; validasi ulang setelah lock |
| 06 — Tidak Dikunjungi melewati FINAL/balapan | Selesai sebagian | FINAL guard di visit dan skip, lock kaleng→assignment→setoran; tes FINAL. Uji barrier konkurensi belum dibuat |
| 07 — Preflight Q1/Q9 salah | Selesai + fixture Q1 | Q1 per assignment lalu kelompok kaleng/periode; Q9 memakai `\if :has_task_id`; `preflightUnifyTasks.test.ts` |
| 08 — Proposal admin melewati konfirmasi fisik | Selesai + tes integrasi | `physical_returned` wajib pada approve tujuan DIKEMBALIKAN |
| 09 — Observasi Kosong dihitung sebagai perubahan | Selesai + tes integrasi | Event `RESULT_KOSONG` observasi-only dikecualikan dari rekap perubahan |
| 10 — Admin menutup tugas tanpa hasil tertaut | Selesai di backend + tes | Kolom closure pada assignment; aktor/alasan/sumber; produktivitas & task metrics memisahkan hasil admin |
| 11 — Laporan Kosong/target tidak konsisten | Selesai sebagian | Kosong legacy visit masuk laporan; jumlah Kosong per tugas/periode; audit permukaan lain belum menyeluruh |
| 12 — Kosong visit lama tidak dapat dikoreksi | Selesai + tes integrasi | `collections.source_visit_id`, endpoint `/mobile/visits/:id/correct`, tombol koreksi riwayat |
| 13 — Kontrak Kosong masih mewajibkan Rp0 | Selesai + tes schema | `KOSONG` boleh tanpa nominal; bentuk lama Kosong+0 tetap diterima; Berisi wajib positif |
| 14 — Menu urut memakai panjang basi | Selesai di kode, belum ada tes UI | `showReorderMenu` memakai `currentTasks` untuk indeks dan batas |

## 2. Perubahan data

Migrasi lanjutan (tidak menulis ulang migrasi yang sudah ada):

- `0026_result_provenance_and_admin_closure.sql`
  - `collections.source_visit_id`
  - `assignments.closure_outcome`, `closure_source_id`, `closed_by`, `closure_reason`, `closed_at`
- `0027_source_visit_versioning.sql`
  - indeks unik baris dasar per visit (`submit_sequence = 1`)
  - indeks non-unik untuk rantai versi koreksi

Keduanya sudah diterapkan ke database test lokal. `db:check-orphans` melaporkan 28 file SQL terdaftar.

## 3. Perilaku yang sekarang dijaga

- Koreksi lokal hanya boleh mengubah payload sebelum percobaan kirim. Setelah `send_attempted_at` terisi, koreksi lokal ditolak sebagai **perlu diperiksa**; payload asal tetap utuh untuk replay.
- Item legacy mempertahankan bentuk payload asal (`payload_has_result_outcome = false`) agar hash server tidak berubah.
- Batch memvalidasi setiap item secara terisolasi; item valid tetap tersimpan walaupun item lain rusak.
- Salin manual dapat mencatat Berisi/Kosong tanpa mengarang observasi fisik. Jika observasi diberikan, provenance `OBSERVED`; jika tidak, kondisi dan sumber terakhir dipertahankan.
- Koreksi hanya mengaktifkan Masa jeda bila hasil sebelum koreksi Kosong, hasil koreksi menjadi hasil efektif terbaru, tidak ada visit lebih baru, tidak ada konflik waktu sama, dan kaleng belum Nonaktif.
- Tindakan Masa jeda wajib memiliki assignment aktif milik petugas; setelah lock, status/pemilik/periode divalidasi ulang.
- FINAL menolak visit, skip, koreksi, dan hasil terkait sampai reopen sah.
- Proposal admin menuju Nonaktif wajib `physical_returned: true`.
- Observasi Kosong yang sama tetap ada di ledger, tetapi rekap perubahan kondisi tidak menghitungnya sebagai perubahan.
- Penutupan oleh admin menyimpan aktor, alasan, waktu, dan sumber event; produktivitas tidak menambah keberhasilan petugas.
- Kosong lama yang hanya ada di `can_visits` dapat dikoreksi melalui rantai koleksi tertaut visit asal.
- Kontrak baru `KOSONG` tidak memerlukan nominal; server menetapkan nol internal. Bentuk lama tetap diterima selama transisi.

## 4. Tes dan pemeriksaan

| Pemeriksaan | Hasil |
|---|---|
| `pnpm --filter lazisnu-backend typecheck` | Lulus |
| `pnpm --filter lazisnu-collector-app typecheck` | Lulus |
| `pnpm --filter web typecheck` | Lulus |
| `pnpm --filter web lint` | 0 error, 2 warning lama |
| `pnpm --filter lazisnu-collector-app lint` | 0 error, warning lama |
| `pnpm --filter lazisnu-backend db:check-orphans` | Lulus, 28 file SQL |
| `unified-result.integration.test.ts` | 13/13 lulus |
| `batch-isolation.integration.test.ts` | 1/1 lulus |
| `preflightUnifyTasks.test.ts` | 1/1 lulus |
| `schemas.test.ts` (mobile) | Lulus |
| `nonaktif-visit.integration.test.ts` | Lulus |
| `taskMetrics.test.ts` | 14/14 lulus |
| `mobile-stats-range.integration.test.ts` | Lulus |
| `productivity.integration.test.ts` | Lulus |
| `overviewAttribution.integration.test.ts` | Lulus |
| `collectionSubmission.integration.test.ts` | Lulus |
| Tes mobile terarah (CollectionScreen, TaskDetail, HistoryItem, sync, actionQueue, queue upgrade, offline regression, uncollected, VisualStateAudit) | 78/78 lulus |
| Tes web terarah (produktivitas, RegionCards, ConditionBreakdown, overview-format) | 29/29 lulus |

## 5. Belum dilakukan / belum terbukti

1. **Uji konkurensi dengan barrier transaksi** untuk Kosong vs Tidak Dikunjungi, Berisi vs transfer, dan FINAL vs tindakan belum dibuat. Lock dan validasi ulang sudah diterapkan, tetapi bukti balapan nyata belum ada.
2. **Preflight staging belum dijalankan.** Q1 sudah diuji pada fixture konflik; Q9 dan pemeriksaan pasca-0025 belum dieksekusi ke database nyata.
3. **Rekonsiliasi finansial dan migrasi staging/produksi belum dilakukan.** Migrasi 0026/0027 hanya diuji di database test lokal.
4. **Verifikasi visual perangkat/emulator dan browser belum dilakukan**, termasuk tombol koreksi riwayat, dialog, keyboard, dan aksesibilitas.
5. **APK lama belum diuji end-to-end** untuk payload legacy, ACK hilang, restart, dan replay lintas versi.
6. **Laporan lintas permukaan belum seluruhnya diaudit.** Produktivitas, laporan koleksi, dan ringkasan tugas sudah diselaraskan; kartu wilayah, ekspor, dan statistik mobile lain belum diuji ulang untuk semua kasus campuran.
7. **Temuan 14 belum punya tes UI** karena belum ada harness TasksScreen; perubahan hanya diverifikasi typecheck.
8. **Belum di-commit, di-push, atau dideploy.**

## 6. Urutan lanjutan yang disarankan

1. Jalankan preflight Q1–Q10 read-only pada salinan staging; selesaikan konflik sebelum cutover.
2. Uji migrasi 0025→0026→0027 pada salinan staging dan bandingkan total setoran/BA serta hasil efektif.
3. Tambah uji konkurensi berbasis barrier untuk temuan 06.
4. Uji perangkat: koreksi Kosong saat offline, koreksi visit lama, konfirmasi Dikembalikan, FINAL, dan batch campuran.
5. Uji APK lama terhadap backend baru sebelum menyalakan writer baru.
6. Setelah semua bukti lengkap, baru pertimbangkan commit/push dan deployment dengan persetujuan terpisah.
