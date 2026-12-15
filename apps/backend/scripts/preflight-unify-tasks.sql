-- PREFLIGHT READ-ONLY — penyatuan tugas penjemputan (2026-11-18)
--
-- Jalankan HANYA sebagai SELECT. Skrip ini tidak mengubah data.
-- Tujuan: menemukan kelompok yang harus direkonsiliasi manusia SEBELUM
-- constraint/gate cutover diaktifkan. Jangan memilih pemenang otomatis
-- berdasarkan MAX(id), jangan menghapus baris, jangan memindahkan petugas.
--
-- Contoh (BERHENTI saat error; hasil error BUKAN bukti bersih):
--   psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f apps/backend/scripts/preflight-unify-tasks.sql
--
\set ON_ERROR_STOP on
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_catalog;
--
-- Hasil yang diharapkan untuk cutover bersih:
--   q1, q2, q4, q5, q6, q7, q9 = 0 baris (atau daftar rekonsiliasi eksplisit)
--   q3 hanya berisi segmen REASSIGNED yang memang jejak transfer
--   q8 hanya baris historis yang sudah ditandai untuk diperiksa

\echo 'Q1. Dua hasil efektif yang saling bertentangan pada satu kaleng/periode'
WITH latest_per_assignment AS (
  SELECT c.can_id, a.period_year, a.period_month,
         a.id AS assignment_id, a.officer_id, a.status AS assignment_status,
         c.id AS collection_id, c.nominal, c.submit_sequence, c.collected_at,
         ROW_NUMBER() OVER (
           PARTITION BY c.assignment_id, c.can_id
           ORDER BY c.submit_sequence DESC, c.collected_at DESC, c.created_at DESC, c.id DESC
         ) AS rn
  FROM collections c
  JOIN assignments a ON a.id = c.assignment_id
  WHERE c.sync_status = 'COMPLETED'
),
effective AS (
  SELECT * FROM latest_per_assignment WHERE rn = 1
)
SELECT can_id, period_year, period_month,
       count(*) AS effective_results,
       jsonb_agg(jsonb_build_object(
         'assignment_id', assignment_id,
         'officer_id', officer_id,
         'assignment_status', assignment_status,
         'collection_id', collection_id,
         'nominal', nominal,
         'submit_sequence', submit_sequence,
         'collected_at', collected_at
       ) ORDER BY collected_at, collection_id) AS results
FROM effective
GROUP BY can_id, period_year, period_month
HAVING count(*) > 1
ORDER BY effective_results DESC, can_id;

\echo 'Q2. Pasangan visit↔koleksi pada kaleng/periode yang sama, dibedakan menurut kekuatan bukti'
SELECT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'collections'
    AND column_name = 'source_visit_id'
) AS has_source_visit_id \gset
\if :has_source_visit_id
-- Nomor versi unik per assignment+kaleng; jangan memilih pemenang lintas segmen.
WITH collection_latest AS (
  SELECT DISTINCT ON (c.assignment_id, c.can_id)
         c.id, c.can_id, c.assignment_id, c.officer_id, c.nominal,
         c.source_visit_id, c.submit_sequence, c.offline_id,
         a.can_id AS task_can_id, a.officer_id AS task_officer_id,
         a.period_year, a.period_month
  FROM collections c
  JOIN assignments a ON a.id = c.assignment_id
  WHERE c.sync_status = 'COMPLETED'
  ORDER BY c.assignment_id, c.can_id, c.submit_sequence DESC
), evidence AS (
  SELECT v.can_id, v.period_year, v.period_month,
         v.id AS visit_id, v.outcome AS visit_outcome,
         v.officer_id AS visit_officer_id, v.assignment_id AS visit_assignment_id,
         c.id AS collection_id, c.assignment_id AS collection_assignment_id,
         c.officer_id AS collection_officer_id, c.can_id AS collection_can_id,
         c.period_year AS collection_period_year, c.period_month AS collection_period_month,
         c.submit_sequence, c.source_visit_id, c.nominal, v.visited_at,
         (COALESCE(c.source_visit_id = v.id, FALSE)
           OR COALESCE(c.offline_id = v.offline_id, FALSE)) AS linked,
         (v.assignment_id IS NULL OR v.officer_id IS NULL OR c.officer_id IS NULL) AS identity_missing,
         (v.can_id IS DISTINCT FROM c.can_id
           OR v.period_year IS DISTINCT FROM c.period_year
           OR v.period_month IS DISTINCT FROM c.period_month
           OR c.task_can_id IS DISTINCT FROM c.can_id
           OR c.task_officer_id IS DISTINCT FROM c.officer_id
           OR (v.assignment_id IS NOT NULL AND v.assignment_id <> c.assignment_id)
           OR (v.officer_id IS NOT NULL AND c.officer_id IS NOT NULL AND v.officer_id <> c.officer_id)
           OR (COALESCE(c.offline_id = v.offline_id, FALSE)
               AND c.source_visit_id IS NOT NULL AND c.source_visit_id <> v.id)) AS identity_conflict,
         ((v.outcome = 'ISI' AND c.nominal = 0)
          OR (v.outcome = 'KOSONG' AND c.nominal > 0)) AS outcome_conflict
  FROM can_visits v
  JOIN collection_latest c ON (
    (c.can_id = v.can_id AND c.period_year = v.period_year AND c.period_month = v.period_month)
    OR c.source_visit_id = v.id
    OR c.offline_id = v.offline_id
  )
  WHERE v.outcome IN ('ISI', 'KOSONG')
)
SELECT CASE
         WHEN linked AND identity_conflict THEN 'KONFLIK'
         WHEN NOT identity_missing AND linked THEN 'TERTAUT'
         WHEN NOT identity_missing AND NOT identity_conflict AND outcome_conflict THEN 'KONFLIK'
         ELSE 'PERLU_REKONSILIASI'
       END AS kategori,
       CASE
         WHEN linked AND identity_conflict THEN 'Tautan sumber bertentangan dengan identitas'
         WHEN identity_missing THEN 'Identitas tugas atau petugas tidak lengkap'
         WHEN linked THEN 'Identitas cocok dan ada tautan sumber eksplisit'
         WHEN identity_conflict THEN 'Pasangan tanpa tautan sah dan identitas berbeda'
         WHEN outcome_conflict THEN 'Tugas sama dengan hasil berbeda tanpa tautan sumber'
         ELSE 'Tugas dan hasil saja bukan bukti kejadian yang sama'
       END AS alasan,
       can_id, period_year, period_month, visit_id, visit_outcome, visit_officer_id,
       visit_assignment_id, collection_id, collection_assignment_id, collection_officer_id,
       collection_can_id, collection_period_year, collection_period_month,
       submit_sequence, source_visit_id, nominal, visited_at
FROM evidence
ORDER BY kategori, can_id, period_year, period_month, visited_at, visit_id, collection_id;
\else
\echo 'Q2 pra-migrasi: kolom relasi sumber pada collections belum ada — relasi sumber belum dapat dinilai. Jalankan ulang Q2 setelah migrasi 0033.'
SELECT 'PERLU_REKONSILIASI' AS kategori,
       v.can_id, v.period_year, v.period_month,
       v.id               AS visit_id,
       v.outcome          AS visit_outcome,
       v.officer_id       AS visit_officer_id,
       v.assignment_id    AS visit_assignment_id,
       c.id               AS collection_id,
       c.assignment_id    AS collection_assignment_id,
       c.officer_id       AS collection_officer_id,
       c.submit_sequence,
       c.nominal,
       v.visited_at,
       'Relasi sumber belum dapat dinilai: kolom relasi sumber pada collections belum ada (migrasi 0033).' AS alasan
FROM can_visits v
JOIN (
  SELECT DISTINCT ON (c.assignment_id, c.can_id)
         c.id, c.can_id, c.assignment_id, c.officer_id, c.nominal, c.submit_sequence,
         a.period_year, a.period_month
  FROM collections c
  JOIN assignments a ON a.id = c.assignment_id
  WHERE c.sync_status = 'COMPLETED'
  ORDER BY c.assignment_id, c.can_id, c.submit_sequence DESC
) c
  ON c.can_id = v.can_id
  AND c.period_year = v.period_year
  AND c.period_month = v.period_month
WHERE v.outcome IN ('ISI', 'KOSONG')
ORDER BY v.can_id, v.period_year, v.period_month, v.visited_at;
\endif

\echo 'Q3. Segmen assignment per kaleng/periode (deteksi transfer vs duplikat nyata)'
SELECT can_id, period_year, period_month,
       count(*) AS total_rows,
       count(*) FILTER (WHERE status = 'REASSIGNED') AS reassigned_rows,
       count(*) FILTER (WHERE status <> 'REASSIGNED') AS effective_rows,
       array_agg(id ORDER BY created_at) AS assignment_ids,
       array_agg(officer_id ORDER BY created_at) AS officer_ids,
       array_agg(status ORDER BY created_at) AS statuses
FROM assignments
GROUP BY can_id, period_year, period_month
HAVING count(*) > 1
ORDER BY effective_rows DESC, total_rows DESC;

\echo 'Q4. Lebih dari satu segmen ACTIVE pada kaleng/periode yang sama'
SELECT can_id, period_year, period_month, count(*) AS active_rows,
       array_agg(id) AS assignment_ids
FROM assignments
WHERE status = 'ACTIVE'
GROUP BY can_id, period_year, period_month
HAVING count(*) > 1;

\echo 'Q5. Visit tanpa assignment (periodenya tidak dapat dibuktikan dari tugas)'
SELECT id, can_id, officer_id, outcome, period_year, period_month, visited_at
FROM can_visits
WHERE assignment_id IS NULL
ORDER BY visited_at DESC;

\echo 'Q6. Koleksi yang assignment/kaleng/petugasnya tidak konsisten'
SELECT c.id, c.assignment_id, c.can_id, c.officer_id,
       a.can_id AS assignment_can_id,
       a.officer_id AS assignment_officer_id,
       b.branch_id AS can_branch_id,
       o.branch_id AS officer_branch_id
FROM collections c
JOIN assignments a ON a.id = c.assignment_id
JOIN cans b ON b.id = c.can_id
JOIN officers o ON o.id = c.officer_id
WHERE a.can_id <> c.can_id
   OR a.officer_id <> c.officer_id
   OR b.branch_id <> o.branch_id;

\echo 'Q7. Pengembalian yang menunggu penerimaan admin (harus tetap dapat diterima sekali)'
SELECT id, can_id, officer_id, outcome, visited_at, received_at
FROM can_visits
WHERE outcome = 'DIKEMBALIKAN'
  AND received_at IS NULL
ORDER BY visited_at;

\echo 'Q8. Status Nonaktif tanpa bukti pengembalian yang dapat ditautkan'
SELECT b.id, b.condition, b.lifecycle_status,
       (SELECT count(*) FROM can_visits v
         WHERE v.can_id = b.id AND v.outcome = 'DIKEMBALIKAN') AS return_visits,
       (SELECT count(*) FROM can_state_history h
         WHERE h.can_id = b.id AND h.lifecycle_status = 'DIKEMBALIKAN') AS ledger_events
FROM cans b
WHERE b.lifecycle_status = 'DIKEMBALIKAN' OR b.condition = 'DIKEMBALIKAN'
ORDER BY b.updated_at DESC;

\echo 'Q9. Assignment/tugas yang belum tertaut ke period_can_tasks (setelah migrasi 0032)'
SELECT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'assignments'
    AND column_name = 'task_id'
) AS has_task_id \gset
\if :has_task_id
  SELECT id, can_id, period_year, period_month, status, kind, task_id
  FROM assignments
  WHERE task_id IS NULL
  ORDER BY period_year DESC, period_month DESC;
\else
  \echo 'Q9 dilewati: kolom assignments.task_id belum ada. Jalankan Q9 setelah migrasi 0032.'
\endif

\echo 'Q10. Distribusi status/kondisi kaleng (baseline angka sebelum cutover)'
SELECT condition, lifecycle_status, is_active, count(*) AS cans
FROM cans
GROUP BY condition, lifecycle_status, is_active
ORDER BY condition, lifecycle_status, is_active;

COMMIT;
