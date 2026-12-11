# Workflow PWA Lazisnu

PWA Lazisnu ditargetkan menjadi **pengganti APK bagi petugas penjemputan
(`PETUGAS`/PPK) yang menggunakan iPhone**, melalui web yang bisa dipasang ke
Layar Utama. APK tetap didukung untuk Android. Workflow mencakup penjemputan
lapangan, alur staf lintas peran, pengujian, rilis, dan operasi.

**Status dokumen** · Branch `feat/pwa-petugas` di worktree `lazisnu-pwa`
memuat Beranda dan statistik petugas, penjemputan, koreksi nominal,
kunjungan kaleng nonaktif, perubahan status tugas dan penyelesaian periode,
setoran petugas dan staf keuangan, persetujuan Staf Pengumpulan, serta
rekap Admin Ranting dan Kecamatan. Kode juga memuat pengelolaan akun,
status usulan kondisi kaleng, panduan pemasangan iPhone, pembaruan versi,
serta tautan langsung. Implementasi ada di
`apps/pwa` dengan basis `staging` `91e4b49`.

**Keputusan pengujian** · Pengujian yang sempat ditunda dilanjutkan
secara lokal pada 11 Desember 2026. Lihat [hasil PWA-12](HASIL-UJI-PWA-12-2026-12-11.md)
untuk cakupan yang lulus dan sisa penerimaan. Hasil lokal tidak menggantikan
uji Safari di iPhone nyata atau staging HTTPS.

**Kondisi saat ini** · VM staging belum menyala dan iPhone fisik belum
tersedia. Aktivasi staging HTTPS (PWA-13) dan uji perangkat fisik
(PWA-12) tertahan; pilot (PWA-14) belum dapat dimulai.

**PWA-12 lokal dan CI — Prioritas 1 lulus.** Migrasi `0032`, replay setelah
respons hilang, pemulihan per catatan, dan upgrade IndexedDB v4→v5 diuji ulang.
[CI Draft PR #241](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48834624590)
lulus pada `c3771c8` tanpa deploy atau merge. Uji penerimaan Safari/iPhone
fisik dilewati pada putaran ini; hasil CI bukan bukti penerimaan perangkat.
Lihat [hasil review ulang](HASIL-UJI-PWA-12-2026-12-11.md#review-ulang-antrean-dan-migrasi).

## Tujuan dan keputusan awal

Keberhasilan utama adalah satu penjemputan yang bisa dicatat saat sinyal
hilang, tetap ada setelah aplikasi ditutup, dan tercatat satu kali di server
ketika koneksi pulih. Petugas harus dapat membedakan data yang baru tersimpan
di perangkat, sedang dikirim, sudah dikonfirmasi server, dan perlu ditinjau.

**Keputusan platform** · iOS adalah target utama, dengan Safari iPhone
dan PWA dari Layar Utama sebagai mode penggunaan. Chrome Android menjadi
target kompatibilitas sekunder. Cara pemasangan dan dukungan API browser
berbeda antarplatform. [Instalasi PWA di berbagai browser](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)

**Urutan implementasi** · Alur PPK dari login hingga penjemputan menjadi
fondasi untuk koreksi, setoran, variasi kunjungan, dan fitur peran lain.
Paket rilis pertama dan urutan perluasan ditetapkan pada PWA-00.

| Keputusan yang perlu dicatat | Dasar untuk memilih | Dibutuhkan sebelum |
| --- | --- | --- |
| Peran dan fitur rilis pertama | Kebutuhan petugas, urutan kerja lintas peran, dan kemampuan memberikan dukungan | Peta fitur dan prototipe |
| Versi perangkat yang didukung | Inventarisasi model iPhone dan versi iOS petugas untuk menentukan versi minimum. Catat cakupan uji Chrome Android secara terpisah | Matriks uji dan pemilihan alat scan |
| Peran PWA terhadap APK | Keputusan pemilik: PWA menggantikan APK untuk petugas penjemputan di iPhone setelah penerimaan dan pilot. APK tetap dilayani di Android; kedua kanal berjalan berdampingan selama transisi | Pilot, panduan perangkat, dan strategi transisi |
| Aplikasi, domain, dan sesi | Fondasi lokal `apps/pwa` memakai React, Vite, dan sesi satu origin dengan API mobile. Tetapkan origin HTTPS staging dan produksi sebelum deployment | Staging dan produksi |
| Kebijakan kerja offline | Tetapkan masa sesi offline, jenis data yang boleh disimpan, dampak logout di perangkat bersama, dan pekerjaan yang selalu perlu akses server | Implementasi sesi dan penyimpanan |
| Pilot dan ambang operasi | Tetapkan ranting, akun uji, operator, jendela rilis, ambang antrean/kinerja, dan siapa yang memutuskan perluasan atau penghentian | Staging dan produksi |

## Peta fitur Android yang menjadi acuan

Gunakan peta peran dan layar pada snapshot kode, lalu cocokkan dengan demo APK
dan kontrak server. Peran serta wilayah ditentukan oleh backend. Menampilkan
atau menyembunyikan menu hanya mengatur navigasi. [Peta peran Android](../apps/mobile/src/roles/roleMap.ts) · [Navigasi Android](../apps/mobile/src/navigation/AppNavigator.tsx)

| Peran atau area | Fitur dan perilaku yang perlu dipetakan | ID |
| --- | --- | --- |
| Semua peran yang didukung | Login sesuai metode aktif, OTP, pemulihan sesi, profil, buat/ubah sandi melalui alur yang berlaku, daftar dan pencabutan sesi, logout. Tentukan padanan untuk biometrik native, pembaruan APK, dan pesan izin perangkat. | PWA-03, PWA-11 |
| PPK / `PETUGAS` | Beranda dan statistik rentang, daftar tugas Aktif/Non-Aktif, pencarian, urutan tugas, detail, dan periode aksi. Tampilkan tugas yang sudah dicatat lokal tanpa menghitung ulang sesudah sinkron. | PWA-05, PWA-07 |
| PPK / penjemputan | Kamera QR, masukan kode manual, baca QR dari gambar, detail kaleng, nominal rupiah, kondisi fisik, simpan offline, antrean dan sinkronisasi. Lokasi hanya diminta sesuai kebutuhan alur yang ditetapkan. | PWA-04, PWA-06, PWA-07 |
| PPK / variasi lapangan | Kunjungan kaleng nonaktif dan hasil kunjungan, pengajuan terkait bila muncul pada alur APK, lewati/buka kembali tugas, penutupan periode, riwayat lokal/server, detail, serta koreksi nominal. | PWA-08 |
| PPK / setoran | Lihat setoran, tanda tangan petugas, status proses, riwayat tertandatangani, Berita Acara (BA), serta PDF sesuai akses. | PWA-09 |
| `STAF_PENGUMPULAN` | Ringkasan dan persetujuan tugas sesuai kewenangan, status tindak lanjut, profil. Validasi tindakan menggunakan aturan persetujuan yang sama dengan APK. | PWA-10 |
| `STAF_KEUANGAN` | Laporan atau inbox setoran, riwayat, tanda tangan kedua, BA dan unduhan PDF sesuai status serta cakupan yang diizinkan. | PWA-09, PWA-10 |
| `ADMIN_RANTING` dan `ADMIN_KECAMATAN` | Rekap dan laporan sesuai wilayah, akses BA/PDF, serta tindakan yang memang tersedia pada alur dan peran bersangkutan. Cocokkan tindakan finalisasi, buka kembali, dan kunci periode dengan aturan server dan pembagian pekerjaan web admin. | PWA-09, PWA-10 |
| Notifikasi dan kemampuan perangkat | Push staf, izin browser, tujuan saat notifikasi dibuka, ganti akun, identitas pemasangan, panduan instalasi, dan pembaruan aplikasi web. | PWA-02, PWA-11 |

Untuk setiap fitur, catat layar asal, peran, endpoint, status online/offline,
dan bukti penerimaan. Beri keputusan eksplisit untuk setiap perbedaan dengan
APK, termasuk fungsi yang sudah disediakan di dashboard web.

## Penerimaan sebagai pengganti APK di iPhone

Acuan perbandingan kode: mobile `1.2.0` pada `staging` `91e4b49` dan PWA
pada [Draft PR #241](https://github.com/bagus01darmawan-wq/lazisnu/pull/241).
Ini bukan perbandingan dengan APK yang terpasang di perangkat. Yang harus
setara adalah **hasil kerja petugas**, termasuk pencatatan uang dan pemulihan
saat jaringan putus; tampilan dan teknologi tidak harus identik.

| Urutan | ID | Celah dan kriteria penerimaan |
| --- | --- | --- |
| Prioritas 1 | PWA-06 | Sebelum disimpan ke antrean, PWA meminta konfirmasi penjemputan Rp0 dan menolak nominal di atas Rp10 juta per penjemputan, sesuai perilaku APK. Uji batas nominal serta batal konfirmasi saat online dan offline. |
| Prioritas 1 | PWA-07, PWA-08 | Petugas bisa menandai **Tidak Dijemput** beserta alasan saat offline. Aksi bertahan setelah aplikasi ditutup, terikat pada akun dan penugasan asal, dan dikonfirmasi server saat jaringan pulih. Coba ulang tidak menggandakan hasil; jika periode atau akses berubah, penolakan terlihat dan catatan lokal tetap tersedia untuk ditinjau. |
| Prioritas 1 | PWA-07, PWA-08 | Sediakan pemulihan per catatan gagal untuk penjemputan, koreksi dan aksi lapangan: tampilkan sebab dan pilihan tindak lanjut. Izinkan kirim ulang jika memang dapat dicoba ulang; jangan otomatis mengirim ulang penolakan permanen, menghapus catatan, atau menyatakan uang sudah tercatat sebelum ada konfirmasi server. |
| Prioritas 2 | PWA-05, PWA-08, PWA-09 | Lengkapi detail kaleng/riwayat yang tersedia dan diizinkan API: nomor HP, alamat, penjemputan terakhir, serta pengingat toleransi periode dan setoran menunggu tanda tangan. Tetapkan data apa yang boleh disimpan offline. |
| Keputusan terpisah | PWA-09, PWA-10, PWA-11 | Tentukan bersama pemilik apakah Web Push, padanan biometrik, atau langkah terpisah **Generate PDF** untuk admin perlu masuk paket pertama. Jangan jadikan kemiripan UI atau cara kerja native sebagai syarat tanpa alasan operasional. |

**Status Prioritas 1:** konfirmasi nominal, antrean **Tidak Dijemput**,
dan panel **Tinjau antrean** sudah diimplementasikan. Catatan yang boleh
dicoba ulang memakai ID dan isi yang sama; penolakan final tetap terlihat
tanpa tombol kirim ulang atau hapus. Build, typecheck, 14 tes PWA,
50 tes backend terfokus dan simulasi Chromium lulus lokal. Uji mencakup
upgrade IndexedDB v4→v5 dengan antrean dari semua jenis yang sudah ada di v4,
respons hilang, replay, revisi kedaluwarsa, petugas tidak aktif, dan tugas
yang sudah dibuka kembali. Uji iPhone fisik dan staging belum dijalankan.

**Status Prioritas 2 (PWA-05/08/09):** detail tugas penjemputan/kunjungan
menampilkan kontak, alamat dan penjemputan terakhir untuk tugas aktif yang
masih dalam cakupan petugas. Riwayat penjemputan menampilkan detail kaleng
dari respons riwayat milik petugas. Beranda menampilkan pengingat toleransi
dari kalender server dan pengingat tanda tangan periode aksi dengan pintasan
ke Setoran. Tanggal bersifat informatif, bukan kunci aksi. Kontak, alamat,
penjemputan terakhir di detail tugas, dan status pengingat baru hanya
tersedia saat online; IndexedDB tetap menyimpan data tugas, angka riwayat,
dan antrean minimum. Tidak ada perubahan skema IndexedDB untuk Prioritas 2.

**Dependensi rilis:** terapkan migrasi backend `0032_assignments_skip_operation`
dan rilis backend yang mengembalikan `updated_at` tugas serta ACK
`operation_id` sebelum mengaktifkan PWA baru. Jika daftar lama belum
punya revisi tugas, muat ulang saat online sebelum mencatat Tidak Dijemput.
IndexedDB naik dari v4 ke v5 tanpa menghapus antrean; gunakan build pemulihan
yang kompatibel dengan v5, jangan hapus data situs untuk rollback.

Sebelum beralih, petugas harus bisa menyelesaikan pekerjaan dari
login sampai setoran di **Safari dan PWA dari Layar Utama iPhone fisik**,
termasuk mode pesawat, tutup/buka ulang, pemulihan kegagalan, dan satu
konfirmasi server pada staging HTTPS. Jalankan pilot terbatas setelah
penerimaan lulus; perluasan memerlukan persetujuan pemilik. Sampai itu
tercapai, pertahankan kanal lama dan prosedur alternatif bagi petugas.

## Daftar kerja A sampai Z

Status yang dipakai adalah **Terbuka**, **Dikerjakan**, **Tertahan**,
**Diimplementasikan**, **Lulus lokal**, **Lulus staging**, **Ditunda**,
**Rilis**, atau **Dihentikan**. Tulis
dependensi, pengampu, ref, dan bukti pada ID yang sama.

| ID | Pekerjaan dan keluaran | Dependensi | Kriteria selesai | Status |
| --- | --- | --- | --- | --- |
| PWA-00 | Tetapkan paket rilis untuk petugas iPhone, peran, versi iOS yang didukung, kebutuhan offline, dan peran APK selama transisi. | — | Keputusan dan penanggung jawab tercatat, termasuk fitur yang dijadwalkan setelah rilis pertama. | Target pengganti APK untuk petugas iPhone disetujui. Versi minimum iOS dan keputusan rilis menunggu bukti penerimaan. |
| PWA-01 | Audit Android, web admin, API, skema, aturan periode, dan kontrak bersama. Petakan fitur, payload, role, fallback browser, dan celah kontrak. | PWA-00 | Matriks fitur dan kontrak terisi, termasuk uji API yang harus dipertahankan serta gap yang memang memerlukan backend. | Dikerjakan |
| PWA-02 | Rancang navigasi dan keadaan UI, pilih fondasi aplikasi, siapkan TypeScript, manifest, ikon Lazisnu, service worker, serta build lokal. | PWA-01 | Prototipe menunjukkan alur per peran. Build membuka halaman utama online dan shell dapat dibuka ulang offline setelah persiapan awal. Pemasangan dan peluncuran dari Layar Utama dibuktikan di iPhone. | Lulus lokal |
| PWA-03 | Bangun login, OTP, refresh dan logout browser, serta pengelolaan kata sandi petugas dan sesi perangkat di Profil. | PWA-02 | Akun dapat mengelola akses perangkat sesuai sesi dan peran. Data antrean lokal mengikuti akun. | Pengelolaan akun diimplementasikan lokal. Bukti login awal tercatat di bawah. |
| PWA-04 | Buat penyimpanan offline per identitas dan periode, migrasi IndexedDB, transaksi penyimpanan, dan penanganan kegagalan kuota. | PWA-02, PWA-03 | Bukti reload, tutup paksa, perubahan skema, unit penyimpanan gagal, dan perpindahan akun membuktikan keadaan dapat dipulihkan. | Lulus lokal |
| PWA-05 | Bangun Beranda, statistik rentang tanggal, daftar/detail dan urutan tugas, serta cache penugasan untuk periode aksi. | PWA-03, PWA-04 | Akun melihat angka server, penugasan yang tersedia di perangkat, dan waktu pembaruan data. | Diimplementasikan lokal. |
| PWA-06 | Terapkan scan kamera, QR dari gambar, dan kode manual. Hubungkan validasi serta formulir nominal, kondisi fisik dan waktu penjemputan. | PWA-05 | Satu scan membuka satu alur pencatatan. Jalur alternatif berfungsi saat kamera gagal dan rekaman dibuat dengan aturan penugasan serta periode yang benar. | Lulus lokal, termasuk konfirmasi Rp0 dan batas Rp10 juta di PWA. |
| PWA-07 | Sambungkan penyimpanan penjemputan ke batch sync, pengulangan, rekonsiliasi, dan indikator pending/perlu tindakan. | PWA-03–06 | Satu transaksi offline bertahan setelah tutup aplikasi, mendapat ACK yang cocok, dan terlihat satu kali di server serta riwayat. Replay dan batch parsial lulus. | Lulus lokal. Panel Tinjau antrean dan kirim ulang per catatan tersedia. |
| PWA-08 | Lengkapi kondisi/nonaktif, kunjungan, skip/reopen, periode, riwayat, filter, detail, dan koreksi. | PWA-07 | Skenario yang termasuk cakupan rilis mengikuti aturan APK dan server, termasuk koreksi offline dan penolakan setelah kewenangan atau periode berubah. | Dikerjakan. Riwayat, koreksi, kunjungan, lewati/buka tugas, penyelesaian periode, dan status usulan kondisi tersedia di kode. |
| PWA-09 | Bangun setoran, tanda tangan dua peran, status FINAL/buka kembali, BA, versi dokumen, dan PDF. | PWA-03, PWA-07 | Petugas dan keuangan menyelesaikan alur pada dua sesi berbeda. Perubahan status dan akses BA/PDF tervalidasi di server. | Dikerjakan. Alur petugas dan keuangan sudah diimplementasikan. |
| PWA-10 | Bangun persetujuan dan ringkasan Staf Pengumpulan, akses Setoran Staf Keuangan, serta rekap baca Admin Ranting dan Kecamatan. | PWA-03, PWA-01, PWA-09 untuk fitur setoran | Tampilan, tindakan, dan data mengikuti peran serta cakupan wilayah dari backend. | Diimplementasikan lokal. |
| PWA-11 | Siapkan panduan pemasangan iPhone, pembaruan versi, tautan langsung, serta tindak lanjut kemampuan perangkat. | PWA-02, PWA-03 serta fitur tujuan tautan | Akun membuka halaman sesuai peran dan dapat memuat versi baru sambil mempertahankan antrean. Aktivasi push mengikuti kesiapan staging. | Dikerjakan. Instalasi, pembaruan, dan tautan langsung tersedia di kode. Web Push menunggu staging. |
| PWA-12 | Catat CI, rujukan uji kontrak, integrasi, E2E, aksesibilitas, kinerja, serta matriks browser. | PWA-02, lalu fitur pada paket rilis | Build dan cek otomatis lulus. Bukti iPhone tersedia untuk fitur dalam paket rilis. Hasil Chrome Android dan regresi APK/web admin dicatat menurut cakupannya. | Uji lokal sebagian lulus; lihat [cakupan dan sisa](HASIL-UJI-PWA-12-2026-12-11.md). Belum ada bukti perangkat nyata atau staging. |
| PWA-13 | Siapkan staging HTTPS, akun dan data per peran/wilayah, deployment, monitoring, serta pemulihan versi. | Fitur dalam paket rilis dan infrastruktur staging. PWA-12 untuk penerimaan rilis. | Origin HTTPS melayani PWA dan terhubung ke backend staging. Akses petugas, panduan pemasangan, monitor, dan prosedur pemulihan tersedia. | Dikerjakan. Konfigurasi dan panduan tersedia di repo. Aktivasi ditunda selama VM mati. |
| PWA-14 | Rilis pilot produksi dan perluas bertahap. Siapkan panduan instalasi, penanganan data belum sinkron, dan bantuan. | PWA-13 dan keputusan pemilik | Persetujuan rilis, baseline metrik, penanggung jawab, hasil pantauan pilot, dan keputusan perluasan tercatat. | Terbuka |
| PWA-15 | Operasikan layanan, tangani insiden, uji versi berikutnya, dan evaluasi penggunaan PWA/APK. | PWA-14 | Ada pemantauan aktif, jadwal pemeliharaan, prosedur pemulihan yang diuji, dan keputusan dukungan tiap kanal. | Terbuka |

Pekerjaan di luar paket rilis pertama tetap terlacak pada ID yang sama.
Fitur seperti persetujuan dan BA dibuka setelah penerimaan untuk peran
bersangkutan terpenuhi.

### Bukti implementasi tahap awal

- **PWA-00 dan PWA-01.** Alur pertama memakai peran petugas penjemputan.
  Versi minimum iOS dan kebijakan perangkat bersama perlu diputuskan dari
  data perangkat petugas. Build awal memakai target kompilasi Safari 16.4
  dan akses cache offline maksimal 24 jam sejak verifikasi sesi. Keduanya
  adalah asumsi untuk validasi lokal.
- **PWA-02–07.** Implementasi memakai React dan Vite dengan layanan sesi
  satu origin. Login sandi dan OTP, tugas periode aksi, scan kamera
  atau foto, kode manual, pencatatan penjemputan, dan riwayat pada perangkat
  terhubung ke kontrak mobile. Build, typecheck, dan tujuh tes lulus.
  Browser Chromium dengan viewport iPhone memakai kamera sintetis,
  membaca foto QR, membuka kembali aplikasi offline, lalu mengonfirmasi
  satu penjemputan dalam fixture. WebKit lokal terhenti pada pemeriksaan
  halaman kontrol karena keterbatasan grafis lingkungan uji. Bukti Safari
  pada iPhone belum tersedia.
- **Demo lokal.** Panduan untuk menjalankan PWA bersama backend sintetis
  ada di [README aplikasi](../apps/pwa/README.md).

### Koreksi nominal dan setoran

- **PWA-08.** Riwayat menggabungkan catatan perangkat dan riwayat server.
  Petugas dapat mengubah nominal catatan yang belum pernah dikirim. Untuk
  transaksi terkonfirmasi, PWA menyimpan nominal baru, alasan,
  `operation_id`, dan `corrected_at` lalu mengirimkannya saat online.
  Batas koreksi adalah 24 jam sejak penjemputan. Server menentukan apakah
  transaksi masih dapat dikoreksi.
- **PWA-08 · Koreksi kontak pemilik.** APK dan PWA menampilkan nomor WhatsApp
  di layar Koreksi Penjemputan, dengan tombol simpan terpisah dari nominal.
  Edit kontak hanya online dari penjemputan terkonfirmasi milik petugas
  dalam batas 24 jam. Server menolak perubahan lintas cakupan dan mencegah
  nomor baru ditimpa oleh formulir lama. Nomor tidak dimasukkan ke antrean
  offline. Edit profil tidak membuat versi transaksi atau mengirim ulang
  WhatsApp lama; nominal tetap punya alur koreksi sendiri.
- **PWA-09.** Petugas melihat ringkasan dan menandatangani Berita Acara (BA).
  Staf keuangan melihat antrean setoran per periode dan memberi tanda tangan
  kedua. Kedua peran dapat membaca BA, melihat daftar versi, dan membuka PDF
  berstatus FINAL sesuai akses server. Finalisasi paksa dan pembukaan kembali
  periode merupakan kewenangan admin di backend.
- **Bukti koreksi kontak lokal:** 17 tes PWA, 26 tes mobile terfokus, 14 tes
  backend terfokus, dan smoke Chromium lulus. Status FINAL/versi BA bukan
  bagian dari uji ini. Patch koreksi kontak belum dideploy.

### Tugas lapangan dan penyelesaian periode

- **Kunjungan kaleng nonaktif.** Tab Tugas memisahkan penjemputan dan
  penugasan kunjungan. Petugas mencatat hasil isi dengan nominal positif
  atau memilih kosong, dikembalikan, atau tidak dikunjungi. IndexedDB
  menyimpan hasil yang tertunda per akun. Saat jaringan tersedia PWA
  mengirim catatan dengan ID operasi dan ID penugasan asal. Hasil isi
  tampil di Terjemput, sedangkan hasil tanpa nominal tampil di Kunjungan.
- **Pengembalian kaleng.** Di APK dan PWA, petugas memilih **Dikembalikan**
  sebagai hasil kunjungan. Konfirmasi penerimaan fisik kaleng merupakan
  alur admin yang saat ini tersedia melalui API backend.
- **Tugas tidak dijemput.** Pilih alasan dari detail tugas penjemputan.
  Riwayat menampilkan alasan dan filter periode. Petugas dapat membuka
  kembali tugas penjemputan pada periode aksi selama setoran periode itu
  belum final. **Tidak Dijemput** kini dapat dicatat offline bila revisi
  tugas sudah tersimpan, lalu dikirim dengan ID operasi tetap. Membuka
  kembali tugas tetap memerlukan koneksi.
- **Selesaikan periode.** Dari Tugas, tinjau periode aksi lalu konfirmasi.
  PWA meminta sinkronisasi catatan penjemputan dan kunjungan yang masih
  menunggu pada periode terkait. Setelah server menerima tindakan,
  sisa tugas aktif ditandai tidak dijemput, termasuk tugas lebih lama yang
  ditutup server.
- **Status.** Implementasi tersedia di worktree lokal. Pengujian dilewati
  sesuai keputusan pemilik.

### Beranda dan statistik petugas

- **PWA-05.** Beranda menampilkan infak hari dan minggu, nominal periode
  aksi, progres tugas, serta pintasan ke penjemputan dan kunjungan.
  Nilai infak dan progres berasal dari server. Jumlah tugas di perangkat
  mengikuti cache daftar tugas dan mengeluarkan penugasan yang hasilnya
  sudah dicatat. Status antrean tetap terlihat selama sinkronisasi.
- **Statistik tanggal.** Petugas dapat memilih rentang tanggal atau
  pintasan Hari ini, 7 hari, Bulan ini, dan Bulan lalu. Hasil memuat jumlah
  penjemputan, penjemputan Rp0, tugas selesai dan tidak dijemput, nominal,
  serta periode tugas dari respons server. Statistik rentang memerlukan
  koneksi. Beranda menampilkan ringkasan server terakhir dari cache
  per akun saat offline.
- **Urutan tugas.** Daftar dapat dicari dan diurutkan. Urutan pribadi
  disimpan di perangkat per akun dan periode, lalu digunakan kembali
  ketika daftar tugas diperbarui.
- Perubahan tersedia di worktree lokal. Pengujian dilewati sesuai arahan.

### Persetujuan staf dan rekap admin

- **Staf Pengumpulan.** Halaman Persetujuan mengikuti periode aksi dari
  backend dan menyediakan pilihan periode. Ringkasan menunjukkan draf
  menunggu, eskalasi atau disetujui, jumlah tugas aktif, dan progres setoran.
  Buka rincian kaleng dan petugas di dalam draf untuk menyetujui penerbitan
  tugas. Backend menentukan cakupan dan kelayakan persetujuan.
- **Staf Keuangan.** Menu Setoran memakai antrean tanda tangan kedua dan
  riwayat Berita Acara petugas dari PWA-09. Menu Profil menampilkan identitas
  dan peran untuk staf serta admin.
- **Admin Ranting dan Kecamatan.** Ranting melihat setoran wilayahnya.
  Kecamatan melihat rekap Ranting dan Program MWC, status pelaporan serta
  selisih yang dikirim server. Berita Acara, versi dokumen, dan PDF final
  mengikuti cakupan wilayah. Buka kembali setoran, kunci periode, dan
  finalisasi paksa tetap mengikuti jalur otorisasi admin di backend.
- Persetujuan, rekap dan dokumen membutuhkan koneksi. Implementasi tersedia
  di worktree lokal, dengan pengujian dilewati sesuai arahan.

### Pemasangan, pembaruan, dan tautan langsung

- **Pemasangan iPhone.** Panduan **Pasang Lazisnu di iPhone** tampil
  pada layar masuk dan tersedia di Beranda petugas atau Profil staf dan
  admin. Saat PWA dibuka dari Layar Utama, panduan disembunyikan. [Panduan Safari di iPhone](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26)
- **Pembaruan.** Service worker menyiapkan versi baru di cache aset.
  Pemberitahuan **Versi baru tersedia** memberi petugas kendali kapan
  memuat ulang. Aplikasi menunggu penulisan yang berjalan di tab tersebut.
  Tab lain mendapat pilihan muat ulang. Antrean yang sudah disimpan
  tetap di IndexedDB per akun. [Pembaruan service worker](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration) · [Aktivasi worker yang menunggu](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope/skipWaiting)
- **Tautan langsung.** Gunakan `/#tugas` untuk Petugas, `/#setoran` untuk
  Petugas dan Staf Keuangan, dan `/#persetujuan` untuk Staf Pengumpulan.
  Admin Ranting dan Kecamatan juga dapat memakai `/#rekap`. Tautan
  diproses setelah sesi dimuat. Jika peran tidak mendukung tujuan,
  PWA membuka halaman awal akun. Cakupan data tetap diperiksa backend.
- **Tindak lanjut.** Web Push menunggu staging HTTPS. Backend sekarang
  memiliki kontrak perangkat FCM untuk APK. Pendaftaran dan pencabutan
  langganan browser per akun perlu ditetapkan sebelum push diaktifkan.
  Padanan biometrik browser masih terbuka. [Rute perangkat APK](../apps/backend/src/routes/mobile/roles.ts) · [Web Push di Layar Utama iOS](https://webkit.org/blog/13878/)
- Perubahan tersedia di worktree lokal. Pengujian dilewati dan aktivasi
  yang memerlukan VM tetap ditunda.

### Pengelolaan akun dan status usulan kondisi

- **PWA-03 · Profil.** Petugas membuka Profil melalui nama akun di header.
  Staf dan admin memakai tab Profil. Semua peran PWA dapat melihat sesi
  aktif dan mencabut satu atau semua sesi perangkat lain.
- **PWA-03 · Kata sandi.** Petugas dapat membuat atau mengubah kata sandi
  dengan OTP WhatsApp. Server PWA menggunakan nomor terdaftar dari backend
  dan menampilkan nomor tersamar di Profil. Setelah sandi tersimpan, backend
  mencabut sesi perangkat lain. Permintaan yang mengubah akun atau sesi
  memakai pemeriksaan origin dan pengikatan akun browser.
  [Pemeriksaan origin OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html#using-standard-headers-to-verify-origin)
- **PWA-08 · Detail tugas.** Detail penjemputan dan kunjungan menampilkan
  usulan kondisi terbaru ketika terhubung. Petugas melihat status menunggu,
  disetujui, atau ditolak, perubahan kondisi yang diusulkan, serta tanggal
  pengajuan dan keputusan jika tersedia. Backend memeriksa kepemilikan
  penugasan. Pencatatan hasil tugas tetap dapat dilakukan saat status
  usulan gagal dimuat.
- Kedua perubahan tersedia di worktree lokal. Pengujian dan pekerjaan yang
  memerlukan VM dilewati sesuai arahan.

## Fondasi browser dan batas data

- Pisahkan shell PWA dan antrean finansial. Service worker menyediakan aset
  shell versi build dan layar offline. Simpan tugas serta antrean terstruktur
  di IndexedDB. Gunakan manifest dengan nama, identitas aplikasi, ikon,
  `start_url`, dan `scope` yang sesuai. Pisahkan origin staging dan
  produksi agar sesi, cache, serta antrean tidak bercampur. Uji pemasangan
  dari browser dan peluncuran melalui ikon. [Panduan manifest dan instalasi](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable) · [Service worker](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) · [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)
- Usulan dasar sesi browser adalah perantara API pada origin PWA dengan
  cookie sesi terbatas host, `HttpOnly`, `Secure`, dan `SameSite` sesuai
  alur login. Terapkan penjagaan CSRF untuk request yang mengubah data.
  Batasi rute yang diteruskan ke endpoint yang diperlukan. Token server,
  OTP, PDF privat, dan respons autentikasi berada di luar cache service
  worker dan penyimpanan JavaScript. Cocokkan refresh serentak, sesi
  perangkat, dan pencabutan dengan backend. [Panduan sesi OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- Login pertama, OTP, refresh, dan verifikasi otorisasi baru memerlukan
  koneksi. Kebijakan akses offline yang sudah disetujui perlu menentukan
  akun yang boleh membuka cache, masa berlakunya, dan tindak lanjut ketika
  akun dicabut. Saat logout atau ganti akun, sembunyikan dan hentikan
  sinkronisasi antrean lama. Data yang masih menunggu dapat dipulihkan
  hanya melalui sesi yang sah untuk pemilik antrean.
- Gunakan HTTPS untuk perangkat uji dan produksi. Uji kamera depan/belakang,
  izin ditolak, kamera sibuk, kode duplikat, dan penghentian kamera setelah
  layar ditutup. Bila `BarcodeDetector` tidak tersedia, gunakan decoder
  yang lulus pada browser target. Masukan kode manual dan QR dari gambar
  tetap menjalani validasi yang sama seperti kamera. [Akses kamera browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) · [Dukungan BarcodeDetector](https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector)
- Mulai dengan sinkronisasi saat aplikasi aktif, dibuka ulang dengan sesi sah,
  koneksi kembali, dan atas tindakan petugas. Background Sync dapat
  ditambahkan untuk browser yang telah diuji. Antrean harus dapat pulih
  ketika tab ditutup, sesi habis, atau browser tidak menjalankan pekerjaan
  latar. [Dukungan Background Sync](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)
- Ukur keberhasilan penulisan lokal sebelum menampilkan **Tersimpan di
  perangkat**. Tangani kuota, penyimpanan yang tidak persisten, penghapusan
  data situs, dan migrasi database lokal. Uji permintaan persistensi serta
  siapkan prosedur bantuan untuk data yang masih belum terkirim ketika
  perangkat bermasalah. [Kuota dan penghapusan penyimpanan browser](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- Web Push membutuhkan persetujuan pengguna dan perlu dibuktikan per
  browser serta mode pemasangan. Untuk iOS/iPadOS, uji alur web app yang
  ditambahkan ke Home Screen. Tautkan pendaftaran push ke akun aktif,
  validasi ulang tujuan ketika dibuka, dan uji pencabutan saat berganti
  akun. Pertahankan keputusan notifikasi staf melalui aplikasi.
  [Panduan Web Push WebKit](https://webkit.org/blog/13878/) · [Verifikasi notifikasi staf saat ini](whatsapp-gateway/HASIL-VERIFIKASI-GW-18.md)

### Kontrak penjemputan dan sinkronisasi

1. Ambil tugas dan periode aksi setelah sesi sah. Simpan hanya data yang
   diperlukan untuk bekerja, berlabel akun, lingkungan, periode, dan waktu
   pembaruan. Jika QR tidak dapat dicocokkan dengan tugas yang tersedia
   offline, minta validasi ketika online dan simpan konteks yang masih sah.
2. Saat penjemputan dicatat, buat satu identitas `offline_id` dan simpan
   secara atomik bersama `assignment_id`, `can_id`, nominal, waktu
   `collected_at`, dan `physical_condition`. Simpan periode sebagai metadata
   lokal. Kirim field melalui pemetaan sesuai skema server. Gunakan
   `visit_outcome` atau `operation_id` pada jalur yang relevan.
3. Nominal Rp0 valid untuk penjemputan biasa. Kunjungan dengan hasil `ISI`
   memerlukan nominal positif. Pertahankan perbedaan kondisi fisik, status
   lifecycle kaleng, hasil kunjungan, dan status periode. Tanggal sinkron
   dipakai untuk jejak penerimaan server. Waktu transaksi tetap waktu
   pencatatan yang divalidasi oleh server.
4. Kirim antrean ke `POST /v1/mobile/collections/batch` dengan identitas yang
   tetap. Cegah dua tab mengambil pekerjaan yang sama secara bersamaan
   sebisa mungkin. Backend menangani pengiriman ulang dengan identitas yang sama.
   Setelah koneksi putus atau respons hilang, coba lagi dengan identitas
   yang sama dan jeda terbatas.
5. Cocokkan ACK per `offline_id`. Pindahkan item dari antrean aktif ke
   riwayat hanya setelah status `COMPLETED` atau `ALREADY_SYNCED` untuk
   item tersebut. Pertahankan item yang belum mendapat ACK, dan tandai
   kegagalan permanen agar bisa ditinjau. Logout, reload, kegagalan batch,
   dan pembaruan aplikasi harus menjaga data yang belum terkonfirmasi.
6. Gabungkan riwayat lokal dengan server berdasarkan identitas transaksi
   agar satu donasi muncul sekali. Untuk koreksi, gunakan jalur
   `resubmit` dan pertahankan identitas operasi serta waktu `corrected_at`.
   Server memeriksa status tugas, periode, akses, dan versi transaksi
   saat menerima koreksi. Gunakan aturan deduplikasi server untuk APK dan
   PWA ketika keduanya mencatat penugasan yang sama.

Rujukan kode untuk kontrak batch, koreksi, dan ACK. [Skema mobile](../apps/backend/src/routes/mobile/schemas.ts) · [Route sinkronisasi](../apps/backend/src/routes/mobile/sync.ts) · [Sinkronisasi APK](../apps/mobile/src/services/offline/sync.ts) · [Periode berbasis aksi](periode-berbasis-aksi-2026-11-03.md)

## Peta endpoint untuk audit kontrak

| Area | Titik masuk yang diperiksa |
| --- | --- |
| Sesi | `/v1/auth/login`, `request-otp`, `verify-otp`, `refresh`, `logout`, dan `me` |
| Pengelolaan akun | `/v1/auth/password/status`, `password`, `sessions`, dan `sessions/:id` |
| Usulan kondisi | `/v1/mobile/assignments/:id/proposal-status` |
| Beranda dan statistik | `/v1/mobile/dashboard`, `tasks/stats-range`, `period-context`, `period-info` |
| Tugas dan kaleng | `/v1/mobile/tasks`, `scan/:qrCode`, `assignments/:id/can-details` (detail online tugas aktif petugas sendiri), `cans/:canId/ensure-assignment`, jalur kunjungan, skip/reopen, dan penutupan periode |
| Transaksi | `/v1/mobile/collections` untuk hasil kunjungan isi, `collections/batch` untuk penjemputan biasa, `collections/:id/resubmit`, `collections/:id/owner-whatsapp` (kontak profil, online), `history`, `sync/status` |
| Kunjungan dan penutupan | `/v1/mobile/cans/:canId/visits`, `visits`, `assignments/:id/skip`, `assignments/:id/reopen`, `periods/complete` |
| Setoran dan BA | `/v1/mobile/submissions` dan rute tanda tangan, countersign, finalisasi, reopen, BA, PDF, serta versi dokumen di bawahnya |
| Staf Pengumpulan | `/v1/mobile/staf/ringkasan`, `/v1/admin/period-drafts` serta rincian dan persetujuan draf |
| Staf Keuangan | `/v1/mobile/keuangan/inbox` dan `keuangan/history` |
| Rekap admin | `/v1/admin/branch-submissions`, Berita Acara ranting beserta PDF dan versinya, serta `/v1/admin/laporan-mwc` |
| Push | Rute `device-token` saat ini menerima token FCM. Audit dukungan browser dan model kepemilikan endpoint sebelum menetapkan kontrak Web Push |

Catat metode, jenis kegagalan, otorisasi, bentuk respons aktual, idempotensi,
dan konsumen lain tiap endpoint. Gunakan respons API saat ini, termasuk
`owner_whatsapp` pada kontrak mobile staging. Usulkan perubahan backend
hanya untuk kebutuhan yang tidak dipenuhi kontrak. Jika pengujian diaktifkan kembali,
sertakan klien APK dan web admin saat kontrak bersama berubah. [Dokumentasi API](API_DOCUMENTATION.md) · [Route mobile](../apps/backend/src/routes/mobile/) · [Tipe bersama](../packages/shared-types/src/index.ts)

## Matriks uji penerimaan

Matriks ini menjadi rujukan penerimaan. Hasil uji lokal yang sudah dilakukan
ada di [laporan PWA-12](HASIL-UJI-PWA-12-2026-12-11.md).
Cakup tes kontrak, E2E, dan perangkat nyata. Gunakan fixture per peran dan
wilayah, lalu catat model perangkat, versi OS, browser, mode pembukaan,
serta build pada setiap bukti.

| Prioritas | Perangkat dan mode | Pemeriksaan |
| --- | --- | --- |
| Utama | iPhone nyata, Safari dan PWA dari Layar Utama | Seluruh skenario paket rilis, termasuk pemasangan, izin kamera, pencatatan offline, buka ulang setelah aplikasi ditutup, dan ACK setelah koneksi pulih |
| Sekunder | Android nyata dengan Chrome, tab browser dan PWA terpasang sesuai cakupan | Uji singkat login, pemasangan, kamera atau kode manual, simpan offline, buka ulang, dan sinkron sampai ACK sebelum menyatakan PWA kompatibel di Android |

Lulus di iPhone menjadi dasar penerimaan untuk rilis iOS. Dukungan PWA
Android mengikuti bukti uji Android. Jika Web Push masuk paket rilis,
verifikasi izin, penerimaan, dan buka notifikasi pada tiap platform yang
didukung. [Web Push di iOS](https://webkit.org/blog/13878/)

| Kelompok | Skenario minimal | Hasil diterima |
| --- | --- | --- |
| Instalasi dan navigasi | Instal dan buka dari ikon, buka dari browser, kembali melalui tombol perangkat, deep link, portrait/landscape | Shell, rute serta pesan instalasi sesuai platform target |
| Sesi dan izin | OTP benar/salah/kedaluwarsa, refresh serentak, hilang koneksi, akun dicabut, ganti peran, logout dengan data pending | Akses server tervalidasi, cache tersembunyi sesuai identitas, dan data yang belum terkirim tetap tercatat |
| Tugas, periode, scan | Periode aksi berbeda dari bulan kalender, kaleng periode lama, pindah penugasan, dua hasil scan cepat, izin kamera ditolak, foto QR, kode manual | Satu pencatatan sah, alternatif scan bekerja, keadaan tugas dan periode dipahami |
| Offline dan replay | Penjemputan dan **Tidak Dijemput** saat mode pesawat, reload atau tutup paksa, kembali online, respons hilang setelah commit, batch sebagian gagal, dan ulang dari dua tab | Data lokal utuh, ACK per item, satu hasil sah di server, kesalahan dapat ditinjau dan dipulihkan per catatan |
| Penyimpanan dan versi | Kuota penuh, akses penyimpanan gagal, migrasi IndexedDB, tab lama dan baru terbuka, perbarui service worker atau rollback dengan antrean pending | Tidak ada klaim tersimpan sebelum commit lokal. Antrean yang masih tersedia tetap dapat dibaca, dipulihkan, dan dikirim |
| Aturan donasi | Konfirmasi Rp0, batas Rp10 juta, kunjungan nonaktif `ISI`, koreksi offline, periode FINAL, APK dan PWA mengirim untuk tugas sama | Nominal dan waktu sesuai transaksi, invalid ditolak, aturan penugasan mencegah konflik diam-diam |
| Persetujuan, setoran, BA | Dua akun pada dua perangkat, urutan tanda tangan, PDF lama dan baru, akses silang wilayah, status perubahan periode | Identitas penanda tangan, versi dokumen, akses, dan status sesuai rekam server |
| Push dan ganti akun | Izin diterima/ditolak, halaman aktif dan PWA tertutup, ganti akun, logout offline, tekan notifikasi lama | Notifikasi sesuai akun, deep link memeriksa ulang sesi dan akses, hasil dicatat per platform |
| UX dan kinerja | Layar HP kecil, sinyal lemah, fokus dan keyboard, pembaca layar, target sentuh, format rupiah, daftar panjang | Alur inti tetap dapat dipakai dan target kinerja pilot terukur |
| Kelangsungan rilis | Staging/produksi terpisah, APK dan web admin berjalan saat PWA deploy, versi sebelumnya dengan antrean terbaru | Sesi dan data uji tetap terpisah. Alur lama lulus regresi dan versi pemulihan bisa digunakan |

## Staging, rilis, dan operasi

**PWA-13.** Dockerfile PWA, Compose terpisah, contoh virtual host HTTPS,
dan endpoint `/health` sudah disiapkan di repo. Panduan mencakup
konfigurasi staging, akun per peran, pemasangan iPhone, dan pemulihan
image sambil mempertahankan antrean lokal. Aktivasi, pengaturan DNS,
sertifikat, akun, dan monitor menunggu VM tersedia.
[Panduan staging PWA](PWA-STAGING-LAZISNU.md)

**CI dan artefak rilis.** Simpan artefak produksi dengan identitas commit
dan versi yang dapat direproduksi. Gunakan konfigurasi lingkungan yang
terpisah dan catat artefak sebelumnya untuk pemulihan. Jalankan pemeriksaan
CI, smoke test, dan pemeriksaan staging sebelum pilot. Selama VM belum
tersedia, lanjutkan uji lokal/CI di branch fitur atau Draft PR tanpa deploy.

1. **Siapkan staging.** Gunakan origin HTTPS, akun dan data uji yang
   disepakati, serta konfigurasi notifikasi yang mengarah pada penerima
   terkontrol. Catat ref backend, build PWA, manifest, versi service
   worker, dan versi database lokal. Tes awal memakai data sintetis.
2. **Uji di lapangan terbatas sebelum beralih.** Petugas pengguna iPhone mencoba alur
   biasa, termasuk tutup dan buka ulang PWA ketika offline, lalu tunggu
   konfirmasi setelah koneksi pulih. Cocokkan nominal, waktu, akun,
   penugasan, ID operasi, ACK, dan hasil di server. Catat bukti dari
   Safari dan Layar Utama sesuai matriks perangkat.
3. **Siapkan rollback sebelum pilot.** Tentukan artefak sebelumnya yang bisa
   melayani klien lama dan baru, strategi memperbarui shell/service worker,
   kompatibilitas API dan penyimpanan lokal, serta siapa yang memutuskan
   penghentian. Siapkan prosedur pembatasan fitur serta cara membaca dan
   menguras antrean yang masih sah.
4. **Tinjau go/no-go.** Pemilik meninjau paket fitur serta bukti yang
   tersedia untuk perangkat, data, akses, dan pemulihan. Tahan perluasan bila ada
   kehilangan transaksi, transaksi ganda, data lintas akun terlihat,
   atau status sinkron menyesatkan. Catat pengecualian lain beserta
   penanggung jawab serta batas waktu perbaikannya.
5. **Rilis dan pantau kelompok pengguna pertama.** Siapkan panduan pasang, login, status
   offline, cek antrean sebelum pindah perangkat, dan kanal bantuan.
   Antrean lokal APK maupun PWA diselesaikan dari perangkat dan akun asal
   sebelum perpindahan. Kaji kondisi antrean, beban API, laporan petugas,
   dan aturan notifikasi sebelum menambah ranting.
6. **Operasikan dan perbarui.** Pantau build/health, kegagalan autentikasi
   dan sinkronisasi, umur antrean yang teramati, transaksi duplikat,
   kesalahan penyimpanan, dan notifikasi sesuai cakupan. Telemetri
   dikirim secara minim tanpa nomor pemilik, isi QR, OTP, token, atau
   isi transaksi. Antrean yang hanya ada di perangkat perlu ditinjau
   bersama petugas saat insiden.
7. **Evaluasi kanal aplikasi.** Tinjau cakupan fitur dan browser, tingkat
   keberhasilan pilot, kebutuhan perangkat, serta biaya dukungan.
   Alihkan petugas iPhone setelah bukti menunjukkan akun aktif, alur
   bisnis dan transaksi tertunda dapat ditangani oleh PWA. APK tetap
   didukung untuk pengguna Android.

Pertahankan alur backend yang digunakan APK dan dashboard web selama pilot.
Rujukan proses bisnis dan pengujian yang sudah ada. [Siklus periode dan Berita Acara](implementation/C1-RENCANA-SIKLUS-PERIODE-APPROVE-BERITA-ACARA-2026-09-19.md) · [Contoh rollout berdampingan](implementation/C1-T12-ROLLOUT-DUALRUN-2026-09-22.md) · [Checklist uji mobile staging](audit/checklist-uji-mobile-staging-2026-09-18.md)

## Cara catat dan menutup pekerjaan

Sebelum mulai, pilih ID, cek pekerjaan yang sudah ada di repo, lalu tentukan
hasil implementasi yang bisa ditinjau. Gunakan aset merek serta pola layar LAZISNU
yang ada dan sesuaikan interaksi untuk browser. Jika memilih Next.js,
gunakan panduan PWA sebagai rujukan teknis saat merancang shell dan deployment.
[Desain mobile Lazisnu](mobile-design-system/README.md) · [Panduan PWA Next.js](https://nextjs.org/docs/app/guides/progressive-web-apps)

```text
ID dan judul
Hasil yang harus terlihat dan batas rilis
Pengampu, branch/worktree, status dan tanggal
Acuan fitur Android, kontrak API, dan keputusan pemilik
Perubahan kode, PR, commit atau build
Bukti lokal, browser/perangkat, staging atau produksi
Temuan, dependensi, dan keputusan go/no-go
Pekerjaan lanjutan dan dokumen yang perlu ikut diperbarui
```

Catat implementasi pada ID yang bersangkutan dan tulis lingkungan yang
tercakup oleh bukti yang tersedia. Perbarui matriks fitur serta catatan
penerimaan saat keputusan pengujian atau rilis berubah.
