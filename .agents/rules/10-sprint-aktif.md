---
trigger: manual
---

# Rule: Sprint Aktif
# Scope: Semua agent — baca ini untuk posisi pengembangan saat ini
# Perbarui berkas ini setiap kali batch atau fase berubah

---

## Status Saat Ini

- Diperbarui: 2027-01-02 (DoD migrasi tampilan web dashboard ke mockup ditetapkan, D-34; K-01–K-04 disetujui pemilik; implementasi tahap 1 dimulai)
- DoD migrasi tampilan web dashboard ke mockup — 2 Jan 2027 (D-34): [`docs/implementation/DOD-MIGRASI-WEB-MOCKUP.md`](../../docs/implementation/DOD-MIGRASI-WEB-MOCKUP.md) ditetapkan resmi dan tersambung ke sprint ini. Migrasi `apps/web` ke `mockups/dashboard/` dimulai setelah perintah eksplisit pemilik 2 Jan 2027; K-01–K-04 sudah disetujui pemilik mengikuti rekomendasi DoD (mode terang/gelap mockup, restyle login, label & grup menu mockup, verifikasi visual checklist + screenshot). Implementasi tahap 1 berjalan di PR #287 (branch `feat/web-mockup-fondasi-overview`: fondasi token/tema terang-gelap, font Plus Jakarta Sans, shell/sidebar/topbar, pilot Overview); belum merge dan menunggu verifikasi visual/staging.
- Penutupan utang audit dependensi — 1 Jan 2027 (PR #280, sudah masuk `staging`): `pnpm audit` 25 → **0 advisory**, basis `security/audit-baseline.json` tidak diubah. Sumbernya pin keamanan lama di `pnpm-workspace.yaml` yang tertinggal: `ws` → 6.2.9/7.5.16/8.23.4, `js-yaml` → 3.15.3/4.3.3, `@grpc/grpc-js` → 1.14.6, `@isaacs/nonrecursive-glob-match` → 1.1.11 (menutup 6 HIGH + moderat/low). Dua advisory `glob` dan `minimatch@10` tanpa tambalan se-major ditutup lewat lompatan mayor: semua jalur `glob` → 15.0.20 (jembatan `glob.sync()` untuk Jest 29 dibuat ulang sebagai `patches/glob@15.0.20.patch`), `minimatch` 11.0.25 untuk `typescript-estree` dan `test-exclude`. Diverifikasi: gerbang lokal hijau, backend 1056 / web 105 / mobile 381 / PWA lulus, `--frozen-lockfile` lolos. Utang ini terlihat karena job audit hanya berjalan saat lockfile berubah (terpicu PR #279).
- Workflow lockfile Dependabot diperiksa read-only — 1 Jan 2027 (D-33, PR #282 sudah masuk `staging`): `lockfile-fix.yml` (`pull_request_target` + `contents: write`) diganti `lockfile-check.yml` (`pull_request`, `contents: read`). Penyebab lama: GitHub memblokir `pull_request_target` di repo publik tanpa Actions policy sejak 2 Des 2026, sehingga semua run `startup_failure` dengan 0 job. Workflow baru hanya memeriksa `pnpm install --frozen-lockfile --lockfile-only --ignore-scripts` untuk PR Dependabot dan gagal dengan anotasi bila lockfile basi; auto-commit/push ke branch Dependabot tidak dikembalikan. Tidak menambah run pada push/merge.
- Perbaikan tooling lokal Windows — 1 Jan 2027 (cabang `fix/tooling-lokal-dan-readme`, PR ke `staging`): `scripts/db-sync-test.sh` kini menaruh opsi `psql` sebelum URL (di Windows `psql "$URL" -c …` mengabaikan `-c` sehingga `DROP SCHEMA` diam-diam tidak jalan tetapi exit 0), menghapus juga skema `drizzle` agar migrasi diterapkan ulang dari nol, menolak hitungan tabel yang tidak terbaca, dan mencari `psql` di lokasi instalasi Windows bila tidak ada di PATH. Skrip `test:unit`/`test:integration`/`test:all` di `apps/backend/package.json` tidak bisa jalan di cmd.exe (karakter `|` dalam pola dan prefiks `NODE_ENV=test`): pola dipecah tanpa pipa dan `NODE_ENV` diisi lewat devDependency `cross-env`. README backend: 37 → 38 file migrasi. Tanpa perubahan perilaku aplikasi.
- Perbaikan susulan Batch 13 — 1 Jan 2027 (PR #278, sudah masuk `staging`; tanpa perubahan perilaku): `.env.example` dan contoh env di `09-environment-variables.md` dikembalikan lolos validasi (URL/token antrean gateway dikomentari — placeholder lama 42/46 karakter gagal terhadap regex 43 sehingga salinan apa adanya tidak bisa boot); kode mati `sendBulkNotifications` + ekspor default dihapus dari `services/whatsapp.ts`; tes regresi D-32 memastikan fungsi provider lama tetap tidak diekspor. Implementasi Opsi B (PR #277, ditutup pemilik) yang tidak dipakai diarsipkan hanya di lokal: `arsip/batch-13-opsi-b`.
- Batch dokumentasi 29 Des 2026: aturan disisir mengikuti keputusan pemilik atas 15 temuan sisir aturan (kontrak nominal BERISI/KOSONG, Baileys satu-satunya jalur WhatsApp, nama env aktual + `.env.example` PWA/gateway, Node >=22/CI-Docker 24, APK 2 varian, contoh salah diganti penunjuk kode, dokumen UI 07/11/12 ditandai PAUSE menunggu perubahan tampilan mengikuti mock dashboard). Batch dokumentasi ini sudah masuk `staging` lewat PR #271/#272; verifikasi penutupannya ada di PR #275.
- Fase aktif: pasca-Batch 12 — gerbang rilis PWA
- Batch terakhir: Batch 13 — 30 Des 2026 (PR #276; D-29 menutup `POST /v1/scheduler/generate-tasks`, D-32 menghapus kode/env/test provider Fonnte/Meta sehingga WhatsApp hanya lewat gateway Baileys dan OTP tanpa gateway mengembalikan `502 WA_NOT_CONFIGURED`; D-27 dicatat sudah selesai di Batch 8 `0558868`)
- Batch berikutnya: belum ditetapkan pemilik — jangan mulai batch baru tanpa perintah eksplisit. DoD migrasi tampilan web (D-34) sudah tersedia sebagai acuan bila batch tersebut dipilih; gerbang rilis PWA masih tertunda (daftar di bawah).
- Jarak `staging` ke `main`: 330 commit (diukur 29 Des 2026 terhadap `origin/main` `a2b3394`; `origin/main` juga punya 11 commit lama yang belum ada di `staging`)

## Gerbang Rilis Tertunda

Rujukan: `docs/pwa-241-progress.md` dan `README.md`.
- Smoke Docker/Compose PWA dan DNS antarcontainer (`bash scripts/test-pwa-staging-image.sh`) di host uji Docker — tertunda.
- Aktivasi staging HTTPS (DNS/TLS, VM, akun, monitor staging) sebelum deploy manual — tertunda.
- Uji Safari dan PWA dari Layar Utama pada iPhone fisik (mode pesawat, tutup/buka, ACK hilang, lintas peran, BA/PDF/tanda tangan, rollback IndexedDB v5) — tertunda.
- Pilot — tertunda; belum ada klaim siap pilot.

## Jangan Diulang

- Jangan menghidupkan kembali provider WhatsApp Fonnte/Meta atau env `WA_PROVIDER`/`WA_BUSINESS_API_URL`/`WA_PHONE_NUMBER_ID`/`WA_ACCESS_TOKEN`: D-32 sudah dieksekusi di Batch 13, satu-satunya jalur WA adalah gateway Baileys (`WA_GATEWAY_*`).
- Jangan menghidupkan kembali endpoint `POST /v1/scheduler/generate-tasks`: D-29 sudah dieksekusi di Batch 13; penugasan robot hanya lewat `prepare-draft` + persetujuan staf dan penugasan manual Admin Ranting.
- Jangan mengulang batch dokumentasi sisir aturan 29 Des 2026 (15 temuan); sudah masuk lewat PR #271/#272 dan diverifikasi di PR #275.
- Jangan memakai `pull_request_target` di repo publik ini: GitHub memblokirnya secara default sejak 2 Des 2026 tanpa Actions event policy, dan run berakhir `startup_failure` tanpa job maupun pesan di API. Untuk pekerjaan atas PR Dependabot pakai `pull_request` read-only (`contents: read`, tanpa `secrets`, tanpa push ke branch PR).

## Keputusan

Lihat [docs/implementation/decisions-log.md](../../docs/implementation/decisions-log.md).
- DoD migrasi tampilan web mockup: [docs/implementation/DOD-MIGRASI-WEB-MOCKUP.md](../../docs/implementation/DOD-MIGRASI-WEB-MOCKUP.md) (D-34)

---

*Lazisnu Infaq Collection System — rules/10-sprint-aktif.md*
