---
trigger: manual
---

# Rule: Sprint Aktif
# Scope: Semua agent — baca ini untuk posisi pengembangan saat ini
# Perbarui berkas ini setiap kali batch atau fase berubah

---

## Status Saat Ini

- Diperbarui: 2026-12-29 (batch dokumentasi sisir aturan — 15 temuan ditetapkan sebagai batch berikutnya)
- Batch dokumentasi 29 Des 2026: aturan disisir mengikuti keputusan pemilik atas 15 temuan sisir aturan (kontrak nominal BERISI/KOSONG, Baileys satu-satunya jalur WhatsApp, nama env aktual + `.env.example` PWA/gateway, Node >=22/CI-Docker 24, APK 2 varian, contoh salah diganti penunjuk kode, dokumen UI 07/11/12 ditandai PAUSE menunggu perubahan tampilan mengikuti mock dashboard). Ini batch dokumentasi: penghapusan kode provider Fonnte/Meta dan pekerjaan kode lain dari keputusan tersebut menyusul pada batch kode tersendiri.
- Fase aktif: pasca-Batch 12 — gerbang rilis PWA
- Batch terakhir: Batch 12 — 26 Des 2026 (commit `402f7ae`, `80a60df`, `b9a0db3`)
- Batch berikutnya: Batch dokumentasi sisir aturan — 15 temuan (29 Des 2026; rincian di atas)
- Jarak `staging` ke `main`: 327 commit (diukur 29 Des 2026 terhadap `origin/main`; `origin/main` juga punya 11 commit lama yang belum ada di `staging`)

## Gerbang Rilis Tertunda

Rujukan: `docs/pwa-241-progress.md` dan `README.md`.
- Smoke Docker/Compose PWA dan DNS antarcontainer (`bash scripts/test-pwa-staging-image.sh`) di host uji Docker — tertunda.
- Aktivasi staging HTTPS (DNS/TLS, VM, akun, monitor staging) sebelum deploy manual — tertunda.
- Uji Safari dan PWA dari Layar Utama pada iPhone fisik (mode pesawat, tutup/buka, ACK hilang, lintas peran, BA/PDF/tanda tangan, rollback IndexedDB v5) — tertunda.
- Pilot — tertunda; belum ada klaim siap pilot.

## Jangan Diulang

Belum ada entri. Bila ada, tulis satu entri per baris.

## Keputusan

Lihat [docs/implementation/decisions-log.md](../../docs/implementation/decisions-log.md).

---

*Lazisnu Infaq Collection System — rules/10-sprint-aktif.md*
