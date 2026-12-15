# Rencana Implementasi Tahap 4 — Uji End-to-End Backend ke WA Monitor

Tanggal: 4 Desember 2026

Dokumen induk: [`RENCANA-INTEGRASI-MONITORING-STAGING.md`](./RENCANA-INTEGRASI-MONITORING-STAGING.md)

Prasyarat: [Tahap 1 — audit lokal](./RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md), [Tahap 2 — persiapan staging](./RENCANA-IMPLEMENTASI-TAHAP-2-PERSIAPAN-STAGING.md), dan [Tahap 3 — cutover staging](./RENCANA-IMPLEMENTASI-TAHAP-3-CUTOVER-STAGING.md) selesai dan disetujui.

**Berikutnya:** simpan hasil uji ini sebagai baseline untuk [Tahap 5 — gangguan dan rollback](./RENCANA-IMPLEMENTASI-TAHAP-5-GANGGUAN-ROLLBACK.md). Hanya setelah Tahap 5 lulus, jalur kapasitas pada [Tahap 6](./RENCANA-IMPLEMENTASI-TAHAP-6-SKALA-DAN-OTP.md#jalur-a--perluasan-kapasitas-notifikasi-penjemputan) dapat dimulai. Uji satu pesan ini tidak meluluskan kapasitas atau OTP.

> Dokumen ini merencanakan satu uji nyata di staging. Ini bukan izin untuk menjalankannya, membuat data koleksi, atau mengirim pesan. Minta persetujuan eksplisit sebelum uji.

## Tujuan

Membuktikan bahwa satu notifikasi penjemputan yang dibuat melalui alur backend normal dapat ditelusuri sebagai satu job BullMQ, satu permintaan gateway, satu baris log backend, dan satu indikator WA Monitor yang mengikuti receipt yang benar-benar terlihat.

Uji ini melanjutkan bukti bahwa status receipt gateway langsung sudah berfungsi. Uji ini **tidak** mengulang pesan dari dashboard gateway dan tidak memakai koneksi WhatsApp palsu.

## Batas uji

- Staging saja; jangan menggunakan VM/produksi, sesi PoC, atau nomor milik pihak yang tidak menyetujui uji.
- Satu peristiwa bisnis dan paling banyak satu pesan ke penerima uji yang dikendalikan pengguna.
- Gunakan jalur backend yang biasa memicu notifikasi. Jangan memanggil endpoint submit gateway secara langsung, menyisipkan job langsung ke Redis, atau membuat baris database lewat SQL untuk mensimulasikan peristiwa bisnis.
- Siapkan data uji penjemputan yang disetujui dan jelas sebagai data staging; jangan mengubah data keuangan/operasional nyata. Jika staging tidak menyediakan alur data uji yang aman, hentikan dan siapkan fixture bisnis melalui prosedur yang disetujui terlebih dahulu.
- Jangan mengirim ulang jika respons, job, atau status belum pasti. Refresh WA Monitor hanya membaca status; jangan menekan aksi pengiriman ulang.
- Jangan meminta pembacaan pesan berulang. Penerima membuka pesan paling banyak sekali jika pengujian status `read` memang disetujui.
- Catat bukti tanpa nomor telepon, isi pesan, token, kredensial, JID, atau payload mentah.

## Gerbang sebelum mengirim

Pastikan seluruh hal berikut:

1. Migrasi `0025_whatsapp_gateway_receipts.sql` sudah diterapkan dengan prosedur staging yang disetujui dan backend memakai versi yang kompatibel.
2. Gateway dan seluruh worker staging sehat; semua replica worker menggunakan konfigurasi gateway yang sama.
3. Antrean backend tidak memiliki job lama/tertunda yang dapat ikut dikirim. Job gagal atau hasil tidak pasti sudah diklasifikasikan; tidak ada retry massal.
4. Antrean gateway tidak memiliki tugas tertunda yang bukan bagian dari uji ini.
5. Ranting, pemetaan nomor staging, penerima uji, isi pesan, operator, jendela waktu, dan orang yang mengamati perangkat penerima sudah disetujui.
6. `WA_GATEWAY_QUEUE_URL` dan `WA_GATEWAY_QUEUE_TOKEN` terpasang sebagai pasangan pada backend/worker; token direktori tetap terpisah. Nilai rahasia tidak dicetak atau dicatat.
7. Ada cara membaca log backend, status BullMQ, daftar tugas gateway, `/admin/wa/logs`, dan halaman WA Monitor dengan otorisasi yang sesuai.
8. Jalur rollback siap dan orang yang berwenang untuk menghentikan uji dapat dihubungi.

Jika ada ketidaksesuaian antrean, health, ranting, nomor, atau akses, jangan membuat peristiwa uji.

## Prosedur uji

1. **Rekam baseline nonrahasia.** Catat waktu, versi backend/worker/gateway, kode ranting uji, jumlah job BullMQ per status, jumlah tugas gateway terkait, serta jumlah log terbaru. Jangan merekam nomor atau isi pesan.
2. **Siapkan tampilan pengamatan.** Buka WA Monitor dengan akun yang hanya berwenang melihat ranting uji. Pastikan halaman/filter awal jelas dan tidak ada pesan atau job baru akibat membuka atau refresh halaman.
3. **Picu satu peristiwa melalui backend.** Operator yang disetujui menjalankan alur staging normal untuk satu data uji. Jangan memanggil worker atau gateway secara langsung.
4. **Cocokkan identitas dan keunikan.** Periksa bahwa:
   - Satu peristiwa menghasilkan satu job BullMQ yang diharapkan.
   - Backend membuat satu baris `notifications` dengan `gatewayBranchId` yang benar, `gatewayRequestId` stabil, dan hash payload.
   - Worker menyerahkan request ke ranting gateway yang sama dengan ID tersebut.
   - Gateway hanya memiliki satu job untuk `request_id` itu; retry boleh terjadi, tetapi tidak boleh membuat tugas kedua atau memakai isi berbeda.
5. **Bedakan submit dari receipt.** Respons gateway `202` dan hasil worker `QUEUED` hanya membuktikan tugas diterima gateway. Jangan menandainya sebagai diterima penerima. Catat status antrean gateway dan attempt tanpa mengirim ulang.
6. **Amati status dan receipt nyata.** Tunggu gateway memproses tugas. Periksa tahap `server`/submitted, lalu `delivered` jika receipt itu terlihat. Jika penerima menyetujui, ia dapat membuka pesan sekali untuk mengamati `read`. Tidak adanya receipt tidak membuktikan pesan belum sampai; biarkan status tetap belum diketahui/stale sesuai bukti.
7. **Periksa backend dan UI.** Muat ulang atau biarkan WA Monitor memperbarui daftar, tanpa membuat job baru. Pastikan status dan waktu pemeriksaan mencerminkan API, label tidak melebih-lebihkan bukti, status tidak mundur, dan log lama tetap ditampilkan sebagai tidak terhubung ke gateway.
8. **Tutup uji.** Catat jumlah job/log/tugas sebelum dan sesudah, hubungan ID yang sudah disamarkan atau dibatasi aksesnya, receipt yang benar-benar terlihat, dan perbedaan yang ditemukan. Pastikan tidak ada retry atau job lain yang tertinggal tanpa pemilik keputusan.

## Kondisi berhenti dan penanganan hasil tidak pasti

Hentikan pemicu uji dan jangan mengirim ulang jika:

- Lebih dari satu peristiwa, baris log, atau `request_id` muncul.
- Branch ID, isi/hash payload, nomor pengirim, atau penerima tidak sesuai persetujuan.
- Gateway memberi `409`, `503`, timeout, hasil `unknown`, atau respons hilang setelah kemungkinan menerima tugas.
- Worker lama/provider sebelumnya masih hidup, atau ada job backlog ikut terproses.
- Pesan tiba tetapi receipt belum muncul, status gateway/backend tidak cocok, atau API menandai data stale.
- Log/UI terlihat melintasi batas ranting atau menampilkan data rahasia.

Untuk hasil yang belum pasti, hentikan worker baru agar tidak mencoba provider lain secara otomatis, pertahankan antrean dan volume gateway, cocokkan job BullMQ dengan request ID gateway, dan minta keputusan operator sebelum tindakan berikutnya. Jangan menjalankan rollback yang membuat job yang sama diproses ulang oleh provider lama.

## Kriteria lulus

- Satu peristiwa backend dapat ditelusuri ke satu job BullMQ, satu `request_id` gateway, dan satu baris log yang sesuai.
- Tidak ada job gateway kedua untuk request ID itu; retry memakai identitas dan payload yang sama.
- API dan WA Monitor menampilkan status sesuai bukti. `202`/`QUEUED` tidak disamakan dengan delivered/read.
- Jika receipt `delivered` atau `read` tidak terlihat, indikator menyatakan ketidakpastian secara jujur dan tidak mengklaim status tersebut.
- Refresh halaman tidak membuat pesan/job baru dan batas akses ranting tetap terjaga.
- Semua job selesai atau diklasifikasikan; tidak ada pengiriman ulang akibat hasil yang belum pasti.

Satu uji ini hanya membuktikan jalur staging untuk satu pesan. Uji tersebut tidak membuktikan kapasitas 15–20 ranting, failover seluruh kondisi, OTP, atau kesiapan produksi.

## Status kalibrasi — 5 Desember 2026

Pada 5 Desember, Tahap 4 **belum dijalankan**. Tidak ada bukti satu peristiwa penjemputan backend yang menghasilkan satu job BullMQ, satu `request_id` gateway, satu baris `notifications`, receipt nyata, dan indikator WA Monitor. Probe pada log deploy hanya membuktikan kesehatan dan autentikasi layanan; tidak membuktikan pesan diterima penerima. Gerbang Tahap 4 tetap memerlukan persetujuan pengiriman terpisah. Rincian: [STATUS-KALIBRASI-2026-12-05.md](./STATUS-KALIBRASI-2026-12-05.md).

### Pembaruan pencocokan — 7 Desember 2026

Catatan 5 Desember tertinggal terhadap laporan uji staging praktis 4–5 Desember 2026: satu penjemputan melalui service backend dengan pemanggilan notifikasi terpisah berhasil ditelusuri ke satu job, satu baris log, receipt `delivered` pada gateway/API WA Monitor, dan konfirmasi penerima. Status Tahap 4 dengan demikian **sebagian** (service-level), bukan belum sama sekali dan bukan lulus penuh — alur normal aplikasi dan pemeriksaan visual UI belum terbukti. Rincian dan batasnya: [STATUS-KALIBRASI-2026-12-05.md](./STATUS-KALIBRASI-2026-12-05.md) bagian pembaruan 7 Desember 2026. Jangan mengulang pesan yang sama hanya untuk menyamakan catatan; gerbang pengiriman apa pun tetap memerlukan persetujuan terpisah.

### Pembaruan status — 11 Desember 2026

[GW-13](../HASIL-VERIFIKASI-GW-13-2026-12-10.md)
membuktikan alur normal dari endpoint sync mobile staging sampai receipt
`delivered` dan respons WA Monitor API. Pemeriksaan visual di browser
masih terbuka. Tindak lanjut konfirmasi commit sudah ter-deploy.
