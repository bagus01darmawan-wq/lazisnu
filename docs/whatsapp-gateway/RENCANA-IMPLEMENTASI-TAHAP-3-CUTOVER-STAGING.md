# Rencana Implementasi Tahap 3 — Cutover Worker ke Gateway di Staging

Tanggal: 4 Desember 2026

Dokumen induk: [`RENCANA-INTEGRASI-MONITORING-STAGING.md`](./RENCANA-INTEGRASI-MONITORING-STAGING.md)

Prasyarat: [Tahap 1 — audit lokal](./RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md) dan [Tahap 2 — persiapan staging](./RENCANA-IMPLEMENTASI-TAHAP-2-PERSIAPAN-STAGING.md) selesai, ditinjau, serta disetujui.

**Berikutnya:** jika worker staging sehat dan idle setelah cutover, tahap lanjutan adalah [Tahap 4 — uji end-to-end](./RENCANA-IMPLEMENTASI-TAHAP-4-UJI-END-TO-END.md), yang memiliki persetujuan pengiriman terpisah. [Tahap 5 — gangguan dan rollback](./RENCANA-IMPLEMENTASI-TAHAP-5-GANGGUAN-ROLLBACK.md) baru dilakukan sesudah hasil uji Tahap 4 ditinjau.

> Tahap ini merujuk urutan rollout setelah persiapan infrastruktur: mengalihkan worker staging ke gateway tanpa mengubah produksi. Ini rencana, bukan izin untuk menjalankan cutover.

## Tujuan

Mengaktifkan jalur pengiriman backend → BullMQ worker → gateway pada staging secara terkontrol, sambil mencegah job lama/duplikat atau worker dengan konfigurasi berbeda mengirim pesan tanpa pemeriksaan.

Cutover ini menyiapkan jalur untuk uji end-to-end berikutnya. Pengiriman pesan nyata hanya dilakukan pada tahap uji terpisah, dengan persetujuan eksplisit dan penerima staging yang dikendalikan pengguna.

## Gerbang sebelum cutover

Jangan mulai sampai semua kondisi ini terpenuhi:

- Audit tahap 1 menyatakan kontrak, ID idempoten, status, otorisasi, dan migrasi konsisten.
- Tahap 2 membuktikan topologi staging, volume, akses rahasia, healthcheck, direktori, lifecycle container, serta pemisahan dari produksi.
- Ada persetujuan eksplisit untuk perubahan staging pada waktu yang disepakati; tidak ada izin tersirat untuk VM/produksi.
- Nomor dan pemetaan gateway adalah milik akun uji staging yang disetujui, bukan sesi PoC atau produksi.
- Akses administrasi gateway sudah disetujui dan tidak membuka dashboard loopback ke jaringan publik.
- Artefak backend, worker, dan gateway serta versi konfigurasi sudah dipatok; rollback ke konfigurasi sebelumnya tersedia.
- Tim mengetahui bahwa gateway menerima dan menyimpan tugas secara terpisah dari BullMQ. Tugas yang sudah diterima gateway tidak otomatis dikembalikan ke antrean backend saat rollback.

Jika salah satu syarat belum terpenuhi, hentikan di persiapan; jangan mengaktifkan worker.

## Perilaku konfigurasi yang harus dikendalikan

Konfigurasi backend saat ini memvalidasi `WA_GATEWAY_QUEUE_URL` dan
`WA_GATEWAY_QUEUE_TOKEN` sebagai pasangan:

- Jika keduanya tersedia dan valid, worker menyerahkan tugas ke gateway.
- Jika hanya salah satu tersedia, validasi konfigurasi menolak startup; ini bukan fallback aman.
- Jika keduanya tidak diatur, worker memakai provider lama.

Karena itu, URL dan token harus dipasang sebagai pasangan dan diverifikasi tanpa mencetak nilainya. Menghapus keduanya saat rollback akan mengembalikan worker ke provider lama; jangan lakukan jika ada job yang status pengirimannya belum pasti, karena dapat memicu pengiriman ganda.

Overlay Compose saat ini mengisi URL pada backend dan worker. Perubahan itu adalah cutover aktif, bukan sekadar pemeriksaan konektivitas. Jangan menjalankan overlay tersebut sebelum job dan worker diperiksa.

Gateway juga dapat mulai memproses tugas yang sudah tersimpan saat servicenya aktif kembali. API saat ini tidak menyediakan sakelar jeda global yang terpisah dari lifecycle service; pembatalan tersedia per tugas dan tidak boleh diasumsikan menghentikan pengiriman yang sedang berjalan. Sebelum ada job yang diterima, runbook harus menentukan cara menahan penerimaan serta cara mempertahankan antrean tanpa memulai ulang pemrosesan yang belum disetujui.

## Rencana pelaksanaan

1. **Tetapkan jendela dan batas pengiriman.** Pilih satu ranting uji, nomor penerima yang dikendalikan pengguna, waktu cutover, operator, dan kanal pemantauan. Pastikan tidak ada proses staging lain yang bisa membuat notifikasi uji atau job otomatis selama pemeliharaan.
2. **Inventarisasi antrean sebelum mengubah worker.** Catat jumlah job BullMQ `waiting`, `active`, `delayed`, `failed`, dan `completed`, identitas job yang relevan, serta replica worker aktif. Periksa juga antrean gateway dan status service. Jangan menyalin nomor, isi pesan, token, atau kredensial ke log/chat. Bila ada job aktif/tertunda yang asal atau hasilnya tidak jelas, tahan cutover sampai semuanya diklasifikasikan.
3. **Hentikan semua worker staging secara tertib.** Pastikan tidak ada replica worker lama yang tetap memakai provider lama saat worker baru memakai gateway. Tunggu pemrosesan aktif selesai atau tandai hasilnya belum pasti; jangan menghapus atau meretry job massal. API backend dapat tetap berjalan bila diperlukan, tetapi jangan buat event yang menghasilkan notifikasi selama jeda ini.
4. **Pastikan database siap.** Verifikasi backup dan status migrasi `0025_whatsapp_gateway_receipts.sql`. Jika belum diterapkan, jadwalkan dan terapkan migrasi aditif sebelum backend baru dijalankan, melalui prosedur migrasi staging yang disetujui. Jika migrasi gagal atau skema tidak cocok, jangan lanjutkan versi backend baru.
5. **Pastikan gateway siap sebelum worker.** Jalankan gateway staging dari image yang disetujui, dengan socket eksperimental hanya diaktifkan setelah persetujuan, kredensial staging, direktori privat, dan nomor uji yang dipetakan. Pastikan gateway `healthy`, direktori mengembalikan ID ranting yang tepat, dan sesi uji berstatus terhubung. Jangan memakai endpoint submit job pada langkah ini.
6. **Pasang konfigurasi backend dan worker dalam keadaan worker tetap berhenti.** Atur URL internal dan pasangan token gateway pada backend serta semua konfigurasi worker yang akan dijalankan. Pastikan directory token terpisah. Verifikasi presence, format, dan kesamaan token yang memang harus sama tanpa menampilkan secret. Pastikan URL lama/provider lama tidak berubah diam-diam dan tidak ada konfigurasi parsial.
7. **Mulai backend versi yang sesuai, lalu validasi tanpa membuat job.** Periksa startup, health, pembacaan log, status gateway, dan indikator `stale` pada kondisi yang sesuai. Pastikan belum ada job yang masuk ke antrean gateway. Jika health, directory, DB, atau pemetaan ranting gagal, hentikan sebelum worker dinyalakan.
8. **Selesaikan cutover dalam keadaan worker siap tetapi tanpa backlog.** Pastikan seluruh replica worker menggunakan versi dan konfigurasi yang sama. Tidak boleh ada job `waiting`, `active`, `delayed`, atau job gagal yang masih mungkin di-retry tanpa klasifikasi dan keputusan eksplisit. Jika syarat ini terpenuhi, mulai worker dalam keadaan idle; jangan membuat job uji pada tahap cutover.
9. **Serah-terimakan ke tahap uji end-to-end.** Catat versi image, konfigurasi nonrahasia, jumlah job awal/akhir, sesi dan ranting uji, status health, serta operator. Jangan membuat notifikasi uji sebagai bagian cutover ini; tahap berikutnya memerlukan persetujuan terpisah untuk satu pesan backend-originated.

## Kondisi berhenti

Hentikan cutover dan pertahankan worker dalam keadaan berhenti bila:

- Ada worker lama yang belum berhenti atau replica memakai konfigurasi berbeda.
- Ada job aktif/tertunda yang tidak dapat dipastikan pernah dikirim atau belum dikirim.
- Migrasi, backup, volume, token, direktori, status nomor, atau konektivitas tidak cocok.
- Gateway atau backend mengembalikan status tidak sehat; direktori/branch ID tidak sesuai.
- Ada risiko jalur jaringan, credential, atau volume menyentuh produksi/PoC.
- Dashboard admin hanya bisa diakses dengan membuka bind loopback secara publik.

Jangan mengatasi kondisi berhenti dengan pairing ulang, menghapus data antrean, mengganti `request_id`, atau meretry seluruh job.

## Rollback

### Belum ada job yang diserahkan ke gateway

1. Biarkan worker berhenti.
2. Kembalikan backend dan worker ke artefak serta konfigurasi staging sebelumnya.
3. Hapus pasangan konfigurasi gateway dari backend/worker sebagai satu perubahan terkontrol.
4. Hentikan service gateway tanpa menghapus volume sesi/antrean.
5. Verifikasi provider lama, migrasi aditif, dan log tetap konsisten sebelum worker lama dijalankan kembali.

### Ada job yang mungkin sudah diterima gateway

1. Hentikan semua worker agar tidak ada retry/provider fallback otomatis.
2. Cocokkan setiap BullMQ job dengan `request_id` stabil dan status antrean gateway.
3. Simpan bukti status `submitted`, receipt, atau hasil `unknown`; pertahankan volume gateway dan antrean backend. Jangan memulai ulang gateway hanya untuk pemeriksaan jika antreannya mungkin masih mengirim tugas.
4. Jangan kirim ulang ke provider lama atau gateway sampai hasil setiap job yang belum pasti ditinjau dan tindakan berikutnya disetujui. Pembatalan per tugas bukan bukti bahwa pengiriman aktif sudah berhenti.
5. Setelah klasifikasi selesai, lakukan rollback konfigurasi. Mulai worker lama hanya jika antreannya tidak lagi berisi job yang dapat terkirim ulang tanpa keputusan; bila job ambigu tidak dapat diisolasi dengan cara yang sudah dibuktikan, pertahankan worker berhenti.

## Hasil dan kriteria selesai

Cutover selesai bila:

- Semua worker aktif memakai konfigurasi gateway staging yang sama.
- Backend memakai migrasi yang kompatibel dan dapat membaca status gateway.
- Tidak ada job tak dikenal yang tertinggal atau terkirim tanpa klasifikasi.
- Gateway dan backend terisolasi dari produksi, nomor uji tetap pada pemetaan yang disetujui, dan volume persisten.
- Tidak ada pesan yang dikirim sebagai bagian cutover; pengiriman end-to-end menunggu persetujuan tahap uji berikutnya.
- Runbook rollback sudah dapat dijalankan tanpa menghapus antrean/sesi atau mengirim ulang hasil yang belum pasti.

## Status kalibrasi — 5 Desember 2026

Deploy staging #210 dan #212 menjalankan overlay final, backend serta worker memakai pasangan URL/token gateway, dan probe deploy melaporkan `gateway_queue=ok` dari kedua consumer. Jadi **cutover secara konfigurasi sudah berjalan**. Yang belum ada adalah bukti tertulis inventaris BullMQ/gateway sebelum cutover, klasifikasi backlog, dan serah-terima ke Tahap 4. Kriteria “tidak ada job tak dikenal” belum dapat dinyatakan terpenuhi hanya dari log deploy. Rincian: [STATUS-KALIBRASI-2026-12-05.md](./STATUS-KALIBRASI-2026-12-05.md).

**Pembaruan 11 Desember 2026.** Deploy overlay dan probe staging tetap berjalan sampai `91e4b49`. [GW-13](../HASIL-VERIFIKASI-GW-13-2026-12-10.md) mencatat bukti alur normal Tahap 4. Inventaris baca-saja [GW-14](RUNBOOK-GW-14-STAGING.md) bertanggal 10 Desember dan melengkapi bukti operasi setelah cutover. Inventaris awal dan latihan rollback stack aktif tetap memiliki cakupan terpisah.
