# Decisions Log — Lazisnu Implementation Plan

> Dokumen ini mencatat **keputusan produk/teknis pemilik** (D-01 dan seterusnya). Keputusan terbaru mengalahkan yang lebih lama dan mengalahkan berkas aturan lain (lihat tangga wasit di `AGENTS.md`).
> Keputusan yang belum dieksekusi ditandai eksplisit sebagai batch tersendiri.

Terakhir diperbarui: 2027-01-02

---

## Cara Menggunakan Dokumen Ini

1. Setiap keputusan punya **ID unik** (D-01, D-02, dst.)
2. Sebelum mengerjakan sub-bab yang mereferensikan keputusan tertentu, pastikan status = ✅ **Diputuskan**
3. Jika masih ⏳ **Pending**, diskusikan dulu dengan pemilik sebelum lanjut coding
4. Setelah keputusan diambil: catat di kolom "Keputusan", ubah status, dan update task di sub-bab terkait

---

## Daftar Keputusan

### D-01 — OTP Login Petugas: Aktifkan atau Matikan?

| Atribut | Detail |
|---------|--------|
| **ID** | D-01 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 06, Sub-bab 05 |
| **Sumber analisis** | Bab 12 (P0-1) + Bab 19 (R-1) |
| **Konteks** | OTP di-generate dan disimpan ke Redis (TTL 5 menit) tapi tidak pernah dikirim. |
| **Keputusan** | **Opsi A: Aktifkan penuh via WA** — hubungkan `sendOtpMessage(phone, otp)` di `whatsapp.ts`, panggil langsung di `auth.ts`. Tambah OTP delivery & fix lookup phone di mobile. |
| **Diputuskan oleh** | Product Owner — 2026-07-22 |

---

### D-02 — Durasi Refresh Token: 365 Hari untuk Semua Role?

| Atribut | Detail |
|---------|--------|
| **ID** | D-02 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 04, Sub-bab 06 |
| **Keputusan** | 365 hari untuk SEMUA role. Mitigasi: revocation per-device (Bab 20 Fase 1) + biometrik mobile. **Diperbarui 29 Desember 2026 (lihat D-30):** sesi bersifat permanen sliding — rotasi token lunak, dan hanya penolakan bisnis eksplisit (`REFRESH_REVOKED`, `ACCOUNT_DISABLED`, `OFFICER_DISABLED`) yang me-logout petugas; masalah teknis tidak me-logout. |
| **Diputuskan oleh** | Product Owner — 2026-07-21 |

---

### D-03 — Model Sesi Perangkat: Multi-device?

| Atribut | Detail |
|---------|--------|
| **ID** | D-03 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 06, Sub-bab 04 |
| **Keputusan** | Multi-device, overwrite per device. Login ulang di perangkat sama menimpa key itu saja. |
| **Diputuskan oleh** | Product Owner — 2026-07-21 |

---

### D-04 — Reuse Detection: Aktifkan atau Tidak?

| Atribut | Detail |
|---------|--------|
| **ID** | D-04 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 06 |
| **Keputusan** | Tidak diaktifkan. Refresh JTI basi → 401 REFRESH_REVOKED biasa, tanpa revoke massal. |
| **Diputuskan oleh** | Product Owner — 2026-07-21 |

---

### D-05 — Scheduler: BullMQ Cron In-process + HTTP Fallback?

| Atribut | Detail |
|---------|--------|
| **ID** | D-05 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 02, Sub-bab 07 |
| **Keputusan** | Aktifkan BullMQ cron DAN pertahankan HTTP /v1/scheduler/* sebagai fallback manual. **Diperbarui 29 Desember 2026 (lihat D-29):** dua jalur penugasan resmi hidup bersama — draft robot tanggal 10 & 20 yang disetujui staf, dan penugasan manual Admin Ranting lewat web. Endpoint lama `generate-tasks` yang menulis tugas tanpa persetujuan staf ditutup pada batch kode tersendiri. |
| **Diputuskan oleh** | Tim teknis — 2026-07-21 |

---

### D-06 — Strategi Assignment Generator & Background Scheduler: Hapus Total atau Pertahankan?

| Atribut | Detail |
|---------|--------|
| **ID** | D-06 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 02, Sub-bab 07 |
| **Konteks** | Scheduler background tanggal 1 tidak dibutuhkan karena penugasan kaleng dilakukan murni secara manual/bulk oleh Admin Web. |
| **Keputusan** | **Hapus Total** — Hapus background cron scheduler tanggal 1 (`scheduler.worker.ts`) dan helper code mati dari backend. Penugasan 100% via Admin Web (manual/bulk per dukuh). **Dibatalkan sebagian 29 Desember 2026 (lihat D-29):** penugasan tidak lagi 100% manual; draft robot tanggal 10 & 20 yang disetujui staf adalah jalur resmi kedua. Yang tetap dihapus adalah scheduler tanggal 1 dan endpoint `generate-tasks` (penutupan di batch kode). |
| **Diputuskan oleh** | Product Owner — 2026-07-22 |

---

### D-07 — Blacklist Access Token: Hapus Kode Mati?

| Atribut | Detail |
|---------|--------|
| **ID** | D-07 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 06 (R-3, P0-3) |
| **Keputusan** | Hapus kode blacklist (auth.ts:530-542). Terima window revoke 15 menit (TTL access token). |
| **Diputuskan oleh** | Tim teknis — 2026-07-21 |

---

### D-08 — Redis Fallback: Fail-Open atau Fail-Closed?

| Atribut | Detail |
|---------|--------|
| **ID** | D-08 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 04, Sub-bab 07 |
| **Keputusan** | Fail-closed di production: Redis null + NODE_ENV=production → throw 503. Di dev: fallback + log warning. **Diperbarui 29 Desember 2026 (lihat D-30):** khusus denylist sesi, perilakunya fail-open agar gangguan Redis tidak me-logout petugas lapangan; fail-closed tetap untuk hal lain di production. |
| **Diputuskan oleh** | Tim teknis — 2026-07-21 |

---

### D-09 — Biometrik Mobile: Wajib atau Opsional?

| Atribut | Detail |
|---------|--------|
| **ID** | D-09 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 05, Sub-bab 08 |
| **Keputusan** | Opsional (toggle On/Off). Sidik jari = gate ke refresh token di Keystore, bukan bypass server. |
| **Diputuskan oleh** | Product Owner — 2026-07-21 |

---

### D-10 — sync_queues Dead Schema: DROP atau Pertahankan?

| Atribut | Detail |
|---------|--------|
| **ID** | D-10 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 03, Sub-bab 07 |
| **Konteks** | Tabel sync_queues ada di schema tapi tidak pernah dipakai. Mekanisme MMKV + batch endpoint sudah terbukti. |
| **Keputusan** | **Opsi A: DROP via migrasi drizzle sampai bersih** — hapus tabel dari schema DB, migrasi, dan shared-types. |
| **Diputuskan oleh** | Product Owner — 2026-07-22 |

---

### D-11 — Role BENDAHARA: Hapus dari Sistem?

| Atribut | Detail |
|---------|--------|
| **ID** | D-11 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Sub-bab 02 (C4/C6), Sub-bab 03 (E1) |
| **Konteks** | Rencana organisasi terbaru tidak memiliki posisi bendahara (0 akun di production & staging). Role ini tersisa dari desain PRD lama dan membuat verifikasi route (D7) terhambat. |
| **Keputusan** | **Opsi A: Hapus total** — hapus nilai `BENDAHARA` dari enum `user_role` (migrasi 0005), semua guard role di backend/web/mobile, shared-types, dan docs. Path `/v1/bendahara/*` semula dipertahankan, tetapi **sudah diganti nama menjadi `/v1/laporan/*` tanpa alias** (keputusan pemilik 23 Desember 2026), tetap khusus `ADMIN_KECAMATAN` + `ADMIN_RANTING`; Staf Keuangan tidak diberi akses baca laporan web. |
| **Diputuskan oleh** | Product Owner — 2026-08-03 |

---

### D-12 — Purge Coretan Lintas-Distrik (F2): Perlu Scope Check?

| Atribut | Detail |
|---------|--------|
| **ID** | D-12 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Backlog C1 (F2, review-T5) |
| **Konteks** | `DELETE /admin/signatures` hanya cek role + prefix key, tanpa cek distrik. |
| **Keputusan** | **Tidak diperbaiki (WONTFIX)** — organisasi hanya punya SATU distrik/kecamatan, sehingga skenario admin-distrik-lain praktis tidak ada. |
| **Diputuskan oleh** | Product Owner — 2026-09-22 |

---

### D-13 — Dedup Sapu per HP (M2): Satu Keuangan Pegang 2 Ranting?

| Atribut | Detail |
|---------|--------|
| **ID** | D-13 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | Backlog C1 (M2, review-T11) |
| **Konteks** | Dedup sapu per (template+HP) 20 jam bisa men-suppress ranting kedua bila 1 Keuangan mencakup 2 ranting eskalasi bareng. |
| **Keputusan** | **Tidak diperbaiki (WONTFIX)** — ketentuan organisasi: satu ranting satu bendahara; satu orang Keuangan hanya pegang 1 ranting, sehingga kasusnya tidak terjadi. |
| **Diputuskan oleh** | Product Owner — 2026-09-22 |

---

### D-14 — Format PDF BA Mengikuti Ketentuan Organisasi (F7)

| Atribut | Detail |
|---------|--------|
| **ID** | D-14 |
| **Status** | ✅ Diputuskan dan terimplementasi |
| **Direferensikan di** | Backlog C1 (F7), `baPdfService.ts:169` |
| **Sumber format** | `contoh BA.docx` (Lampiran 5 BAST `F-NUCARE/PYL-10 Rev. 0`) — kop logo NUCARE-LAZISNU |
| **Keputusan** | PDF BA mengikuti formulir org, bukan format dev: (1) Nomor BA `001/BA/{bulan romawi}/{tahun}` — BA PPK→ranting urut **per ranting jalan terus lintas bulan**, BA ranting→MWC urut **per MWC jalan terus lintas bulan** (bulan/tahun = bulan pengesahan); (2) Hari/tanggal = tanggal pengesahan (FINAL); (3) Alamat = nama ranting ybs; (4) No SK dikosongkan; (5) Nominal = total snapshot TERKUNCI + terbilang; (6) Waktu penghimpunan = periode bulan (mis. September 2026); (7) Kolom Mengetahui DIHILANGKAN; (8) Kop logo sama dengan docx. Pernyataan generik + potong-95-huruf (F7) diganti susunan BAST: identitas PIHAK PERTAMA/KEDUA + nominal + waktu. Butuh: kolom nomor BA (migrasi), counter sekuens per ranting/MWC anti-balapan, fungsi terbilang ID, embed logo PNG, snapshot/hash ikut nomor. |
| **Diputuskan oleh** | Product Owner — 2026-09-22 |

---

### D-15 — API key tokenrouter di `opencode.json`

| Atribut | Detail |
|---------|--------|
| **ID** | D-15 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | `opencode.json`, harness agent |
| **Konteks** | API key tokenrouter sempat ter-commit di `opencode.json` (commit `6ed5f53`). |
| **Keputusan** | Key sudah dirotasi sebelum 27 Desember 2026; key lama dianggap mati. Key baru disimpan di luar repo dan tidak pernah ditulis ke repo. Baris `apiKey` dihapus dari `opencode.json`; `baseURL` dan `model` dipertahankan. |
| **Diputuskan oleh** | Pemilik repo — sebelum 27 Desember 2026 |

---

### D-16 — Mode Kerja Agent-Driven

| Atribut | Detail |
|---------|--------|
| **ID** | D-16 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | `AGENTS.md`, `.agents/rules/05-konvensi-kode.md`, skill `lazisnu-*` |
| **Konteks** | Aturan lama mewajibkan mode belajar dan Learning Checkpoint pada setiap perubahan. |
| **Keputusan** | Mode kerja agent-driven sebagai baku: agent mengerjakan tugas langsung. Skill belajar `lazisnu-*` tetap tersedia bila pengguna meminta; Learning Checkpoint tidak wajib. |
| **Diputuskan oleh** | Pemilik repo — 26 Desember 2026 |

---

### D-17 — Platform Mobile: APK Android dan PWA iPhone

| Atribut | Detail |
|---------|--------|
| **ID** | D-17 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | `.agents/rules/rules.md`, `.agents/rules/06-pedoman-mobile.md`, `.agents/rules/00-project-overview.md` |
| **Konteks** | Aturan lama menyatakan mobile Android-only dan mengabaikan iOS. |
| **Keputusan** | Platform mobile adalah APK Android (`apps/mobile`) dan PWA untuk iPhone (`apps/pwa`). Aturan "Android only" dicabut; aplikasi iOS native tetap tidak dikembangkan. |
| **Diputuskan oleh** | Pemilik repo — 26 Desember 2026 |

---

### D-18 — Lokasi Berkas Tes Unit di `__tests__`

| Atribut | Detail |
|---------|--------|
| **ID** | D-18 |
| **Status** | ✅ Diputuskan |
| **Direferensikan di** | `.agents/rules/05-konvensi-kode.md`, `scripts/cek-lokasi-tes.mjs`, `.github/workflows/ci.yml` |
| **Konteks** | Letak berkas tes tidak konsisten; sebagian berdampingan dengan berkas sumber. |
| **Keputusan** | Tes unit backend, web, dan mobile diletakkan di folder `__tests__` di samping folder sumbernya, bukan di samping berkas sumber. `apps/pwa/test`, `apps/whatsapp-gateway/test`, dan `scripts/*.test.mjs` dibiarkan. Ditegakkan oleh skrip `node scripts/cek-lokasi-tes.mjs` pada fase 5. |
| **Diputuskan oleh** | Pemilik repo — 26 Desember 2026 |

---

### D-19 — Istilah Netral Pengganti Label Eskalasi

| Atribut | Detail |
|---------|--------|
| **ID** | D-19 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Label "Eskalasi >24 jam" menyiratkan perpindahan kewenangan, padahal sejak revisi 2026-11-03 Staf Pengumpulan dan Staf Keuangan dapat menyetujui draft periode kapan pun; penanda >24 jam hanya penanda waktu menunggu. |
| **Keputusan** | Label UI memakai istilah netral "Menunggu lama" (status internal `ESCALATED` boleh tetap sebagai kode). Sudah terimplementasi di mobile (`KeuanganScreen`, `PersetujuanScreen`). |
| **Diputuskan oleh** | Pemilik repo — 23 Desember 2026 (audit ulang role non-PPK); dicatat ke log 29 Desember 2026 |

---

### D-20 — Force-Finalize Dipertahankan untuk Admin Ranting

| Atribut | Detail |
|---------|--------|
| **ID** | D-20 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Dokumen 19 November 2026 memutuskan force-FINAL dihapus, tetapi server dan teks UI mempertahankannya tanpa tombol pemilik aksi. |
| **Keputusan** | Force-finalize dipertahankan sebagai kewenangan Admin Ranting untuk rantingnya: hanya bila BA PPK sudah ditandatangani PPK dan di-countersign, masih ada tugas aktif tersisa, dengan alasan tertulis yang tercatat audit; tidak dapat menimpa syarat tanda tangan. Tombol UI dibangun di mobile (`RekapScreen`). Dokumen penghapusan 19 November tidak berlaku. |
| **Diputuskan oleh** | Pemilik repo — 23 Desember 2026 (audit ulang role non-PPK); dicatat ke log 29 Desember 2026 |

---

### D-21 — Backup Hanya Admin Kecamatan

| Atribut | Detail |
|---------|--------|
| **ID** | D-21 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Endpoint backup global semula mengizinkan Admin Ranting memulai/menghentikan backup, melawan SOP. |
| **Keputusan** | Status/start/stop backup hanya untuk `ADMIN_KECAMATAN`. Sudah terimplementasi di `apps/backend/src/routes/admin/backup.ts`. |
| **Diputuskan oleh** | Pemilik repo — 23 Desember 2026 (audit ulang role non-PPK); dicatat ke log 29 Desember 2026 |

---

### D-22 — Label Resmi STAF_KEUANGAN adalah "Staf Keuangan"

| Atribut | Detail |
|---------|--------|
| **ID** | D-22 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Label role `STAF_KEUANGAN` tidak seragam antar app dan masih tercampur sebutan Bendahara. |
| **Keputusan** | Label resmi role di semua app adalah "Staf Keuangan". Kata "Bendahara" hanya untuk sebutan jabatan penandatangan BA (Bendahara Ranting/MWC), bukan label role. |
| **Diputuskan oleh** | Pemilik repo — 23 Desember 2026 (audit ulang role non-PPK); dicatat ke log 29 Desember 2026 |


### D-23 — Tanpa Tombol Tolak Draft dan Countersign

| Atribut | Detail |
|---------|--------|
| **ID** | D-23 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Tidak ada aksi tolak pada persetujuan draft periode maupun countersign BA. |
| **Keputusan** | Ketiadaan tombol tolak adalah desain yang disengaja, bukan celah. Koreksi berjalan lewat edit/hapus item draft dan reopen setoran. |
| **Diputuskan oleh** | Pemilik repo — 23 Desember 2026 (audit ulang role non-PPK); dicatat ke log 29 Desember 2026 |

---

### D-24 — Mobile Acuan, PWA Pengikut untuk iPhone

| Atribut | Detail |
|---------|--------|
| **ID** | D-24 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Melengkapi D-17 soal platform: urutan pengerjaan antar app belum tertulis. |
| **Keputusan** | Aplikasi mobile Android adalah acuan dan fokus pengembangan role non-PPK. PWA mengikuti pola mobile untuk pengguna iPhone dan menyusul setelah mobile, bukan rumah utama non-PPK. |
| **Diputuskan oleh** | Pemilik repo — 22 Desember 2026; dicatat ke log 29 Desember 2026 |

---

### D-25 — Scope Ranting Dulu, BA Tingkat 2 Ditunda ke Scope MWC

| Atribut | Detail |
|---------|--------|
| **ID** | D-25 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Fungsi sign/countersign BA tingkat 2 ada di service tetapi tidak dipanggil route/UI mana pun. |
| **Keputusan** | Selesaikan scope ranting terlebih dahulu; scope MWC menyusul. Seluruh BA tingkat 2 (Bendahara Ranting sign, Bendahara MWC countersign) ditunda sampai scope MWC, tidak ditampilkan di UI dulu, alur service yang ada dibiarkan. |
| **Diputuskan oleh** | Pemilik repo — 22 Desember 2026; dicatat ke log 29 Desember 2026 |

---

### D-26 — Web Admin-Only, Halaman Persetujuan Web Staf Dihapus Terakhir

| Atribut | Detail |
|---------|--------|
| **ID** | D-26 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Web dashboard semula melayani non-PPK; role non-PPK kini dipindah ke mobile/PWA. |
| **Keputusan** | Web dashboard menuju admin-only (Admin Ranting dan Admin MWC). Halaman Persetujuan web staf baru dihapus setelah pekerjaan staf di mobile dan PWA tuntas, bukan ditutup lebih dulu. |
| **Diputuskan oleh** | Pemilik repo — 22–23 Desember 2026; dicatat ke log 29 Desember 2026 |

---

### D-27 — Admin Ranting Mengelola Akun Staf Rantingnya

| Atribut | Detail |
|---------|--------|
| **ID** | D-27 |
| **Status** | ✅ Diputuskan dan terimplementasi (Batch 8, commit `0558868`) |
| **Konteks** | Pengelolaan akun staf ranting semula hanya bisa dilakukan Admin Kecamatan. |
| **Keputusan** | Admin Ranting seharusnya dapat mengelola akun staf rantingnya sendiri; keadaan yang hanya mengizinkan Admin Kecamatan adalah celah scope ranting yang perlu diperbaiki. |
| **Diputuskan oleh** | Pemilik repo — 23 Desember 2026; dicatat ke log 29 Desember 2026 |

---

### D-28 — Kartu Laporan Staf Keuangan Placeholder Disengaja

| Atribut | Detail |
|---------|--------|
| **ID** | D-28 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Kartu Laporan Staf Keuangan masih placeholder. |
| **Keputusan** | Placeholder dibiarkan dulu: isinya berkaitan keluar-masuk uang kas dan sistem penyaluran dana yang belum ada (dokumennya masih disusun). Jangan diisi karangan. |
| **Diputuskan oleh** | Pemilik repo — 23 Desember 2026; dicatat ke log 29 Desember 2026 |

---

### D-29 — Dua Jalur Penugasan Resmi, `generate-tasks` Ditutup

| Atribut | Detail |
|---------|--------|
| **ID** | D-29 |
| **Status** | ✅ Diputuskan dan terimplementasi (Batch 13, PR #276) |
| **Konteks** | D-05/D-06 masih menyatakan scheduler dihapus total dan penugasan 100% manual, padahal draft robot dan penugasan manual sama-sama hidup di kode; endpoint lama `generate-tasks` menulis tugas tanpa persetujuan staf. |
| **Keputusan** | Dua jalur resmi sama-sama hidup: (1) robot menyiapkan draft tiap tanggal 10 dan 20, staf memeriksa lalu menyetujui; (2) penugasan manual Admin Ranting lewat web. Endpoint `generate-tasks` ditutup. Sudah dieksekusi di Batch 13: route `POST /v1/scheduler/generate-tasks` dihapus, `prepare-draft` tetap menjadi jalur robot. |
| **Diputuskan oleh** | Pemilik repo — 23 Desember 2026, ditegaskan 29 Desember 2026; dicatat ke log 29 Desember 2026 |

---

### D-30 — Sesi Permanen Sliding Petugas

| Atribut | Detail |
|---------|--------|
| **ID** | D-30 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Kode memakai rotasi token lunak dan denylist fail-open, sedangkan aturan lama (D-02/D-08) menulis model fail-closed. |
| **Keputusan** | Petugas tidak boleh ter-logout karena masalah teknis (sinyal buruk, server error, token invalid sesaat, gangguan Redis). Logout hanya karena penolakan bisnis eksplisit: `REFRESH_REVOKED`, `ACCOUNT_DISABLED`, `OFFICER_DISABLED`. Jangan "memperbaiki" kode mengikuti model lama. |
| **Diputuskan oleh** | Pemilik repo — ditegaskan 29 Desember 2026; dicatat ke log 29 Desember 2026 |

---

### D-31 — Delegasi Admin Tanpa Fitur

| Atribut | Detail |
|---------|--------|
| **ID** | D-31 |
| **Status** | ✅ Diputuskan |
| **Konteks** | Admin secara default adalah Ketua UPZIS ranting/MWC dan dalam praktik dapat mendelegasikan kepada orang kepercayaan. |
| **Keputusan** | Delegasi tidak memerlukan kode/fitur: ketua sendiri membuka akses akunnya kepada orang tersebut, itu teknis lapangan. Model satu akun satu role bukan celah yang perlu diperbaiki. |
| **Diputuskan oleh** | Pemilik repo — 22 Desember 2026; dicatat ke log 29 Desember 2026 |

---

### D-32 — WhatsApp Hanya Gateway Baileys

| Atribut | Detail |
|---------|--------|
| **ID** | D-32 |
| **Status** | ✅ Diputuskan dan terimplementasi (Batch 13, PR #276) |
| **Konteks** | Aturan menyebut tiga jalur WhatsApp bergantian: gateway Baileys, Fonnte, dan Meta Graph API. |
| **Keputusan** | Satu-satunya jalur WhatsApp adalah gateway Baileys self-hosted (`apps/whatsapp-gateway`), untuk notifikasi pemilik kaleng maupun OTP. Fonnte dan Meta Graph dihapus sampai ke akar (aturan, env, kode provider) pada batch kode tersendiri. Sudah dieksekusi di Batch 13: kode provider langsung, fungsi template/OTP langsung, empat env provider lama, `.env.example`, dan test terkait dihapus; worker dan OTP mewajibkan gateway dan gagal jelas tanpanya. |
| **Diputuskan oleh** | Pemilik repo — 29 Desember 2026 |

---

### D-33 — Workflow Lockfile Dependabot Read-Only

| Atribut | Detail |
|---------|--------|
| **ID** | D-33 |
| **Status** | ✅ Diputuskan dan terimplementasi (PR #282) |
| **Konteks** | `lockfile-fix.yml` memakai `pull_request_target` + `contents: write` untuk meng-commit `pnpm-lock.yaml` hasil `pnpm install --no-frozen-lockfile` ke branch Dependabot. Sejak 2 Desember 2026 GitHub memblokir `pull_request_target` di repo publik tanpa Actions event policy, sehingga setiap run berakhir `startup_failure` tanpa satu job pun; guard `if: github.actor == 'dependabot[bot]'` tak pernah dievaluasi dan run merah di semua PR. Jejaknya: 350 run, 97 sukses, sukses terakhir 16 November 2026, gagal mulai 4 Desember 2026. Pesan sebabnya hanya muncul sebagai anotasi halaman run, tidak lewat API. |
| **Keputusan** | Workflow diganti `lockfile-check.yml` dengan pemicu `pull_request`, `permissions: contents: read`, dan hanya memeriksa `pnpm install --frozen-lockfile --lockfile-only --ignore-scripts`. Bila lockfile basi, job gagal dengan anotasi berisi perintah perbaikan; perbaikan dilakukan manual oleh manusia. Auto-commit/push ke branch Dependabot tidak dikembalikan. Opsi membuka Actions policy ditolak: workflow lama menjalankan `pnpm install` atas manifest dari PR dengan token menulis. |
| **Diputuskan oleh** | Pemilik repo — 1 Januari 2027 |

---

### D-34 — Definition of Done Migrasi Tampilan Web Dashboard ke Mockup LAZISNU

| Atribut | Detail |
|---------|--------|
| **ID** | D-34 |
| **Status** | ✅ Diputuskan (DoD berlaku; implementasi belum dimulai) |
| **Konteks** | Mockup dashboard LAZISNU di `mockups/dashboard/` sudah disetujui sebagai acuan tampilan web, dan pedoman UI 07/11/12 sudah ditandai PAUSE (29 Des 2026). Belum ada kriteria selesai terukur untuk migrasi besar ini, sehingga risiko ditutup berdasarkan "terlihat mirip mockup" tanpa paritas fungsi, bukti CI, atau verifikasi staging. |
| **Keputusan** | Ditetapkan DoD resmi migrasi tampilan `apps/web` ke mockup di [`docs/implementation/DOD-MIGRASI-WEB-MOCKUP.md`](./DOD-MIGRASI-WEB-MOCKUP.md), tersambung ke `.agents/rules/10-sprint-aktif.md`. DoD memuat ruang lingkup (termasuk pengecualian `/dashboard/persetujuan` sesuai D-26 dan mempertahankan `/dashboard/aplikasi`), kriteria per PR/halaman/keseluruhan, gerbang teknis, aksesibilitas/responsif, kewajiban penulisan ulang pedoman 07/11/12, verifikasi staging, dan persetujuan pemilik. Keputusan K-01–K-04 yang ditemukan saat penyusunan DoD telah disetujui pemilik pada 2 Januari 2027 mengikuti rekomendasi DoD: mode terang/gelap mockup (15 tema dipensiunkan), restyle login, label/grup menu mockup, dan verifikasi visual checklist + screenshot. Implementasi tetap memerlukan perintah eksplisit pemilik. |
| **Diputuskan oleh** | Pemilik repo — 2 Januari 2027 |

---

## Ringkasan Status

| ID | Topik | Status | Sub-bab |
|----|-------|--------|---------|
| D-01 | OTP Login Petugas | ✅ Diputuskan (Opsi A) | 05, 06 |
| D-02 | Refresh Token 365 Hari | ✅ Diputuskan | 04, 06 |
| D-03 | Multi-device Session | ✅ Diputuskan | 04, 06 |
| D-04 | Reuse Detection | ✅ Diputuskan | 06 |
| D-05 | Scheduler BullMQ + HTTP | ✅ Diputuskan | 02, 07 |
| D-06 | Background Auto-Scheduler | ✅ Diputuskan (dibatalkan sebagian, lihat D-29) | 02, 07 |
| D-07 | Blacklist Access Token | ✅ Diputuskan | 06 |
| D-08 | Redis Fallback | ✅ Diputuskan | 04, 07 |
| D-09 | Biometrik Mobile | ✅ Diputuskan | 05, 08 |
| D-10 | sync_queues Schema | ✅ Diputuskan (DROP Opsi A) | 03, 07 |
| D-11 | Role BENDAHARA | ✅ Diputuskan (Hapus Total) | 02, 03 |
| D-12 | Purge Lintas-Distrik (F2) | ✅ Diputuskan (WONTFIX — 1 distrik) | C1 backlog |
| D-13 | Dedup Sapu per HP (M2) | ✅ Diputuskan (WONTFIX — 1 bendahara/ranting) | C1 backlog |
| D-14 | Format PDF BA Org (F7) | ✅ Diputuskan dan terimplementasi | C1 backlog |
| D-15 | API key tokenrouter `opencode.json` | ✅ Diputuskan (dirotasi sebelum 27 Des 2026) | Harness agent |
| D-16 | Mode kerja agent-driven | ✅ Diputuskan | Harness agent |
| D-17 | Platform mobile: APK Android + PWA iPhone | ✅ Diputuskan | Harness agent |
| D-18 | Tes unit di `__tests__` | ✅ Diputuskan (ditegakkan skrip) | Harness agent |
| D-19 | Istilah netral "Menunggu lama" | ✅ Diputuskan | Audit role non-PPK |
| D-20 | Force-finalize Admin Ranting dipertahankan | ✅ Diputuskan | Audit role non-PPK |
| D-21 | Backup hanya Admin Kecamatan | ✅ Diputuskan | Audit role non-PPK |
| D-22 | Label resmi "Staf Keuangan" | ✅ Diputuskan | Audit role non-PPK |
| D-23 | Tanpa tombol tolak | ✅ Diputuskan | Audit role non-PPK |
| D-24 | Mobile acuan, PWA pengikut iPhone | ✅ Diputuskan | Audit role non-PPK |
| D-25 | Ranting dulu, BA tingkat 2 ditunda | ✅ Diputuskan | Audit role non-PPK |
| D-26 | Web admin-only, Persetujuan web dihapus terakhir | ✅ Diputuskan | Audit role non-PPK |
| D-27 | Admin Ranting kelola akun staf ranting | ✅ Diputuskan dan terimplementasi (Batch 8) | Audit role non-PPK |
| D-28 | Kartu Laporan placeholder disengaja | ✅ Diputuskan | Audit role non-PPK |
| D-29 | Dua jalur penugasan, `generate-tasks` ditutup | ✅ Diputuskan dan terimplementasi (Batch 13) | Audit role non-PPK |
| D-30 | Sesi permanen sliding | ✅ Diputuskan | Sisir aturan |
| D-31 | Delegasi admin tanpa fitur | ✅ Diputuskan | Audit role non-PPK |
| D-32 | WhatsApp hanya gateway Baileys | ✅ Diputuskan dan terimplementasi (Batch 13) | Sisir aturan |
| D-33 | Workflow lockfile Dependabot read-only | ✅ Diputuskan dan terimplementasi (PR #282) | CI/CD |
| D-34 | DoD migrasi tampilan web dashboard ke mockup LAZISNU | ✅ Diputuskan (DoD berlaku; implementasi belum dimulai) | Web dashboard |

> Semua keputusan D-01–D-34 sudah diputuskan. Tidak ada lagi keputusan yang menunggu batch kode tersendiri (D-27 selesai di Batch 8; D-29 dan D-32 selesai di Batch 13; D-33 selesai di PR #282; D-34 menetapkan DoD migrasi web dan keputusan K-01–K-04 sudah disetujui pemilik 2 Januari 2027). Gerbang rilis PWA yang masih tertunda dicatat di `.agents/rules/10-sprint-aktif.md`.
