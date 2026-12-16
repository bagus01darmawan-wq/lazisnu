-- Penanda payload yang perlu diperiksa petugas/admin karena bukti (lifecycle
-- kaleng pada waktu tindakan) tidak cukup untuk disimpulkan dengan yakin.
-- Additive; hasil yang sudah tersimpan tidak ditulis ulang.
ALTER TABLE "collections"
  ADD COLUMN IF NOT EXISTS "needs_review" boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "collections_needs_review_idx"
  ON "collections" ("needs_review")
  WHERE "needs_review";
