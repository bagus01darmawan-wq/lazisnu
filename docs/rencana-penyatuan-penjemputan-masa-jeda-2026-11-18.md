# Rencana Penyatuan Penjemputan dan Status Masa Jeda

**Status:** Implementasi kode sudah dieksekusi di working tree `staging` (2026-11-18). Hasil, bukti tes, dan batasannya dicatat di [laporan eksekusi](./laporan-eksekusi-penyatuan-penjemputan-2026-11-18.md). Migrasi data ke staging/produksi dan deployment **belum** dilakukan dan tetap memerlukan persetujuan terpisah.

**Tujuan:** Satukan tugas `PICKUP` dan `VISIT` menjadi satu penjemputan per kaleng per periode, dengan tindakan mengikuti status kaleng. Satukan target, hasil, dan pemasukan tanpa membedakan kaleng Aktif dan Masa jeda. Pertahankan integritas setoran, riwayat, koreksi, perpindahan petugas, dan antrean offline.

## 1. Keputusan bisnis yang sudah dikunci

### 1.1 Status kaleng dan kondisi fisik

| Label baru | Nilai internal saat ini | Makna dan perlakuan |
|---|---|---|
| **Aktif** | `lifecycle_status = AKTIF` | Masuk target penjemputan. |
| **Masa jeda** | `lifecycle_status = NON_AKTIF` | Masih dilacak dan masuk target penjemputan; perlakuan dasarnya mengikuti Nonaktif lama. |
| **Nonaktif** | `lifecycle_status = DIKEMBALIKAN` | Kaleng fisik sudah dikembalikan dari donatur; keluar dari penugasan rutin. |

- Istilah untuk tugas Masa jeda tetap **penjemputan**, bukan kunjungan sebagai jenis tugas yang terpisah.
- Jika kaleng belum dikembalikan secara fisik, statusnya tetap **Masa jeda**, bukan Nonaktif.
- Petugas mengonfirmasi bahwa kaleng fisik telah dikembalikan ketika memilih **Dikembalikan**. Saat itu status menjadi Nonaktif. Penerimaan berikutnya oleh admin tetap dicatat terpisah; menunggu penerimaan admin tidak berarti kaleng masih di donatur.
- Kondisi fisik **Baik, Rusak, Hilang** tetap dimensi terpisah dari status. Status Masa jeda tidak menghapus kondisi fisik terakhir.
- Nama internal lama tidak ditukar. `NON_AKTIF` lama dipresentasikan sebagai Masa jeda; `DIKEMBALIKAN` lama sebagai Nonaktif. Nilai internal lama boleh tetap digunakan sebagai kode stabil, tetapi seluruh label, deskripsi, filter, pesan, ekspor dan notifikasi yang menyebut status harus menggunakan arti baru secara konsisten. Kata **Dikembalikan** tetap dipakai sebagai hasil/peristiwa fisik, bukan sebagai label status.
- `is_active` yang ada bukan nama label baru: nilai `true` tetap mencakup Aktif dan Masa jeda yang masih dilacak; `false` berarti kaleng keluar dari pelacakan operasional sesuai aturan saat ini.

### 1.2 Satu tugas dan hasil

- Satu **tugas logis** untuk kombinasi kaleng dan periode tugas. Pengalihan petugas bukan tugas target tambahan. Aktif dan Masa jeda masuk target yang sama; tidak ada pemilihan jenis pickup/visit pada penugasan, daftar tugas, atau laporan.
- Status dan kondisi fisik menentukan tindakan yang relevan pada tugas yang masih terbuka. Mengubah status di tengah periode tidak membuat target kedua. Hasil yang sudah disimpan tidak ditulis ulang hanya karena status kaleng berubah.
- Tugas kaleng yang telah Nonaktif tidak dibuat lagi dalam jadwal rutin. Pengembalian yang dilakukan melalui petugas menyelesaikan tugas sebagai **Dikembalikan**. Bila admin mencatat pengembalian fisik di luar tugas petugas, catat pelaku dan alasan, tutup tugas terbuka dengan jejak pengembalian oleh admin, dan jangan mengklaimnya sebagai keberhasilan petugas.

| Hasil | Syarat dan pencatatan | Dampak status kaleng | Hasil tugas |
|---|---|---|---|
| **Berisi** | Nominal bilangan rupiah valid **lebih dari Rp0**; kondisi fisik dicatat. | Aktif tetap Aktif; Masa jeda kembali Aktif. | Selesai; nominal masuk pemasukan. |
| **Kosong** | Tombol khusus, tanpa mengisi nominal Rp0; kondisi fisik dicatat. Satu kategori yang sama untuk Aktif maupun Masa jeda. | Aktif mengikuti aturan enam kosong yang berlaku; Masa jeda tetap Masa jeda. | Selesai; tidak ada pemasukan. |
| **Dikembalikan** | Pada alur petugas Masa jeda, ada konfirmasi ulang bahwa fisik dikembalikan. | Menjadi Nonaktif; penerimaan admin dicatat terpisah. | Selesai sebagai Dikembalikan; bukan pemasukan dan bukan Kosong. |
| **Tidak Dijemput** / **Tidak Dikunjungi** | Aktif memakai diksi **Tidak Dijemput** seperti saat ini; Masa jeda memakai **Tidak Dikunjungi**. Catat alasan seperti alur tidak dijemput yang berlaku. | Tidak mengubah status atau kondisi kaleng; Masa jeda tetap Masa jeda. | `UNCOLLECTED`: tidak lagi menunggu tindakan sebagai tugas aktif, tetapi bukan sukses dan bukan Kosong. |

Untuk laporan gabungan, Tidak Dikunjungi termasuk kelompok **Tidak Dijemput**, tanpa pemisahan berdasarkan status kaleng. Simpan tindakan dan alasan aslinya untuk audit. Penutupan otomatis pada akhir periode bukan klaim bahwa petugas mengunjungi kaleng; tampilkan sumber penutupannya secara jujur.

### 1.3 Layar petugas

**Aktif:** halaman detail tetap memiliki tombol **Tidak Dijemput** dan alur lanjut ke halaman input nominal. Di halaman input nominal, letakkan **Kosong** di samping **Simpan Penjemputan**. Simpan Penjemputan hanya memproses nominal > Rp0; tombol Kosong tidak bergantung pada nilai kolom nominal dan tidak meminta petugas memasukkan Rp0.

**Masa jeda:** pertahankan tempat tindakan yang ada: **Kaleng Isi** membuka halaman input nominal, **Kosong** memulai pencatatan kosong, dan **Dikembalikan** mencatat pengembalian. Tambahkan **Tidak Dikunjungi**. Terapkan juga pada jalur scan yang setara, bukan hanya pada detail dari daftar tugas.

**Konfirmasi:** untuk Kosong pada kedua status, langsung buka langkah pencatatan/konfirmasi kondisi fisik yang sudah dikenal, tanpa modal konfirmasi Kosong tambahan. Konfirmasi kondisi fisik adalah langkah yang disetujui pengguna, bukan dialog Kosong kedua. Untuk Dikembalikan, tampilkan dialog konfirmasi ulang dengan pilihan batal dan konfirmasi; batal tidak boleh mengubah atau mengantre data. Jangan menampilkan Berisi, Kosong, dan Tidak Dijemput bersama sebagai tiga tombol baru pada satu halaman.

### 1.4 Koreksi, bukan fitur jemput ulang baru

- Pengguna memilih **tidak memperluas** tombol **Jemput Sekarang**. Pertahankan fungsi yang ada untuk tugas Tidak Dijemput; jangan menambahkan tombol jemput ulang pada hasil Kosong.
- **Kosong → Berisi** dilakukan melalui fitur **koreksi nominal yang sudah ada**. Hasil Kosong baru, termasuk dari Masa jeda, harus dapat dibuka di riwayat koleksi dan dikoreksi menjadi nominal positif melalui alur yang sama. Gunakan identitas operasi, versi koleksi, alasan, hak akses, dan aturan setoran/periode yang berlaku; jangan membuat fitur koreksi hasil umum.
- Koreksi nominal positif ke nominal positif tetap menggunakan alur yang ada. Jangan merancang fitur **Berisi → Kosong**. Input koreksi yang dipakai petugas menerima nominal positif; jangan menghilangkan kemampuan menangani antrean lama yang sudah sah.
- **Aturan status akibat koreksi yang disetujui:** jika hasil Kosong dikoreksi menjadi Berisi, hasil koreksi itu adalah hasil penjemputan terakhir yang berlaku untuk kaleng, dan status kaleng saat koreksi masih Masa jeda, sistem otomatis mengubahnya menjadi Aktif. Ini tetap berlaku meskipun admin sempat menetapkan Masa jeda sesudah tanggal penjemputan tersebut: pengguna secara eksplisit memilih Aktif untuk contoh itu. Simpan keputusan admin lama; tambahkan peristiwa aktivasi baru yang dapat diaudit, jangan menulis ulang sejarah.
- Jika ada hasil penjemputan lain yang lebih baru, koreksi hasil lama tidak otomatis mengaktifkan kaleng. Jika kaleng sudah Nonaktif karena fisik dikembalikan, koreksi nominal tidak boleh memasang ulang/mengaktifkannya secara diam-diam. Pemasangan kembali mengikuti prosedur eksplisit yang sudah berlaku.
- Koreksi tetap mengikuti pembatasan setoran `FINAL`, reopen setoran, hak akses, dan jendela periode yang berlaku. Aturan aktivasi di atas berlaku **setelah** koreksi sah diterima, bukan izin melewati pembatasan tersebut.

## 2. Temuan keadaan kode sebagai dasar rencana

1. `apps/backend/src/database/schema.ts` menyimpan `assignments.kind = PICKUP | VISIT`, sedangkan status operasional dan kondisi fisik sudah dipisahkan. `condition` lima nilai masih dipakai sebagai proyeksi legacy pada banyak gerbang; jangan mengasumsikan mengganti label cukup.
2. `apps/backend/src/services/assignmentGenerator.ts`, `periodDrafts.ts`, `assignmentWorkQueueService.ts`, `routes/scheduler.ts`, dan `routes/admin/assignments.ts` memisahkan kandidat/antrean berdasarkan jenis. `apps/web/src/components/assignments/VisitQueuePanel.tsx` adalah salah satu pemakai UI terpisah.
3. `CollectionScreen.tsx` sekarang menerima Rp0 pada alur Aktif lalu meminta konfirmasi dan kondisi fisik. Masa jeda memakai tindakan Kosong pada `TaskDetailScreen.tsx`/`scan/ScanResultCard.tsx` melalui `can_visits`, tanpa pencatatan kondisi fisik. Berisi Masa jeda memakai jalur koleksi dengan `visit_outcome = ISI`.
4. `conditionRules.ts` dan `conditionProposalService.ts` menghitung rangkaian dari koleksi selesai versi terbaru; Rp0 dihitung, `UNCOLLECTED` dan kunjungan Kosong lama tidak. Ambang enam saat ini **langsung menerapkan** status `NON_AKTIF` dan mencatat proposal berstatus `APPROVED`, walaupun beberapa komentar masih mengatakan usulan menunggu persetujuan. Kondisi fisik tetap dipertahankan.
5. `collections` memiliki versi immutable melalui `submit_sequence`; koreksi menambah versi dan mempertahankan sumber. Saat ini `resubmitCollection` menyesuaikan nominal agregat tetapi tidak memanggil evaluasi status; keputusan aktivasi akibat koreksi pada §1.4 adalah perubahan perilaku yang perlu diimplementasikan dengan sengaja.
6. Klarifikasi terhadap asumsi awal: tombol **Jemput Sekarang** saat ini membuka tugas `UNCOLLECTED`, bukan koleksi Kosong yang berstatus `COMPLETED` (`HistoryScreen.tsx`, `routes/mobile/tasks.ts`). Pengguna memilih tetap menggunakan **koreksi** untuk Kosong → Berisi, bukan memperluas tombol tersebut.
7. Pemindahan petugas saat ini menandai assignment lama `REASSIGNED` lalu membuat baris assignment baru (`routes/admin/assignments.ts`). Jadi beberapa baris teknis pada satu kaleng/periode dapat merupakan jejak transfer, bukan beberapa target. Indeks saat ini hanya membatasi satu assignment `ACTIVE` per kaleng/periode dan satu `VISIT` per kaleng/periode; indeks penuh pada semua baris assignment akan merusak transfer dan data historis.
8. Migrasi `0015_collections_assignment_integrity.sql` mencatat adanya kelompok koleksi historis ganda pada pemeriksaan produksi tahun 2026 dan satu relasi assignment/petugas lama yang tidak valid. Itu adalah temuan pada saat migrasi tersebut, **bukan klaim kondisi database saat ini**. Tetap wajib menjalankan preflight read-only sebelum migrasi; jangan menganggap seluruh data historis bersih atau menghapusnya otomatis.
9. `can_visits` dapat memiliki `assignment_id` kosong; beberapa hasil `ISI` memiliki catatan visit sekaligus collection. Riwayat, laporan, dan migrasi harus menghindari hitungan ganda serta tidak menciptakan tugas atau tanggal historis tanpa bukti.
10. Antrean mobile memisahkan koleksi, tindakan visit/skip, dan koreksi; data dapat bertahan offline lintas versi. `offline_id` dan identitas koreksi adalah bagian dari kontrak idempotensi, bukan sekadar data tampilan.

## 3. Model target dan invariannya

### 3.1 Tugas logis dan assignment

1. Gunakan identitas tugas logis yang stabil untuk `(can_id, period_year, period_month)` dengan constraint unik database. Rancangan konkret yang direkomendasikan adalah entitas `period_can_tasks` atau nama setempat yang mengikuti konvensi repo; tetapkan nama akhir saat implementasi. Simpan relasi ke assignment/segmen petugas yang sedang bertanggung jawab.
2. Pertahankan baris `assignments` lama sebagai riwayat penugasan/transfer dan target foreign key historis. Beberapa segmen `REASSIGNED` boleh terkait ke **satu** tugas logis; paling banyak satu segmen yang aktif. Jangan memindahkan koleksi lama ke petugas lain atau mengubah identitas pelaku ketika transfer.
3. Buat satu tugas logis secara atomik pada persetujuan draft/penugasan; transfer memperbarui segmen pelaksana untuk tugas yang sama. Persetujuan draft, scheduler, top-up, assignment manual/bulk, reopen, dan scan harus menggunakan identitas logis ini; `ON CONFLICT` harus selaras dengan constraint baru dan tidak menyembunyikan konflik kepemilikan.
4. Tugas selesai memiliki satu **hasil efektif** untuk laporan. Versi koreksi tidak menambah tugas atau hasil baru; catatan lama tetap dapat diaudit. Hasil Tidak Dijemput yang dibuka kembali menjadi tugas terbuka lagi melalui mekanisme yang berlaku; riwayat alasan tetap ada.
5. Jangan hapus atau gunakan `kind` historis sebagai sumber target/hasil setelah cutover. Jenis lama dapat disimpan sebagai provenance data lama, tetapi tidak menjadi cabang bisnis maupun jenis tugas yang ditawarkan pengguna. Hapus kontrak/percabangan operasional yang usang setelah transisi klien aman; jangan mempertahankan dua sistem penugasan paralel.
6. `REASSIGNED` bukan hasil akhir dan tidak menambah target. Kepemilikan tugas, backup, pembatasan wilayah, periode toleransi, validasi assignment/kaleng/petugas, dan aturan setoran tetap ditegakkan di backend.

### 3.2 Representasi hasil dan pencatatan Kosong

- Pertahankan satu sumber fakta yang dapat ditelusuri: versi koleksi terbaru untuk **Berisi/Kosong**; catatan pengembalian fisik untuk **Dikembalikan**; status dan alasan assignment untuk **Tidak Dijemput**. Proyeksi hasil terpadu per tugas logis boleh di-cache bila diperbarui atomik, tetapi tidak boleh menjadi salinan yang bisa menyimpang dari sumber.
- Rekomendasi implementasi: simpan Kosong baru pada koleksi dengan nominal internal `0`, termasuk Kosong Masa jeda, disertai kondisi fisik dan provenance status saat tindakan. Ini adalah representasi penyimpanan yang sudah dipahami fitur koreksi/riwayat, **bukan** input Rp0 atau pemasukan Rp0 yang diminta petugas. Permintaan baru mengirim hasil eksplisit `KOSONG`; backend menetapkan nominal internalnya. Berisi baru mengirim `BERISI` dan nominal > 0.
- Tambahkan penanda immutable yang cukup untuk membedakan apakah **koleksi kosong** memenuhi aturan rangkaian kosong lama. Kosong yang terjadi ketika Masa jeda tidak ikut menambah rangkaian enam, seperti `can_visits.KOSONG` lama. Kosong pada alur aktif mengikuti aturan lama, termasuk perlakuan kondisi fisik Rusak/Hilang. Koleksi positif selalu menghentikan rangkaian, termasuk hasil positif dari Masa jeda dan versi koreksi yang berlaku. Salin provenance dengan benar pada versi koreksi; jangan menentukan kelayakan dari status kaleng saat laporan dibaca.
- Hasil lama `collections.nominal = 0` dibaca sebagai Kosong. `can_visits.KOSONG` lama juga dibaca sebagai Kosong, tetapi tidak otomatis diubah menjadi koleksi/penugasan historis fiktif. `ISI` lama yang memiliki visit dan collection merupakan satu hasil, bukan dua. `DIKEMBALIKAN` dan `TIDAK_DIKUNJUNGI` lama tetap dapat ditelusuri ke peristiwa asal.
- Jalur kondisi fisik untuk Kosong Masa jeda harus benar-benar menyimpan observasi petugas dan provenance `OBSERVED` melalui ledger state dalam transaksi hasil. Pertahankan status Masa jeda; jangan memakai helper ISI yang otomatis mengaktifkan kaleng. Untuk data/antrean lama tanpa observasi, pertahankan kondisi sebelumnya dan tandai sumbernya sebagaimana adanya; jangan mengarang observasi.
- Kosong Masa jeda yang baru harus dapat dikoreksi melalui koleksi yang sama. Untuk `can_visits.KOSONG` historis tanpa koleksi, jangan menyatakan fitur koreksi sudah tersedia: jika sumber dan assignment dapat dibuktikan, sediakan adaptasi terkontrol ke mekanisme koreksi yang ada tanpa menghitung hasil dua kali. Jika assignment tidak ada atau konflik, jangan membuat assignment/uang fiktif; tampilkan bahwa item memerlukan rekonsiliasi berwenang. Semua adaptasi tetap tunduk pada periode dan setoran FINAL.

### 3.3 Otomatisasi dan ledger

- Pertahankan ambang enam penjemputan kosong berturut-turut dan kondisi kelayakan saat ini. Hitung hasil yang valid, tersinkron, dan versi terbaru; hasil Tidak Dijemput tidak menambah maupun mereset rangkaian. Jangan memasukkan kunjungan kosong Masa jeda lama ke streak hanya karena kategori laporan disatukan.
- Berisi terbaru mereset rangkaian. Masa jeda yang benar-benar menerima hasil Berisi kembali Aktif dengan kondisi fisik yang dipilih. Otomatisasi harus konsisten pada jalur online, batch/offline, dan input manual yang relevan.
- Untuk koreksi Kosong → Berisi pada §1.4, dalam satu transaksi kunci kaleng dan tugas, validasi versi, kepemilikan dan setoran, tulis versi koleksi beserta audit, lalu tentukan apakah versi hasil itu merupakan hasil efektif terakhir menggunakan urutan waktu kejadian yang deterministik. Jika syarat aktivasi terpenuhi, tulis perubahan status **sebagai peristiwa baru pada waktu koreksi**, dengan pelaku koreksi, alasan, referensi koleksi/operasi koreksi dan periode tugas asal. Keputusan admin yang lebih lama tetap ada di ledger meskipun status terkini menjadi Aktif.
- Jangan mengubah status historis di masa lalu, menghapus event `AUTO_EMPTY_STREAK` yang semula terjadi, atau menjalankan aktivasi berulang saat replay `operation_id`. Koreksi lama yang bukan hasil terakhir hanya mengubah versi hasil dan angka yang berhak diubah, bukan menimpa status terkini. Uji pengiriman ulang dan event yang tiba terlambat.
- `can_state_history` tetap append-only, menjaga `effective_at`, `recorded_at`, `can_version`, source ID stabil dan atribusi periode tugas. Perubahan kondisi fisik pada Kosong dan status pada koreksi harus ikut rekap status/kondisi yang memang menggunakan atribusi periode, tanpa menyamakan rekap itu dengan snapshot.

## 4. Laporan dan definisi hitungan

Semua angka di bawah menggabungkan Aktif dan Masa jeda. Jangan menambah rincian menurut status kaleng, baik pada tabel utama, produktivitas, maupun pemasukan.

| Ukuran | Definisi |
|---|---|
| Target | Jumlah tugas logis dalam periode dan scope yang dipilih; transfer atau versi koleksi tidak menambah target. |
| Berisi | Tugas dengan hasil efektif koleksi terbaru bernominal positif. |
| Kosong | Tugas dengan hasil efektif Kosong, baik dari koleksi Rp0 maupun catatan Kosong lama yang dapat dikaitkan. |
| Dikembalikan | Tugas dengan hasil pengembalian fisik; bedakan pelaku admin/petugas untuk produktivitas tanpa membelah status kaleng. |
| Tidak Dijemput | Tugas berakhir `UNCOLLECTED`, termasuk Tidak Dikunjungi dan penutupan periode; alasan/sumber tetap tersedia. |
| Belum selesai | Tugas logis yang masih terbuka. |
| Total pemasukan | Jumlah nominal positif koleksi versi terbaru yang sah, menurut periode tugas; hasil Kosong/return/skip menyumbang Rp0 tanpa dibuat menjadi transaksi uang positif. |

Untuk populasi tugas yang memiliki klasifikasi lengkap, `target = berisi + kosong + dikembalikan + tidak dijemput + belum selesai`. Jangan hitung `REASSIGNED`, event visit + koleksi yang sama, ataupun versi koreksi sebagai target/hasil tambahan. Hasil admin di luar tugas petugas tidak menjadi keberhasilan petugas. Metrik uang, jumlah tugas, jumlah pengambilan, dan snapshot status adalah ukuran berbeda; jangan mengganti definisi setoran atau persentase tanpa menjelaskan basisnya.

- Gunakan periode **assignment/tugas**, bukan bulan ketika offline disinkronkan atau tanggal kalender tindakan, termasuk pada masa toleransi. Ikuti scope akses ranting/kecamatan saat ini; jangan menambah izin lintas ranting.
- Riwayat tanpa assignment tetapi memiliki periode visit yang tersimpan boleh ditampilkan sebagai aktivitas historis dengan periode aslinya. Jangan mengklaimnya sebagai target tugas atau memaksakannya ke rumus target tanpa bukti relasi. Data historis ambigu/parsial harus diberi penanda atau masuk daftar rekonsiliasi, bukan disajikan sebagai nol pasti.
- `collectionReportService.ts`, `productivityService.ts`, `regionCardService.ts`, `overviewService.ts`, statistik mobile, dan UI laporan/produktivitas perlu memakai definisi yang selaras. Snapshot saldo/status kaleng dan rekap perubahan status-kondisi yang terpisah tetap mempertahankan semantik masing-masing.
- Jangan mengubah jumlah uang pada BA/setoran yang telah FINAL atau tanda tangan/PDF yang telah diterbitkan. Perbandingan pra/pasca-migrasi harus memisahkan perubahan **cakupan jumlah tugas** yang memang disengaja dari perubahan uang yang tidak diizinkan.

## 5. Rencana implementasi berurutan

### Tahap A — Kunci kontrak dan uji perilaku

1. Inventarisasi semua pembaca/penulis `PICKUP`, `VISIT`, `NON_AKTIF`, `DIKEMBALIKAN`, Rp0, `can_visits`, assignment transfer, `REASSIGNED`, koreksi, dan filter laporan di backend, mobile, web, shared types, scheduler, ekspor, dan notifikasi. Bedakan istilah status kaleng dari status akun/petugas yang kebetulan juga bernama nonaktif.
2. Definisikan kontrak hasil bersama: `BERISI` + nominal positif, `KOSONG` tanpa input nominal, `DIKEMBALIKAN`, dan `TIDAK_DIJEMPUT` dengan alasan. Pertahankan diksi **Tidak Dikunjungi** di tindakan Masa jeda; jenis aksi historis masih bisa dibaca untuk audit. Backend memvalidasi, bukan hanya UI.
3. Buat uji domain/transisi dan uji integrasi terhadap kasus pada §7 sebelum mengubah perilaku. Update tes kontrak yang memang berubah; jangan mengunci ulang teks atau wiring yang tidak lagi menjadi kontrak.
4. Kunci keputusan §1.4 pada tes: Kosong terbaru dikoreksi positif saat Masa jeda → Aktif, bahkan jika admin menetapkan Masa jeda setelah tanggal koleksi; event admin tetap ada. Koreksi bukan hasil terbaru dan koreksi setelah fisik dikembalikan tidak otomatis mengaktifkan.

### Tahap B — Preflight dan model tugas logis

1. Siapkan query read-only untuk menghitung kelompok assignment `(can, tahun, bulan)`, memisahkan transfer `REASSIGNED` dari dua hasil efektif yang saling bertentangan; tampilkan ID, petugas, status, collection versi terbaru, visit, dan referensi setoran. Periksa pula assignment ganda lintas `PICKUP`/`VISIT`, visit tanpa assignment, koleksi–assignment–petugas yang tidak cocok, dan pending return.
2. Bentuk tugas logis untuk kelompok yang relasinya dapat dibuktikan; tautkan seluruh segmen transfer tanpa mengubah ID koleksi, assignment, visit, waktu, atau pelaku. `REASSIGNED` tetap segmen historis, bukan hasil/target tersendiri. Buat constraint satu tugas logis per kaleng/periode dan satu segmen aktif per tugas; jangan memasang unique semua baris `assignments` yang akan melarang transfer.
3. Untuk kelompok dengan dua hasil efektif nyata atau ownership yang bertentangan, **hentikan cutover dan keluarkan daftar rekonsiliasi**. Jangan memilih pemenang berdasarkan `MAX(id)`, menghapus baris, memindah petugas, atau mengubah total finansial otomatis. Penyelesaian kasus memerlukan keputusan berwenang dan audit.
4. Periksa data status `DIKEMBALIKAN` lama yang memiliki bukti pengembalian petugas/admin dan yang tidak dapat dibuktikan. Pending penerimaan admin yang memiliki konfirmasi pengembalian petugas tetap memenuhi definisi Nonaktif. Kasus tanpa bukti jangan otomatis dianggap sudah/belum kembali atau langsung dibuatkan tugas baru; masukkan ke rekonsiliasi. Jika terbukti fisik belum kembali, koreksi melalui alur berwenang menjadi Masa jeda dengan audit.
5. Pastikan hasil preflight dan rekonsiliasi bersih untuk cakupan cutover sebelum constraint diaktifkan. Migrasi additive, jurnal migrasi dan indeks harus aman dijalankan ulang sesuai tooling proyek; jangan mengubah migrasi lama yang sudah diterapkan.

### Tahap C — Penugasan dan tindakan backend

1. Satukan kelayakan penugasan Aktif dan Masa jeda; Nonaktif dikecualikan. Migrasikan scheduler, draft persiapan/top-up/approval, assignment manual/bulk, antrean kerja, transfer, dan seluruh pembaca status. Hapus percabangan operasional berdasarkan `kind`; kondisi fisik tetap memengaruhi tindak lanjut sesuai aturan saat ini.
2. Hasil Berisi/Kosong masuk writer koleksi bersama dengan hasil eksplisit dan validasi keadaan; Kosong Masa jeda tidak memulihkan status dan tidak menambah streak enam. Simpan kondisi fisik, hasil, assignment, timestamp, pelaku, audit, dan ledger secara atomik. Hasil Dikembalikan dan Tidak Dikunjungi harus memakai aturan status pada §1.2.
3. Terapkan validasi backend untuk input Berisi > 0 dan penolakan nominal kosong/negatif; `KOSONG` tidak menerima nominal positif. Internal Rp0 tetap sah sebagai representasi hasil Kosong dan sebagai data lama. Pastikan input manual dan semua consumer backend tidak dapat menciptakan hasil yang bertentangan.
4. Pertahankan validasi akses wilayah, petugas pemilik assignment, waktu dan periode tugas, toleransi, idempotensi, kondisi fisik, setoran FINAL serta error yang jelas. Kunci dan validasi ulang kondisi dan assignment di dalam transaksi, dengan urutan lock konsisten.
5. Ubah koreksi yang ada sesuai §1.4; simpan versi, total dan ledger atomik. Jangan mengizinkan koreksi umum, merekam pengembalian lewat koreksi nominal, atau diam-diam menyelesaikan konflik hasil lain.
6. Pencatatan pengembalian fisik oleh petugas memerlukan konfirmasi UI dan validasi server. Pertahankan workflow `return-receipt` admin, audit `received_at/received_by`, serta bukti pengembalian walaupun jenis tugas disatukan. Pastikan alur admin yang mengubah status menjadi Nonaktif mensyaratkan konfirmasi bahwa fisik telah kembali.

### Tahap D — Mobile, scan, riwayat, dan offline

1. Ubah daftar tugas dan layar detail agar tidak mengelompokkan tugas sebagai dua jenis operasional. Terapkan perubahan baik pada kartu tugas maupun hasil scan; jangan kehilangan identitas tugas, assignment pelaksana, periode, atau batas akses.
2. Implementasikan layout tepat seperti §1.3. Kondisi fisik untuk Kosong memakai komponen/konfirmasi kondisi yang ada; tidak ada dialog Kosong tambahan. Tambahkan dialog konfirmasi **Dikembalikan** pada kedua jalur detail/scan. Tombol harus dapat dipakai dengan label aksesibilitas yang jelas, mencegah submit ganda, dan mendukung batal.
3. Tambahkan Tidak Dikunjungi pada Masa jeda dengan pilihan alasan dan status `UNCOLLECTED`, termasuk perilaku offline. Pastikan filter Gagal/Tidak Dijemput memuatnya tanpa terpecah menurut kind, dan tombol Jemput Sekarang tetap hanya untuk hasil yang memenuhi aturan reopen yang ada.
4. Tampilkan Kosong sebagai hasil yang sama untuk kedua status dan sediakan akses ke koreksi nominal yang ada bagi Kosong baru. Satukan riwayat tugas tanpa menggandakan visit `ISI` + collection, serta tetap tampilkan bukti Dikembalikan dan status penerimaan admin. Jangan menghilangkan cache/indikator data historis belum lengkap.
5. Migrasikan antrean lokal koleksi, visit, skip dan koreksi secara versioned; pertahankan `offline_id`, `operation_id`, assignment/period, payload asli, urutan, retry/failed dan identitas petugas. Kirim observasi kondisi fisik baru untuk Kosong; untuk item lama yang memang tidak memilikinya jangan menciptakan pengamatan palsu.
6. Online dan batch/offline harus memakai aturan server yang sama. Replay operasi identik menghasilkan ACK idempoten, sedangkan payload berbeda dengan ID sama ditolak; hasil bertentangan atau status/periode/kepemilikan berubah saat offline masuk **perlu diperiksa** dengan alasan jelas dan data lokal tetap aman. Jangan diam-diam menggandakan, mengganti hasil, atau kehilangan antrean.

### Tahap E — Web admin, laporan dan kontrak

1. Gabungkan antrean penugasan web, pemilihan massal dan produktivitas menjadi satu tugas/hasil tanpa filter jenis. Sesuaikan query, respons API, shared types, tipe lokal dan consumer secara menyeluruh; hapus komponen/kontrak operasional kunjungan yang tidak lagi dipakai setelah cutover klien.
2. Ganti label status di seluruh aplikasi secara konsisten: Masa jeda untuk `NON_AKTIF` lama, Nonaktif untuk `DIKEMBALIKAN` lama. Jangan mengubah kata Dikembalikan bila ia menjelaskan hasil pengembalian fisik atau penerimaan admin.
3. Terapkan definisi §4 pada overview, laporan, kartu wilayah, statistik petugas, ekspor dan produktivitas. Selaraskan pagination, filter, agregat, peran/scope, dan metrik lintas halaman. Jangan menghapus ringkasan snapshot status/kondisi yang memiliki kontrak berbeda.
4. Update dokumentasi API dan panduan operasional pada saat implementasi; jelaskan input > 0, tombol Kosong, arti status, koreksi, pengembalian fisik vs penerimaan admin, dan perubahan definisi angka historis.

### Tahap F — Cutover dan rollout

1. Uji migrasi pada fixture database representatif yang mencakup transfer, koleksi berversi, visit tanpa assignment, transaksi tertutup/FINAL, antrean offline lama dan kasus konflik. Lakukan backup serta uji pemulihan pada lingkungan yang diizinkan.
2. Siapkan kompatibilitas **sementara yang berbatas** untuk APK/antrean lama: operasi lama Rp0 dan visit harus tetap dipahami sesuai fakta yang dikirim, tanpa menyimpulkan kondisi fisik yang tidak diamati. Perilaku baru memakai kontrak hasil eksplisit. Jangan mengganti arti nilai enum lama di tempat.
3. Sebelum menghapus endpoint/field lama atau mengaktifkan constraint, pastikan distribusi versi APK, drain/replay antrean, dan consumer web/backend sudah siap. Jika klien offline lama tidak dapat dipastikan aman, tahan cutover atau sediakan gateway transisi yang diuji; jangan menyatakan migrasi selesai dengan data pengguna tertinggal. Setelah seluruh consumer/antrean lama terselesaikan, hapus gateway dan cabang usang: keadaan akhir tetap satu alur operasional.
4. Karena writer lama dan baru dapat memberi arti berbeda pada tugas, lakukan write-pause/drain yang mencakup scheduler, kedua warna backend, admin, sync batch dan writer lain sebelum backfill/cutover; atau buktikan protokol dual-write yang setara sebelum menghindari pause. Ambil titik cutover, jalankan migrasi, rekonsiliasi, baru aktifkan writer/reader baru. Blue-green switch saja bukan bukti konsistensi.
5. Bandingkan jumlah tugas logis, segmen transfer, hasil efektif, visit legacy yang belum terhubung, nominal versi terbaru, total tiap setoran/BA, status pending return, ledger, serta jumlah antrean diterima/ditolak sebelum dan sesudah. Perbedaan yang tidak dapat dijelaskan menghentikan rollout.
6. Rollback sebelum writer baru menerima data dapat kembali setelah memastikan database kompatibel. Setelah writer baru menerima data, **jangan** langsung menyalakan writer lama: ia tidak memahami hasil baru/provenance dan dapat merusak proyeksi. Prioritaskan forward-fix; jika rollback diperlukan, pause/drain, lakukan konversi dan rekonsiliasi yang diuji, lalu kembali hanya jika integritas dapat dibuktikan. Tidak ada migrasi atau deployment produksi tanpa izin terpisah.

## 6. Peta file utama

Daftar ini titik awal, bukan pembatas pencarian consumer saat pelaksanaan.

- **Skema/migrasi:** `apps/backend/src/database/schema.ts`, `apps/backend/src/database/migrations/`, journal migrasi; terutama batasan pada `0015`, `0018`, `0019`, dan riwayat state.
- **Domain dan otomatisasi:** `apps/backend/src/services/canState.ts`, `conditionRules.ts`, `conditionProposalService.ts`, `canStateHistory.ts`, `collectionSubmission.ts`, `collectionCorrectionService.ts`, `manualCollections.ts`.
- **Penjadwalan dan tugas:** `apps/backend/src/services/assignmentGenerator.ts`, `assignmentKindService.ts`, `assignmentWorkQueueService.ts`, `periodDrafts.ts`, `periodComplete.ts`; `apps/backend/src/routes/scheduler.ts`, `routes/admin/assignments.ts`, `routes/mobile/tasks.ts`.
- **Koleksi dan sinkronisasi:** `apps/backend/src/routes/mobile/collections.ts`, `routes/mobile/schemas.ts`, `services/mobileSyncService.ts`, input manual/admin serta endpoint penerimaan `routes/admin/cans.ts`.
- **Laporan:** `apps/backend/src/services/collectionReportService.ts`, `productivityService.ts`, `regionCardService.ts`, `overviewService.ts`, layanan setoran/BA dan semua pemakainya.
- **Mobile:** `apps/mobile/src/screens/TasksScreen.tsx`, `TaskDetailScreen.tsx`, `CollectionScreen.tsx`, `ScanScreen.tsx`, `screens/scan/ScanResultCard.tsx`, `HistoryScreen.tsx`, `screens/history/`, `stores/useTasksStore.ts`, `stores/useCollectionStore.ts`, `services/offline/` dan `services/api.ts`.
- **Web/shared types:** `packages/shared-types/src/index.ts`, `apps/web/src/components/assignments/VisitQueuePanel.tsx`, halaman assignments, produktivitas, laporan, overview, kartu wilayah, formulir dan label status.

## 7. Matriks penerimaan dan verifikasi

### 7.1 Domain dan data

- Jadwal berisi satu tugas logis untuk masing-masing kaleng Aktif/Masa jeda; kaleng Nonaktif tidak masuk. Transfer beberapa kali tetap satu target, satu pelaksana aktif, pelaku dan jejak lama utuh.
- Aktif + Berisi nominal positif mencatat kondisi dan pemasukan; nominal `0`, negatif, kosong, dan nonnumerik tidak dapat dikirim sebagai Berisi melalui kontrak baru. Kosong tanpa nominal berhasil dengan kondisi fisik; nominal positif tidak boleh disertakan sebagai Kosong.
- Kosong Aktif dan Masa jeda muncul pada kategori hasil yang sama. Kosong Masa jeda tidak mengaktifkan kaleng; kondisi fisik terpilih dan ledger observasinya tersimpan. Kosong tidak berubah menjadi Tidak Dijemput atau pemasukan.
- Lima Kosong aktif diikuti Kosong keenam yang memenuhi aturan saat ini menghasilkan Masa jeda otomatis; Berisi mereset rangkaian; Tidak Dijemput tidak dihitung. Kosong Masa jeda baru dan visit Kosong lama tidak menyumbang streak lama; kondisi Rusak/Hilang tetap mengikuti gerbang lama.
- Masa jeda + Berisi mengaktifkan kaleng; Masa jeda + Tidak Dikunjungi menghasilkan `UNCOLLECTED` dan mempertahankan Masa jeda; penutupan periode bukan visit yang diklaim petugas.
- Konfirmasi Dikembalikan mengubah status menjadi Nonaktif dan mempertahankan jejak fisik; batal tidak menyimpan apa pun. Pending penerimaan admin tetap dapat diterima sekali secara aman dan tidak membuat tugas baru.
- Koreksi Kosong terbaru menjadi positif menggunakan fitur koreksi nominal yang ada: satu tugas, satu hasil efektif Berisi, total dan versi benar, tidak menambah baris hasil ganda. Jika saat koreksi Masa jeda, status Aktif sekalipun ada keputusan admin Masa jeda yang lebih baru dari tanggal koleksi; kedua event tetap terbaca. Koreksi lama yang bukan hasil terbaru dan koreksi saat fisik telah dikembalikan tidak mengaktifkan. Replay identik tidak menggandakan uang maupun event; operasi konflik ditolak. Setoran FINAL tetap dilindungi.
- Validasi tanggal, periode toleransi, akses petugas/ranting, transaksi bersamaan, duplikasi offline, transfer bersamaan dengan submit, dan perubahan status saat offline. Dua hasil yang bersaing tidak boleh sama-sama menjadi hasil efektif.

### 7.2 UI, riwayat, dan laporan

- Pada Aktif, Tidak Dijemput tetap pada halaman sebelumnya; Kosong berdampingan dengan Simpan Penjemputan di halaman input nominal. Masa jeda memiliki Tidak Dikunjungi serta pilihan Isi/Kosong/Dikembalikan pada alur yang berlaku. Jalur scan dan daftar tugas setara.
- Kosong pada kedua status membuka pencatatan kondisi fisik **tanpa** dialog konfirmasi Kosong tambahan. Dikembalikan menampilkan dialog konfirmasi; aksi batal/konfirmasi dan pencegahan tap ganda berfungsi.
- Kosong baru untuk kedua status dapat dikoreksi menjadi nominal positif dari riwayat koleksi. Jemput Sekarang tidak ditambahkan pada Kosong dan tetap berfungsi pada Tidak Dijemput yang memenuhi syarat. Item historis visit tanpa relasi yang dapat dibuktikan tidak diam-diam ditawarkan koreksi yang akan gagal atau membuat data palsu.
- Laporan menampilkan satu kelompok hasil dan pemasukan gabungan; target dan hasil tidak bertambah karena segmen `REASSIGNED`, visit `ISI` + collection, atau versi koreksi. Berisi, Kosong, Dikembalikan, Tidak Dijemput, dan Belum selesai cocok dengan target untuk data lengkap; nominal sama dengan jumlah versi efektif yang sah pada periode tugas.
- Statistik dashboard, produktivitas, kartu wilayah, laporan, ekspor, mobile dan BA sesuai definisi masing-masing; angka uang dan dokumen FINAL tidak berubah oleh migrasi. Data historis tidak terhubung/ambigu diberi indikator atau daftar rekonsiliasi yang jujur.
- Periksa langsung layar mobile pada perangkat/emulator: daftar, scan, kondisi fisik, dialog return, alur offline dan riwayat/koreksi; periksa halaman web assignment, laporan dan produktivitas pada browser. Uji ukuran kecil, keyboard, label aksesibilitas, status loading dan kesalahan. Jangan mengklaim verifikasi visual jika runtime tidak tersedia.

### 7.3 Uji terarah dan lingkungan

- Backend: kembangkan tes domain/integrasi yang relevan, termasuk `assignmentGenerator.test.ts`, `assignmentWorkQueueService.integration.test.ts`, `assignments-integrity.integration.test.ts`, `nonaktif-visit.integration.test.ts`, `collectionSubmission.integration.test.ts`, `productivity.integration.test.ts`, dan tes overview/region yang terdampak. Tambahkan tes migrasi/konkurensi/koreksi untuk edge yang belum terlindungi. Gunakan database test terisolasi, bukan data pengguna.
- Mobile: uji `CollectionScreen.test.tsx`, `TaskDetailScreen.test.tsx`, tes scan/riwayat dan `services/sync.test.ts`, termasuk persistensi antrean lintas restart dan replay versi lama. Web: uji halaman produktivitas, antrean assignment dan kartu wilayah yang terdampak.
- Jalankan tes terarah yang berubah, lalu typecheck paket terkait: `pnpm --filter lazisnu-backend typecheck`, `pnpm --filter lazisnu-collector-app typecheck`, dan `pnpm --filter web typecheck`. Verifikasi migrasi/journal dengan `pnpm --filter lazisnu-backend db:check-orphans` serta uji migrasi di database test. Pilih command tes spesifik sesuai nama file yang benar saat pelaksanaan; jangan menjalankan reset/migrasi database di luar lingkungan yang diizinkan.
- Dokumentasikan hasil aktual, termasuk pengujian yang tidak dapat dijalankan dan alasannya. Peninjauan rencana ini belum menjalankan test atau migrasi.

## 8. Kriteria selesai

1. Tidak ada pemisahan jenis tugas pickup/visit pada alur pengguna, target, hasil atau pemasukan; satu tugas logis per kaleng/periode, termasuk setelah transfer.
2. Seluruh tindakan, label status, konfirmasi dan perubahan kondisi fisik sesuai §1; Tidak Dikunjungi tidak salah dilaporkan sebagai berhasil atau kosong.
3. Kosong kedua status dapat dikoreksi melalui mekanisme koreksi yang ada; aturan aktivasi, versi, periode, hak akses, setoran FINAL dan histori terjaga.
4. Data lama, status penerimaan, antrean offline, relasi transfer dan ledger tetap dapat ditelusuri; kasus ambigu tidak dimutasi otomatis.
5. Preflight, migrasi uji, rekonsiliasi finansial, tes terarah dan pemeriksaan visual telah lolos atau keterbatasannya dilaporkan secara eksplisit. Produksi tetap menunggu persetujuan deployment.
