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

Percobaan sync pertama menjawab `COMPLETED`, tetapi baris koleksi tidak
tersimpan dan perubahan status assignment tidak bertahan. Job worker
berkali-kali gagal pada insert notifikasi karena foreign key koleksi
tidak ada, dan gateway tidak pernah menerima request tersebut
(terverifikasi dari daftar job gateway). Gejala ini konsisten dengan
rollback, tetapi log yang tersedia tidak merekam hasil `COMMIT`.
Pengulangan dengan `offline_id` yang sama berhasil dan tersimpan permanen.

Risikonya nyata bila terulang: API menjawab sukses padahal penjemputan
tidak tersimpan, dan rekonsiliasi GW-04 tidak dapat memulihkannya karena
koleksinya sendiri yang hilang. Ini dicatat sebagai temuan lanjutan
terpisah di luar penutupan GW-13; penyebabnya belum ditetapkan dan tidak
boleh diasumsikan sebagai kegagalan kode aplikasi semata.

### Tindak lanjut investigasi (branch `fix/gw13-collection-commit`)

- Log yang dikumpulkan Codex: request pertama yang menjawab HTTP 200
  berlangsung 10 Desember pukul 00:20:44–00:20:48 WIB; kegagalan insert
  worker pertama pukul 00:20:49 WIB. Backend dan worker mulai dari container
  baru pada 9 Desember sekitar 23:10 WIB, sekitar 70 menit sebelumnya.
  Konfigurasi kedua proses saat diperiksa menunjuk endpoint dan database
  yang sama (port transaction pooler 6543); pemeriksaan baca saja tidak
  menemukan koleksi dan notifikasi pertama. Data ini tidak membuktikan
  bahwa recreate container atau pooler memicu kegagalan.
- Mekanisme yang **direproduksi lokal, bukan akar insiden**: di PGlite in-memory
  dengan Postgres.js 3.4.9, `COMMIT` atas transaksi yang sudah gagal bisa
  membalas dengan tag `ROLLBACK` tanpa exception pada perintah `COMMIT`.
  `postgres.begin()` meneruskan error query jika driver mengetahuinya,
  bahkan jika callback menangkap error. Tetapi saat abort disuntikkan pada
  backend tanpa terlihat driver, `begin()` mengembalikan hasil callback walau
  baris tidak ada: hasil perintah commit tidak diperiksa oleh versi ini.
  Uji ini tidak menyertakan Supavisor dan tidak menjelaskan apa yang
  membatalkan transaksi staging.
- Pengaman lokal: batch sync dan submit online membaca ulang koleksi dari
  luar transaksi sebelum memberi status `COMPLETED` atau membuat job WA.
  Batch yang belum dapat mengonfirmasi baris menjadi `FAILED` dengan
  `can_retry: true`; HP tidak menghapus item itu. Jika commit sebenarnya
  berhasil tetapi pembacaan ulang gagal, retry batch dengan `offline_id`
  dan payload yang sama mengenali baris sebagai `ALREADY_SYNCED`, tanpa
  insert ulang. Penjemputan yang tersimpan tetapi notifikasinya belum
  dibuat tetap menjadi tanggung jawab rekonsiliasi GW-04 bila memenuhi
  syaratnya. Jika baris tidak ada, GW-04 tidak bisa memulihkan penjemputan.
- Pembacaan ulang `docker logs` staging (9 Desember pukul 17:18–17:28
  UTC) menguatkan urutan: request `req-e4` mulai 17:20:44.770, HTTP 200
  pada 17:20:48.804, lalu kegagalan insert `notifications` pertama pada
  17:20:49.165 (sekitar 360 ms setelah respons). Log backend juga
  memperlihatkan retry atas **ID koleksi yang sama** pada 17:20:52–17:21:35;
  itu bukan empat request penjemputan baru. Log gagal worker menyimpan
  `err.message`, bukan `err.cause`/SQLSTATE. Request `req-e4` tidak mencatat
  error SQL atau tag `COMMIT`; HTTP 200 untuk batch juga tidak merekam
  hasil per item. Bukti `COMPLETED` tetap berasal dari laporan uji awal.
- Log Supabase staging akhirnya dapat dibaca lewat Logs API read-only.
  Pada **9 Desember 17:20:48.115 UTC** (10 Desember 00:20:48.115 WIB),
  Postgres mencatat **`26000`** (*prepared statement does not exist*),
  dengan sesi berstatus `idle in transaction`. PID backend itu sama dengan
  PID yang tercatat pada koneksi Supavisor `mode=transaction` pukul
  17:20:45.059. Pada 17:20:48.582 lalu 17:20:49.108, Postgres mencatat
  **`23503`** saat insert `notifications` pada PID lain. Foreign key
  itu cocok dengan ID koleksi yang sama pada log gagal worker, tanpa
  menyimpan atau menampilkan ID tersebut. FK pertama sudah terlihat
  sebelum respons HTTP 200; persiapan baris notifikasi memang dapat
  dijalankan backend dan worker. `26000` tidak memuat SQL yang gagal
  atau hasil `COMMIT`, sehingga korelasi dengan request `req-e4` kuat
  tetapi belum langsung terikat melalui request ID/statement.
- Reproduksi terarah lokal (PGlite in-memory + Postgres.js 3.4.9 melalui
  socket loopback, bukan Supavisor): hangatkan cache `COMMIT` lewat satu
  transaksi. Pada transaksi berikutnya, setelah insert, hilangkan
  prepared statement di sisi server (`DEALLOCATE ALL`) tanpa memberi tahu
  driver. Dengan `prepare: true`, protokol merekam `26000` pada rutin
  `FetchPreparedStatement` → transaksi gagal (`ReadyForQuery=E`) → retry
  driver → tag `ROLLBACK`. `begin()` tetap mengembalikan ID dari callback
  meskipun baris hilang. Kontrol dengan `prepare: false` dan gangguan
  buatan yang sama menerima tag `COMMIT` dan baris tersimpan. Ini
  mereproduksi jalur dugaan, bukan membuktikan kenapa prepared statement
  hilang di staging atau bahwa `26000` historis terjadi tepat pada `COMMIT`.
- **Kandidat penyebab terkuat:** pemakaian prepared statement di Supavisor
  transaction mode, mode yang menurut [dokumentasi Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres#transaction-mode-limitations)
  tidak mendukungnya. Ref staging yang diperiksa tidak menetapkan
  `prepare: false`.
- **Patch dan verifikasi lokal:** `apps/backend/src/config/database.ts`
  menonaktifkan `prepare` hanya untuk URL PostgreSQL dengan host
  `*.pooler.supabase.com` dan port `6543` (shared Supavisor transaction
  pooler). Mode sesi (`5432`), host lain, dan opsi driver yang sudah ada
  pada koneksi lain tetap tidak diubah. Pengaman baca ulang sebelum
  ACK/job WhatsApp tetap dipertahankan pada batch dan submit online.
  Uji sintetis PGlite diulang dengan opsi efektif dari patch: kontrol
  lama mengembalikan ID tanpa menyimpan baris (`26000 → ROLLBACK`),
  sedangkan opsi patch menerima `COMMIT` dan baris tersimpan.
  Enam tes konfigurasi, 13 tes batch sync, dan dua tes route submit online
  lulus; TypeScript dan `git diff --check` lulus. Termasuk skenario baris
  hilang (tidak ada ACK sukses/job) dan retry batch setelah baca ulang
  gagal meski baris sudah commit (tanpa duplikasi).
- **Validasi Supavisor staging — 10 Desember 2026 (disetujui pemilik):**
  jalankan konfigurasi patch dalam proses Node terpisah di container
  backend staging, tanpa menimpa file runtime. Target Supabase staging
  dan mode transaction pooler terverifikasi; nilai efektif `prepare`
  adalah `false`. Klien pertama menyimpan satu baris dummy dalam tabel
  pada skema uji bernama unik. Sesudah transaksi selesai, klien kedua
  membaca baris yang sama dalam transaksi terpisah. Supavisor memakai
  ulang PID Postgres yang sama untuk kedua sesi klien; tidak diklaim
  memakai dua proses Postgres berbeda. Tabel/skema uji dibuang dan
  diverifikasi sudah tidak ada. Proses keluar dengan kode 0.
- Probe staging membuktikan penyimpanan dengan opsi baru pada pooler nyata,
  bukan pengulangan gangguan historis atau pengujian endpoint staging.
  Pengaman respons saat data hilang tetap dibuktikan oleh tes lokal.
  Tidak ada commit, deploy, restart, perubahan koleksi, job gateway,
  atau pesan WhatsApp.

## Deploy tindak lanjut

[PR #231](https://github.com/bagus01darmawan-wq/lazisnu/pull/231) (`5c9df5a`) menggabungkan konfirmasi bahwa koleksi tersimpan
sebelum ACK/job dan pengaturan `prepare: false` khusus Supavisor transaction
pooler. [Job Deploy staging](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48438568968/job/148787134658) lulus pada
10 Desember 2026. Bukti deploy melengkapi uji lokal dan probe terisolasi di
atas. Hubungan langsung antara error pooler dan ACK awal tetap belum terbukti
dari log staging.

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
