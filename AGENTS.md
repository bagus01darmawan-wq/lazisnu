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

## Hierarki aturan (tangga wasit)
Bila dua sumber bertabrakan, yang lebih tinggi menang dan yang lebih rendah dianggap basi untuk dicatat/dibersihkan:
1. Keputusan pemilik terbaru di `docs/implementation/decisions-log.md` (nomor terbesar menang).
2. Aturan bisnis `.agents/rules/04-business-rules.md`.
3. Aturan area `.agents/rules/` lainnya.
4. Contoh kode dan daftar salinan di berkas aturan.
Kode aktual adalah kebenaran untuk pertanyaan "apa yang ada" (daftar endpoint, skema, nama variabel); keputusan pemilik tetap menang untuk "apa yang seharusnya" — kode yang menyimpang dari keputusan adalah kode yang salah.

## Aturan keras
- Tabel `collections` immutable: koreksi hanya lewat resubmit (INSERT baru + sequence++, bukan UPDATE/DELETE). Pagar database saat ini (`apps/backend/src/database/migrations/0004_immutable_rule.sql`) hanya memblokir DELETE dan UPDATE yang mengubah `nominal`; kolom lain tidak terblokir di level database, dan keberadaan rule di database produksi tidak terbukti dari repo (jalur `drizzle-kit push` dapat melewatkan migrasi).
- `staging` adalah jalur integrasi; `main` hanya lewat PR dengan status `CI status` hijau.
- Tidak ada key, token, atau rahasia di repo; key baru disimpan di luar repo.
- Tes unit diletakkan di folder `__tests__` di samping folder sumbernya.

## Definisi selesai satu batch
Sebesar gerbang yang benar-benar jalan, tidak lebih:
- `bash scripts/cek-lokal.sh` hijau untuk area yang berubah. Isi aktual `scripts/cek-lokal.sh`: build shared types, cek lokasi tes, lint/typecheck, Prettier mobile, cek migration orphans (backend), dan **Test PWA** bila area PWA terdeteksi berubah (jadi kalimat lama "skrip ini tidak menjalankan tes" tidak berlaku untuk PWA). Tes unit backend/web/mobile tetap dijalankan lewat perintah tes paket masing-masing dan di CI (tiga tes skrip `node --test` di job Verify `ci.yml` — kompatibilitas WebSocket Firebase, esbuild/uuid, dan retensi WhatsApp — juga tidak dijalankan oleh `cek-lokal.sh`). Catatan deteksi area skrip lokal: pola `apps/<area>/*` tidak mengecualikan `*.md` (berbeda dari filter `ci.yml` setelah PR #274 yang mengabaikan `*.md` dan memperlakukan `docs/` serta `.agents/` sebagai dokumen murni), dan bila `@{push}` belum ada fallback `BASE` memilih `origin/main` lebih dulu — di branch baru dari `staging` pakai `bash scripts/cek-lokal.sh --base origin/staging` agar lingkup diff sesuai. Skrip fail-open hanya bila `pnpm` tidak ada di PATH.
- Tes area yang berubah lulus lewat perintah tes paket itu; bukti akhirnya CI pada PR, termasuk status `CI status` hijau.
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
