# Rencana Implementasi Tahap 5 — Uji Gangguan dan Rollback Staging

Tanggal: 4 Desember 2026

Dokumen induk: [`RENCANA-INTEGRASI-MONITORING-STAGING.md`](./RENCANA-INTEGRASI-MONITORING-STAGING.md)

Prasyarat: [Tahap 1 — audit lokal](./RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md), [Tahap 2 — persiapan staging](./RENCANA-IMPLEMENTASI-TAHAP-2-PERSIAPAN-STAGING.md), [Tahap 3 — cutover staging](./RENCANA-IMPLEMENTASI-TAHAP-3-CUTOVER-STAGING.md), dan [Tahap 4 — uji end-to-end](./RENCANA-IMPLEMENTASI-TAHAP-4-UJI-END-TO-END.md) selesai serta ditinjau.

**Berikutnya:** bila Tahap 5 lulus, jalur perluasan kapasitas berlanjut ke [Tahap 6A](./RENCANA-IMPLEMENTASI-TAHAP-6-SKALA-DAN-OTP.md#jalur-a--perluasan-kapasitas-notifikasi-penjemputan). Jalur OTP di Tahap 6B terpisah dan memiliki gerbang keamanan sendiri.

> Ini rencana validasi khusus staging, bukan izin untuk memutus layanan atau melakukan rollback. Perlu persetujuan eksplisit dan jendela pemeliharaan. Tidak ada uji pada produksi.

## Tujuan

Pastikan WA Monitor menyatakan ketidaktersediaan gateway dengan jujur, mempertahankan status terakhir, pulih setelah gateway tersedia kembali, dan tidak memicu pengiriman ulang. Rehearsal rollback harus mempertahankan job yang hasilnya belum pasti serta antrean/kredensial gateway.

Tahap ini memakai pesan dari uji tahap 4 yang statusnya sudah diketahui. **Tidak membuat pesan baru dan tidak memakai koneksi WhatsApp palsu.**

## Gerbang sebelum uji

Jangan mulai kecuali:

- Tahap 4 menghasilkan satu job yang dapat dicocokkan dengan log backend dan status gateway.
- Job BullMQ uji sudah selesai; tidak ada worker attempt yang aktif, retry, atau tertunda.
- Antrean gateway tidak memiliki job yang sedang dikirim atau perlu dilanjutkan. Status `unknown` atau aktivitas yang belum jelas menghalangi pemutusan gateway.
- Volume sesi/antrean gateway dan database staging terlindungi sesuai prosedur backup.
- Seluruh replica worker staging dapat dijeda; tidak ada worker lama yang memakai provider sebelumnya.
- Operator, jendela pemeliharaan, kanal pemantauan, dan kriteria penghentian disetujui.
- Data staging tetap terisolasi dari produksi/PoC dan semua tindakan dapat dihentikan tanpa menghapus data.

Jika satu kondisi belum terpenuhi, batasi pemeriksaan pada review kode/runbook; jangan memutus gateway.

## Skenario dan prosedur

### A. Refresh tanpa pengiriman ulang

1. Catat jumlah job BullMQ, job gateway, log notifikasi, status receipt, dan `gatewayCheckedAt` untuk pesan tahap 4.
2. Refresh WA Monitor beberapa kali atau tunggu refresh otomatis.
3. Pastikan tidak ada job, request ID, log notifikasi, atau pesan baru yang tercipta; hanya pemeriksaan status yang berjalan.
4. Pastikan status yang lebih kuat (`read`, `delivered`, atau `server`) tidak mundur akibat pembaruan yang terlambat.

**Lulus:** jumlah entitas pengiriman tidak berubah; status UI tetap cocok dengan status API/database.

### B. Gateway tidak tersedia saat status dibaca

1. Pastikan antrean gateway idle dan tidak ada pesan yang sedang diproses. Jeda worker serta penciptaan event notifikasi baru.
2. Dengan persetujuan operator, hentikan sementara container gateway staging atau isolasikan jalur backend → gateway. Jangan menghapus volume dan jangan mengubah route produksi.
3. Buka/refresh WA Monitor pada log uji yang sudah ada.
4. Pastikan backend mempertahankan status terakhir, mengisi `stale`/waktu pemeriksaan sesuai kontrak, dan UI menunjukkan bahwa status terbaru tidak tersedia. Status tidak boleh berubah menjadi `failed`, `delivered`, atau `read` tanpa bukti baru.
5. Jangan submit job baru selama gateway tidak tersedia.
6. Pulihkan jalur/container gateway staging sesuai urutan yang disetujui. Pastikan service sehat, lalu refresh log yang sama.
7. Pastikan status kembali segar dari gateway dan antrean/job lama tidak memulai pengiriman baru.

**Lulus:** indikator outage bersifat stale, bukan klaim hasil; setelah pemulihan, status yang sama menjadi segar tanpa pesan baru.

### C. Pembatasan akses ranting

1. Gunakan akun staging dengan peran yang berbeda dan log uji tahap 4 yang sama.
2. Pastikan akun ranting hanya dapat melihat log rantingnya; akun tanpa cakupan yang sesuai tidak boleh membaca log atau status ranting lain.
3. Verifikasi bahwa permintaan backend ke gateway hanya dibuat untuk ranting pada hasil query yang telah diotorisasi.

**Lulus:** tidak ada data atau status lintas-ranting yang terlihat. Jangan membuat log uji lintas-ranting tambahan hanya untuk skenario ini.

### D. Rehearsal rollback tanpa job yang belum pasti

1. Jeda semua worker. Pastikan job uji telah terminal, tidak aktif, dan tidak menunggu retry; pastikan gateway tidak sedang mengirim.
2. Tinjau rollback konfigurasi backend/worker ke artefak staging sebelumnya. Jangan menghapus kolom migrasi aditif, file, antrean, atau volume.
3. Pulihkan konfigurasi lama dalam keadaan worker tetap berhenti. Pastikan pasangan `WA_GATEWAY_QUEUE_URL`/`WA_GATEWAY_QUEUE_TOKEN` dikembalikan sebagai satu kesatuan; jangan mulai provider lama jika ada job yang masih dapat diproses ulang.
4. Verifikasi health backend, status log yang tersimpan, dan ketiadaan job/pesan baru tanpa memicu notifikasi baru.
5. Jika staging perlu kembali ke gateway, lakukan cutover ulang hanya melalui gerbang tahap 3, bukan dengan menyalakan worker secara ad hoc.

**Lulus:** rollback/configuration rehearsal tidak menghapus bukti atau memproses ulang job uji.

## Hasil tidak pasti dan larangan otomatis

Jika ada timeout, gateway status `unknown`, worker yang tertinggal, atau job yang mungkin sudah diterima gateway:

- Jangan menguji rollback dengan menyalakan provider lama; worker dapat mengirim ulang pesan yang sama.
- Jeda semua worker dan jangan restart gateway bila ada risiko antrean tertunda langsung diproses ulang.
- Pertahankan database, Redis, volume antrean, dan volume sesi untuk rekonsiliasi.
- Cocokkan job BullMQ dengan `gatewayRequestId` dan status gateway secara terbatas; jangan log nomor, isi, token, atau payload.
- Minta keputusan operator sebelum retry, pembatalan, atau pengalihan provider.

API saat ini tidak mempunyai sakelar jeda antrean gateway global yang terpisah dari lifecycle service. Pembatalan per job tidak membuktikan bahwa pengiriman aktif telah berhenti. Jika cara menahan job belum dibuktikan, hentikan skenario dan jangan restart gateway/worker hanya untuk melihat status.

## Yang tidak diuji pada tahap ini

- Tidak ada pesan baru atau pembacaan ulang.
- Tidak menguji forced timeout setelah gateway menerima payload, karena hal itu dapat menimbulkan pengiriman ganda.
- Tidak menguji perpindahan ke Fonnte/provider lama dengan job aktif.
- Tidak menguji failover nomor dengan memutus nomor utama.
- Tidak membuktikan OTP, kapasitas 15–20 ranting, atau kesiapan produksi.

Kasus yang dikecualikan tersebut memerlukan rencana, isolasi, dan persetujuan tersendiri bila suatu saat diperlukan.

## Kriteria selesai

- Refresh halaman tidak membuat pengiriman atau job baru.
- Saat gateway tidak dapat dibaca, status terakhir dipertahankan dan diberi tanda stale; tidak ada klaim receipt tanpa bukti.
- Setelah gateway pulih, status log yang sama menjadi segar tanpa pesan baru.
- Batas otorisasi ranting tetap berlaku.
- Rollback rehearsal menjaga migrasi, antrean, log, dan volume; tidak mengalihkan job tak pasti ke provider lama.
- Temuan, waktu gangguan/pemulihan, versi artefak, dan keterbatasan dicatat tanpa data rahasia.

## Status kalibrasi — 5 Desember 2026

Pada 5 Desember, Tahap 5 **belum dijalankan**. Workflow staging kini memberi tag image rollback sebelum pull/build, tetapi rehearsal rollback, uji gateway tidak tersedia, pemulihan status stale, dan jaminan tidak ada pengiriman ulang belum dibuktikan. Rincian historis: [STATUS-KALIBRASI-2026-12-05.md](./STATUS-KALIBRASI-2026-12-05.md).

**Pembaruan 10 Desember — sebagian, belum lulus live.** Tahap 4 sudah
punya bukti normal API [GW-13](../HASIL-VERIFIKASI-GW-13-2026-12-10.md).
Audit baca-saja staging, perlindungan kredensial, uji stale/pemulihan lokal,
restore sintetis, dan uji baca format oleh sumber gateway sebelumnya
dicatat di [runbook GW-14](RUNBOOK-GW-14-STAGING.md). Uji staging yang
memutus layanan, memutar token, atau mengubah/restore data tetap perlu
persetujuan terpisah sesuai gerbang.

**Pembaruan 11 Desember 2026.** Dukungan token scoped dan diagnostik
GW-14 sudah ter-deploy. [Status runbook](RUNBOOK-GW-14-STAGING.md#status-penutupan)
mencatat uji terisolasi yang lulus dan sisa verifikasi akun/browser,
rollback stack aktif, serta backup/restore lintas DB, Redis, dan gateway.
