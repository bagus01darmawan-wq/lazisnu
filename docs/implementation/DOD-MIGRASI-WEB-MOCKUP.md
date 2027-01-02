# Definition of Done — Migrasi Tampilan Web Dashboard ke Mockup LAZISNU

- **Status:** Berlaku — ditetapkan sebagai **D-34**
- **Tanggal:** 2027-01-02
- **Keputusan resmi:** [decisions-log.md — D-34](./decisions-log.md#d-34--definition-of-done-migrasi-tampilan-web-dashboard-ke-mockup-lazisnu)
- **Sprint aktif:** [`.agents/rules/10-sprint-aktif.md`](../../.agents/rules/10-sprint-aktif.md)
- **Acuan desain:** [`mockups/dashboard/`](../../mockups/dashboard/README.md)
- **Inventaris mockup:** [`INVENTARIS-MOCKUP.md`](../../mockups/dashboard/INVENTARIS-MOCKUP.md)
- **Matriks paritas mockup:** [`PARITAS-STAGING.md`](../../mockups/dashboard/PARITAS-STAGING.md)
- **Pemilik keputusan:** pemilik repo

---

## 1. Tujuan

Dokumen ini menetapkan **kriteria selesai** migrasi tampilan web dashboard (`apps/web`) mengikuti mockup LAZISNU di `mockups/dashboard/`. DoD ini melengkapi [Definisi selesai satu batch di `AGENTS.md`](../../AGENTS.md), bukan menggantikannya.

Migrasi dinyatakan selesai hanya bila **tampilan, fungsi, kualitas, dokumentasi, dan verifikasi staging** memenuhi seluruh kriteria di bawah. Tampilan yang “terlihat mirip mockup” tanpa paritas fungsi dan bukti verifikasi **belum dianggap selesai**.

---

## 2. Ruang Lingkup

### 2.1 Dalam lingkup

Seluruh halaman web dashboard yang sudah ada di `apps/web` dan halaman login mockup:

| Rute aplikasi | Acuan mockup | Catatan |
|---|---|---|
| `/login` | `/login/` | Tanpa akun demo, pemilih peran contoh, atau label “Pratinjau lokal” |
| `/` | redirect aplikasi | Tetap redirect ke `/dashboard/overview` |
| `/dashboard/overview` | `/dashboard/` | Halaman pilot yang disarankan |
| `/dashboard/produktivitas` | `/dashboard/produktivitas/` | Jalur turunan Overview |
| `/dashboard/cans` | `/dashboard/cans/` | Termasuk daftar ranting/dukuh |
| `/dashboard/cans/[id]` | `/dashboard/cans/?wilayah=...` | Detail, QR, impor, pengembalian, hapus |
| `/dashboard/assignments` | `/dashboard/assignments/` | Termasuk tab Kelola/Riwayat |
| `/dashboard/assignments/[id]` | `/dashboard/assignments/?wilayah=...` | Filter, petugas, transfer, hapus |
| `/dashboard/users` | `/dashboard/users/` | Termasuk aksi tunggal/massal |
| `/dashboard/users/[id]` | `/dashboard/users/?petugas=...` | Profil petugas |
| `/dashboard/reports` | `/dashboard/reports/` | Filter dan ekspor CSV |
| `/dashboard/resubmit` | `/dashboard/resubmit/` | Riwayat koreksi baca-saja |
| `/dashboard/rekap-mwc` | `/dashboard/rekap-mwc/` | Rekap MWC |
| `/dashboard/audit-log` | `/dashboard/audit-log/` | Khusus Admin Kecamatan |
| `/dashboard/master` | `/dashboard/master/` | Ranting, dukuh, akun pengelola |
| `/dashboard/wa-monitor` | `/dashboard/wa-monitor/` | Log, bukti, DLQ |
| `/dashboard/setoran` | `/dashboard/setoran/` | Berita Acara baca-saja |
| `/dashboard/aplikasi` | — | Tidak ada di mockup; tetap ada dan hanya diselaraskan shell/token baru |

Termasuk pula komponen lintas halaman: shell dashboard, sidebar, header/breadcrumb, toggle tema, tabel→kartu responsif, dialog, filter, tombol, toast, serta state loading/kosong/gagal.

### 2.2 Di luar lingkup

- `/dashboard/persetujuan` — sudah dihapus dan dialihkan (D-26, Batch 11); **jangan dihidupkan kembali** meskipun masih tercatat di inventaris/mockup.
- Mockup WhatsApp Gateway (`mockups/dashboard/index.html`, `style.css`, `app.js`); penerapannya diatur terpisah di `mockups/dashboard/CATATAN-IMPLEMENTASI.md`.
- Mockup PWA petugas (`branch design/pwa-konsep-baru`).
- Halaman `/portal/` mockup, pemilih peran/cakupan demo, panel “Atur skenario mockup”, badge “Simulasi”, serta parameter contoh `?state=loading|empty|error|expired|denied`.
- Perubahan kontrak API/backend, skema database, auth/RBAC server, atau aplikasi mobile/PWA — kecuali ada keputusan baru yang dicatat resmi.

---

## 3. Definisi Selesai per PR / Tahap

Setiap PR migrasi wajib memenuhi seluruh butir berikut sebelum di-merge ke `staging`:

- [ ] Lingkup PR jelas dan terbatas pada satu tahap/halaman; tidak mencampur migrasi besar dengan perubahan backend.
- [ ] Baris matriks paritas (Lampiran A) untuk halaman yang dikerjakan diperbarui menjadi `Selesai` beserta bukti PR/commit.
- [ ] Data demo, nama ranting contoh, angka simulasi, akun demo, QR demo, PDF contoh, dan skenario mockup **tidak** ikut ke produksi.
- [ ] Tampilan memakai data dan aksi nyata dari API yang sudah ada; tidak ada respons palsu/hardcoded.
- [ ] Perilaku lama tetap berfungsi: auth, refresh token, logout, redirect peran, RBAC, cakupan wilayah, filter, pagination, ekspor, QR/PDF, BA, WA Monitor, dan audit log.
- [ ] Tidak ada penurunan aksesibilitas/responsif (lihat §6).
- [ ] Tes unit baru ditempatkan di folder `__tests__` di samping sumbernya (D-18).
- [ ] Gerbang teknis §5 hijau.
- [ ] Status di `.agents/rules/10-sprint-aktif.md` diperbarui bila tahap/fase berubah.
- [ ] PR dapat di-revert tanpa merusak PR tahap lain.

### Urutan tahap minimum

1. **Fondasi** — token warna/tema, font Plus Jakarta Sans (self-hosted + lisensi OFL), logo, shell, sidebar, header, theme toggle.
2. **Pilot** — Overview + komponen `overview/` sesuai rekomendasi `mockups/dashboard/dashboard/README.md`.
3. **Operasional** — Kaleng, Penugasan, Setoran/Berita Acara, WA Monitor.
4. **Laporan & pengelolaan** — Reports, Resubmit, Rekap MWC, Audit Log, Master, Users.
5. **Login & halaman aplikasi** — `/login` dan `/dashboard/aplikasi`.
6. **Penutupan** — verifikasi staging, penulisan ulang pedoman UI, pembaruan dokumen status.

---

## 4. Definisi Selesai per Halaman

Sebuah halaman baru boleh ditandai `Selesai` di matriks paritas bila:

- [ ] Layout, hierarki visual, warna/token, tipografi, ikon, dan komponen mengikuti mockup untuk konteks halaman tersebut.
- [ ] Semua aksi yang ada di aplikasi tetap tersedia dan memanggil API asli; aksi mockup yang hanya simulasi tidak dibawa.
- [ ] Loading, data kosong, kegagalan muat/coba lagi, dan keadaan sesi habis/ditolak ditangani dari kondisi nyata aplikasi — bukan dari skenario palsu mockup.
- [ ] Menu dan tombol tampil sesuai peran; Admin Ranting hanya melihat data wilayahnya; staf/petugas tetap diarahkan ke `/dashboard/aplikasi` (server tetap menegakkan RBAC).
- [ ] Tampilan HP (360/390 px) tidak overflow; tabel berubah menjadi kartu dengan label kolom yang terbaca; target sentuh minimal 44×44 px.
- [ ] Navigasi keyboard, fokus, Escape pada dialog, dan atribut ARIA berfungsi.
- [ ] Ada bukti pemeriksaan browser nyata (screenshot/checklist) yang dicatat di PR.
- [ ] Tes unit/komponen untuk logika atau pemetaan baru lulus; tidak ada tes lama yang dihapus/dilemahkan tanpa alasan.

---

## 5. Gerbang Teknis Wajib

Mengikuti `AGENTS.md` dan `.github/workflows/ci.yml`:

- [ ] `pnpm --filter web lint`
- [ ] `pnpm --filter web typecheck`
- [ ] `pnpm --filter web test`
- [ ] `pnpm --filter web build`
- [ ] `bash scripts/cek-lokal.sh` hijau untuk area yang berubah
- [ ] `node scripts/cek-lokasi-tes.mjs` lulus
- [ ] PR ke `staging` mendapat status **`CI status` hijau**
- [ ] Bila menyentuh `packages/shared-types` atau kontrak backend, tes backend terkait juga lulus dan ada keputusan resmi yang mendahuluinya.
- [ ] Tidak ada error lint/format/typecheck atau kegagalan build.
- [ ] Lockfile tidak berubah tanpa alasan dependensi yang jelas.

---

## 6. Aksesibilitas dan Responsif

- [ ] Diuji pada lebar **360, 390, 768, 820 px dan desktop**.
- [ ] Kontras teks minimal **WCAG AA 4,5:1**; kontrol/ikon fungsional minimal **3:1**.
- [ ] Target sentuh minimal **44×44 px** di mobile.
- [ ] Mode terang/gelap mengikuti keputusan tema yang diputuskan pemilik (K-01 di §8).
- [ ] Tidak ada horizontal scroll yang tidak disengaja di 360 px.
- [ ] Dialog dapat ditutup dengan Escape, fokus tidak hilang saat polling/navigasi, dan label tombol/ikon dapat dibaca pembaca layar.
- [ ] Ikon dekoratif memakai `aria-hidden`; ikon hero mengikuti ikon sidebar seperti mockup.

---

## 7. Definisi Selesai Migrasi Keseluruhan

Migrasi besar dinyatakan **selesai** hanya bila seluruh kriteria ini terpenuhi:

- [ ] Semua baris dalam lingkup (Lampiran A) berstatus `Selesai` dengan bukti PR/commit.
- [ ] Tidak ada halaman web dalam lingkup yang masih memakai tampilan lama yang tidak selaras mockup.
- [ ] Seluruh gerbang teknis §5 hijau pada PR terakhir dan `CI status` hijau.
- [ ] Semua keputusan terbuka di §8 sudah diputuskan pemilik dan dicatat resmi.
- [ ] `.agents/rules/07-pedoman-web.md`, `11-design-critique.md`, dan `12-standar-ui-web.md` sudah ditulis ulang mengikuti standar baru dan status **PAUSE** dicabut.
- [ ] `mockups/dashboard/PARITAS-STAGING.md` diperbarui atau ditandai sebagai arsip; folder mockup tetap disimpan sebagai acuan.
- [ ] Deploy staging manual sudah dilakukan dan diverifikasi dengan data nyata untuk minimal **Admin Kecamatan** dan **Admin Ranting**.
- [ ] Alur login, logout, refresh sesi, pembatasan rute, dan seluruh menu utama diuji di staging.
- [ ] Tidak ada bug blocking yang terbuka pada migrasi web.
- [ ] `.agents/rules/10-sprint-aktif.md` mencatat status migrasi dan sisa gerbang yang belum selesai secara jujur.
- [ ] Pemilik repo memberi **persetujuan eksplisit** bahwa hasil migrasi diterima.

---

## 8. Keputusan yang Ditetapkan dan yang Perlu Diputuskan

### 8.1 Ditetapkan resmi oleh D-34

1. **DoD ini berlaku untuk `apps/web` saja.** WhatsApp Gateway dan PWA memiliki jalur/desain sendiri.
2. **Implementasi bertahap per PR** mengikuti urutan §3. Memulai implementasi tetap memerlukan perintah eksplisit pemilik; D-34 hanya menetapkan DoD.
3. **Mockup adalah acuan visual, bukan sumber data/produksi.** Data demo, konten simulasi, kontrol pratinjau, dan akun demo tidak boleh disalin ke aplikasi.
4. **`/dashboard/persetujuan` tetap di luar lingkup** (D-26) dan `/dashboard/aplikasi` tetap dipertahankan.
5. **Tidak ada perubahan kontrak backend dalam migrasi ini.** Bila halaman mockup membutuhkan field yang belum tersedia di API, catat sebagai temuan dan keputusan baru sebelum mengubah backend.
6. **Aset produksi harus mandiri:** font Plus Jakarta Sans (lisensi OFL disertakan) dan logo disalin ke `apps/web`/`public`; aplikasi produksi tidak boleh bergantung pada folder `mockups/` saat runtime.
7. **Aksesibilitas dan responsif adalah syarat selesai**, bukan polish opsional (§6).
8. **Pedoman web 07/11/12 wajib ditulis ulang** sebelum migrasi ditutup karena saat ini berstatus PAUSE (29 Des 2026).
9. **Mockup tetap disimpan** sebagai acuan/arsip setelah migrasi.

### 8.2 Keputusan yang perlu diputuskan pemilik

Keputusan berikut ditemukan saat penelaahan ulang penyusunan DoD dan **belum diputuskan**. Jangan memulai tahap terkait sebelum pemilik menjawab; jawaban dicatat sebagai pembaruan D-34 atau keputusan baru di `decisions-log.md`.

| ID | Pertanyaan | Opsi dan rekomendasi | Harus diputuskan sebelum | Status |
|---|---|---|---|---|
| **K-01** | Apakah 15 tema lama (`apps/web/src/styles/themes.css`, `ThemeSwitcher`) dipertahankan atau diganti mode terang/gelap mockup? | **Rekomendasi:** ikuti mockup — mode terang/gelap dengan token mockup, pensiunkan 15 tema, petakan nilai `localStorage` lama (`lazisnu-theme`) ke `light`/`dark` yang aman. Alternatif: pertahankan 15 tema dengan memetakan ulang seluruh token ke palet mockup (lebih besar dan perlu uji kontras 15 tema). | PR fondasi token/tema | ⏳ Belum diputuskan |
| **K-02** | Apakah halaman `/login` ikut di-restyle sekarang, dan apakah mendukung mode gelap? | **Rekomendasi:** restyle login mengikuti mockup, tanpa pemilih peran/akun demo dan tanpa label “Pratinjau lokal”; default terang atau ikut preferensi sistem, tanpa menyimpan akun demo. | Sebelum tahap login atau setelah pilot Overview | ⏳ Belum diputuskan |
| **K-03** | Apakah label dan pengelompokan menu mockup dipakai? | **Rekomendasi:** ya — grup **Dashboard, Operasional, Laporan, Pengelolaan** dengan label mockup, kecuali **Persetujuan tugas** (di luar lingkup, D-26); **Aplikasi Mobile / PWA** tetap tersedia untuk peran staf/petugas. Rute dan izin peran tidak berubah. | PR shell/sidebar | ⏳ Belum diputuskan |
| **K-04** | Bagaimana verifikasi visual browser dijalankan dan dibuktikan? | **Rekomendasi:** wajibkan bukti browser nyata (checklist + screenshot) per tahap di staging/perangkat pemilik; belum menambah job CI baru pada pilot. Bila pemilik ingin otomatis, tambahkan job Playwright web sebagai keputusan/pekerjaan infra terpisah sebelum penutupan. Catatan: Chrome/Chromium tidak tersedia di lingkungan Termux saat mockup dibuat. | Sebelum PR visual pertama dianggap selesai | ⏳ Belum diputuskan |

---

## 9. Bukti dan Artefak yang Harus Ada

- [ ] PR/commit per tahap dengan deskripsi bukti verifikasi.
- [ ] Bukti pemeriksaan browser (screenshot atau checklist bertanggal) untuk halaman yang dikerjakan.
- [ ] Bukti CI hijau (`CI status`).
- [ ] Matriks paritas di Lampiran A terbarui.
- [ ] Catatan keputusan terbuka K-01–K-04 yang sudah dijawab.
- [ ] Perubahan dokumentasi aturan dan sprint yang disebut di §7.
- [ ] Catatan jujur mengenai hal yang belum diuji (misalnya pengujian perangkat fisik atau browser tertentu).

---

## Lampiran A — Matriks Paritas & Status

Status awal: semua halaman **Belum dimigrasikan** sampai PR masing-masing selesai. Perbarui tabel ini setiap PR.

| Rute | Mockup acuan | Status | Bukti (PR/commit) |
|---|---|---|---|
| `/login` | `/login/` | Belum | — |
| `/` | redirect | Belum | — |
| `/dashboard/overview` | `/dashboard/` | Belum | — |
| `/dashboard/produktivitas` | `/dashboard/produktivitas/` | Belum | — |
| `/dashboard/cans` | `/dashboard/cans/` | Belum | — |
| `/dashboard/cans/[id]` | `?wilayah=...` | Belum | — |
| `/dashboard/assignments` | `/dashboard/assignments/` | Belum | — |
| `/dashboard/assignments/[id]` | `?wilayah=...` | Belum | — |
| `/dashboard/users` | `/dashboard/users/` | Belum | — |
| `/dashboard/users/[id]` | `?petugas=...` | Belum | — |
| `/dashboard/reports` | `/dashboard/reports/` | Belum | — |
| `/dashboard/resubmit` | `/dashboard/resubmit/` | Belum | — |
| `/dashboard/rekap-mwc` | `/dashboard/rekap-mwc/` | Belum | — |
| `/dashboard/audit-log` | `/dashboard/audit-log/` | Belum | — |
| `/dashboard/master` | `/dashboard/master/` | Belum | — |
| `/dashboard/wa-monitor` | `/dashboard/wa-monitor/` | Belum | — |
| `/dashboard/setoran` | `/dashboard/setoran/` | Belum | — |
| `/dashboard/aplikasi` | — (adaptasi shell baru) | Belum | — |
| `/dashboard/persetujuan` | `/dashboard/persetujuan/` | Di luar lingkup — D-26 | — |
| Mockup WhatsApp Gateway | `/` mockup terpisah | Di luar lingkup | — |
| Mockup PWA petugas | branch `design/pwa-konsep-baru` | Di luar lingkup | — |

---

*Dokumen ini terkait langsung dengan [D-34](./decisions-log.md) dan [`.agents/rules/10-sprint-aktif.md`](../../.agents/rules/10-sprint-aktif.md).*
