# Checklist uji nyata antrean di dashboard gateway

Ini panduan uji operator, bukan hasil verifikasi. Uji dashboard ini tidak
membuktikan alur penjemputan backend → gateway → WA Monitor; untuk cakupan
itu lihat [GW-13](../HASIL-VERIFIKASI-GW-13-2026-12-10.md).

## Sebelum mulai

- Gunakan lingkungan uji yang disetujui, bukan produksi. Siapkan ranting uji,
  nomor utama dan cadangan yang sudah tertaut, serta penerima uji yang berbeda
  dari kedua pengirim. Pastikan tidak ada job lain yang dapat ikut terkirim
  saat koneksi dipulihkan. Untuk staging, ikuti [runbook GW-14](RUNBOOK-GW-14-STAGING.md).
- Operator membuka dashboard melalui akses resmi dan melakukan kirim sendiri.
  Jangan cantumkan nomor, isi pesan, OTP, kode pairing, token, ID sesi, atau
  tangkapan layar yang memuat data tersebut dalam laporan.
- Gunakan **Antrean pesan uji**, bukan formulir kirim langsung. Pilih
  **Pesan biasa**, tentukan masa berlaku, lalu klik **Masukkan ke antrean**
  sekali untuk setiap skenario. Bedakan pesan baru yang memang direncanakan
  dari percobaan ulang atas pesan yang hasilnya belum diketahui.

## Skenario

| Skenario | Tindakan dan hasil yang dicari |
| --- | --- |
| Pengiriman normal | Mulai saat kedua nomor terhubung. Kirim satu pesan uji. Periksa status di dashboard dan konfirmasi pesan tiba dari nomor utama pada perangkat penerima. |
| Failover, slot tetap | Gunakan **Putuskan sementara nomor utama**, lalu antrekan pesan baru. Periksa bahwa cadangan mengirim tanpa menukar slot. Setelah **Sambung kembali nomor utama** dan statusnya terhubung, periksa pesan baru kembali memakai utama. |
| Pembatalan | Putuskan kedua sambungan uji. Antrekan pesan, klik **Batalkan** sebelum ada percobaan, lalu sambungkan kembali. Status harus tetap **Dibatalkan** dan pesan tidak tiba. Pembatalan tidak menarik pesan yang sudah dikirim. |
| Kedaluwarsa | Dengan kedua sambungan uji masih terputus, buat job terpisah. Tunggu **Kedaluwarsa** sebelum menyambung kembali. Periksa tidak ada percobaan kirim baru untuk job itu. |
| Menunggu dan pulih setelah restart | Hanya dengan persetujuan dan tanpa kiriman sedang berjalan atau belum pasti. Catat status job yang menunggu, restart sesuai runbook, lalu periksa job yang sama masih tercatat dan amati pemulihannya. Jika sambungan sebelumnya dihentikan secara manual, pulihkan secara eksplisit; restart bukan pengganti perintah sambung kembali. Masa berlaku harus cukup untuk restart dan jeda antrean. |

Jika kedua pengirim habis, job dapat menunggu perubahan koneksi yang relevan
dan jeda minimal lima menit; pemulihan koneksi tidak menjamin kirim seketika.
Untuk uji kedaluwarsa, pilih masa berlaku yang sesuai dengan skenario, bukan
sekadar menunggu tanpa memeriksa status job.

## Mencatat hasil

Catat skenario, versi, urutan status, slot pengirim, serta hasil pengamatan
penerima secara terpisah. Job diterima antrean belum berarti terkirim.
**Permintaan kirim selesai** belum berarti diterima; receipt
`server`, `delivered`, dan `read` serta konfirmasi langsung penerima adalah
bukti yang berbeda. Jika hasil **belum diketahui**, jangan mengulang manual
atau menambah job pengganti; periksa status dan ikuti runbook. Checklist
ini tidak membuktikan seluruh jalur retry, hasil terlambat, atau kapasitas.

Pulihkan keadaan sambungan uji yang disetujui setelah selesai. Jangan mengubah
pemetaan, menghapus data sesi, atau melakukan logout sebagai bagian dari uji.
