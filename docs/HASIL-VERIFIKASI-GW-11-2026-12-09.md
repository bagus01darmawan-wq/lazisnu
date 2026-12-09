# Hasil verifikasi GW-11 — 9 Desember 2026

**Cakupan:** penelusuran kebutuhan dan pembacaan kode pada `origin/staging`
`c2edc13687686b57a3b963c67f173379a34cbbf6`. Ini bukan uji perilaku
staging, verifikasi visual, atau persetujuan implementasi/operasi. Checkout
utama `26ff5ee` mengandung perubahan lokal yang tidak dipakai sebagai basis;
kode ref diperiksa pada salinan terpisah. `origin/staging` diperbarui dari
remote untuk pemeriksaan ini.

**Kebutuhan:** Rencana Aplikasi Penjemputan dan OTP §D dan kriteria §F di
vault; workflow induk [GW-11](WORKFLOW-GATEWAY-WHATSAPP.md). Terkait GW-02,
GW-04–GW-09, GW-13, dan GW-19. Keputusan nomor tujuan kirim ulang setelah
profil berubah dan perlakuan permintaan manual yang sudah dibuat sebelum
hasil terlambat masih terbuka pada sumber; jangan menetapkannya diam-diam.

## Temuan

1. **Status dan stale sebagian ada.** `gatewayDeliveryStatus.ts:14–25`
   membedakan `submitted`, receipt dan `unknown`; indikator web mempunyai
   label tersendiri dan peringatan stale. `admin/wa.ts:161–202` memperbarui
   status baris pada halaman log yang dibaca; saat job tidak ditemukan atau
   gateway gagal, status tersimpan ditampilkan sebagai stale. Summary membaca
   status DB yang tersimpan, bukan pemeriksaan langsung seluruh riwayat.
   Ringkasan rasio sampai mengecualikan dari penyebut pesan yang diproses
   tanpa receipt; interpretasikan sesuai rumus yang ditampilkan. Jika update
   DB gagal, route dapat mengembalikan `latest` sebagai non-stale meskipun
   penyimpanan gagal (`wa.ts:200–202`); summary masih memakai nilai lama.
2. **Hasil terlambat dan riwayat belum lengkap di Monitor.** Gateway menyimpan
   status terminal dan `attempts` termasuk `late`/receipt, serta menyajikan
   ringkasannya (`message-queue.ts:92–95,166–172`). Backend memetakan hanya
   satu status (`gatewayDeliveryStatus.ts:4,14–25,42–44`); receipt delivered
   sesudah expired/cancelled menjadi delivered sehingga keterangan terminal
   dan riwayat `unknown` tidak ikut ditampilkan. Late `submitted` pada job
   yang telah expired/cancelled hanya ada di attempt dan tidak dibaca oleh
   pemetaan Monitor. Receipt yang datang setelah pruning tidak dapat dicocokkan.
3. **Tindak lanjut manual GW-11 belum ditemukan.** Route `wa.ts` hanya
   menyediakan daftar, retry, dan pembersihan job BullMQ gagal untuk role
   kecamatan (`:217–285`); `job.retry()` bukan permintaan baru yang terkait
   riwayat dan bukan pembatalan pesan gateway. Tidak ditemukan alur Monitor
   untuk batas 7 hari, pembatalan otomatis, audit tindakan pesan, pemeriksaan
   koreksi terbaru, peringatan riwayat unknown, atau pemeriksaan berhenti
   sebelum kirim ulang manual. Karena alur itu belum ditemukan, penegakan
   backend dan penanganan balapan hasil terlambat juga belum terbukti.
4. **Cakupan akses perlu perbaikan/peninjauan.** Logs dan summary memakai
   resolver GW-02; logs juga membatasi `gatewayBranchId` bila terisi. Namun
   `/wa/logs` mengembalikan hitungan BullMQ global kepada kedua peran; saat
   Redis gagal hitungan menjadi nol tanpa penanda gagal (`wa.ts:11–33,205–210`).
   `/wa/failed`, `/wa/retry/:id`, dan `/wa/flush-failed` hanya memeriksa role
   kecamatan, tanpa memeriksa `districtId` atau kepemilikan job; daftar
   mengembalikan `job.data` dan tindakan mengoperasikan antrean global.
   Ini adalah kemampuan pada kode jika beberapa distrik berbagi antrean,
   bukan bukti ada akses lintas distrik yang terjadi. `summary` tidak memakai
   syarat `gatewayBranchId` yang dipakai logs; perbedaan hasil untuk data
   yang pemetaan koleksi dan gateway-nya berbeda perlu diuji.
5. **Tugas belum dibuat dan status berhenti belum terlihat utuh.** Logs
   berasal dari tabel notifications saja, sehingga transaksi tanpa baris
   notifikasi tidak muncul sebagai tugas belum dibuat. Rekonsiliator GW-04
   mencari kandidat semacam itu, tetapi bukan tampilan Monitor. Antrean
   gateway menerapkan status berhenti (GW-09), sedangkan route/halaman Monitor
   yang diperiksa tidak menyediakan status berhenti penerima secara terpisah.
6. **Retensi tiga bulan belum terbukti.** Pencarian backend menemukan filter
   90 hari pada lookup kelayakan penerima gateway, bukan pembersihan metadata
   Monitor. Tidak ditemukan penghapusan terjadwal notifications sesuai batas
   awal tiga bulan. Retensi job terminal gateway GW-07 adalah 60 hari setelah
   `expires_at`, berbeda dari retensi Monitor; setelah job dipangkas, fetch
   Monitor menampilkan status tersimpan sebagai stale, dan receipt berikutnya
   tidak lagi dapat dicocokkan di gateway.
7. **Jalur provider langsung adalah batas tambahan.** Jika gateway tidak
   dikonfigurasi, worker memakai `sendWhatsAppNotificationSync`; pada kode
   yang diperiksa jalur itu tidak memeriksa deadline gateway atau status
   berhenti gateway dan dapat mencatat dry-run sebagai `SENT` bila provider
   tidak dikonfigurasi. Konfigurasi runtime belum diperiksa; ini bukan klaim
   bahwa staging sedang memakai jalur tersebut. Kaitan GW-03/GW-08/GW-09.

## Bukti dan batas tes

- Tes sumber tersedia untuk resolver akses, pemetaan status, indikator dan
  halaman; cakupannya tidak dengan sendirinya membuktikan alur 7 hari,
  otorisasi endpoint DLQ, retensi, atau E2E. Laporan praktis sebelumnya
  mencatat receipt sampai API dan konfirmasi penerima pada alur service-level;
  UI visual dan alur normal aplikasi belum terbukti (GW-13).
- Pada salinan ref dengan Node Termux `v24.15.0` dan dependensi lokal yang
  tersedia, Jest `wa.test.ts` + `gatewayDeliveryStatus.test.ts` lulus **18/18**
  (2 suite); ada peringatan konfigurasi `ts-jest` TS151002 dan Jest force
  exit. Vitest `DeliveryIndicator.test.tsx` + `page.test.tsx` lulus **6/6**
  (2 file). Tes awal dengan Node sistem v18 gagal memuat preset/native Rollup;
  setelah memakai Node Termux yang sesuai kedua kelompok dapat berjalan.
  Tes ini menggunakan mock dan tidak memverifikasi akses endpoint secara
  integrasi, kebijakan manual atau E2E.
- Tidak ada operasi VM, migrasi, deploy, pairing, pengiriman WhatsApp, atau
  tes koneksi WhatsApp palsu. Tidak ada kesimpulan tentang insiden aktual.

## Langkah berikutnya pada verifikasi awal

Prioritaskan rancangan dan pengujian batas akses global, status/riwayat dan
retensi, lalu kebijakan aksi manual GW-11 beserta keputusan yang masih terbuka.
Uji dengan fixture dan akun berlingkup; staging/WhatsApp nyata hanya bila
disetujui untuk tindakan tersebut. Hindari menyalin atau mengungkap data
penerima, isi pesan, token, atau OTP dalam bukti.

## Verifikasi ulang setelah handoff — 9 Desember 2026

**Basis:** `origin/staging` `bf11b24918874fde4401a630db2d7bb6e976cd98`.
Tidak ada perubahan pada kode backend, web, atau gateway antara basis
`c2edc13` di atas dan `bf11b24`; perubahan di antaranya hanya arsip handoff.
Verifikasi dikerjakan pada worktree terpisah, bukan checkout utama.

**Uji lokal yang dijalankan ulang:** tes bawaan backend `wa.test.ts` dan
`gatewayDeliveryStatus.test.ts` **18/18 lulus**; tes bawaan web
`DeliveryIndicator.test.tsx` dan `page.test.tsx` **6/6 lulus**.
Jest menampilkan peringatan konfigurasi `ts-jest` TS151002 dan force exit.
Tes memakai Node Android 24 dan dependensi lokal; hasilnya bukan bukti
pengujian terhadap layanan staging atau seluruh alur.

**Pembuktian tambahan:** sembilan tes karakterisasi sementara lulus sebelum
perbaikan: tujuh pada route dan dua pada pemetaan status. Salinan tes awal
disimpan sebagai bukti khusus-perangkat di
`/tmp/opencode/gw11-verification-evidence-20261209/`, bukan sebagai bagian
suite regresi, karena sebagian ekspektasinya menggambarkan perilaku bermasalah.
Tes tersebut mencatat perilaku saat ini, **bukan** menyatakan bahwa
perilakunya benar atau harus dipertahankan:

1. Fixture menempatkan pengguna pada kecamatan A dan job pada ranting
   kecamatan B. `/wa/failed` mengembalikan data job B; `/wa/retry/:id`
   memanggil retry job B; `/wa/flush-failed` memanggil pembersihan antrean
   global dengan batas 1.000. Tidak ada pemeriksaan kecamatan job pada jalur
   tersebut. Akun ADMIN_KECAMATAN tanpa `districtId` juga mendapat daftar;
   ADMIN_RANTING ditolak. Ini membuktikan risiko pada fixture, **bukan**
   bahwa akses lintas wilayah benar-benar pernah terjadi.
2. Gateway tiruan mengembalikan `delivered`, tetapi update DB tiruan gagal:
   respons log tetap `stale: false` dan `delivery.status: delivered`, sementara
   status DB pada respons tetap `PENDING`. Status gateway memang baru dibaca,
   tetapi kegagalan penyimpanan tidak ditandai dan summary dapat tetap memakai
   data lama. Sebaliknya, ketika pembacaan gateway tiruan gagal, respons memakai
   status tersimpan dengan `stale: true`.
3. Pemetaan satu status mengembalikan `delivered` untuk job `expired` dengan
   riwayat `unknown`, tanpa mengembalikan kedua konteks itu. Untuk job
   `cancelled` dengan `late: submitted` pada attempt, pemetaan tetap
   mengembalikan `cancelled`; bukti terlambat pada attempt tidak ikut terbaca.

Tes tambahan memanggil route Fastify dan pemeriksaan **peran** sebenarnya
dengan pengguna dan antrean tiruan. Tidak memakai JWT sungguhan, DB/Redis nyata,
gateway nyata, atau WhatsApp; subkueri SQL juga disimulasikan, sehingga tes
ini tidak membuktikan kebenaran filter SQL `/wa/logs` atau `/wa/summary`.
Status tes sementara ini tidak untuk dikomit sebagai aturan keamanan:
setelah perbaikan, ubah ekspektasinya menjadi penolakan dan tambahkan tes
integrasi cakupan wilayah menggunakan data uji.

**Catatan kejelasan status:** `submitted` berarti proses penyerahan oleh
transport mengembalikan ID pesan; itu belum merupakan konfirmasi server
WhatsApp atau bukti sampai di perangkat. `server`, `delivered`, dan `read`
adalah bukti terpisah. Angka `sent` pada statistik antrean BullMQ menghitung
job *completed*, bukan receipt, dan job yang selesai dikonfigurasi untuk
dihapus; jangan memaknainya sebagai total pesan yang terbukti terkirim.

**Pada tahap verifikasi awal** rencana mencatat pertanyaan terbuka tentang
tujuan dan hasil terlambat untuk kirim ulang manual; konfirmasi pemilik pada
bagian berikutnya menggantikan usulan manual tersebut.
Kriteria vault §F masih menyebut koreksi Rp0 mengirim pesan; keputusan pemilik
yang lebih baru tetap berlaku: koreksi Rp0 sengaja tanpa WhatsApp.
Tidak ada perubahan kode produk, migrasi, pengiriman, operasi VM, deploy,
commit, atau push dalam verifikasi ulang ini.

## Klarifikasi pemilik — keterlibatan admin

Sesudah verifikasi, pemilik mempertanyakan mengapa admin perlu terlibat dalam
pengiriman atau kirim ulang; pemilik mengingat bahwa masalah tersebut sudah
dibahas. Jangan menyimpulkan bahwa fitur kirim ulang manual tujuh hari telah
disetujui hanya karena tertulis di rencana, dan jangan menerapkan usulan dua
keputusan manual di atas tanpa klarifikasi.

Riwayat sesi yang tersedia menunjukkan bahwa GW-06 sudah menetapkan tujuan
pesan yang dibekukan dan GW-08 membahas serta memverifikasi retry otomatis,
hasil terlambat, dan penghentian retry yang belum dimulai. Keduanya telah
digabung ke staging. Saat membahas retensi GW-07, asisten pernah menyebut
tindakan manual tujuh hari sebagai patokan; persetujuan pemilik atas retensi
60 hari tidak dengan sendirinya membuktikan persetujuan atas tindakan manual.
Riwayat yang tersedia tidak membuktikan bahwa fitur manual tidak pernah
dibahas dalam percakapan lain.

Perlu dibedakan: kode staging memang memiliki tombol lama `Retry`, `Retry
Semua`, dan `Bersihkan Semua` pada panel antrean gagal admin kecamatan;
`Retry` mengulang pekerjaan backend yang gagal. Itu bukan alur manual tujuh
hari dalam rencana, dan tidak ada bukti dalam verifikasi ini bahwa tombol
tersebut pernah digunakan. Pada saat klarifikasi ini belum ada keputusan
penghapusan tombol; permintaan pemilik berikutnya dicatat pada bagian perbaikan.
PRD dan rencana vault tetap dipertahankan sebagai sumber historis yang perlu
diselaraskan, bukan diubah diam-diam.

### Konfirmasi pemilik — pengiriman otomatis

Pada 9 Desember 2026 pemilik mengonfirmasi bahwa pengiriman dan percobaan
ulang ucapan/koreksi berjalan otomatis menurut aturan yang sudah disepakati;
admin cukup memantau status dan tidak memutuskan kirim ulang pesan. Karena
itu usulan kirim ulang manual tujuh hari, termasuk dua pertanyaan turunannya
tentang nomor tujuan dan hasil lama yang datang terlambat, tidak boleh
diperlakukan sebagai kebutuhan aktif berdasarkan rencana lama.

Ketentuan GW-06 mengenai snapshot dan GW-08 mengenai retry serta hasil
terlambat tetap berlaku. Pada saat klarifikasi ini belum ada perubahan tombol,
endpoint, data, atau aturan otomatis. Perbaikan yang diminta sesudahnya
dicatat terpisah di bawah.

## Perbaikan lokal — hapus kirim ulang manual

Atas permintaan pemilik 9 Desember 2026, worktree
`fix/gw11-automatic-wa-monitor` berbasis `bf11b24`:

- Menghapus tombol `Retry` dan `Retry Semua` dari WA Monitor. Daftar dan
  `Bersihkan Semua` dipertahankan; keterbatasan akses antrean global pada
  kedua fungsi itu masih terbuka dan tidak diklaim diperbaiki.
- Menonaktifkan jalur lama `POST /admin/wa/retry/:id` di server: admin
  kecamatan menerima `410 WA_MANUAL_RETRY_DISABLED` tanpa membaca atau
  menjadwalkan ulang job. Akun lain tetap ditolak oleh pemeriksaan peran.
- Tidak mengubah worker, antrean otomatis, atau kode gateway. Riwayat hasil
  terlambat, pengamanan akses antrean tersisa, dan retensi metadata tiga
  bulan bukan cakupan perbaikan ini.
- Tes lokal: backend **23/23** dan web **7/7**, termasuk penolakan endpoint
  dan tampilan tanpa tombol retry; typecheck backend dan web serta lint untuk
  dua file web yang berubah lulus. Tes memakai fixture; tidak ada pengiriman
  WhatsApp, operasi VM, atau uji staging. Tes backend baru cocok dengan pola
  `test:integration` CI, tetapi CI belum dijalankan untuk perubahan ini.

Status saat pencatatan: **perubahan lokal**, belum di-commit, di-push,
digabung, atau di-deploy. GW-11 secara keseluruhan masih sebagian.

## Kelanjutan lokal — wilayah, riwayat, dan retensi

**Keputusan pemilik 9 Desember 2026:** tombol `Bersihkan Semua` tetap ada,
tetapi hanya untuk job gagal milik kecamatan admin. Rincian riwayat WhatsApp
boleh dibersihkan setelah **tiga bulan kalender** sejak catatan pesan pertama;
transaksi donasi dan status berhenti tetap dipertahankan. Hasil yang hilang
tidak boleh disebut sebagai bukti pesan belum dikirim.

Pada worktree `fix/gw11-automatic-wa-monitor`, masih berbasis `bf11b24`:

- Statistik antrean, daftar gagal, dan pembersihan kini dibatasi ranting dalam
  cakupan. Pembersihan mengecek ulang status gagal dan ranting dalam satu operasi
  Redis; job terkunci, berinduk, jenis khusus, atau beridentitas yang tidak
  aman dilewati. Hasil yang dipotong/dilewati diberi peringatan. Cakupan
  summary disamakan dengan logs.
- Log menyimpan konteks kedaluwarsa/pembatalan, hasil `unknown`, hasil
  terlambat dan metadata tiap percobaan; pembaruan memakai kunci baris agar
  pembacaan yang lambat tidak langsung menimpa bukti yang lebih kuat.
  Penerima berhenti dan kegagalan menyimpan status ditampilkan secara terpisah.
  Ringkasan yang gagal dibaca tidak lagi ditampilkan sebagai nol.
- Tampilan baru menyediakan daftar transaksi terbaru tanpa catatan WhatsApp,
  dibatasi wilayah. Daftar ini hanya membaca; `no_record` tidak membuktikan
  job belum ada. Nomor snapshot kosong, batas kedaluwarsa, dan nominal Rp0
  dibedakan tanpa menjalankan pengiriman dari tampilan.
- Sinkronisasi metadata berkala ditambahkan ke scheduler rekonsiliasi dalam
  draf; `dry_run` melewatinya. Ini membaca status gateway, bukan mengirim
  pesan. Draf lanjutan juga mengimplementasikan penyerahan arsip dari gateway
  saat pruning teks 60 hari: job teks dipindahkan ke arsip metadata terenkripsi
  tanpa teks/nomor, dikirim ke backend dengan versi snapshot, dan hanya
  ditandai terkonfirmasi bila backend menyimpan versi yang sama. OTP, job
  layanan, dan job direct tetap dipangkas langsung (semua OTP kedaluwarsa
  dalam satu batch); job teks yang tertahan karena arsip penuh diredaksi
  tanpa teks/nomor. Arsip dipertahankan sampai `retain_until` dari backend
  atau fallback tiga bulan kalender dari waktu pembuatan job. Batas ini
  masih perlu dibuktikan pada PostgreSQL 16 dan lingkungan target.
- Perhitungan tiga bulan dihitung maju dari tanggal pertama dan menjepit
  tanggal akhir bulan (contoh 31 Januari → 30 April). Query retensi hanya
  untuk catatan `collection_receipt` berelasi koleksi dan sudah terhubung ke
  scheduler/endpoint khusus, tetapi **penghapusan nonaktif secara bawaan**
  (`WA_MONITOR_RETENTION_ENABLED=false`); endpoint khusus default-nya
  `dry_run: true`, dan penghapusan eksplisit ditolak sampai saklar target
  diaktifkan setelah verifikasi migrasi serta zona waktu. Laporan tanpa
  catatan memakai `NO_RECORD`, atau `HISTORY_UNAVAILABLE` untuk transaksi
  lama, bukan `NOT_SENT`. Perubahan nilai status ini perlu diperiksa terhadap
  konsumen laporan/ekspor sebelum dirilis.
- Migrasi `0028_gw11_delivery_context.sql` dalam draf menambah lima kolom
  metadata dan dua indeks pada `notifications`. Perlu uji migrasi lengkap,
  dampak penguncian indeks, rollback, serta konkurensi terhadap PostgreSQL
  yang sesuai lingkungan target sebelum aktivasi.

**Bukti lokal:** suite terarah backend terakhir sebelum pemeriksaan ulang akhir
**45/45 lulus**, lalu suite tambahan worker/gateway/context **18/18 lulus**;
ada irisan tes di antara kedua kelompok, sehingga angkanya tidak dijumlahkan.
Web **14/14 lulus**, dan gateway **2/2 lulus** dengan Node 24. Tes Redis
terisolasi **3/3 lulus**, termasuk job berubah status, berpindah wilayah,
dan identitas khusus yang dilewati; tes itu hanya memakai antrean uji yang
dibuat khusus. Satu percobaan Redis sebelumnya gagal karena proses server
uji berakhir saat perangkat tertunda, kemudian pengulangan lulus.
Pengujian SQL/route memakai PGlite PostgreSQL
Wasm dan tabel sementara: filter ranting/kecamatan, transaksi tanpa catatan,
snapshot berurutan dan sinkronisasi tiruan lulus. Migrasi 0028 dan query retensi
juga dicoba pada fixture PGlite minimal, termasuk akhir bulan dan pelestarian
transaksi/status berhenti tiruan. **PGlite bukan pengganti server PostgreSQL
16, migrasi penuh, atau uji konkurensi nyata.** Tes PostgreSQL paralel terpisah
telah ditulis untuk CI database khusus tetapi belum dijalankan di sini.
Server PostgreSQL lokal tidak dapat dimulai karena shared memory lingkungan
mengembalikan `Input/output error`. Pemeriksaan journal migrasi lulus.

**Bukti kelanjutan lokal:** backend terarah **69/69 lulus** (10 suite),
termasuk saklar retensi nonaktif, scheduler, direktori/history-sync, snapshot,
worker, dan utilitas retensi. Uji PGlite `wa-missing` yang kini mencakup
handoff dan batas akhir bulan **1/1 lulus**; Redis terisolasi untuk pembersihan
per wilayah **3/3 lulus**. Gateway terpilih CI **57/57 lulus** dengan Node 24,
termasuk restart arsip, receipt terlambat, arsip penuh, OTP tidak tertahan
batch teks, dan batas ukuran handoff. Suite gateway penuh mencetak
**145/156 lulus**; 11 kegagalan berada di adapter/pairing/dashboard-ui/
safe-operation yang tidak diubah oleh GW-11 dan terulang saat file tersebut
dijalankan sendiri. Kegagalan itu tidak boleh disembunyikan, tetapi juga tidak
membuktikan kegagalan jalur retensi di atas. Tipe backend, web, dan gateway
lulus pada pemeriksaan sebelumnya/terakhir yang relevan; tes skrip retensi
**2/2 lulus**.

**Urutan uji lanjutan 9 Desember 2026:**

1. **Migrasi:** ke-29 berkas SQL diterapkan berurutan pada PGlite
   (PostgreSQL WASM); kolom, kedua indeks, dan default GW-11 pada
   `notifications` terverifikasi. Server PostgreSQL 16 lokal tidak dapat
   dimulai di sandbox ini karena SysV IPC mengembalikan `Input/output error`
   (`ipcmk` gagal sebagai root maupun `nobody`, termasuk dalam namespace IPC
   baru), sehingga migrasi dengan Drizzle pada PostgreSQL 16 asli **belum**
   terbukti dan tetap wajib di CI/lingkungan target.
2. **Konkurensi:** penggabungan snapshot berurutan dan dua transaksi pada
   PGlite mempertahankan kedua percobaan. PGlite menserialkan transaksi,
   jadi ini bukan bukti kunci baris paralel PostgreSQL 16. Tes paralel
   khusus telah ditulis untuk CI database khusus tetapi belum dijalankan di
   sini.
3. **Zona waktu:** ekspresi deadline tiga bulan dengan `at time zone 'UTC'`
   menghasilkan epoch yang sama pada sesi UTC maupun Asia/Jakarta. Risiko
   tersisa adalah makna wall-time `timestamp without time zone` yang
   tersimpan: bila wall-time itu WIB, deadline tertafsir 7 jam lebih akhir
   (aman dari penghapusan dini); bila sesi target bukan UTC/Asia/Jakarta,
   risiko berbeda mungkin timbul. Zona sesi database target belum
   terverifikasi, sehingga saklar retensi tetap nonaktif.
4. **Provider langsung:** pembuktian menemukan jalur lama tidak memeriksa
   deadline, mencatat dry-run sebagai `SENT`, dan melewati status berhenti
   gateway. Perbaikan lokal menegakkan deadline ucapan/koreksi, mencatat
   provider belum terkonfigurasi sebagai `FAILED` di luar development, dan
   membuat production/staging gagal tertutup bila gateway tidak
   dikonfigurasi. Jalur langsung kini hanya untuk development/test; status
   berhenti tetap hanya dapat ditegakkan oleh gateway.

**Masih terbuka sebelum GW-11 selesai:** luluskan migrasi penuh pada
PostgreSQL 16, dampak indeks, otorisasi SQL nyata, konkurensi snapshot paralel,
dan verifikasi zona waktu sesi database target; setelah itu barulah saklar
retensi boleh diaktifkan. Checkpoint awal draf disimpan
sebagai commit sementara lokal `abedd43`, dan kelanjutan di atas disimpan
sebagai commit lokal lanjutan di branch yang sama. Belum ada push, PR, merge, deploy,
migrasi staging, akses VM, pairing, atau pengiriman WhatsApp nyata. Checkout
utama tidak diubah.

**Keputusan rancangan handoff yang diterapkan secara lokal:** metadata arsip
tidak memuat teks atau nomor penerima; pengakuan backend terikat pada versi
snapshot sehingga receipt/hasil terlambat menaikkan versi dan dikirim ulang,
bukan terhapus oleh ACK versi lama. Hasil `not_found` tetap ditahan sampai
batas retensi fallback agar tidak hilang diam-diam. Satu arsip yang secara
sendiri melebihi batas ukuran handoff 3 MiB dilewati pada putaran itu agar
tidak menghalangi arsip lain, tetap ditahan tanpa teks/nomor, dan akhirnya
dibersihkan oleh batas fallback; kondisi ini masih perlu dinilai terhadap
batas percobaan nyata sebelum produksi.

**Batas yang hanya dapat dilakukan pemilik:** dari lingkungan kerja ini tidak
ada kredensial GitHub (push HTTPS meminta username; tidak ada kunci SSH), jadi
push branch, pembukaan PR, CI PostgreSQL 16, merge/deploy ke staging,
pemasangan cron di VM, aktivasi `WA_MONITOR_RETENTION_ENABLED` di target
setelah `SHOW timezone` diperiksa, dan smoke test WhatsApp nyata adalah tugas
pemilik/operator. Kode dan bukti lokal di atas disiapkan agar langkah pemilik
tersebut tinggal menjalankan pemeriksaan yang sama.

## Penutup GW-11 — 9 Desember 2026

Pemilik kemudian login ke GitHub dari perangkatnya dan mengizinkan penyelesaian
termasuk merge. Hasil akhirnya:

- PR #225 digabung ke `staging` (merge `8d34ac8`); CI hijau seluruhnya,
  termasuk backend pada PostgreSQL 16: migrasi penuh (termasuk `0028`),
  konkurensi snapshot paralel, dan integrasi retensi lulus. Satu kegagalan
  awal CI (fixture nomor eligibility) diperbaiki pada `3b234c3`.
- Deploy staging sukses; seluruh container staging healthy dan
  `/health/ready` menjawab `ready`.
- `SHOW timezone` pada database target staging adalah **UTC**; kolom GW-11
  pada `notifications` terkonfirmasi ada.
- `WA_MONITOR_RETENTION_ENABLED=true` diaktifkan di backend+worker staging.
- Cron retensi terpasang di VM (`/etc/cron.d/lazisnu-retensi-whatsapp-staging`),
  pertama mode dry (melaporkan 6 kelompok/6 catatan), lalu atas persetujuan
  pemilik diubah menjadi mode **run** harian 03:17 WIB dan diverifikasi
  manual. Purge pertama melalui jadwal rekonsiliasi menghapus 6 catatan
  kedaluwarsa tersebut; transaksi donasi dan status berhenti tidak tersentuh.

Dengan demikian GW-11 dinyatakan **selesai untuk cakupannya di staging**.
Promosi production, verifikasi visual dengan akun nyata, dan smoke test
WhatsApp nyata tetap di luar penutup ini dan memerlukan keputusan pemilik.
