# Rencana Penanganan Temuan Penyatuan Penjemputan

**Tanggal:** 2026-11-19  
**Status:** Sudah dieksekusi di working tree pada 2026-11-19; hasil dan batasannya ada di [laporan penanganan temuan](./laporan-penanganan-temuan-penyatuan-penjemputan-2026-11-19.md). Migrasi staging/produksi dan deployment tetap belum dilakukan.  
**Acuan bisnis:** [Rencana penyatuan penjemputan dan status Masa jeda](./rencana-penyatuan-penjemputan-masa-jeda-2026-11-18.md).  
**Acuan pelaksanaan:** [Laporan eksekusi penyatuan penjemputan](./laporan-eksekusi-penyatuan-penjemputan-2026-11-18.md).

Dokumen ini memetakan seluruh temuan yang disampaikan pada penelusuran setelah laporan eksekusi. Temuan didasarkan pada inspeksi kode; skenario yang belum dijalankan perlu dibuktikan melalui pengujian terarah. Jangan menganggap seluruh pekerjaan pada laporan eksekusi salah: perbaiki jalur yang bermasalah sambil menjaga perilaku yang sudah sesuai.

## 1. Keputusan yang tidak berubah

1. Satu tugas logis per kaleng dan periode; transfer petugas tidak menambah target.
2. Status: **Aktif** (`AKTIF` lama), **Masa jeda** (`NON_AKTIF` lama), **Nonaktif** (`DIKEMBALIKAN` lama). Nonaktif berarti fisik telah dikembalikan dari donatur; penerimaan admin dapat menyusul dan tetap dicatat terpisah.
3. Aktif dan Masa jeda masuk target penjemputan serta laporan yang sama. Hasil **Kosong** tidak dibedakan menurut status. Tidak Dikunjungi Masa jeda masuk kelompok laporan **Tidak Dijemput**, dengan alasan dan sumber tetap dapat ditelusuri.
4. Petugas memilih **Kosong** tanpa mengetik Rp0 dan diberi kesempatan mencatat kondisi fisik, tanpa dialog konfirmasi Kosong tambahan. Hasil Berisi memakai nominal positif. Tindakan **Dikembalikan** petugas tetap memerlukan konfirmasi ulang.
5. **Kosong → Berisi** menggunakan koreksi nominal yang ada, bukan menambah fitur koreksi hasil umum dan bukan memperluas tombol Jemput Sekarang. Berisi → Kosong bukan fitur yang diminta.
6. Koreksi Kosong terakhir menjadi Berisi mengaktifkan kaleng yang saat itu Masa jeda, bahkan bila admin sempat menetapkan Masa jeda setelah tanggal koleksi. Keputusan admin lama tetap tersimpan sebagai riwayat. Koreksi hasil yang bukan terakhir atau koreksi setelah kaleng fisik dikembalikan tidak otomatis mengaktifkan.
7. Pertahankan ambang enam Kosong sesuai aturan lama, periode tugas, batas wilayah/otorisasi, versi koleksi, perlindungan setoran FINAL, dan antrean offline. Jangan mengubah nilai enum internal lama dengan menukar artinya.

## 2. Urutan pelaksanaan dan gerbang

| Urutan | Fokus | Temuan |
|---|---|---|
| A | Perbaiki preflight, definisi data efektif dan fixture migrasi; tahan cutover. | 07, 10, 11, 12 |
| B | Pulihkan keamanan kepemilikan, penguncian transaksi, FINAL, dan konfirmasi fisik. | 05, 06, 08, 10 |
| C | Perbaiki kontrak hasil, koreksi online/offline, kompatibilitas payload lama, dan input manual. | 01, 02, 03, 04, 12, 13 |
| D | Perbaiki pencatatan observasi, rekap, riwayat, dan laporan gabungan. | 09, 10, 11, 12 |
| E | Perbaiki regresi antarmuka, uji lintas alur, dan siapkan rollout. | 14 serta seluruh temuan |

Fase adalah urutan integrasi, bukan izin menjalankan migrasi ke staging/produksi. Selama satu fase belum diintegrasikan, tes antar-lapisan belum membuktikan hasil akhir. Perubahan kode dan tes dapat dikerjakan paralel bila kontrak yang dipakai sudah sama dan pemilik berkas tidak bertabrakan.

**Gerbang yang tidak boleh dilewati:**

- Jangan deployment, migrasi staging/produksi, atau meminta petugas memakai APK baru selama temuan prioritas tinggi dan preflight belum ditangani.
- Jangan menghapus atau mengganti otomatis transaksi, tugas, event ledger, dokumen BA, tanda tangan, atau antrean offline yang ambigu.
- Jangan menjalankan perbaikan dengan menyembunyikan error, menerima semua konflik `offline_id`, memaksakan status, atau menyimpulkan bukti fisik yang tidak tersedia.
- Laporan eksekusi menyatakan migrasi 0025 sudah dipakai di database test lokal. Perlakukan migrasi yang sudah diterapkan sebagai immutable; jika perubahan skema diperlukan, buat migrasi lanjutan dengan nomor berikutnya setelah memeriksa journal, bukan menulis ulang migrasi yang sudah diterapkan. Pastikan ada jalur uji bersih dan jalur upgrade dari database yang telah memiliki 0025.

## 3. Langkah per temuan

### 01 — Koreksi Kosong yang masih offline meracuni batch

**Masalah:** `offlineQueue.updateNominal` mengubah nominal tetapi meninggalkan `result_outcome = KOSONG`. Batch lalu membawa Kosong dengan nominal positif dan dapat ditolak seluruhnya.

**Berkas utama:** `apps/mobile/src/services/offline/queue.ts`, `sync.ts`, `stores/useCollectionStore.ts`, `screens/HistoryScreen.tsx`; `apps/backend/src/routes/mobile/sync.ts`, `schemas.ts`.

**Penanganan:**

1. Saat koreksi lokal **belum pernah dikirim**, perbarui nominal dan hasil efektif secara atomik: Kosong + nominal positif menjadi Berisi. Jangan menambah pilihan Berisi → Kosong. Simpan perubahan queue sebelum UI menyatakan koreksi berhasil.
2. Bedakan item yang benar-benar belum pernah dikirim dari item yang **mungkin sudah diterima server tetapi ACK hilang**. Simpan penanda/status percobaan dan payload yang benar-benar dikirim secara persisten sebelum request pertama; jangan mengubah payload atau identitas operasi yang status penerimaannya belum pasti.
3. Untuk item yang mungkin sudah terkirim, selesaikan dahulu replay payload asal secara idempoten. Setelah ada ACK/ID server, kirim koreksi melalui antrean koreksi/`operation_id` yang ada. Jangan mengirim nominal baru memakai `offline_id` lama seolah-olah payload awalnya sama. Jika payload asal tidak dapat dibuktikan, simpan item sebagai **perlu diperiksa** dengan alasan yang bisa ditindaklanjuti; jangan menghapus atau membuat transaksi pengganti diam-diam.
4. Cegah satu item bermasalah menjatuhkan item valid lain: validasi lokal sebelum pengiriman dan validasi item batch secara terisolasi di server. Pertahankan error untuk envelope batch yang benar-benar tidak valid; hasil per item harus memiliki identitas dan status yang jelas. Retry/gagal permanen hanya dikenakan pada item yang benar-benar gagal, bukan seluruh batch.
5. Jaga keamanan antrean lintas proses/restart, termasuk koreksi ketika sinkronisasi sedang berlangsung. Jangan mengandalkan status jaringan saja sebagai bukti bahwa payload belum mencapai server.

**Verifikasi:** antrekan dua kaleng, koreksi Kosong pertama menjadi positif sebelum pernah dikirim; keduanya berhasil terkirim dan hanya satu koleksi efektif per tugas. Uji respons server hilang, restart sebelum ACK, koreksi saat pengiriman berlangsung, item rusak di tengah batch, dan replay: item valid lain tetap berhasil, tidak ada uang ganda, item ambigu tetap terlihat untuk diperiksa.

### 02 — Pencatatan manual insiden tidak lagi dapat menyimpan

**Masalah:** `recordManualCollection` memanggil writer tanpa kondisi fisik/hasil eksplisit, sementara writer baru mensyaratkannya. Schema manual juga tidak menyediakan hasil Kosong eksplisit.

**Berkas utama:** `apps/backend/src/services/manualCollections.ts`, `collectionSubmission.ts`, `routes/admin/incidents.ts`, `routes/admin/schemas.ts`, consumer/form input manual yang ditemukan saat implementasi.

**Penanganan:**

1. Selaraskan kontrak manual dengan hasil **Berisi** atau **Kosong**. Berisi harus berupa bilangan rupiah positif yang aman; Kosong tidak meminta nominal Rp0 dari pengguna dan disimpan sebagai nol internal.
2. Bawa kondisi fisik hanya jika catatan kertas atau pencatat benar-benar memiliki observasi yang dapat dipertanggungjawabkan. Jika tidak ada informasi, pertahankan kondisi dan provenance terakhir; jangan menandai kondisi sebagai `OBSERVED` atau mengarang Baik. Antarmuka harus menyatakan bahwa kondisi tidak tercatat bila data memang tidak ada.
3. Gunakan writer domain yang sama dengan jalur petugas, tetapi dengan sumber/provenance **manual** yang eksplisit. Pada Masa jeda, Berisi yang sah mengaktifkan dan Kosong tidak; terapkan eligibility streak sesuai status saat tindakan, bukan nilai status yang ditebak kemudian.
4. Pertahankan pemeriksaan wilayah, petugas dan assignment, periode, setoran FINAL, alasan insiden, actor admin, serta transaksi atomik koleksi + audit. Jika waktu/status historis tidak bisa dibuktikan, jangan menulis ulang keadaan sekarang secara spekulatif; tampilkan kebutuhan pemeriksaan.
5. Jangan menghilangkan kompatibilitas aman dengan input manual lama yang memang sah sebelum consumer diperbarui; tentukan batas transisi dan audit payload tanpa informasi kondisi.

**Verifikasi:** input manual Berisi dan Kosong untuk Aktif/Masa jeda, dengan dan tanpa bukti fisik; audit dan nominal benar, tidak ada provenance palsu, streak/status sesuai, dan semua kasus salah wilayah, tugas, atau FINAL ditolak tanpa transaksi parsial.

### 03 — Replay antrean lama menghasilkan konflik hash palsu

**Masalah:** sanitasi v4 menambahkan `result_outcome` ke payload lama. Hash baru kemudian berbeda dari hash yang disimpan sebelum upgrade meskipun transaksi aslinya sama.

**Berkas utama:** `apps/mobile/src/services/offline/queue.ts`, `sync.ts`; `apps/backend/src/services/collectionSubmission.ts`, `mobileSyncService.ts`, `routes/mobile/collections.ts`.

**Penanganan:**

1. Migrasikan queue dengan mempertahankan **versi kontrak/payload asal**, `offline_id`, waktu, petugas, assignment, periode, nilai, kondisi, retry dan status pengiriman. Normalisasi untuk tampilan tidak boleh diam-diam mengubah payload yang sudah atau mungkin sudah dikirim.
2. Untuk replay yang asalnya legacy, kirim kembali bentuk yang sama atau verifikasi kompatibilitas hash lama pada server. ACK kompatibilitas hanya boleh diberikan setelah identitas dan isi yang relevan terbukti setara: petugas, kaleng, assignment, waktu, nominal, kondisi, visit outcome dan hasil yang diturunkan dari payload lama.
3. Bedakan replay payload yang identik dari pemakaian `offline_id` sama untuk transaksi berbeda. Payload berbeda tetap menghasilkan konflik yang terlihat; jangan mematikan pemeriksaan hash/idempotensi.
4. Terapkan aturan yang sama pada submit tunggal dan batch. Jika item legacy tidak memiliki cukup bukti untuk membandingkan dengan transaksi server, tandai perlu diperiksa dan pertahankan data lokal.
5. Hapus kompatibilitas transisi hanya setelah versi APK/antrean lama benar-benar selesai ditangani, bukan berdasarkan asumsi tanggal cutover.

**Verifikasi:** simulasi server commit lalu respons hilang, upgrade v3 → v4, restart dan replay; hasil `ALREADY_SYNCED`, satu koleksi dan satu total. Uji payload benar-benar berbeda dengan `offline_id` sama, field legacy yang tidak tersedia, batch dan single, serta dua akun petugas.

### 04 — Koreksi nominal positif dapat mengaktifkan Masa jeda yang tidak seharusnya

**Masalah:** aktivasi diuji dari nominal baru saja, bukan dari transisi **Kosong → Berisi**; pemeriksaan hasil terbaru hanya membaca koleksi, bukan seluruh hasil penjemputan historis yang relevan.

**Berkas utama:** `apps/backend/src/services/collectionSubmission.ts`, `collectionCorrectionService.ts`, `canStateHistory.ts`, pembaca `can_visits` dan hasil tugas.

**Penanganan:**

1. Jalankan aktivasi akibat koreksi hanya bila **hasil efektif sebelum koreksi adalah Kosong**, nominal koreksi positif, hasil tersebut masih hasil penjemputan terakhir yang berlaku, dan status sekarang Masa jeda. Koreksi Berisi → Berisi tetap mengoreksi uang tanpa mengubah lifecycle.
2. Tentukan hasil terakhir menggunakan sumber koleksi versi efektif dan hasil visit historis yang dapat dikaitkan, termasuk Kosong lama. Gunakan urutan waktu kejadian yang deterministik dan tie-break yang stabil; jangan memakai waktu penerimaan koreksi untuk membuat hasil lama terlihat paling baru. Konflik historis yang tidak dapat diputuskan menjadi kebutuhan rekonsiliasi, bukan dipilih diam-diam.
3. Dalam transaksi dan urutan lock yang disepakati, cek versi/identitas koreksi, hak akses, dan setoran FINAL; insert versi koleksi; catat selisih dan audit; baru tulis event aktivasi baru jika syarat terpenuhi. Event admin Masa jeda yang lebih lama tidak dihapus atau diubah.
4. Status Nonaktif setelah fisik kembali tidak diaktifkan oleh koreksi. Replay `operation_id` identik tidak menambah uang atau event; payload koreksi yang berbeda dengan ID sama ditolak.

**Verifikasi:** Kosong terbaru → Berisi pada Masa jeda mengaktifkan, termasuk jika admin menetapkan Masa jeda setelah tanggal koleksi. Berisi → Berisi tidak mengaktifkan. Kosong lama dengan hasil koleksi **atau visit Kosong** lebih baru tidak mengaktifkan. Uji Nonaktif, FINAL, waktu sama, keterlambatan sinkron dan replay.

### 05 — Tindakan Masa jeda dapat melewati kepemilikan assignment

**Masalah:** endpoint visit dapat melanjutkan tanpa `assignment_id` dan tanpa tugas aktif milik pemanggil; pengecekan ranting saja tidak membuktikan kepemilikan tugas.

**Berkas utama:** `apps/backend/src/routes/mobile/tasks.ts`, layanan tugas/periode, `apps/mobile/src/services/offline/actionQueue.ts`, `sync.ts`.

**Penanganan:**

1. Untuk tindakan baru, wajibkan tugas/assignment aktif yang cocok dengan kaleng, periode dan petugas. Periksa kembali kepemilikan di dalam transaksi setelah lock, termasuk saat assignment ditransfer.
2. Pada payload legacy tanpa `assignment_id`, gunakan fallback hanya jika **satu** assignment aktif milik petugas yang sama pada periode yang dapat dibuktikan ditemukan. Bila tugas milik petugas lain, tidak ada assignment yang dapat dibuktikan, atau hasil ambigu, tolak dengan alasan yang jelas; jangan menutup tugas petugas lain, membuat tugas baru, atau menebak periode.
3. Pertahankan item offline yang ditolak sebagai perlu diperiksa dan sediakan informasi identitas/periode yang diperlukan bagi petugas berwenang. Jangan mengubah penolakan menjadi ACK sukses.
4. Pengembalian fisik menutup tugas yang sah sesuai aturan, bukan semua tugas secara membabi buta akibat permintaan yang kepemilikannya belum dibuktikan. Penanganan tugas lain yang memang harus ditutup oleh perubahan status dilakukan secara atomik dan dapat ditelusuri.

**Verifikasi:** petugas A tidak dapat menandai Kosong/Tidak Dikunjungi/Dikembalikan pada tugas B meskipun seranting; payload lama tanpa assignment milik A yang terbukti masih bisa direplay; tugas tidak ada atau transfer terjadi saat offline menghasilkan konflik yang terlihat tanpa perubahan status/hasil.

### 06 — Tidak Dikunjungi melewati FINAL dan hasil dapat berlomba

**Masalah:** visit tidak memakai penjaga FINAL seperti skip; assignment dibaca sebelum transaksi tanpa validasi ulang setelah lock, sehingga dua tindakan bisa menyimpan hasil bertentangan.

**Berkas utama:** `apps/backend/src/routes/mobile/tasks.ts`, `routes/mobile/collections.ts`, `services/collectionSubmission.ts`, `ppkSubmissions.ts`, `periodTaskService.ts`.

**Penanganan:**

1. Terapkan penjaga setoran FINAL yang sama untuk Tidak Dikunjungi, Dikembalikan, Kosong dan Berisi yang terkait tugas; izinkan perubahan hanya melalui mekanisme reopen setoran yang sah. Kasus force-FINAL dengan tugas ACTIVE harus tetap terlindungi.
2. Tentukan dan terapkan **satu urutan lock global** untuk kaleng, tugas/assignment dan setoran pada submit, visit, skip, transfer, reopen dan finalisasi. Periksa implementasi finalisasi dan seluruh writer sebelum mengunci urutan; jangan menambahkan lock dengan urutan terbalik yang menciptakan deadlock. Jika satu operasi mengunci banyak kaleng/tugas, urutkan identitas secara deterministik.
3. Setelah lock, baca ulang status dan kepemilikan assignment, status kaleng, hasil efektif serta status setoran dalam transaksi yang sama. Gunakan update bersyarat atau constraint sehingga hanya satu tindakan dapat menyelesaikan tugas. Tindakan yang kalah mendapat konflik yang dapat ditindaklanjuti; tidak boleh menimpa hasil pertama.
4. Tulis hasil, status, audit, event dan nominal secara atomik. Ulangi validasi yang sama di jalur batch/offline dan jalur legacy yang masih didukung.

**Verifikasi:** FINAL biasa maupun force-FINAL menolak semua mutasi tugas terkait sampai reopen sah. Dengan barrier transaksi deterministik, jalankan Kosong vs Tidak Dikunjungi, Berisi vs transfer, dan dua aksi berbeda pada tugas sama: tepat satu hasil diterima, uang dan status konsisten, tidak deadlock atau dua ACK sukses.

### 07 — Preflight Q1 selalu kosong dan Q9 tidak dapat dipakai sebelum migrasi

**Masalah:** Q1 membatasi satu baris per kaleng/periode sebelum menghitung duplikat. Q9 merujuk kolom `task_id` yang baru ada setelah migrasi 0025.

**Berkas utama:** `apps/backend/scripts/preflight-unify-tasks.sql`, `apps/backend/src/database/migrations/0025_unify_period_tasks.sql`, dokumentasi cutover.

**Penanganan:**

1. Perbaiki Q1: tentukan versi koleksi terbaru **per assignment + kaleng**, kemudian kelompokkan hasil efektif lintas segmen pada `(can_id, period_year, period_month)`. Laporkan semua kelompok dengan lebih dari satu hasil yang perlu diperiksa beserta assignment, petugas, nominal, sequence, status, waktu dan relasi setoran; jangan menyembunyikan konflik dengan `ROW_NUMBER() = 1` pada tingkat kelompok tugas.
2. Pisahkan preflight **sebelum 0025** dari pemeriksaan **sesudah 0025**, atau buat pemeriksaan keberadaan kolom yang benar sebelum memakai `task_id`. Jalankan dengan `psql` yang berhenti dan mengembalikan status gagal pada SQL error; hasil error tidak boleh dilaporkan sebagai preflight bersih.
3. Pastikan query lintas visit/koleksi membedakan `ISI` yang memang memiliki dua representasi untuk satu kejadian dari dua hasil yang bertentangan berdasarkan relasi/identitas yang dapat dibuktikan. Kasus tidak pasti masuk rekonsiliasi. Periksa pula bukti fisik pengembalian, assignment tanpa relasi dan konsistensi pelaku.
4. Buat fixture konflik nyata, versi koreksi pada satu assignment, transfer sah `REASSIGNED`, satu visit `ISI` + collection, hasil ganda lintas assignment, visit tanpa assignment, pending return dan data FINAL. Preflight tetap read-only dan mengeluarkan daftar yang dapat ditindaklanjuti.
5. Gate cutover harus memeriksa hasil preflight **dan** hasil rekonsiliasi; migrasi 0025 tidak boleh dianggap aman hanya karena constraint berhasil dibuat. Tidak ada penghapusan/pemilihan pemenang otomatis.

**Verifikasi:** fixture dua hasil efektif menghasilkan temuan Q1; beberapa versi sah satu koleksi dan transfer tanpa hasil ganda tidak menjadi konflik palsu. Preflight pra-migrasi berjalan tanpa mengakses kolom baru; pemeriksaan pasca-migrasi menemukan `task_id` yang hilang. Bukti menunjukkan tidak ada baris yang berubah.

### 08 — Proposal admin dapat melewati konfirmasi fisik pengembalian

**Masalah:** `can-proposals` dapat menyetujui tujuan `DIKEMBALIKAN` tanpa konfirmasi fisik yang sudah diwajibkan pada perubahan kaleng langsung.

**Berkas utama:** `apps/backend/src/routes/admin/canProposals.ts`, `services/conditionProposalService.ts`, `routes/admin/cans.ts`, form persetujuan proposal yang relevan.

**Penanganan:**

1. Pusatkan invariant pada service/domain yang melakukan transisi Nonaktif: setiap jalur admin, termasuk persetujuan proposal, perubahan langsung, soft-delete dan bulk, mensyaratkan pernyataan eksplisit bahwa fisik telah kembali. Backend tidak boleh bergantung pada penyembunyian tombol saja.
2. Untuk proposal yang sudah telanjur pending tanpa konfirmasi, jangan hapus atau setujui otomatis. Saat persetujuan, minta konfirmasi fisik dan alasan yang dapat diaudit; tanpa itu kembalikan error yang menjelaskan tindakan yang diperlukan.
3. Catat aktor, alasan dan bukti konfirmasi pada audit/ledger. Jangan menyamakan konfirmasi petugas bahwa barang telah kembali dari donatur dengan penerimaan admin yang memang peristiwa terpisah.
4. Migrasikan consumer/form terkait dengan pesan yang konsisten; tolak atau tangani klien lama secara eksplisit selama transisi, tanpa otomatis menyimpulkan fisik kembali.

**Verifikasi:** semua jalur admin tanpa konfirmasi ditolak dan tidak menutup tugas; proposal dengan konfirmasi sah berhasil sekali dengan audit; batal, lintas wilayah dan replay tidak mengubah status; penerimaan admin tetap terpisah.

### 09 — Observasi Kosong tanpa perubahan dihitung sebagai perubahan kondisi

**Masalah:** event observasi fisik yang nilainya sama ditulis pada `can_state_history`, lalu rekap Overview menghitung setiap `physical_condition` yang tidak null sebagai perubahan.

**Berkas utama:** `apps/backend/src/services/collectionSubmission.ts`, `canStateHistory.ts`, `overviewCanChangeSummary.ts`, komponen/tes Overview terkait.

**Penanganan:**

1. Pisahkan makna **observasi** dari **perubahan nilai**. Pertahankan bukti observasi dan provenance `OBSERVED` untuk replay/snapshot, tetapi rekap perubahan kondisi hanya menghitung perbedaan nilai fisik yang benar-benar terjadi.
2. Tangani event yang sudah ditulis dengan `source_type = COLLECTION` dan `reason_code = RESULT_KOSONG` sebagai observasi tanpa perubahan sebagaimana writer saat ini menghasilkannya. Jangan memfilter semua event COLLECTION atau semua hasil Kosong: Baik → Rusak pada Kosong tetap merupakan perubahan yang sah.
3. Jika memakai field/jenis event baru, migrasikan secara terarah dan pertahankan `effective_at`, `can_version`, actor dan relasi sumber. Jika memakai filter sumber/alasan, pastikan replay tetap memakai observasi untuk provenance dan bahwa nilai null/legacy tidak terbuang keliru. Jangan menghapus ledger atau memalsukan perubahan lama.
4. Snapshot status/kondisi dan rekap perubahan tetap dua kontrak berbeda; perhitungan rekap memakai periode tugas, bukan tanggal sinkronisasi.

**Verifikasi:** Baik → Baik pada Kosong menyimpan observasi tetapi rekap perubahan fisik = 0; Baik → Rusak = 1; perubahan lalu observasi sama tetap 1 dengan kategori terakhir benar. Uji snapshot provenance, data lama, resubmit dan event offline terlambat.

### 10 — Pengembalian oleh admin menutup tugas tanpa hasil tertaut

**Masalah:** perubahan status oleh admin menutup assignment sebagai `COMPLETED`, tetapi tidak menyimpan hubungan tugas ke hasil pengembalian admin; target tidak memiliki salah satu hasil yang dapat dihitung dan dapat tampak sebagai keberhasilan petugas.

**Berkas utama:** `apps/backend/src/services/assignmentLifecycleService.ts`, `periodTaskService.ts`, `canService.ts`, `conditionProposalService.ts`, `productivityService.ts`, `overviewService.ts`; skema/migrasi lanjutan bila diperlukan.

**Penanganan:**

1. Simpan alasan penutupan **pengembalian oleh admin**, actor, waktu dan relasi stabil ke event pengembalian/status untuk setiap tugas yang ditutup. Gunakan representasi yang dapat menghubungkan satu peristiwa admin dengan beberapa tugas periode berbeda bila itu terjadi; jangan membuat `can_visits` palsu yang mengatasnamakan petugas.
2. Tulis konfirmasi fisik, event status dan penutupan assignment dalam transaksi yang sama. Pertahankan status fisik Nonaktif serta alur penerimaan admin yang memang terpisah.
3. Dalam laporan target, klasifikasikan hasil sebagai **Dikembalikan oleh admin** pada tugas yang berkaitan; untuk produktivitas, jangan menambah keberhasilan petugas yang tidak melakukan tindakan. Jangan mengubah hasil tugas yang telah selesai.
4. Untuk penutupan historis, hubungkan hanya bila sumber, waktu, kaleng dan tugas dapat dibuktikan secara unik. Data yang tidak pasti masuk rekonsiliasi/penanda belum lengkap, bukan otomatis diklaim sebagai pengembalian oleh petugas atau admin.

**Verifikasi:** satu tugas terbuka ditarik admin → target 1, Dikembalikan 1, pendapatan 0, keberhasilan petugas tidak bertambah, actor/alasan dapat ditelusuri. Uji beberapa periode terbuka, tugas selesai, penolakan konfirmasi, rollback transaksi dan historis tanpa bukti.

### 11 — Laporan Kosong dan target historis berbeda antarpermukaan

**Masalah:** laporan koleksi mengabaikan visit Kosong lama dan memakai distinct kaleng pada rentang bulan; produktivitas dapat menghitung visit tanpa tugas; beberapa target menghitung baris assignment, bukan tugas logis.

**Berkas utama:** `apps/backend/src/services/collectionReportService.ts`, `productivityService.ts`, `overviewService.ts`, `regionCardService.ts`, `assignmentWorkQueueService.ts`; statistik mobile, laporan/ekspor web dan kontrak terkait.

**Penanganan:**

1. Definisikan satu proyeksi hasil efektif **per tugas logis dan periode** yang menggabungkan koleksi terbaru, Kosong visit lama yang terhubung, pengembalian sah, Tidak Dijemput dan tugas terbuka. Terapkan secara selaras pada konsumen laporan, tanpa menambah pemisahan Aktif/Masa jeda.
2. Hitung target berdasarkan identitas tugas logis, bukan jumlah segmen assignment. Kecualikan `REASSIGNED` sebagai target tambahan dan jangan menghitung versi koreksi atau `visit ISI` + collection dua kali. Kelompok historis dengan dua hasil efektif yang bertentangan harus direkonsiliasi/ditandai, bukan diselesaikan hanya dengan `DISTINCT`.
3. Untuk rentang beberapa periode, hitung satu hasil per tugas/periode: kaleng yang sama Kosong pada Januari dan Februari menyumbang dua hasil. Jangan memakai `count(distinct can_id)` ketika ukuran yang ditampilkan adalah jumlah tugas; bila ada ukuran yang memang jumlah kaleng unik lintas rentang, pertahankan sebagai metrik terpisah dengan label yang jujur.
4. Visit tanpa assignment/tugas yang dapat dibuktikan tetap tampil sebagai aktivitas historis dengan periode yang tersimpan, tetapi tidak menambah target atau hasil target. Tandai data parsial/ambigu agar nol tidak diartikan sebagai lengkap.
5. Selaraskan status, filter, pagination, scope akses dan periode pada produktivitas, laporan, kartu wilayah, overview, dashboard mobile serta ekspor. Jangan mengubah snapshot keadaan kaleng, total uang, BA FINAL atau dokumen yang sudah ditandatangani.

**Verifikasi:** fixture berisi transfer, dua periode untuk kaleng sama, Kosong koleksi dan visit lama, visit tanpa assignment, versi koreksi, `ISI` ganda secara representasi, pengembalian admin dan konflik historis. Untuk data lengkap, `target = berisi + kosong + dikembalikan + tidak dijemput + belum selesai`; angka di seluruh permukaan dan uang versi efektif konsisten.

### 12 — Kosong historis dari visit belum dapat dikoreksi

**Masalah:** hasil Kosong lama yang hanya tersimpan di `can_visits` tampil sebagai tindakan, bukan koleksi yang dapat memakai koreksi nominal, sekalipun assignment asalnya mungkin dapat dibuktikan.

**Berkas utama:** `apps/backend/src/routes/mobile/tasks.ts`, `routes/mobile/collections.ts`, `services/collectionCorrectionService.ts`, `collectionSubmission.ts`; `apps/mobile/src/screens/HistoryScreen.tsx` dan komponen detail riwayat; skema relasi/provenance bila diperlukan.

**Penanganan:**

1. Sediakan akses ke **koreksi nominal yang sama**, bukan tombol Jemput Sekarang atau editor hasil umum, untuk `can_visits.KOSONG` historis yang memiliki relasi unik dan konsisten ke assignment, kaleng, petugas dan periode. Periksa hak akses serta setoran FINAL sebelum mengizinkan tindakan.
2. Karena koreksi koleksi saat ini memerlukan collection asal, buat adaptasi terkontrol yang mempertahankan ID/source visit dan menghasilkan relasi stabil ke rantai versi koleksi. Bila memerlukan baris dasar teknis nominal nol, baris itu harus tertaut eksplisit ke bukti visit Kosong asli, mempertahankan waktu/periode/aktor asli, tidak mengarang observasi fisik dan tidak menghasilkan pemasukan. Versi koreksi positif dibuat melalui mekanisme immutable yang sama; operasi dan relasi harus idempoten dan atomik.
3. Hasil proyeksi/riwayat menghitung visit asal dan rantai koleksi sebagai **satu** hasil. Jangan menambahkan Kosong lama ke streak enam; koreksi positif yang berlaku menjadi pemutus streak sesuai aturan. Jangan mengubah dokumen setoran FINAL atau membuat assignment fiktif.
4. Jika assignment tidak ada, berbeda petugas, ada hasil lain yang bertentangan, atau periode/asal tidak dapat dibuktikan, jangan menawarkan koreksi seolah-olah pasti berhasil. Tampilkan alasan dan jalur rekonsiliasi berwenang; simpan sumber asli. Setelah bukti diselesaikan, jalankan alur yang sama.
5. Dokumentasikan penanganan data historis dan batasnya; jangan mengklaim seluruh item lama dapat dikoreksi jika bukti tidak tersedia.

**Verifikasi:** visit Kosong historis dengan assignment valid → koreksi positif menghasilkan satu tugas, satu hasil Berisi, satu nominal, jejak asli utuh dan idempotensi saat replay. Uji visit tanpa assignment, relasi bertentangan, FINAL, koreksi yang bukan hasil terbaru dan kaleng sudah Nonaktif; tidak ada data atau uang fiktif.

### 13 — Kontrak API Kosong masih mewajibkan nominal nol

**Masalah:** rencana menyatakan request baru untuk Kosong tidak membawa nominal, sedangkan schema sekarang mewajibkan angka dan aplikasi mengirim `0`. Laporan juga menyatakan server menolak nominal Kosong, padahal nominal nol diterima.

**Berkas utama:** `apps/backend/src/routes/mobile/schemas.ts`, `routes/mobile/collections.ts`, `routes/mobile/sync.ts`, `services/mobileSyncService.ts`; `apps/mobile/src/services/offline/queue.ts`, `sync.ts`, `screens/CollectionScreen.tsx`; `packages/shared-types/src/index.ts`.

**Penanganan:**

1. Definisikan kontrak baru yang eksplisit: `BERISI` wajib nominal bilangan bulat positif; `KOSONG` tidak memerlukan nominal dan server menetapkan nol internal. Tolak nominal positif pada Kosong, nilai negatif dan payload yang saling bertentangan.
2. Atur kompatibilitas berdasarkan versi/capability kontrak yang dapat dibuktikan. APK/queue lama—termasuk versi yang mengirim `result_outcome = KOSONG` bersama `nominal = 0`—tetap diterima selama masa transisi dan dinormalisasi tanpa mengubah payload/idempotensi asal. Jangan memutus antrean yang belum selesai dengan langsung melarang bentuk lama.
3. Selaraskan tipe, schema single/batch, writer, serialisasi offline, respons riwayat dan dokumentasi API. Periksa bahwa koreksi pending pada temuan 01 dan replay hash pada temuan 03 memakai kontrak yang sama.
4. Setelah seluruh consumer/antrean lama aman, hapus adapter transisi sesuai rencana rollout. Tetapkan batas transisi yang dapat diverifikasi, bukan fallback tanpa akhir.
5. Koreksi laporan eksekusi setelah implementasi terbukti: bedakan **input petugas**, **payload transisi**, dan **representasi internal Rp0**.

**Verifikasi:** request baru Kosong tanpa nominal berhasil, Berisi tanpa/nominal nol ditolak, Kosong dengan nominal positif ditolak; request lama Kosong + 0 dan replay tanpa `result_outcome` bekerja sesuai kontrak lama, tanpa double-submit atau perubahan hash palsu.

### 14 — Menu pengurutan tugas memakai panjang daftar yang basi

**Masalah:** `showReorderMenu` membaca daftar terbaru dari store untuk indeks, tetapi menggunakan `tasks.length` dari closure lama untuk memutuskan tombol **Turunkan**.

**Berkas utama:** `apps/mobile/src/screens/TasksScreen.tsx` dan tes layar tugas.

**Penanganan:**

1. Gunakan snapshot daftar yang sama untuk menghitung indeks dan batas atas/bawah; jangan mencampur state store terbaru dengan closure render lama.
2. Pastikan urutan pribadi tetap disimpan berdasarkan ID yang benar ketika daftar berubah setelah fetch, penyelesaian tugas, sinkronisasi atau pencarian. Jangan mengubah aturan urut yang tidak terkait.
3. Verifikasi menu pada kartu pertama, tengah, terakhir, daftar satu item dan setelah jumlah tugas berubah.

**Verifikasi:** setelah daftar awal kosong dimuat lalu terisi, tombol Turunkan muncul untuk tugas yang bukan terakhir dan benar-benar memindahkan urutan; tombol tidak muncul untuk item terakhir dan urutan bertahan setelah refresh sesuai perilaku yang berlaku.

## 4. Strategi pengujian lintas temuan

### 4.1 Prioritas tes

- **Domain/backend:** hasil eksplisit; koreksi Kosong vs Berisi lama/terbaru; visit historis; enam Kosong; status fisik; pengembalian admin/petugas; hak akses assignment; FINAL; replay ID; dan audit/ledger.
- **Konkurensi:** gunakan barrier/latch pada database test untuk membuat dua transaksi benar-benar bertemu. Uji tindakan ganda, transfer vs submit dan finalisasi vs tindakan. Jangan mengandalkan timing `sleep` sebagai satu-satunya bukti.
- **Offline/mobile:** payload sebelum dan sesudah upgrade, respons hilang, restart, koreksi sebelum/selama/setelah pengiriman, batch dengan item cacat, sinkronisasi akun berbeda, riwayat dan koreksi Kosong kedua status.
- **Migrasi/data:** fixture versi koleksi, transfer, duplikasi hasil, visit tanpa assignment, pending return, event observasi dan setoran FINAL. Uji jalur database baru serta upgrade dari 0025; pastikan preflight sendiri read-only.
- **Laporan:** satu data sumber yang sama diuji di produktivitas, laporan, overview, kartu wilayah, statistik mobile dan ekspor; bandingkan definisi masing-masing tanpa mengubah total finansial atau snapshot yang kontraknya berbeda.
- **UI nyata:** pada emulator/perangkat, periksa layar tugas, scan, input nominal, kondisi Kosong, konfirmasi Dikembalikan, Tidak Dikunjungi, koreksi dan status antrean; pada browser, periksa admin/proposal, riwayat serta laporan. Uji ukuran kecil, keyboard, fokus dan label aksesibilitas. Jika runtime tidak tersedia, catat keterbatasan tanpa menyatakan verifikasi visual lulus.

### 4.2 Perintah setelah implementasi

Gunakan database test terisolasi dan nama tes aktual yang ada atau ditambahkan; jangan mengarah ke data pengguna. Jalankan tes yang mencakup perubahan, lalu typecheck terkait:

```bash
pnpm --filter lazisnu-backend typecheck
pnpm --filter lazisnu-collector-app typecheck
pnpm --filter web typecheck
pnpm --filter lazisnu-backend db:check-orphans
```

Tambahkan perintah tes backend/mobile/web yang tepat setelah berkas regresi dibuat. Laporkan keluaran aktual dan setiap keterbatasan; jangan mengganti tes yang gagal dengan assertion lebih sempit atau menyatakan lulus berdasarkan laporan lama. Suite penuh hanya dijalankan jika diperlukan untuk integrasi atau diminta, dengan memperhatikan catatan order-dependence pada laporan eksekusi.

## 5. Preflight, rekonsiliasi dan rollout aman

1. **Sebelum migrasi:** validasi skrip preflight yang telah diperbaiki pada fixture terisolasi. Pada salinan staging yang pengguna izinkan dan dengan akses read-only, catat konflik tugas/hasil, relasi visit, pending return, assignment/petugas dan baseline uang per periode/PPK/BA. Jangan menganggap hasil Q1 lama sebagai bukti bersih.
2. **Rekonsiliasi:** untuk setiap konflik, tampilkan sumber dan pelaku, tentukan penanganan oleh pihak berwenang dan simpan audit. Hentikan cutover untuk kasus yang belum jelas. Jangan menghapus transaksi atau memilih pemenang dari ID/sequence tanpa konteks.
3. **Uji migrasi:** lakukan pada database test dan salinan staging yang diizinkan, termasuk upgrade dari 0025. Verifikasi journal, constraints, relasi source visit/tugas/penutupan admin, provenance, integritas history dan hasil preflight pasca-migrasi.
4. **Kompatibilitas:** uji APK lama dan baru serta queue yang dibuat sebelum upgrade, termasuk request yang commit tetapi ACK hilang. Catat versi kontrak yang masih didukung dan cara mengidentifikasi/drain antrean; data yang tidak dapat disinkronkan tetap terlihat untuk penyelesaian.
5. **Perbandingan:** cocokkan target logis, hasil efektif, visit belum tertaut, pending return, nominal terbaru per tugas dan total BA/setoran sebelum/sesudah. Perbedaan akibat definisi hitungan yang disetujui harus dijelaskan; perubahan uang atau dokumen FINAL yang tidak sah menghentikan rollout.
6. **Cutover:** setelah persetujuan terpisah, lakukan write-pause/drain scheduler, backend lama/baru, admin dan batch sync, atau gunakan protokol dual-write yang sudah dibuktikan setara. Aktifkan writer/reader baru hanya setelah migrasi dan rekonsiliasi berhasil.
7. **Rollback:** sebelum writer baru menerima transaksi, kembali hanya jika database kompatibel. Setelah writer baru menerima data, jangan langsung menghidupkan writer lama; utamakan forward-fix. Rollback memerlukan pause, drain, konversi/rekonsiliasi yang diuji dan bukti bahwa antrean, ledger dan keuangan tetap konsisten.

## 6. Kriteria selesai dan pelaporan

- Semua temuan **01–14** ditangani, masing-masing memiliki hasil pengujian yang membuktikan perilaku konsumen, dan tidak ada konflik terbuka yang disembunyikan.
- Hasil Kosong, koreksi nominal, tugas logis, pengembalian dan status mengikuti keputusan §1; alur lama yang masih didukung tetap aman dan dapat ditelusuri.
- Skenario offline, respons hilang, batch campuran, ownership, FINAL dan transaksi bersamaan tidak menyebabkan transaksi ganda, pengubahan status salah, atau kehilangan data.
- Preflight yang benar, migrasi uji, rekonsiliasi dan laporan lintas permukaan memenuhi aturan; transaksi uang dan dokumen FINAL tidak berubah tanpa mekanisme yang sah.
- Pengujian visual dan APK lama dilaksanakan atau secara eksplisit dinyatakan belum terbukti. Perubahan kode, data, preflight staging, migrasi dan deployment dicatat terpisah; jangan menandai tahap operasional selesai hanya karena tes unit lulus.
