# AGENTS.md — Panduan Agent Lazisnu

Lazisnu Infaq Collection System adalah monorepo pnpm: `apps/backend` (Fastify + Drizzle),
`apps/web` (Next.js), `apps/mobile` (React Native, APK Android), `apps/pwa` (React + Vite, target iPhone),
`apps/whatsapp-gateway` (Baileys, npm sendiri), dan `packages/shared-types`.
Petugas mencatat penjemputan infaq di lapangan; admin mengelola kaleng, penugasan, setoran, dan BA.
`staging` adalah jalur integrasi; `main` adalah jalur produksi.

## Perintah (dari root repo)
- `pnpm install --frozen-lockfile` | `pnpm build:shared`
- Tes: `pnpm --filter lazisnu-backend test:unit`, `pnpm --filter web test`, `pnpm --filter lazisnu-collector-app test`, `pnpm --filter @lazisnu/pwa test`
- Lint/typecheck: `pnpm --filter <paket> lint`, `pnpm --filter <paket> typecheck`
- Gerbang lokal: `bash scripts/cek-lokal.sh` (`--semua` untuk semua area)

## Aturan keras
- Tabel `collections` immutable, ditegakkan PostgreSQL lewat `apps/backend/src/database/migrations/0004_immutable_rule.sql`; koreksi hanya lewat resubmit (INSERT baru + sequence++, bukan UPDATE/DELETE).
- `staging` adalah jalur integrasi; `main` hanya lewat PR dengan status `CI status` hijau.
- Tidak ada key, token, atau rahasia di repo; key baru disimpan di luar repo.
- Tes unit diletakkan di folder `__tests__` di samping folder sumbernya.

## Definisi selesai satu batch
- Tes, typecheck, dan lint lulus; `bash scripts/cek-lokal.sh` hijau.
- Bila menyentuh PWA, `node scripts/audit-mobile-pwa.mjs --strict` lulus.
- Dokumen terkait diperbarui dan berkas status `.agents/rules/10-sprint-aktif.md` diperbarui.

## Penunjuk
- Status: `.agents/rules/10-sprint-aktif.md`
- Keputusan: `docs/implementation/decisions-log.md`
- Rule per area: `.agents/rules/`
- Kontrak API: `docs/API_DOCUMENTATION.md`
- Blueprint PWA: `docs/mobile-blueprint.md`
- Deploy: `docs/DEPLOYMENT.md`

Mode kerja agent-driven (D-16); skill belajar `lazisnu-*` tersedia bila pengguna memintanya.
Di clone atau worktree baru: `git config core.hooksPath .githooks`.
