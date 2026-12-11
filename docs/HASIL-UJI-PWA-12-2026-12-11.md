# Hasil PWA-12 — uji lokal, 11 Desember 2026

**Status: lulus untuk cakupan lokal di bawah; penerimaan perangkat dan staging belum dijalankan.**
Diuji dari perubahan worktree `feat/pwa-petugas` (basis `staging` `91e4b49`)
di Termux native, tanpa menjalankan kembali Ubuntu PRoot. Semua akun, kaleng,
nominal dan OTP uji bersifat sintetis. VM, staging, produksi, WhatsApp dan
penyimpanan PDF eksternal tidak dipakai.

| Cakupan | Bukti lokal |
| --- | --- |
| Build dan tipe | Build Vite dan TypeScript PWA, build shared-types, serta typecheck backend lulus. |
| PWA-02/03/04/07 | 7 tes PWA lulus: proxy sesi dan OTP, login/refresh/logout, pembatasan peran/origin, isolasi antrean per identitas, ACK parsial, Rp0 dan masa berlaku sesi offline. |
| PWA-05/06/07 | Chromium 158 native dengan profil iPhone 13 dan Pixel 7 membuka deep link, memuat tugas, scan foto QR dan kamera sintetis, serta menerima kode manual. Penjemputan Rp15.000 bertahan setelah halaman ditutup dan dibuka lagi saat offline, lalu mendapat satu ACK setelah online. Beranda dan statistik tanggal diuji pada profil iPhone: Rp0 di hari lain dan Rp15.000 di hari kejadian. Backend browser adalah fixture. |
| PWA-11 | Manifest `standalone` dan service worker aktif. Pembaruan worker dipicu dengan versi cache baru saat antrean belum terkirim; setelah reload antrean masih ada dan dapat disinkronkan. Ini bukan uji pemasangan dari Layar Utama. |
| PWA-03, PWA-07, PWA-08 | Smoke API PWA → Fastify → PostgreSQL 18 dan Redis lokal. Refresh lulus; status sandi memakai nomor petugas yang ditutupi; perangkat saat ini ditandai; cabut satu/semua sesi lain bekerja. OTP sintetis salah dan replay ditolak; OTP yang benar mengubah sandi tanpa mengirim WhatsApp. Proposal kosong, `PENDING`, `APPROVED`, dan `REJECTED` terbaca dari PostgreSQL; tiga status juga tampil di detail tugas browser. Batch dengan satu tugas sah Rp0 dan satu tugas tidak valid memberi ACK parsial; replay mengembalikan ID yang sama dan database hanya memuat satu catatan. |
| PWA-09/10 | Chromium dengan fixture: petugas dan keuangan menandatangani BA secara berurutan dari dua sesi. UI membaca versi BA dan menampilkan tautan untuk status final sintetis. Staf Pengumpulan menyetujui draf; rekap Admin Ranting dan MWC tampil dan deep link persetujuan ditolak bagi peran admin. Finalisasi, pembentukan PDF dan aturan lintas wilayah di backend nyata **belum** dibuktikan oleh fixture ini. |
| Regresi | Backend terfokus: 4 suite / 30 tes lulus (auth, refresh, statistik rentang, konfirmasi commit koleksi). Web admin: 20 suite / 90 tes lulus. Unit/regresi React Native: 50 suite / 359 tes lulus setelah dibagi menjadi sembilan proses; satu proses sebelumnya kehabisan heap Termux. Ini bukan uji APK terpasang. |

## Review ulang antrean dan migrasi

Cakupan: patch lokal di atas `feat/pwa-petugas` `15c0a8a`, Node 24
di Termux, PostgreSQL 18 dan Redis terisolasi, tanpa akses staging atau produksi.

| Skenario prioritas | Bukti review ulang |
| --- | --- |
| Respons **Tidak Dijemput** hilang setelah commit | Fastify + PostgreSQL: replay ID dan payload yang sama mendapat ACK yang cocok tanpa mengubah ulang baris. Payload berbeda ditolak; replay setelah reopen tidak menutup tugas lagi. Payload APK lama tetap berfungsi. Chromium dengan fixture: tutup/buka offline, lalu retry per item dengan ID yang sama. |
| Respons penjemputan hilang setelah commit | Chromium dengan fixture: respons batch diputus setelah commit; retry dari **Tinjau antrean** membawa payload Rp0 dan `offline_id` identik. Fixture punya satu hasil; setelah ACK ada `server_id` dan catatan lokal berstatus tersinkron. Tes backend batch yang sama mengembalikan `ALREADY_SYNCED` dan ID asli. |
| Upgrade IndexedDB v4→v5 | Unit dan Chromium: antrean penjemputan, kunjungan, dan koreksi v4 tetap utuh. Di Chromium, tab lama menutup koneksi saat `versionchange`; satu item lama berhasil disinkronkan tanpa mengirim dua jenis antrean lain. Unit juga memeriksa isolasi akun dan catatan v4 yang sudah ditolak. |
| Migrasi SQL 0032 | Jalankan migrasi sampai `0031`, isi penugasan `UNCOLLECTED` sintetis, lalu jalankan `0032`. Seluruh kolom lama identik, dan `skip_operation_id` pada baris lama bernilai `NULL`. Pemeriksaan jurnal tidak menemukan SQL yatim. |
| Pemulihan per catatan | Tanpa ACK cocok, catatan tetap di antrean. Penjemputan tidak dinyatakan tersinkron jika `server_id` tidak ada. Catatan yang ditolak permanen tidak diputar ulang atau dihapus; alasan kegagalan dan catatan petugas tersedia untuk ditinjau. |

**Verifikasi otomatis:** 14 tes PWA dan 50 tes backend terfokus (7 suite)
lulus. Typecheck dan build PWA/backend serta build shared-types lulus.
Uji Chromium memakai profil iPhone, bukan Safari atau iPhone fisik.
[CI Draft PR #241](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48753986512)
lulus untuk commit `15c0a8a` saja, bukan untuk patch lokal ini. Tidak ada
deploy atau merge.

**Regresi backend tambahan:** run semua suite di runner lokal mode transpile-only
mencatat 927 lulus, 15 dilewati, dan 4 gagal di dua suite C1
(`notifications.integration` dan `c1Acceptance12`). Runner pertama tidak
mengaktifkan dukungan dynamic import Jest. Setelah `--experimental-vm-modules`
ditambahkan, kedua suite lulus 10/10 pada commit dasar **dan** patch,
masing-masing di database baru. Rerun seluruh suite dengan flag tersebut
mencapai batas waktu 165 detik; belum ada hasil hijau untuk suite penuh lokal.

## Tindak lanjut 12 Desember — CI Prioritas 1 dan pekerjaan Prioritas 2

- [CI Draft PR #241](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48834624590)
  lulus pada commit `c3771c8`: PWA, backend, web, mobile, dan `CI status`.
  Job deploy staging dan produksi dilewati.
- PWA-05/08/09: detail tugas dan riwayat penjemputan, serta pengingat masa
  toleransi/tanda tangan pada periode aksi ditambah di worktree lokal.
  Tidak ada kontak atau alamat baru di cache offline. Jadwal kalender
  tidak mengubah kewenangan atau status tugas/setoran.
- Prioritas 2 lokal: 17 tes PWA, 14 tes backend terfokus, serta typecheck dan
  build PWA/backend lulus. Fastify/PostgreSQL menolak akses petugas lain
  dan mengembalikan nominal koreksi terakhir. Chromium dengan fixture
  (profil Pixel 7) memeriksa pintasan Setoran, detail online, dan tidak
  adanya kontak/alamat di IndexedDB. Antrean tetap bisa disinkronkan.
  Log lokal: `~/codex-recovery/pwa-prioritas2.EKG60m/`. CI di atas belum
  mencakup patch Prioritas 2.
- Uji penerimaan Safari dan iPhone fisik dilewati pada putaran ini. Tidak
  ada aktivasi staging atau penerimaan pilot.

## Menjalankan kembali

Dari workspace dengan dependensi native yang cocok:

```sh
pnpm --filter @lazisnu/pwa test
pnpm --filter @lazisnu/pwa typecheck
pnpm --filter @lazisnu/pwa build
pnpm --filter @lazisnu/shared-types build
pnpm --filter lazisnu-backend db:check-orphans
pnpm --filter lazisnu-backend typecheck
pnpm --filter lazisnu-backend build
pnpm --filter web test --maxWorkers=1
```

Gunakan PostgreSQL dan Redis uji terisolasi serta jalankan `db:migrate`
terlebih dahulu. Untuk replay backend jalankan
`assignment-reopen.integration.test.ts` dan `collectionSubmission.integration.test.ts`.
Log review ulang tersimpan di `~/codex-recovery/pwa12-review.DfSBKU/`.
Runner tambahan dan log mentah pengujian awal ada di `~/codex-recovery/pwa-test.dK9r4b/`:
`backend-pwa-account.log`, `backend-jest.log`, `pwa-native.log`,
`browser-iphone-profile.log`, `browser-android-profile.log`, `browser-update.log`,
`browser-office.log`, `web-tests.log`, dan `mobile-batches.log`. Log backend
juga memuat uji ulang sesudah tindak lanjut PR.

## Tindak lanjut Draft PR #241

- Job `Test PWA` di [CI](../.github/workflows/ci.yml) menjalankan tes,
  typecheck, dan build tanpa akses VM. Hasil job menjadi bagian dari `CI status`.
- Proxy mempertahankan origin backend dari konfigurasi dan tidak mengikuti
  pengalihan. Service worker hanya menerima aktivasi dari halaman satu origin.
  Kedua perubahan dilindungi tes otomatis; penggantian worker dengan antrean
  pending juga diuji ulang di Chromium.
- Suite kata sandi mandiri menunggu hook audit yang masih menulis sebelum
  menghapus fixture, tanpa mengubah perilaku audit produksi.

## Sisa penerimaan

1. **Prioritas iPhone nyata:** Safari dan aplikasi dari Layar Utama, kamera
   fisik dan izin ditolak, mode pesawat, tutup aplikasi, lalu buka ulang dan
   sinkronkan. Profil Chromium iPhone 13 bukan Safari; WebKit di percobaan
   PRoot sebelumnya crash, sehingga tidak memberi bukti penerimaan.
2. **Chrome Android fisik:** uji pemasangan dan siklus offline pada perangkat.
3. **Staging HTTPS saat VM aktif:** buktikan alur BA dengan finalisasi nyata,
   akses lintas wilayah, PDF dan rollback; uji OTP WhatsApp serta Web Push
   bila masuk paket rilis. Jalankan matriks yang belum teruji mendalam,
   termasuk koreksi offline PWA, kunjungan/skip/reopen, perubahan periode,
   perpindahan penugasan, konflik perangkat, aksesibilitas serta kinerja.
