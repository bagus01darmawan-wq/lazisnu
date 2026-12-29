---
trigger: manual
---

# Rule: Sprint Aktif
# Scope: Semua agent — baca ini untuk posisi pengembangan saat ini
# Perbarui berkas ini setiap kali batch atau fase berubah

---

## Status Saat Ini

- Diperbarui: 2026-12-29 (verifikasi dan penutupan pencatatan sisir aturan di PR #275; pengukuran ulang jarak `staging`→`main`)
- Fase aktif: pasca-Batch 12 — gerbang rilis PWA (syarat rilis yang masih tertunda ada di bagian "Gerbang Rilis Tertunda" di bawah; belum ada klaim siap pilot)
- Batch kode terakhir: Batch 12 — 26 Des 2026 (commit `402f7ae`, `80a60df`, `b9a0db3`)
- Batch dokumentasi sisir aturan 29 Des 2026 (15 temuan): **sudah masuk `staging` dan diverifikasi di PR #275 — jangan diulang sebagai batch baru.** Temuan ke-2 masuk lewat PR #271 (`5d2d6bb`); temuan ke-1 dan ke-3–15 masuk lewat PR #272 (`af07d24`). Dokumen rujukan hasil verifikasi: `docs/laporan-verifikasi-sisir-aturan-2026-12-29.md`. Catatan kronologi murni dari commit/PR (tanpa menebak niat): PR #272 sempat menulis label "yang menyeleweng" pada berkas ini tanpa menjelaskan maksudnya di berkas; PR #273 lalu menetapkan nama batch yang sama sebagai "Batch berikutnya" walaupun isinya sudah ter-merge; PR #274 menimpa baris `Diperbarui` tetapi meninggalkan baris `Batch berikutnya` tersebut. PR #275 merapikan pencatatannya.
- Batch berikutnya: **belum ditetapkan pemilik — jangan mulai batch baru tanpa perintah eksplisit pemilik.** Yang sudah diputuskan tetapi memang menunggu batch tersendiri (lihat `docs/implementation/decisions-log.md`):
  - Penutupan endpoint `generate-tasks` (D-29) dan/atau penghapusan kode provider Fonnte/Meta sampai ke akar sehingga WhatsApp hanya lewat gateway Baileys (D-32), dalam batch kode tersendiri. Sebelum deploy penghapusan Fonnte/Meta, gateway Baileys dan `WA_GATEWAY_QUEUE_URL`/`WA_GATEWAY_QUEUE_TOKEN` harus sudah aktif di server target agar OTP tetap terkirim.
  - Pengelolaan akun staf ranting oleh Admin Ranting (D-27), setelah rincian aksinya disepakati pemilik.
  - Penyelesaian gerbang rilis PWA yang tertunda (daftar di bawah; beberapa butir memerlukan host Docker uji, VM/akses infrastruktur, dan iPhone fisik).
- Jarak `staging` ke `main`: **330 commit** (`origin/main..origin/staging`), dan `origin/main` punya **11 commit** yang belum ada di `origin/staging`. Diukur ulang 29 Des 2026 setelah `git fetch origin` terhadap `origin/staging` `d1c60c6` dan `origin/main` `a2b3394` (sebelum merge PR #275; setelah PR #275 di-merge jarak bertambah sesuai commit baru di `staging`).

## Gerbang Rilis Tertunda

Rujukan: `docs/pwa-241-progress.md` dan `README.md`.
- Smoke Docker/Compose PWA dan DNS antarcontainer (`bash scripts/test-pwa-staging-image.sh`) di host uji Docker — tertunda.
- Aktivasi staging HTTPS (DNS/TLS, VM, akun, monitor staging) sebelum deploy manual — tertunda.
- Uji Safari dan PWA dari Layar Utama pada iPhone fisik (mode pesawat, tutup/buka, ACK hilang, lintas peran, BA/PDF/tanda tangan, rollback IndexedDB v5) — tertunda.
- Pilot — tertunda; belum ada klaim siap pilot.

## Jangan Diulang

- Jangan mengulang batch dokumentasi sisir aturan 29 Des 2026 (15 temuan): temuan 2 sudah di PR #271 (`5d2d6bb`) dan temuan 1 & 3–15 sudah di PR #272 (`af07d24`), diverifikasi di PR #275.
- Jangan mengembalikan aturan sesi fail-closed atau logout saat Redis bermasalah / HTTP 5xx saat refresh: sesi bersifat permanen sliding dengan denylist sesi Redis fail-open; logout hanya karena penolakan bisnis eksplisit (`REFRESH_REVOKED`, `ACCOUNT_DISABLED`, `OFFICER_DISABLED`) (D-30, `tokenService.ts`).
- Jangan menulis penugasan "100% manual" atau memakai `generate-tasks` untuk fitur baru: jalur resmi adalah draf robot tanggal 10 & 20 dengan persetujuan staf (`/v1/admin/period-drafts`) dan penugasan manual Admin Ranting (D-29).
- Jangan menambah jalur WhatsApp Fonnte/Meta atau menulisnya sebagai jalur resmi: satu-satunya jalur resmi adalah gateway Baileys (D-32, BR-03). Jangan menghapus kode provider lama di luar batch kode yang disetujui.
- Jangan menulis bahwa setiap simpan koleksi mengirim WA ke pemilik: hasil KOSONG/nominal 0 tidak mengirim WA; hanya `nominal > 0` dengan nomor penerima tersedia (dan resubmit non-replay) yang mengantre WA (BR-03).
- Jangan mengisi kartu Laporan Staf Keuangan placeholder (D-28), menambah tombol tolak draft/countersign (D-23), atau menampilkan aksi BA tingkat 2 ke UI sebelum scope MWC (D-25) — semuanya disengaja oleh pemilik.
- Jangan menjadikan `.agents/rules/07-pedoman-web.md`, `11-design-critique.md`, dan `12-standar-ui-web.md` sebagai acuan perubahan tampilan baru selama label PAUSE-nya masih dipasang (menunggu tampilan mengikuti mock dashboard).

## Keputusan

Lihat [docs/implementation/decisions-log.md](../../docs/implementation/decisions-log.md).

---

*Lazisnu Infaq Collection System — rules/10-sprint-aktif.md*
