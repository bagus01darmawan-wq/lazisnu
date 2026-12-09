# Hasil verifikasi GW-13 — 10 Desember 2026

**Cakupan:** bukti alur staging dari aplikasi sampai WA Monitor (Tahap 4),
melanjutkan bukti parsial 5 Desember 2026 pada
`HASIL-UJI-STAGING-GATEWAY-PRAKTIS.md` §7–§8 (koleksi dibuat lewat service,
notifikasi dipanggil terpisah). Verifikasi ini membuktikan **alur normal
API** — penjemputan masuk lewat endpoint sync mobile dan notifikasi dibuat
oleh jalur aplikasi itu sendiri, tanpa panggilan service terpisah.

## Metode

Atas persetujuan pemilik (satu pesan uji baru):

1. Assignment uji periode 2027-01 dibuat untuk petugas dan kaleng uji yang
   sama dengan bukti 5 Desember (ranting PNG-01), karena assignment
   Desember 2026 kaleng itu sudah selesai dipakai.
2. Token petugas diterbitkan di dalam container backend staging (JWT
   server-side; tanpa sandi dan tanpa OTP WhatsApp).
3. Satu penjemputan nominal Rp1.000 dikirim ke
   `POST /v1/mobile/collections/batch` (offline sync) dengan
   `physical_condition: BAIK`. Nomor penerima adalah nomor terkendali pada
   file rahasia VM yang diisi pemilik; kesamaannya dengan nomor pemilik
   kaleng diverifikasi sebagai boolean tanpa mencetak nomor.
4. Rantai diperiksa bertahap: baris `collections`, antrean BullMQ, job
   gateway, receipt, baris `notifications`, dan respons
   `GET /v1/admin/wa/logs` (pembacaan Monitor yang menyimpan status
   terbaru).

## Hasil rantai (koleksi uji kedua)

- Sync API menjawab `COMPLETED` dengan server_id baru; baris koleksi
  benar-benar tersimpan (`COMPLETED`, assignment ikut `COMPLETED`).
- Worker mengambil job BullMQ dan menyerahkan job ke gateway; job pertama
  kali `waiting_event` karena sesi pengirim berstatus `failed` setelah
  container gateway dibuat ulang. Sesi terpetakan disambungkan kembali
  lewat API admin gateway (`connect` → `connected` dalam hitungan detik).
- Job gateway kemudian `submitted` dengan receipt **`delivered`**
  (1 percobaan).
- Pembacaan WA Monitor sesudahnya menjawab `SENT` / `delivered` /
  `stale=false` dan menyimpannya ke database (`gateway_delivery_status =
  delivered`). Ini persis indikator yang dirender halaman web.

Dengan ini rantai normal aplikasi → WA Monitor terbukti di staging untuk
jalur sync mobile. Jalur online (`POST /mobile/collections`) memakai
pemanggilan notifikasi yang sama setelah submit, tetapi tidak diuji kirim
terpisah pada sesi ini.

## Anomali yang diamati (perlu tindak lanjut terpisah)

Percobaan sync pertama menjawab `COMPLETED`, tetapi transaksi koleksinya
rollback: baris koleksi dan assignment tidak tersimpan, job worker
berkali-kali gagal pada insert notifikasi karena foreign key koleksi
tidak ada, dan gateway tidak pernah menerima request tersebut
(terverifikasi dari daftar job gateway). Penyebab rollback tidak
terbentuk dari log yang tersedia; waktu kejadian berdekatan dengan
pembuatan ulang container staging. Pengulangan dengan `offline_id` yang
sama berhasil dan tersimpan permanen.

Risikonya nyata bila terulang: API menjawab sukses padahal penjemputan
tidak tersimpan, dan rekonsiliasi GW-04 tidak dapat memulihkannya karena
koleksinya sendiri yang hilang. Ini dicatat sebagai temuan lanjutan
terpisah di luar penutupan GW-13; penyebabnya belum ditetapkan dan tidak
boleh diasumsikan sebagai kegagalan kode aplikasi semata.

## Batas dan sisa

- Pemeriksaan visual halaman WA Monitor di browser belum dilakukan oleh
  agen; langkah pemilik: masuk web staging sebagai akun ranting/kecamatan
  PNG-01 dan pastikan baris penjemputan Rp1.000 tanggal 10 Desember 2026
  menampilkan indikator terkirim/sampai. Bukti API Monitor di atas adalah
  data yang sama yang dirender halaman tersebut.
- Status `read` adalah bukti terpisah yang datang belakangan (bukti
  5 Desember kini sudah `read`); verifikasi ini membuktikan sampai
  `delivered`.
- Tidak ada pesan uji lain yang dikirim; percobaan pertama yang rollback
  tidak pernah sampai ke gateway.
