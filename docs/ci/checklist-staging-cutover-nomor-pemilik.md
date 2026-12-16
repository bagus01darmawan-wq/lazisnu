# Checklist persiapan uji cutover nomor pemilik di staging

**Status saat rancangan awal: DRAFT — implementasi awal sudah di-deploy ke staging, tetapi checklist ini dan pengamanan cutover/rollback belum selesai.** Jangan menganggap deployment tersebut memenuhi semua gerbang di bawah. Dokumen ini bukan instruksi otomatis atau persetujuan lock/deploy berikutnya, dan tidak menyatakan staging aman untuk produksi. Staging berbagi host dengan produksi sehingga perubahan nginx, Docker network atau konfigurasi bersama memerlukan tinjauan dampak produksi dan persetujuan eksplisit. Rujuk `rancangan-cutover-rollback-nomor-pemilik.md` dan rencana induk di Obsidian.

Pada 29 November 2026 pengguna menyetujui deployment awal staging. Commit `ef1102a` dan pemisahan tag staging `3daa4fa` telah dikirim; CI, Security, dan Deploy staging [run 46240504234](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/46240504234) sukses, sedangkan deploy produksi dilewati. Backend/worker memakai `backend:staging`, API health 200, web 200 setelah redirect. Audit data staging 28 November belum diulang sebelum deploy ini; tidak ada lock, freeze, perubahan grant atau penghapusan antrean. Uji langsung pengguna, provider staging, backup/restore, dan rollback aktual belum selesai.

> **Status 11 Desember 2026.** Cutover staging selesai lewat PR #239 dan #240, termasuk migrasi `0030`. Checklist ini merekam rancangan pengamanan fase kompatibilitas dua kolom. Status hasil dan keputusan promosi ada di [GW-19](../whatsapp-gateway/PENJAJAKAN-OWNER-WHATSAPP-GW-19.md#status-cutover--11-desember-2026).

## Tanggung jawab dan persetujuan

- [ ] Catat penanggung jawab operasi, peninjau independen, kontak pemilik, awal/akhir jendela maintenance, kriteria berhenti dan komunikasi. Pemilik menyatakan penguncian tabel dapat diterima saat tidak ada aktivitas petugas; konfirmasi ulang keadaan dan durasi tepat sebelum uji.
- [ ] Konfirmasi persetujuan eksplisit **lingkungan staging**, cakupan audit baca-saja, pemasangan dan pelepasan pembatasan, lock, deployment/rollback dan akses yang diperlukan. Persetujuan audit baca-saja sebelumnya bukan persetujuan aktivitas tersebut. Tidak memeriksa/mengubah produksi tanpa izin terpisah.
- [ ] Identifikasi database/Redis/host staging secara independen tanpa mencetak URL, password atau data pribadi. Tolak bila identitas, hak akses atau pemisahan lingkungan tidak pasti. Pastikan backup dan uji restore terisolasi telah dibuktikan; jangan salin data ke Obsidian/log.

## Gerbang STOP — harus terpenuhi sebelum lock atau deploy

- [ ] Inventarisasi semua penulis/pembaca: browser, API internal server web, backend, worker, akses langsung DB, integrasi dan skrip. Verifikasi versi image lama/baru melalui digest dan asal build; tag `latest` bukan identitas immutable. Staging teramati memakai image tanpa label revision.
- [ ] Rancang dan uji pembatasan independen dari koneksi DB dan versi backend yang mencegah **semua** penulis lama; cek bypass internal, host dan query langsung. Snippet nginx repo hanya prototipe ingress dan tidak cukup. Jangan mengubah konfigurasi bersama sebelum review dan izin. Uji perilaku restart/failure fail-closed.
- [ ] Tentukan cara mengosongkan atau menolak request tertunda dan membuktikan seluruh transaksi penulis sebelumnya selesai; tidak cukup melihat tidak ada petugas. Jangan hapus antrean offline atau job WhatsApp. Catat dampak pada transaksi, kondisi dan worker dan putuskan apa yang tetap diproses.
- [ ] Pilih endpoint direct PostgreSQL khusus staging, bukan transaction pooler; uji hak akses minimal dan lock dari sesi eksklusif, durasi aman, batas waktu, pemantauan server-side dan alarm. Siapkan penanggung jawab yang memegang sesi dan prosedur abort saat koneksi hilang. Jangan menonaktifkan batas DB tanpa persetujuan. Tidak ada cara fail-closed yang terbukti hanya dengan lock tabel.
- [ ] Susun skenario staging yang realistis: staging CI di repo melakukan `compose down/up`, bukan blue-green produksi. Tetapkan image lama yang dapat dipulihkan, image baru immutable dan worker yang cocok; verifikasi kebijakan otomatisasi agar tidak ada deploy bersamaan dan rollback tidak membuka penulisan. Jangan asumsikan workflow staging dapat men-deploy commit tertentu atau rollback otomatis tanpa pembuktian.
- [ ] Buat prosedur uji yang menggunakan akun dan fixture sintetis berwenang. Tentukan kapan dan bagaimana pemeriksaan API dilakukan tanpa bypass pembatasan; jangan memberi pengecualian tulis pada sistem yang mungkin juga dipakai versi lama.
- [ ] Konfirmasi kondisi alamat dan nomor bermasalah, kompatibilitas APK/cache, backup/restore dan snapshot pesan sesuai rencana induk. Jika belum teruji, batasi klaim dan minta keputusan rilis terkait.

## Urutan yang harus diuji setelah seluruh gerbang disetujui

1. Aktifkan pembatasan seluruh jalur tulis dan pastikan fail-closed; hentikan request baru, drain proses sebelumnya, verifikasi tidak ada penulis atau transaksi tertahan yang dapat berjalan saat pembatasan dibuka. Jangan hapus job.
2. Pada sesi direct staging yang khusus, peroleh lock tabel yang telah diuji dan verifikasi lock **benar-benar terpegang**, bukan sedang menunggu. Pemantauan koneksi dan lock harus tetap berjalan. Lock SHARE menahan seluruh perubahan `cans`, termasuk update status dan insert, sehingga durasi harus pendek dan terkendali.
3. Dari koneksi read-only terpisah, identifikasi DB lalu jalankan hanya audit agregat yang disetujui: total, perbedaan teks/null, placeholder dan konflik sesuai rencana induk. Untuk rollback versi lama, gunakan gerbang konservatif **nol perbedaan teks/null**. Hasil berbeda/ambigu: STOP, tidak menyalin kolom otomatis. Audit read-only staging historis tidak menggantikan audit ini.
4. Setelah mempertimbangkan apakah deploy/migrasi/health check membutuhkan akses ke tabel yang dikunci, jalankan skenario terisolasi sesuai alur yang sudah diuji. Jika proses membutuhkan write ke `cans` atau DDL yang tertahan, **STOP**, jangan memaksa atau menunggu tanpa batas. Kedua kolom harus tetap ada; tidak ada penghapusan kolom pada fase ini.
5. Verifikasi berdasarkan bukti: versi image, akses yang diblokir, kesesuaian kolom, alias, laporan, tugas/scan, dan job yang sudah ada. Jika lock membuat uji tulis mustahil, lakukan tes tulis di lingkungan terisolasi terpisah atau hanya setelah penulis lama tidak dapat menulis dan prosedur pelepasan disetujui. Bedakan provider tiruan dari pesan nyata.
6. Simulasikan rollback ke image lama dengan pembatasan masih aktif. Pastikan worker yang semestinya aktif, penulis lama tetap tidak bisa menulis, dan kesesuaian kedua kolom tetap memenuhi gerbang. Bila gagal atau tidak ada image lama yang dapat dipastikan, STOP. Uji lock failure seperti koneksi terputus dan pembatasan independen harus tetap menahan penulisan; ini belum dibuktikan.
7. Hanya setelah tidak ada penulis lama, request tertahan telah ditangani, verifikasi selesai dan penanggung jawab menyetujui: lepaskan lock, periksa ulang data dan kesehatan, lalu lepaskan pembatasan sesuai prosedur. Jika rollback ke versi lama diperlukan lagi, pasang pembatasan dan lakukan drain/audit sebelum menghidupkannya. Catat ringkasan agregat tanpa nomor pribadi.

## Pemeriksaan metadata hak database staging — 29 November 2026

Dengan izin pengguna, konfigurasi koneksi backend dan worker staging cocok dengan project ref staging yang terdokumentasi dan memiliki fingerprint identitas yang sama; ini bukan bukti hak semua konsumen. Metadata katalog diperiksa melalui transaksi `READ ONLY`, tanpa membaca baris `cans` dan tanpa perubahan grant. **Akun yang tersedia bukan akun read-only:** hasil menunjukkan role backend memiliki hak luas; transaksi read-only membatasi operasi pada pemeriksaan ini, bukan berarti akun itu least privilege.

- Role backend yang dipakai saat pemeriksaan merupakan **pemilik langsung** `public.cans`, bukan superuser, tetapi memiliki CREATEROLE dan BYPASSRLS; RLS tabel tidak aktif. Hak INSERT/UPDATE/DELETE/TRUNCATE dan TRIGGER tersedia, termasuk UPDATE kedua kolom nomor.
- Dari katalog terlihat 10 role login, 2 berpotensi memiliki hak tulis tabel/kolom, 2 anggota role pemilik, dan 1 superuser. Angka ini adalah inventaris potensial hak, **bukan** bukti role-role itu sedang dipakai atau daftar lengkap jalur efektif (`SET ROLE`, koneksi eksternal dan fungsi lain masih perlu ditinjau).
- Tidak ditemukan grant tulis eksplisit kepada PUBLIC pada tabel atau kolom `cans`; tidak ditemukan fungsi SECURITY DEFINER pada schema `public`. Tidak berarti tidak ada bypass dari schema lain atau mekanisme administratif.
- Backend dan worker sama-sama memiliki konfigurasi URL staging yang cocok; hak worker sebagai role runtime belum ditanyakan langsung, meskipun fingerprint koneksi yang diperiksa sama. Hasil merupakan keadaan saat audit, bukan jaminan masa depan.

**Keputusan gerbang:** jangan mengandalkan `REVOKE` dari role aplikasi untuk membekukan staging. Sebagai pemilik tabel, role memiliki kontrol atas objek/haknya; sekadar mencabut grant dari role itu tidak membatasi kemampuan administratifnya secara memadai. Uji lokal sebelumnya memakai role non-pemilik dan tidak mewakili staging. Jangan mengubah owner atau grant sebagai jalan pintas: perlu desain pemisahan role/kontrol lain, uji migrasi/deploy dan persetujuan terpisah. Belum ada akses produksi, penguncian, atau perubahan DB.

## Kondisi berhenti / abort

Lock atau monitor hilang, DB/lingkungan tidak pasti, penulis tidak terinventarisasi, pembatasan bisa dilewati, transaksi/worker tertahan tidak terkendali, audit berbeda, probe gagal, rollback tidak tersedia, atau ada dampak produksi: **jangan lanjutkan switch / jangan buka pembatasan**, eskalasi. Kunci tabel yang terlepas tidak bisa diasumsikan masih melindungi data. Setelah insiden, periksa nilai dan transaksi dengan prosedur terotorisasi; jangan menyalin atau menghapus data secara otomatis.

## Bukti lokal yang tersedia

- Uji PostgreSQL sementara `ownerTableLock.integration.test.ts`: 3 tes lulus. SELECT biasa tetap berjalan; penulisan lama/baru/status dan insert tertahan; lock menunggu penulis sebelumnya; saat koneksi pengunci diputus, penulis yang menunggu dapat berjalan. Ini membuktikan risiko **fail-open**, bukan kesiapan staging.
- Prototipe nginx hanya diuji pada nginx lokal/backend tiruan. Belum dipasang dan belum diuji menutup akses internal/DB.
- Tes `ownerPrivilegeFreeze.integration.test.ts` pada role sintetis lulus: pencabutan grant dari satu role tidak cukup jika masih ada grant role grup; setelah kedua sumber fixture dicabut, pembatasan bertahan saat sesi lock terputus. Keanggotaan lain, grant kolom, owner/superuser, fungsi SECURITY DEFINER, transaksi yang sudah berjalan dan pemulihan grant staging belum diuji atau diverifikasi.
- Tes `ownerRoleSeparation.integration.test.ts` lokal lulus untuk satu tabel: role runtime non-pemilik tidak dapat menulis atau memulihkan hak setelah freeze, dan dapat menulis kembali setelah hak fixture dipulihkan. Ini belum menguji seluruh skema, migrator, pooler atau rollback perubahan role pada staging.
- Belum ada uji backup/restore, cutover image staging, rollback aktual, failover controller atau pengujian APK offline pada tahap ini.
