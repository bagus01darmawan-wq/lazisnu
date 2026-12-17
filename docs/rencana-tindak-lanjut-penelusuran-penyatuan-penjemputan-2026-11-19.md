# Rencana Tindak Lanjut Penelusuran Penyatuan Penjemputan

**Tanggal:** 2026-11-19  
**Status:** Rencana; belum ada perubahan kode, migrasi, rekonsiliasi, deployment, atau pengujian yang dilaksanakan berdasarkan dokumen ini.  
**Rencana bisnis acuan:** [Penyatuan penjemputan dan Masa jeda](./rencana-penyatuan-penjemputan-masa-jeda-2026-11-18.md).  
**Rencana sebelumnya:** [Penanganan temuan penyatuan penjemputan](./rencana-penanganan-temuan-penyatuan-penjemputan-2026-11-19.md).  
**Laporan yang ditelusuri:** [Laporan penanganan temuan penyatuan penjemputan](./laporan-penanganan-temuan-penyatuan-penjemputan-2026-11-19.md).

Dokumen ini menindaklanjuti **12 temuan** pada penelusuran terhadap laporan tersebut. Temuan didasarkan pada pembacaan kode dan skenario yang diturunkan dari alurnya; pengujian konkurensi, perangkat, APK lama, serta data staging masih harus membuktikan perilakunya. Rencana ini melengkapi, bukan mengganti, aturan bisnis dan pekerjaan yang sudah benar pada rencana sebelumnya. Hasil tes yang tercantum pada laporan sebelumnya tidak otomatis membuktikan skenario tambahan di sini.

## 1. Aturan bisnis dan batas yang tetap berlaku

1. Ada **satu tugas logis per kaleng dan periode**. Pemindahan petugas adalah segmen tugas yang sama, bukan target baru. Kepemilikan dan pelaksana harus tetap dapat ditelusuri.
2. Istilah antarmuka: **Aktif**, **Masa jeda**, dan **Nonaktif**. Enum lama `AKTIF`, `NON_AKTIF`, dan `DIKEMBALIKAN` tidak ditukar artinya. Nonaktif berarti kaleng fisik sudah kembali dari donatur; penerimaan oleh admin adalah peristiwa terpisah.
3. Tugas Aktif dan Masa jeda tetap disebut **penjemputan**, masuk target dan laporan gabungan, tanpa pemisahan hasil atau pemasukan menurut kedua status. **Kosong** adalah satu hasil pada keduanya. Tidak Dikunjungi pada Masa jeda masuk kelompok laporan **Tidak Dijemput**, dengan alasan dan sumber tetap dapat ditelusuri.
4. Petugas memilih Kosong tanpa mengetik Rp0, lalu mendapat kesempatan mencatat kondisi fisik; jangan menambahkan konfirmasi Kosong terpisah. Berisi memerlukan nominal positif. Pengembalian oleh petugas tetap memerlukan konfirmasi ulang.
5. Koreksi **Kosong → Berisi** memakai alur koreksi nominal, bukan fitur koreksi hasil umum atau perluasan Jemput Sekarang. Berisi → Kosong bukan perilaku yang diminta. Koreksi Berisi → Berisi tetap boleh untuk memperbaiki nominal.
6. Khusus **koreksi Kosong terakhir → Berisi**, kaleng yang sekarang Masa jeda diaktifkan walaupun admin menetapkan Masa jeda setelah tanggal koleksi; riwayat keputusan admin tidak dihapus. Koreksi yang bukan hasil terakhir atau ketika fisik sudah kembali/Nonaktif tidak otomatis mengaktifkan. Pengecualian ini tidak boleh diperluas diam-diam ke hasil awal offline yang datang terlambat.
7. Pertahankan aturan enam Kosong, periode tugas, batas akses, versi koleksi immutable, audit, antrean offline, dan mekanisme reopen FINAL. Observasi fisik tidak boleh direka; perubahan status saat ini dan kondisi pada waktu tindakan adalah fakta berbeda.
8. Untuk data lengkap, `target = berisi + kosong + dikembalikan + tidak dijemput + belum selesai`. Pengembalian admin termasuk hasil penutupan target, tetapi bukan keberhasilan petugas yang tidak melakukannya. Hasil ambigu tidak boleh disamarkan sebagai nol atau dipilih pemenangnya secara otomatis.

## 2. Prioritas, dependensi, dan gerbang

| Urutan | Fokus | Temuan |
|---|---|---|
| A | Tahan cutover; tetapkan identitas tugas, aturan lock, payload/replay dan hasil efektif sebagai kontrak bersama. | 01–07, 09–10 |
| B | Hentikan kehilangan niat koreksi serta perlombaan penjemputan, transfer dan FINAL; jaga riwayat status pada hasil terlambat. | 01–05, 10 |
| C | Perbaiki preflight dan bukti rekonsiliasi, tanpa mengubah data secara otomatis. | 06; mendukung 02, 07 dan 11 |
| D | Selaraskan riwayat, hasil efektif, laporan, pengembalian admin dan rekap fisik. | 07–09, 11 |
| E | Lengkapi idempotensi, audit/provenance dan batas nominal di seluruh jalur terkait; jalankan uji integrasi dan UI. | 10–12, serta seluruh temuan |

Urutan tersebut adalah urutan integrasi; pekerjaan yang tidak berbagi kontrak atau berkas dapat dikerjakan bersamaan setelah kontrak disepakati. **Jangan deploy, menjalankan migrasi staging/produksi, mengaktifkan writer baru, atau meminta petugas memakai APK baru** sebelum temuan prioritas tinggi, kompatibilitas antrean, preflight, dan rekonsiliasi memenuhi gerbang §6. Persetujuan pelaksanaan dokumen ini tidak dengan sendirinya memberikan izin mengubah data staging/produksi atau melakukan deployment.

Jangan menghapus atau menimpa antrean, transaksi, event, tanda tangan, atau BA yang ambigu. Jangan menyembunyikan konflik sebagai sukses, mempersempit tes agar lulus, atau menambahkan data palsu. Migrasi yang menurut laporan sudah dipakai pada database test, termasuk 0025–0027, diperlakukan **immutable**: bila perubahan skema diperlukan, periksa journal dan buat migrasi lanjutan. Uji database baru dan upgrade dari kondisi yang sudah memiliki migrasi tersebut.

## 3. Langkah per temuan

### 01 — Koreksi offline hilang karena snapshot antrean basi

**Prioritas:** tinggi; risiko kehilangan perubahan nominal setelah UI menyatakan berhasil.  
**Lokasi awal:** `apps/mobile/src/services/offline/queue.ts`, `sync.ts`, `stores/useCollectionStore.ts`, `screens/HistoryScreen.tsx`; kontrak batch backend terkait.

**Masalah:** sinkronisasi membaca snapshot, menunggu `ensureAssignment` untuk ID sintetis `visit-*`, lalu membentuk payload dari snapshot lama. Sementara itu koreksi dapat memperbarui antrean yang belum ditandai terkirim. ACK payload lama kemudian dapat menghapus item yang sudah berisi koreksi baru.

**Penanganan:**

1. Selesaikan resolusi assignment tanpa menjadikan objek antrean yang diambil sebelum operasi asynchronous sebagai sumber payload akhir. Tepat sebelum pengiriman, ambil item terkini dan **secara atomik** simpan payload persis yang akan dikirim bersama identitas operasi dan penanda percobaan. Tidak boleh ada celah koreksi yang berhasil di antara pembacaan payload dan pembekuan tersebut.
2. Gunakan mekanisme sinkronisasi/versi antrean yang benar-benar melindungi seluruh worker yang dapat berjalan bersamaan, termasuk sync ulang, perubahan assignment, retry dan restart. Bila versi item berubah, ulangi pemilihan item atau simpan niat koreksi sebagai operasi terpisah; jangan menghapus versi baru hanya karena ACK versi lama.
3. Koreksi yang benar-benar terjadi sebelum payload dibekukan tetap boleh memperbarui nominal dan hasil bersama-sama. Jika payload sudah atau mungkin sudah dikirim, pertahankan payload asal dan **simpan niat koreksi** untuk dijalankan setelah identitas hasil server terkonfirmasi, sesuai temuan 02. UI hanya menyatakan tersimpan jika niat tersebut sudah persisten.
4. Perlakukan ACK, gagal permanen, penolakan `ensureAssignment`, dan retry hanya terhadap versi/identitas item yang benar. Pertahankan isolasi batch: item bermasalah tidak boleh menghapus atau menahan hasil item lain tanpa alasan.

**Verifikasi:** dengan `ensureAssignment` ditahan secara deterministik, koreksi item `visit-*` Kosong menjadi Berisi, lalu lanjutkan sinkronisasi. Nominal koreksi tersimpan tepat sekali di server atau sebagai niat koreksi persisten yang dapat ditindaklanjuti; tidak boleh hilang meski ACK, error, atau restart terjadi. Uji juga koreksi item biasa ketika item sintetis lain sedang ditunggu, dua worker sync, batch campuran, dan kegagalan pembuatan assignment.

### 02 — Status kirim antrean APK lama tidak dapat disimpulkan dari retry

**Prioritas:** tinggi; risiko konflik palsu atau koreksi terhadap payload yang sudah diterima server.  
**Lokasi awal:** `apps/mobile/src/services/offline/queue.ts`, `sync.ts`, antrean koreksi dan migrasinya; `apps/backend/src/services/mobileSyncService.ts`, `collectionSubmission.ts`, serta endpoint single/batch.

**Masalah:** pada APK lama, proses dapat berhenti setelah server commit tetapi sebelum ACK atau metadata retry disimpan. Ketiadaan `send_attempted_at`, retry, dan error bukan bukti bahwa item belum pernah dikirim.

**Penanganan:**

1. Bedakan secara persisten **terbukti belum dikirim**, **mungkin sudah dikirim/menunggu kepastian**, dan **sudah diakui server**. Item lama tanpa bukti yang memadai masuk status tidak pasti; jangan menganggapnya baru hanya karena tidak memiliki retry. Hanya item yang asal/versi dan penanda kirimnya benar-benar membuktikan belum dikirim yang dapat diubah langsung.
2. Pertahankan `offline_id`, akun/petugas, assignment, periode, waktu, nominal, kondisi, field yang hadir atau tidak hadir, dan bentuk payload asal. Normalisasi untuk tampilan tidak boleh mengubah payload yang akan dipakai untuk replay atau perbandingan hash.
3. Untuk item tidak pasti, replay payload asal secara idempoten atau rekonsiliasikan dengan server menggunakan identitas dan isi yang dapat dibuktikan. Setelah ada ACK dan ID hasil server, kirim niat koreksi melalui mekanisme koreksi immutable dengan `operation_id` stabil. Jangan mengirim nominal baru dengan `offline_id` lama seolah payloadnya identik.
4. Persist niat koreksi, status, dan alasan yang dapat dipahami petugas melewati restart dan pergantian jaringan; jangan memindahkannya ke akun lain. Jika payload asal, kepemilikan, atau identitas server tidak dapat dibuktikan, pertahankan keduanya sebagai **perlu diperiksa** dengan jalur penyelesaian berwenang; jangan mengarang koleksi pengganti.
5. Pertahankan dukungan payload lama selama APK dan antreannya masih mungkin digunakan. Penghapusan kompatibilitas hanya setelah versi terdampak terinventarisasi, antrean habis/terselesaikan, dan ada bukti cutover, bukan berdasarkan tanggal saja.

**Verifikasi:** jalankan skenario lama tanpa retry: server commit → proses mati sebelum ACK → upgrade → koreksi → replay → restart. Harus ada satu koleksi asal dan paling banyak satu versi koreksi yang dimaksud, tanpa uang ganda atau niat hilang. Uji pula request benar-benar belum sampai, payload legacy yang berbeda dengan ID sama, tidak cukup bukti, batch/single, dan akun berbeda.

### 03 — Penjemputan dapat menimpa transfer atau tindakan tugas lain

**Prioritas:** tinggi; risiko dua hasil atau atribusi uang/tugas yang salah.  
**Lokasi awal:** `apps/backend/src/services/collectionSubmission.ts`, `mobileSyncService.ts`, `manualCollections.ts`; `routes/mobile/collections.ts`, `routes/mobile/tasks.ts`, dan `routes/admin/assignments.ts`.

**Masalah:** pemeriksaan assignment awal dapat selesai sebelum lock kaleng, sedangkan penulisan hasil tidak memvalidasi kembali assignment yang mungkin sudah dipindahkan atau diselesaikan.

**Penanganan:**

1. Petakan semua writer: single, batch/offline, salin manual, hasil Masa jeda/legacy, visit, skip, transfer, reopen, scheduler dan pengembalian admin. Gunakan protokol lock global pada temuan 04, bukan lock baru yang urutannya bertentangan.
2. Setelah lock yang diperlukan diperoleh, baca ulang assignment dan tugas logis: ID, kaleng, periode, petugas pemilik, status `ACTIVE`, hasil efektif, status kaleng dan status setoran. Validasi sumber aksi dan otorisasi yang sama pada setiap pintu masuk.
3. Selesaikan assignment dengan update bersyarat terhadap status dan pemilik yang telah divalidasi, serta periksa jumlah baris yang berubah. Pasang constraint bila diperlukan dan aman terhadap data historis; jangan hanya mengandalkan pemeriksaan di luar transaksi.
4. Jika tindakan lain atau transfer lebih dulu menang, batalkan seluruh transaksi yang kalah dan kembalikan konflik yang dapat ditindaklanjuti. Jangan menyimpan uang, visit, audit sukses, notifikasi, atau event status parsial. Replay identik yang memang sudah berhasil tetap memakai aturan idempotensi temuan 10.

**Verifikasi:** pakai barrier database setelah validasi awal dan sebelum lock/penulisan. Uji Berisi vs transfer, Kosong vs Tidak Dikunjungi, dua hasil berbeda, pengembalian vs hasil, serta kedua urutan pemenang pada single, batch dan manual. Tepat satu tindakan sah menang; assignment, pelaksana, uang dan event konsisten, tanpa deadlock dan tanpa dua ACK sukses untuk hasil berbeda.

### 04 — Snapshot FINAL dapat basi dan penutupan admin melewati FINAL

**Prioritas:** tinggi; risiko snapshot setoran berbeda dari transaksi yang diterima dan mutasi tugas setelah FINAL.  
**Lokasi awal:** `apps/backend/src/services/ppkSubmissions.ts`, `collectionSubmission.ts`, `periodTaskService.ts`, `assignmentLifecycleService.ts`, `canService.ts`, `conditionProposalService.ts`; seluruh writer yang terkait tugas/periode.

**Masalah:** finalisasi menghitung total dan tugas sebelum memperoleh lock yang menserialisasikannya dengan penjemputan; perubahan koleksi tidak selalu mengubah versi setoran. Jalur pengembalian admin juga dapat menutup tugas yang masih `ACTIVE` setelah force-FINAL tanpa memeriksa FINAL.

**Penanganan:**

1. Inventarisasi seluruh pembaca/penulis tugas dan setoran, termasuk pembuatan setoran, koreksi, reopen, transfer, tindakan petugas, admin langsung/bulk/proposal, manual, scheduler dan finalisasi. Tetapkan satu urutan lock global dan urutan deterministik saat mengunci banyak identitas; dokumentasikan sebelum mengubah writer.
2. Serialisasikan setiap mutasi yang relevan dengan finalisasi berdasarkan identitas petugas dan periode **sebelum** membaca status FINAL, menghitung total atau mengubah tugas. Protokol harus tetap bekerja ketika baris `ppk_submissions` belum ada: gunakan penguncian identitas yang stabil atau baris penjaga yang dibuat secara aman, dan pastikan jalur pembuatan setoran memakai protokol yang sama. `SELECT FOR UPDATE` terhadap baris yang belum ada saja tidak cukup.
3. Setelah memperoleh lock, finalisasi membaca ulang status/versi, menghitung nominal versi efektif dan jumlah tugas dari keadaan yang terserialisasi, memeriksa force dan penandatangan, lalu menyimpan snapshot secara atomik. Semua writer yang mendapat giliran sesudah FINAL harus membaca ulang dan menolak sampai reopen sah.
4. Sebelum pengembalian admin menutup assignment terkait setoran FINAL, tolak transaksi perubahan yang akan memutasi tugas tersebut dengan pesan untuk melakukan reopen sah. Jangan diam-diam mengubah tugas FINAL atau mencatat penutupan palsu. Pertahankan pemeriksaan bukti fisik dan transaksi status, event serta penutupan yang atomik.
5. Jangan mengubah nominal, BA, tanda tangan atau snapshot FINAL historis sebagai bagian dari perbaikan. Jika ditemukan ketidaksesuaian yang sudah terjadi, buat daftar rekonsiliasi dan gunakan prosedur berwenang; jangan menghitung ulang dan menimpa dokumen secara otomatis.

**Verifikasi:** barrier deterministik untuk kedua urutan FINAL vs Berisi/Kosong/koreksi/visit/skip/transfer dan pengembalian admin, dengan maupun tanpa force dan dengan baris setoran belum ada di awal. Jika hasil menang, snapshot FINAL memuatnya; jika FINAL menang, mutasi ditolak tanpa efek samping. Uji beberapa tugas/periode dan bulk untuk memastikan urutan lock bebas deadlock. Buktikan force-FINAL dengan tugas terbuka tidak dapat dimutasi admin sampai reopen; snapshot uang yang sudah FINAL tetap utuh.

### 05 — Hasil offline lama memakai status saat sinkronisasi

**Prioritas:** tinggi; risiko status admin tertimpa dan streak salah.  
**Lokasi awal:** `collectionSubmission.ts`, `conditionProposalService.ts`, `canStateHistory.ts`, sumber tugas/assignment dan payload offline di mobile; jalur salin manual yang memakai waktu historis.

**Masalah:** `lifecycleStatusAtCollection` dan `emptyStreakEligible` diturunkan dari status terkini saat sync. Berisi yang terjadi ketika Aktif dapat datang setelah admin menetapkan Masa jeda dan memicu aktivasi baru pada waktu sync; Kosong pada kondisi serupa dapat salah dikecualikan dari streak.

**Penanganan:**

1. Tentukan lifecycle pada **waktu tindakan** dari riwayat yang dapat dibuktikan, termasuk hubungan tugas/periode dan event status. Pertahankan waktu kejadian dan waktu penerimaan sebagai dua fakta. Data/capability baru boleh membawa bukti tambahan seperti versi keadaan yang dilihat petugas, tetapi jangan mempercayai jam atau field klien secara membabi buta.
2. Jika urutan event, timestamp sama, status historis, kepemilikan atau bukti tidak cukup untuk memutuskan, pertahankan payload dan tandai **perlu diperiksa**; jangan menebak status, eligibility streak atau menghapus peristiwa. Gunakan jalur rekonsiliasi berwenang yang dapat menyelesaikannya tanpa membuat pemasukan palsu.
3. Simpan provenance dan eligibility berdasarkan status yang terbukti saat tindakan. Terapkan event fisik/lifecycle secara kronologis agar event admin yang lebih baru tetap berlaku; evaluator streak tidak boleh membuat aktivasi baru pada waktu sync hanya karena menemukan Berisi yang terjadi sebelum keputusan admin.
4. Pertahankan pengecualian bisnis §1 butir 6: koreksi Kosong terbaru → Berisi pada kaleng yang kini Masa jeda tetap mengaktifkan melalui event koreksi baru. Bedakan pemicu koreksi tersebut dari kedatangan pertama hasil offline yang lama. Nonaktif/fisik kembali tidak diaktifkan otomatis.
5. Inventarisasi data yang mungkin sudah terlanjur menyimpan lifecycle/eligibility keliru. Susun preflight read-only dan rekonsiliasi berbukti; jangan memperbarui riwayat, uang, streak, atau snapshot FINAL secara massal berdasarkan asumsi.

**Verifikasi:** Aktif Berisi pada t1 → admin Masa jeda pada t2 → sync t3 mempertahankan keputusan admin dan mencatat waktu/status t1 dengan benar. Aktif Kosong pada t1 dalam urutan yang sama tetap memenuhi aturan streak. Uji kebalikannya—tindakan saat Masa jeda lalu status berubah—serta manual bertanggal lama, jam tidak pasti, event waktu sama, Nonaktif, dan pengecualian koreksi Kosong terbaru. Pastikan laporan, ledger dan streak sejalan tanpa menimpa event lebih baru.

### 06 — Preflight dapat melanjutkan setelah error dan Q2 menghasilkan konflik palsu

**Prioritas:** tinggi sebagai gerbang cutover.  
**Lokasi awal:** `apps/backend/scripts/preflight-unify-tasks.sql`, tes `preflightUnifyTasks`, dokumentasi operasi dan pemeriksaan sebelum/sesudah 0025.

**Masalah:** contoh pemanggilan tidak memaksa `psql` berhenti saat SQL error. Q2 memasangkan visit dan koleksi berdasarkan kaleng/periode sehingga pasangan yang memang satu kejadian ikut tampak konflik.

**Penanganan:**

1. Aktifkan `ON_ERROR_STOP` di skrip atau pada seluruh pemanggilan resmi, dan pastikan wrapper/CI meneruskan exit status nonnol. Contoh perintah juga harus mencerminkan perilaku tersebut. Error SQL, koneksi, kondisi psql, atau pemeriksaan yang dilewati tidak boleh dinyatakan sebagai preflight bersih.
2. Tentukan versi efektif per assignment dan hubungkan visit–koleksi dengan identitas yang benar-benar membuktikan asal, seperti `source_visit_id` atau identitas operasi yang cocok beserta validasi kaleng, petugas, assignment dan periode. Visit `ISI` + collection yang terbukti satu kejadian dan rantai koreksi yang tertaut bukan dua hasil bertentangan.
3. Bila data legacy tidak memiliki relasi yang cukup, tampilkan sebagai **perlu rekonsiliasi**, bukan otomatis bersih maupun otomatis konflik yang pasti. Tetap laporkan hasil berbeda yang benar-benar bertentangan pada satu tugas, termasuk lintas segmen transfer. Jangan memilih pemenang berdasarkan urutan ID atau menghapus sumber.
4. Pertahankan Q1 per versi efektif dan Q9 aman sebelum/sesudah kolom tersedia. Preflight tetap read-only; cantumkan query, versi skema, jumlah kelompok, bukti dan penyelesaian yang berwenang untuk setiap masalah.

**Verifikasi:** fixture mencakup pasangan `ISI` + collection yang sah, visit Kosong dengan rantai koreksi tertaut, hasil ganda lintas assignment, transfer sah, visit tanpa bukti, versi koreksi, pending return, dan data FINAL. Sisipkan SQL salah **hanya pada fixture test**: proses berhenti dan exit nonnol. Jalankan varian skema sebelum/sesudah 0025; buktikan tidak ada baris berubah dan kasus ambigu tetap terlihat.

### 07 — Kosong terkoreksi, target dan riwayat belum satu hasil per tugas

**Prioritas:** tinggi untuk kebenaran laporan; bergantung pada definisi hasil efektif dan rekonsiliasi temuan 06.  
**Lokasi awal:** `collectionReportService.ts`, `productivityService.ts`, `overviewService.ts`, `regionCardService.ts`, statistik mobile dan ekspor; `routes/mobile/tasks.ts`, `routes/mobile/collections.ts`, `apps/mobile/src/screens/HistoryScreen.tsx`.

**Masalah:** laporan menghapus duplikasi visit Kosong hanya terhadap koleksi nol, sehingga setelah koreksi positif visit asal masih dihitung Kosong. Riwayat juga masih menampilkan visit Kosong dan tombol koreksinya bersama koleksi Berisi. Ada hitungan visit tanpa assignment, target berbasis baris assignment, serta penyebut kaleng unik lintas bulan yang tidak sebanding dengan hasil per periode.

**Penanganan:**

1. Gunakan satu definisi/proyeksi hasil efektif **per tugas logis dan periode** untuk koleksi versi terakhir, visit Kosong historis yang terbukti tertaut, Dikembalikan, Tidak Dijemput dan tugas terbuka. Sumber asli dan rantai versi tetap tersimpan; proyeksi tidak menimpa atau menghapusnya.
2. Hilangkan hitungan visit Kosong asal bila koleksi efektif tertaut sudah ada, baik nominalnya nol maupun positif. Setelah koreksi Kosong → Berisi, laporan dan riwayat menampilkan **satu hasil Berisi**, satu nominal efektif dan jejak koreksi yang dapat ditelusuri; jangan terus menawarkan koreksi visit asal sebagai hasil Kosong yang belum dikoreksi.
3. Hitung target dari identitas tugas, bukan banyaknya segmen assignment atau versi koleksi. `REASSIGNED` tidak menjadi target tambahan. Konflik hasil historis yang tidak dapat diputuskan harus ditandai parsial/perlu rekonsiliasi, bukan ditutupi oleh `DISTINCT`.
4. Visit tanpa hubungan tugas yang terbukti tetap terlihat sebagai aktivitas historis dengan alasan/penanda rekonsiliasi, tetapi tidak menambah target atau hasil target. Jika identitas tugas dapat dibuktikan secara unik, hubungkan hanya melalui prosedur yang dapat diaudit; jangan menciptakan assignment fiktif.
5. Pada rentang lebih dari satu periode, hitung hasil per tugas/periode. Bila suatu angka memang jumlah **kaleng unik** lintas periode, pisahkan dan beri label eksplisit; jangan membandingkannya sebagai penyebut jumlah kejadian. Selaraskan produktivitas, laporan koleksi, overview, kartu wilayah, statistik mobile dan ekspor, termasuk filter, scope dan pagination.
6. Jangan mengubah total uang, dokumen FINAL, sumber visit, atau event lama karena perubahan definisi tampilan. Bedakan proyeksi laporan langsung dari snapshot dokumen yang telah ditandatangani.

**Verifikasi:** fixture yang sama dipakai lintas permukaan: visit Kosong tertaut → koreksi Berisi, Kosong lama tanpa koleksi, visit tanpa assignment, transfer, dua hasil bertentangan, dan kaleng yang sama pada dua bulan. Satu koreksi menghasilkan satu Berisi dan satu nominal, tanpa Kosong duplikat/tombol basi; aktivitas tanpa tugas tidak menambah hasil; dua periode menghasilkan dua tugas. Untuk data lengkap, persamaan target §1 terpenuhi dan jumlah finansial tetap konsisten.

### 08 — Filter rekap membuang perubahan fisik dengan `reason_code` NULL

**Prioritas:** sedang; perubahan kondisi nyata tidak terlihat dalam rekap.  
**Lokasi awal:** `apps/backend/src/services/overviewCanChangeSummary.ts`, `canStateHistory.ts`, `collectionSubmission.ts`, tes overview/ledger.

**Masalah:** ekspresi `NOT` atas predicate observasi dapat menjadi `NULL` ketika `reason_code` tidak terisi. PostgreSQL tidak memasukkan nilai `NULL` pada `WHERE`, sehingga perubahan fisik-only dari koleksi ikut terbuang.

**Penanganan:**

1. Gunakan predicate **NULL-safe** yang hanya mengecualikan event yang terbukti observasi tanpa perubahan, misalnya dengan `COALESCE`/pembandingan null-safe yang sesuai. Terapkan konsisten pada rekap periode dan hitungan yang belum teratribusi.
2. Pertahankan event observasi untuk replay dan provenance; jangan memfilter seluruh `COLLECTION`, seluruh Kosong, semua `reason_code NULL`, atau semua perubahan fisik-only. Rekap perubahan dan snapshot kondisi tetap kontrak berbeda.
3. Evaluasi event legacy dengan reason tidak tersedia berdasarkan fakta yang dapat dibuktikan; jangan mengubah ledger historis hanya agar cocok dengan filter baru.

**Verifikasi:** Baik → Baik sebagai observasi Kosong tetap menyimpan observasi tetapi menambah nol perubahan; Baik → Rusak dengan `reason_code NULL` menambah satu; perubahan fisik+lifecycle tetap terbaca; event tanpa periode tetap masuk hitungan belum teratribusi. Uji event legacy, urutan event sama dan provenance setelah replay.

### 09 — Pengembalian belum menutup target dan dapat diklaim sebagai hasil petugas

**Prioritas:** sedang; metrik dan atribusi produktivitas menyesatkan.  
**Lokasi awal:** `taskMetrics.ts`, `overviewService.ts`, `productivityService.ts`, shared types dan `apps/web/src/components/overview/`; halaman produktivitas per PPK.

**Masalah:** `task_returned_admin` dihitung tetapi tidak disertakan dalam respons ringkasan. Ringkasan produktivitas/donut tidak memiliki hasil Dikembalikan meski target mencakupnya. Pada tabel PPK, penutupan admin ditambahkan ke hasil Dikembalikan petugas penerima tugas tanpa penanda bahwa admin pelakunya.

**Penanganan:**

1. Masukkan metrik penutupan admin yang benar ke respons, tipe bersama, normalisasi dan consumer; jangan menggunakan fallback nol untuk menyamarkan field yang seharusnya tersedia pada backend baru. Tetapkan kompatibilitas versi consumer secara eksplisit.
2. Pastikan kategori hasil mencakup **Dikembalikan oleh petugas maupun admin** sehingga jumlah hasil dan tugas terbuka menutup target untuk data lengkap. Informasi bahwa penutupan berasal dari admin boleh ditampilkan sebagai rincian/label tersendiri, tanpa memisahkan laporan berdasarkan Aktif dan Masa jeda.
3. Pada produktivitas per PPK, target tetap mengikuti penerima tugas, sedangkan hasil tindakan mengikuti pelaksana. Penutupan admin boleh ditampilkan sebagai kategori target yang ditutup admin dengan label jelas, tetapi jangan menambah atau menampilkan keberhasilan seolah PPK tersebut yang mengembalikan.
4. Gunakan sumber closure yang sah dan dapat ditelusuri; peristiwa historis tanpa bukti tetap perlu rekonsiliasi. Jangan membuat visit petugas palsu atau mengubah snapshot FINAL.

**Verifikasi:** satu tugas ditutup admin menghasilkan target 1, Dikembalikan 1, Berisi/Kosong/pendapatan 0, aktor admin terlihat dan keberhasilan petugas tidak bertambah. Uji pengembalian oleh petugas, campuran hasil lain, beberapa PPK/periode, respons overview, rincian per PPK dan tampilan browser; persamaan target terpenuhi tanpa menghitung dua kali.

### 10 — Idempotensi koreksi visit dan submit tunggal belum utuh

**Prioritas:** tinggi untuk perlindungan ACK, uang dan audit.  
**Lokasi awal:** `apps/mobile/src/screens/HistoryScreen.tsx`, layanan API dan antrean koreksi; `apps/backend/src/routes/mobile/collections.ts`, `collectionCorrectionService.ts`, `collectionSubmission.ts`, `mobileSyncService.ts`.

**Masalah:** koreksi visit membuat `operation_id` berdasarkan waktu setiap percobaan; replay server tidak memeriksa ID visit asal; submit tunggal mengubah semua error unik `23505` menjadi `ALREADY_SYNCED` tanpa membuktikan payload identik.

**Penanganan:**

1. Buat satu `operation_id` per niat koreksi, persist bersama visit asal, nominal, alasan, akun dan status, lalu gunakan ID dan payload yang sama untuk retry, ACK hilang dan restart. Integrasikan ke antrean koreksi yang ada agar niat tidak hilang saat offline; jangan membuat ID baru hanya karena respons gagal diterima.
2. Pada replay koreksi, periksa bahwa operasi sebelumnya terkait **visit yang sama**, assignment/tugas, kaleng, periode, petugas, nominal dan alasan yang sama, serta akses pemanggil masih sah. ID sama untuk transaksi berbeda menghasilkan konflik yang terlihat, bukan sukses. Lindungi pemeriksaan dan penulisan dari request bersamaan.
3. Pada submit tunggal dan batch, tangani pelanggaran unik berdasarkan constraint yang sebenarnya. Setelah kemungkinan benturan `offline_id`, baca transaksi pemenang dan bandingkan identitas serta payload asal secara lengkap sebelum mengembalikan `ALREADY_SYNCED`. Error unik lain dan payload berbeda bukan bukti sukses; pertahankan error/konflik yang benar.
4. Pertahankan kompatibilitas replay payload legacy yang benar-benar identik. Untuk operasi lama tanpa identitas yang cukup, jangan mengarang ACK; beri jalur pemeriksaan. Jangan memperlakukan dua versi nominal berbeda sebagai pengiriman identik atau menggandakan pemasukan.

**Verifikasi:** server commit → ACK hilang → retry/restart pada koreksi visit menghasilkan tepat satu versi dan satu perubahan uang. ID koreksi sama pada dua visit berbeda harus konflik; ID dan payload yang sama pada visit yang sama replay sukses. Uji dua submit bersamaan memakai `offline_id` sama dengan payload identik dan berbeda, benturan constraint unik lain, akses petugas berbeda, serta single/batch legacy.

### 11 — Aktor salin manual dan provenance observasi tidak akurat

**Prioritas:** sedang; jejak audit dan tingkat kepastian kondisi menyesatkan.  
**Lokasi awal:** `manualCollections.ts`, `collectionSubmission.ts`, `canState.ts`, `canStateHistory.ts`, endpoint insiden dan konsumen rekap.

**Masalah:** salin manual tidak meneruskan identitas admin sebagai pelaku event kondisi, sehingga fallback menunjuk user petugas. Patch ledger juga hanya membawa perubahan `physicalConditionSource` ketika nilai fisik berubah; observasi Baik dapat tetap terlihat sebagai asumsi Baik setelah replay.

**Penanganan:**

1. Teruskan identitas admin pencatat sebagai aktor setiap event dan audit hasil salin manual; simpan petugas yang memiliki/melaksanakan tugas sebagai atribut berbeda. Pastikan juga cabang observasi tanpa perubahan nilai menggunakan aktor admin, bukan fallback petugas.
2. Jika ada bukti fisik yang sah, catat transisi provenance menjadi `OBSERVED` sekalipun nilai fisiknya tetap sama, termasuk saat lifecycle ikut berubah. Representasi event dan replay harus mempertahankan perubahan sumber; rekap **perubahan nilai fisik** tidak boleh menghitung perubahan provenance saja sebagai Baik → Rusak atau sejenisnya.
3. Jika tidak ada bukti fisik, pertahankan nilai dan provenance terakhir, jangan membuat observasi palsu. Gunakan waktu, assignment, periode dan status historis yang dapat dibuktikan sesuai temuan 05.
4. Buat inventaris read-only untuk audit/provenance yang mungkin terlanjur keliru. Perbaikan data historis hanya bila sumber asli membuktikan pelaku dan observasinya, melalui prosedur berwenang yang meninggalkan jejak; jangan mengubah ledger/BA secara spekulatif.

**Verifikasi:** admin menyalin hasil dengan dan tanpa observasi; ledger mencatat admin sebagai aktor dan petugas tetap sebagai pemilik tugas. Masa jeda + Baik berprovenance asumsi → Berisi dengan observasi Baik menghasilkan provenance `OBSERVED` setelah rebuild/replay, tetapi tidak menambah perubahan nilai fisik. Uji observasi Kosong yang nilainya sama, perubahan fisik nyata, tanpa bukti dan waktu historis tidak pasti.

### 12 — Koreksi visit historis melewati batas nominal petugas

**Prioritas:** sedang; hasil koreksi dapat melampaui batas yang berlaku di jalur petugas lain.  
**Lokasi awal:** `apps/mobile/src/screens/HistoryScreen.tsx`, `stores/useCollectionStore.ts`, `apps/backend/src/routes/mobile/schemas.ts`, `routes/mobile/collections.ts`, dan shared types/validasi terkait.

**Masalah:** form dan schema koreksi visit menerima nominal positif tetapi tidak menerapkan plafon **Rp10.000.000** yang digunakan jalur koreksi/penjemputan petugas lain.

**Penanganan:**

1. Gunakan validasi nominal rupiah yang konsisten untuk koreksi petugas: bilangan bulat aman, lebih dari nol dan maksimal Rp10.000.000; tampilkan pesan yang sama serta jalur admin untuk kasus khusus. Jangan mengubah aturan input Kosong menjadi mengetik nol.
2. Tegakkan batas untuk **koreksi baru oleh petugas** pada backend yang dapat diakses langsung, bukan hanya UI. Selaraskan endpoint koreksi visit dan endpoint koreksi koleksi petugas tanpa menghilangkan jalur khusus admin yang sah.
3. Pertahankan keamanan idempotensi dan kompatibilitas: hasil lama yang sudah tersimpan tidak ditulis ulang atau dihapus; replay operasi lama yang benar-benar identik ditangani sesuai bukti dan kebijakan kompatibilitas, bukan membuat transaksi baru. Item lama yang tidak dapat dipastikan tetap perlu diperiksa.

**Verifikasi:** uji Rp1 dan Rp10.000.000 diterima, Rp0, negatif, pecahan, bilangan tidak aman dan Rp10.000.001 ditolak untuk koreksi petugas baru; uji form dan API langsung, jalur admin yang sah, payload legacy, serta replay koreksi yang sudah diakui tanpa perubahan uang tambahan.

## 4. Rencana pengujian integrasi

Gunakan fixture terisolasi dan assertion terhadap hasil yang dapat diamati—uang, tugas, aktor, status, antrean dan respons—bukan sekadar wiring atau tidak terjadinya exception. Pengujian konkurensi harus memakai barrier/latch yang mengendalikan urutan transaksi; `sleep` saja bukan bukti.

1. **Offline dan kompatibilitas:** koreksi sebelum freeze, saat resolusi ID, saat request berjalan, setelah commit/ACK hilang, sesudah restart/upgrade; akun berbeda, batch campuran, item tidak pasti dan koreksi visit. Buktikan tidak ada niat hilang, transaksi ganda atau ACK palsu.
2. **Transaksi dan FINAL:** uji semua pasangan aksi pada §3 temuan 03–04, termasuk baris setoran belum ada, force-FINAL, reopen, multi-kaleng/bulk, kedua urutan pemenang, rollback audit dan tidak terjadi deadlock.
3. **Waktu dan ledger:** status pada waktu tindakan vs waktu sync, event admin lebih baru, koreksi yang mendapat pengecualian bisnis, Nonaktif, enam Kosong, provenance observasi sama/berbeda dan `reason_code NULL`.
4. **Laporan dan riwayat:** gunakan fixture yang sama lintas backend, mobile, web dan ekspor. Periksa target per tugas/periode, sumber visit tertaut/tidak tertaut, transfer, hasil koreksi efektif, pengembalian admin/petugas, data parsial, uang dan dokumen FINAL.
5. **Preflight dan migrasi:** jalankan fixture error dan relasi hasil; buktikan read-only dan exit status, Q1/Q2/Q9 sebelum/sesudah 0025, serta migrasi baru pada database bersih dan upgrade dari 0025–0027 bila skema berubah.
6. **Permukaan nyata:** pada emulator/perangkat periksa Kosong Aktif/Masa jeda, koreksi offline, restart, penolakan/rekonsiliasi, konfirmasi Dikembalikan, nominal dan aksesibilitas. Pada browser periksa overview, rincian PPK, laporan dan alur admin. Catat hasil aktual; bila runtime tidak tersedia, nyatakan belum terbukti, bukan lulus.

Setelah implementasi, jalankan tes terarah yang benar-benar mencakup perubahan dan typecheck paket terkait. Jalankan pemeriksaan journal/orphan bila ada perubahan migrasi. Jangan mengklaim tes sebelumnya sebagai bukti skenario baru; dokumentasikan perintah, hasil dan keterbatasan aktual. Suite lebih luas dijalankan bila diperlukan untuk integrasi atau diminta.

## 5. Rekonsiliasi dan rollout

1. **Inventaris read-only:** pada fixture lalu salinan staging yang diizinkan, kumpulkan jumlah dan identitas tugas/hasil konflik, visit tak tertaut, antrean/versi APK, status historis tidak pasti, provenance/audit yang meragukan, pending return, serta baseline uang dan BA per petugas/periode. Jangan mencatat data pribadi lebih luas daripada kebutuhan operasional.
2. **Putuskan per kasus dengan bukti:** petugas berwenang memeriksa sumber, waktu, pelaksana, assignment, hasil dan FINAL. Simpan keputusan dan audit; data yang tidak bisa dipastikan tetap ditandai. Jangan menghapus transaksi atau memilih pemenang otomatis.
3. **Uji migrasi dan kompatibilitas:** verifikasi database baru dan upgrade, constraint, replay payload lama, antrean yang mungkin sudah terkirim, sumber visit, closure dan ledger. Bandingkan total nominal/BA sebelum dan sesudah; selisih finansial yang tidak sah menghentikan proses.
4. **Gerbang cutover:** preflight selesai tanpa error; setiap konflik diselesaikan atau secara eksplisit ditahan dari cutover dengan prosedur aman; bukti uji konkurensi, laporan, APK lama dan UI tersedia. Dapatkan persetujuan terpisah sebelum menyentuh staging/produksi atau mengaktifkan writer.
5. **Cutover terkoordinasi:** pause/drain writer, scheduler dan sync sesuai rancangan yang diuji, atau gunakan protokol kompatibilitas yang sudah dibuktikan. Pastikan backend, admin dan APK yang masih beredar tidak dapat menulis dengan aturan yang saling bertentangan.
6. **Rollback:** sebelum writer baru menerima data, kembali hanya jika skema dan payload kompatibel. Setelah penulisan baru, jangan langsung menghidupkan writer lama; utamakan forward-fix. Rollback membutuhkan pause/drain, rencana konversi yang diuji, serta rekonsiliasi antrean, ledger, tugas dan keuangan.

## 6. Kriteria selesai

- Dua belas temuan pada §3 selesai dengan bukti pengujian yang sesuai; setiap ketidakpastian data atau verifikasi dinyatakan secara eksplisit.
- Koreksi dan payload offline bertahan melewati race, ACK hilang, upgrade dan restart; satu niat tidak menyebabkan uang ganda atau hilang, dan item ambigu tetap dapat ditindaklanjuti.
- Satu tindakan sah menyelesaikan satu tugas; transfer dan seluruh writer mematuhi protokol lock yang sama. Snapshot FINAL konsisten dan tugas yang dilindungi FINAL tidak berubah tanpa reopen.
- Hasil awal offline tidak menimpa keputusan status yang lebih baru secara keliru; pengecualian koreksi Kosong terbaru tetap berlaku, dengan ledger dan provenance yang benar.
- Preflight benar-benar gagal saat error, membedakan pasangan kejadian dari konflik, read-only, dan didukung rekonsiliasi. Laporan dan riwayat menerapkan satu hasil per tugas/periode tanpa mengklaim hasil admin sebagai tindakan petugas.
- Nominal, audit, akses dan idempotensi berlaku sama pada jalur yang seharusnya setara; migrasi dan dokumen FINAL historis tidak ditulis ulang tanpa prosedur sah.
- Laporan pelaksanaan berikutnya memisahkan **kode selesai**, **tes aktual**, **keterbatasan**, **rekonsiliasi/migrasi**, dan **deployment**. Rencana atau hasil uji lokal saja bukan bukti bahwa rollout telah dilakukan.
