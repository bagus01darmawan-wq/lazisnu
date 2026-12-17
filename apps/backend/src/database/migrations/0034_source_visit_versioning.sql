-- Satu baris dasar per visit Kosong, tetapi versi koreksi boleh berbagi
-- source_visit_id agar rantai hasil tetap satu identitas.
DROP INDEX IF EXISTS "collections_source_visit_unq";

CREATE UNIQUE INDEX IF NOT EXISTS "collections_source_visit_base_unq"
  ON "collections" ("source_visit_id")
  WHERE "source_visit_id" IS NOT NULL AND "submit_sequence" = 1;

CREATE INDEX IF NOT EXISTS "collections_source_visit_idx"
  ON "collections" ("source_visit_id");
