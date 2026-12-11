# Lazisnu Petugas PWA

PWA Lazisnu menargetkan petugas pengguna iPhone. Alur petugas mencakup login,
tugas penjemputan untuk periode aksi, kamera atau foto QR, input kode manual,
nominal dan kondisi fisik, kunjungan kaleng nonaktif, riwayat, koreksi
nominal, serta penyelesaian periode. PWA juga mendukung **Setoran** untuk
staf keuangan, **Persetujuan** untuk staf pengumpulan, dan **Rekap** untuk
admin sesuai wilayah.

## Jalankan demo lokal

Dari root monorepo, gunakan Node.js 24 dan pnpm sesuai versi repo.

```sh
pnpm --filter @lazisnu/pwa install --frozen-lockfile
pnpm --filter @lazisnu/pwa build
pnpm --filter @lazisnu/pwa demo
```

Buka `http://127.0.0.1:4173`. Akun demo adalah `petugas-uji` dengan kata sandi
`uji-saja`. Tugas demo memakai QR `LAZ-UJI-001`. Demo menyediakan satu tugas
dan menyimpan transaksi di memori proses. Hubungkan PWA ke backend Lazisnu
untuk kunjungan, perubahan status tugas, penyelesaian periode, pengiriman
koreksi, dan setoran lintas peran.

## Hubungkan ke backend

```sh
pnpm --filter @lazisnu/pwa build
LAZISNU_API_URL=http://127.0.0.1:3001 pnpm --filter @lazisnu/pwa start
```

Sesuaikan alamat backend dengan lingkungan yang dipakai. Server PWA secara
bawaan mendengarkan di loopback port 4173 dengan origin
`http://localhost:4173`. Untuk HTTPS, atur `PWA_ORIGIN` ke URL aplikasi
yang akan dilihat browser dan arahkan reverse proxy ke server PWA.
Masuk dengan akun `PETUGAS` untuk penjemputan, koreksi, dan tanda tangan
pertama. Masuk dengan akun `STAF_KEUANGAN` untuk antrean setoran, riwayat
per periode, dan tanda tangan kedua.

## Staging HTTPS

Gunakan [panduan staging PWA](../../docs/PWA-STAGING-LAZISNU.md) untuk
konfigurasi container dan origin HTTPS, akses akun, serta pemasangan iPhone.
Handler `GET /health` melaporkan kesiapan aset shell dan revisi image.

## Pasang dan perbarui PWA

Buka **Pasang Lazisnu di iPhone** pada layar masuk, Beranda petugas, atau
Profil staf dan admin untuk melihat petunjuk Safari.
[Panduan Safari di iPhone](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26)

Saat **Versi baru tersedia** muncul, selesaikan pengisian lalu pilih
**Perbarui**. Penulisan yang berjalan diselesaikan sebelum aplikasi
memuat ulang dari tab tersebut. Catatan yang sudah tersimpan tetap
tersedia di akun dan origin yang sama.

Tautan berikut memakai alamat utama PWA dan dibuka sesuai peran setelah masuk.

| Tautan | Peran |
| --- | --- |
| `/#tugas` | Petugas penjemputan |
| `/#setoran` | Petugas penjemputan dan Staf Keuangan |
| `/#persetujuan` | Staf Pengumpulan |
| `/#rekap` | Admin Ranting dan Admin Kecamatan |

## Persetujuan dan rekap per peran

- `STAF_PENGUMPULAN` membuka **Persetujuan**, memilih periode, meninjau
  rincian draf kaleng dan petugas, lalu menekan **Setujui draf**.
- `ADMIN_RANTING` melihat setoran rantingnya. `ADMIN_KECAMATAN` melihat rekap
  Ranting dan Program MWC. Pilih **Buka Berita Acara** untuk membaca dokumen,
  melihat versi, atau membuka PDF final.
- **Profil** menampilkan nama, peran, dan nama ranting atau program jika
  tersedia. Persetujuan, setoran, dan rekap memakai data backend saat online.

## Pengelolaan akun

Petugas membuka **Profil** dengan mengetuk nama akun di header. Di sana,
petugas bisa membuat atau mengubah kata sandi dengan OTP WhatsApp ke nomor
yang terdaftar. Penyimpanan kata sandi mencabut sesi perangkat lain.
Staf dan admin membuka **Profil** dari tab bawah.

Gunakan **Sesi aktif** untuk melihat sesi perangkat dan mencabut satu atau
semua sesi lain. Label **Perangkat ini** menandai sesi yang sedang dipakai.
Kata sandi dan sesi perangkat memerlukan koneksi dan backend Lazisnu
dengan kontrak pengelolaan akun dari branch ini.

## Beranda dan statistik

- **Beranda** menampilkan ringkasan infak hari dan minggu, progres periode
  aksi, serta jumlah tugas yang tersedia di perangkat. Ringkasan terakhir
  disimpan per akun agar tetap bisa dilihat saat offline.
- **Statistik berdasarkan tanggal** memuat infak, penjemputan, penjemputan
  Rp0, hasil tugas, dan periode terkait dari backend. Gunakan pintasan
  tanggal atau tentukan rentang sendiri selagi terhubung.
- Di **Tugas**, gunakan **Atur urutan** untuk menaikkan atau menurunkan
  tugas. Urutan disimpan di perangkat per akun dan periode.

## Tugas lapangan, riwayat, dan Berita Acara

- **Tugas.** Buka detail penjemputan atau pilih tab **Kaleng nonaktif**
  untuk mencatat kunjungan. Hasil kunjungan tersimpan di perangkat saat
  offline. Kunjungan isi dengan nominal positif masuk ke **Terjemput**.
  Hasil tanpa nominal masuk ke **Kunjungan**. Detail tugas menampilkan
  status usulan perubahan kondisi kaleng saat terhubung.
- **Periode.** Tandai penjemputan yang terlewat dari detail tugas.
  Buka kembali penjemputan periode aksi dari **Riwayat → Tidak dijemput**.
  Gunakan **Selesaikan periode** untuk menutup sisa tugas aktif setelah
  catatan penjemputan dan kunjungan tersinkron. Perubahan status tugas dan
  penyelesaian periode memerlukan koneksi.

- **Riwayat.** PWA menampilkan catatan penjemputan perangkat dan riwayat
  server. Petugas bisa mengubah nominal catatan yang belum pernah dikirim
  atau mencatat koreksi untuk transaksi terkonfirmasi dalam waktu 24 jam
  sejak penjemputan. Koreksi transaksi terkonfirmasi memerlukan alasan dan
  menunggu konfirmasi server saat internet tersedia.
- **Setoran.** Buka Berita Acara (BA) dari ringkasan atau antrean setoran.
  Tanda tangan memerlukan koneksi aktif dan persetujuan pada formulir.
  Backend menentukan status final dan hak akses. PDF dapat dibuka ketika
  BA berstatus FINAL. Finalisasi paksa dan buka kembali periode
  merupakan kewenangan admin di backend.
- **Penyimpanan.** Service worker menyimpan aset aplikasi. IndexedDB
  menyimpan tugas, riwayat, dan antrean secara terpisah per akun.
  Penjemputan dan koreksi yang belum terkonfirmasi dipertahankan saat
  logout untuk dikirim dari sesi akun yang sama. Batas akses offline
  24 jam sejak verifikasi sesi adalah ketetapan sementara implementasi.

Lacak status implementasi, perangkat target, dan keputusan untuk melewati
pengujian di [workflow PWA](../../docs/WORKFLOW-PWA-LAZISNU.md).
