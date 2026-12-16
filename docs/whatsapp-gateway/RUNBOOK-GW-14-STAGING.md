# GW-14 — Runbook gangguan, rollback, dan pemulihan staging

Basis audit awal `staging` `5c9df5a`, 10 Desember 2026.
[Rencana Tahap 5](RENCANA-IMPLEMENTASI-TAHAP-5-GANGGUAN-ROLLBACK.md)
menjelaskan skenario A–D. Lihat [status penutupan](#status-penutupan)
untuk hasil deploy dan verifikasi yang masih diperlukan.

**Batas:** bukan izin menghentikan staging, memulihkan data, menerbitkan port,
atau memutar token. Tidak ada uji pada produksi. Rollback image dan restore
state adalah operasi berbeda: rollback image tidak boleh mengembalikan antrean
ke versi lama secara diam-diam.

## Bukti dan temuan

| Area | Bukti / batas |
| --- | --- |
| Inventaris staging baca-saja | VM berada di `5c9df5a`; image rollback lokal backend/web/gateway tersedia. BullMQ: `wait`, `active`, `paused`, `delayed`, `prioritized`, dan `waiting-children` semuanya 0; ada 7 job `failed` historis, tidak diproses, dihapus, atau dicoba ulang. Gateway dari 8 ranting direktori: 2 `submitted`, tidak ada pending/running/`unknown`; satu sesi terpetakan berstatus `connected`. Ini satu cuplikan, bukan bukti semua job global terlihat atau bahwa state tetap sama saat maintenance. |
| Gangguan WA Monitor | Tes route lokal mengulang refresh: receipt tersimpan tetap `delivered` dan ditandai `stale` ketika status tidak bisa dibaca; sesudah pulih, log yang sama kembali segar. Tidak ada enqueue atau retry. Uji route memakai dependency tiruan; bukan pemutusan gateway staging. Tes indikator GW-11 membuktikan penanda stale dirender; pemeriksaan visual browser staging tetap oleh pemilik. |
| Otorisasi | Akses dashboard dan pembatasan akun ranting tercatat pada [GW-12](../HASIL-VERIFIKASI-GW-12-2026-12-09.md). GW-14 tidak memakai kredensial akun untuk mengulang uji lintas-ranting nyata. Endpoint operasi baru khusus admin dan hanya mengirim hitungan; token antrean scoped mendapat `403` pada operasi admin. |
| Backup dan restore sintetis | Tutup store asli fixture, salin ciphertext ke direktori privat baru tanpa inode lease, lalu buka dua store memakai kunci fixture masing-masing. Pemetaan, sesi, akun, antrean, arsip, dan status berhenti tetap terbaca; kunci salah ditolak. Job fixture dari ranting tak terpetakan, percobaan berjalan, dan outcome `unknown` tetap terdeteksi. Tidak memulai queue runner atau koneksi WhatsApp. Belum menjadi bukti restore arsip staging nyata. |
| Deploy dan rollback | Tes dummy memeriksa recreate, reload proxy, kegagalan autentikasi, dan readiness deploy normal. Aktivasi normal dapat menyalakan worker dan reconnect gateway; **bukan** alat rehearsal tanpa pengiriman. Tag rollback dapat berubah pada deploy berikutnya; keberadaan tag saja tidak membuktikan provenance, kompatibilitas, atau rollback. |
| Rahasia dan isolasi | Pemeriksaan live: backend, worker, dan gateway berbagi namespace sesuai overlay; Docker tidak memublikasikan port `3100`/`3175`, dan API gateway serta dashboard memberi `401` tanpa autentikasi. Dashboard bukan layanan HTTPS publik; gunakan jalur admin privat/SSH terenkripsi yang disetujui. Jangan publish port atau melewati aturan Host/Origin. `scripts/backup.sh` mem-backup database, bukan bukti bahwa volume gateway atau Redis tercakup. |

Rollback format data juga diuji **offline**: store dari sumber gateway
`bd41505` (versi sebelum GW-13) dapat membuka salinan fixture yang ditulis
oleh kode baru dan membaca pemetaan, outcome `unknown`, status berhenti,
dan akun. Ini bukan uji terhadap image/tag rollback di VM atau arsip nyata.

Verifikasi lokal: build TypeScript gateway dan typecheck backend lulus;
**164/164** tes gateway (berurutan), **29/29** tes backend terarah,
**9/9** tes probe/aktivasi dummy, dan **9/9** tes preflight konfigurasi lulus.
Tes restore juga ditambahkan ke workflow gateway agar dapat diulang di CI.
Docker Compose nyata tidak dijalankan pada perangkat ini.

## Gerbang sebelum tindakan operasional

1. Sepakati operator, jendela, baseline, waktu batas pemulihan, tindakan
   penghentian, dan kanal koordinasi. Jangan jalankan bersamaan dengan deploy
   lain pada VM/proxy yang dipakai bersama. Pastikan proyek Compose, database,
   Redis, env, dan volume adalah staging, bukan produksi atau PoC.
2. Pastikan pesan kontrol dari GW-13 sudah terminal dan cocok dari log
   backend ke gateway. Rekam hanya hitungan, waktu, status, dan versi
   artefak; pemetaan ID untuk rekonsiliasi disimpan terbatas. Jangan membuat
   pesan uji baru.
3. Hentikan **pembuatan job baru** sebelum menilai antrean: petakan submit
   penjemputan/koreksi, OTP, kirim ulang manual, cron rekonsiliasi, dan
   permintaan dashboard gateway/operasi admin. Hentikan atau kendalikan
   seluruh consumer saat waktu yang disetujui, bukan hanya service
   `worker-staging`: proses backend juga dapat memuat worker. Jika jalur
   masuk belum ditahan dan tidak bisa dipastikan, **jangan lakukan gangguan**.
4. Cocokkan BullMQ (termasuk retry/delayed/paused) dengan snapshot gateway
   global. `GET /v1/ops/queue-summary` membaca satu snapshot
   terenkripsi untuk semua ranting, termasuk yang tak lagi di direktori.
   `pending_jobs`, `running_attempts`, atau `unconfirmed_jobs` bukan nol,
   `503`, atau snapshot tidak lengkap berarti **berhenti dan rekonsiliasi**.
   Handoff arsip yang masih tertunda harus dicatat dan dipertahankan.
   Snapshot bukan sakelar jeda dan bisa berubah; ambil ulang segera sebelum
   tindakan. Workflow deploy normal belum mengunci producer/consumer dengan
   snapshot itu; untuk operasi GW-14 gunakan gerbang operator, bukan
   menganggap merge saja aman. Jangan menyetujui retry atau fallback untuk
   mengosongkan job `failed` atau hasil belum pasti.
5. Pin image yang sedang berjalan **dan** target rollback: ID/digest backend
   (dipakai juga worker), web, gateway, ref/kode Compose, kompatibilitas
   skema DB dan format store, serta versi konfigurasi/kunci. Simpan pasangan
   URL/token yang valid bersama untuk tiap versi; jangan memakai `latest`
   atau tag rollback bergerak tanpa memeriksa ID. Tidak ada downgrade DB
   otomatis dan tidak ada `down -v` atau pembersihan volume/image.
6. Siapkan backup staging yang sesuai syarat di bagian berikut. Jika
   backup, provenance, kemampuan menahan consumer/producer, atau akses
   pemulihan tidak bisa diverifikasi, **batasi pekerjaan pada audit**.

## Backup konsisten dan restore aman

- Setelah pengambilan kerja baru tertahan dan penulis telah berhenti secara
  bersih pada jendela yang disetujui, ambil backup yang berkaitan dengan
  waktu yang sama: database staging, state Redis/BullMQ staging, serta
  direktori gateway `sessions` dan `accounts`. `sessions` mencakup
  `.gateway-keycheck` (termasuk peta kepemilikan), file `*.session`, dan
  `.gateway-queue` bila ada (job, hasil tak pasti, arsip, dan preferensi
  BERHENTI). `accounts` mencakup `.dashboard-accounts`. Jangan menganggap
  salinan file live yang dibuat pada waktu berlainan adalah snapshot utuh.
- Database dump saja tidak cukup. Simpan manifest file/digest, izin dan UID
  yang diperlukan, versi image, cakupan data, dan identitas versi **kedua**
  kunci tanpa menyimpan nilainya bersama arsip. Arsip diperlakukan sebagai
  kredensial; lindungi saat transit/at rest, batasi akses dan retensinya.
  Jangan salin ke Git, HP, penyimpanan bersama, log, atau chat. Jangan
  pindahkan inode `.gateway.lease`, file tulis sementara, atau menimpa
  direktori asli saat melakukan pemulihan.
- Rehearsal restore memakai target baru terisolasi, filesystem lokal privat,
  egress jaringan ditolak, tanpa worker aktif, tanpa konfigurasi provider,
  dan tanpa membuka gateway pada salinan kredensial nyata. Validasi checksum,
  file wajib sesuai manifest (queue yang hilang bisa terbaca sebagai kosong),
  kunci yang benar, dan konsistensi ID/status antara DB, Redis, dan gateway.
  Jangan menjalankan contoh restore historis yang memakai `--clean` terhadap
  database staging aktif. Scope semua perintah pada target restore kosong
  yang disetujui, dan simpan sumber asli sampai bukti ditinjau.
- Jangan mengganti kunci enkripsi begitu saja: versi data lama hanya bisa
  dibuka dengan versi kunci yang cocok. Rotasi kunci store memerlukan rencana
  migrasi/backup terpisah. Saat benar-benar memulihkan, rekonsiliasi bukti
  sesudah titik backup sebelum mengizinkan antrean mengirim lagi; umur data
  backup tidak mengesahkan pengiriman ulang.

## Skenario live sesudah izin khusus

1. **A — Refresh:** foto baseline dari log uji yang sudah ada. Refresh WA
   Monitor beberapa kali; GET dapat memperbarui metadata pemeriksaan, tetapi
   tidak boleh membuat notification/job/request pengiriman baru. Receipt
   yang lebih kuat tidak boleh mundur.
2. **B — Gangguan satu jalur:** setelah semua gerbang lulus, isolasikan
   hanya jalur pembacaan status staging sesuai rencana operator atau
   hentikan gateway staging sementara dalam jendela yang disetujui. Jangan
   memutus koneksi WhatsApp untuk memaksa outcome tidak pasti. Pada log
   lama, pastikan receipt terakhir tetap ada dan dilabeli stale, bukan
   dikarang sukses/gagal baru. Pulihkan jalur, refresh log yang sama, cocokkan
   bahwa status kembali segar dan tidak ada pengiriman baru.
3. **C — Cakupan ranting:** gunakan akun uji yang disetujui dan data lama.
   Cocokkan akun ranting sendiri vs ranting lain tanpa mencetak data pihak
   lain. Gateway token layanan bukan identitas pengguna; cakupan ranting
   disaring oleh backend/dashboard sebelum membaca gateway.
4. **D — Rollback image:** pertahankan state yang baru, worker dan semua
   producer tetap tertahan. Jalankan hanya komponen yang diperlukan dari
   artefak yang dipin; untuk mode inspeksi terisolasi, backend memakai
   `WHATSAPP_WORKER_ENABLED=false` (pastikan binary mendukung), worker
   dedicated tidak dijalankan sama sekali, dan gateway tidak membuka
   transport (`WA_GATEWAY_EXPERIMENTAL_SOCKET=0` serta egress tertolak).
   Jangan menjalankan `activate-staging-gateway.sh` untuk uji tanpa kirim:
   ia melakukan `down` lalu menyalakan semua layanan. Periksa health,
   data dan volume tetap sama, dan tidak ada konsumsi baru. Hanya operator
   yang boleh membuka kembali jalur/cutover setelah rekonsiliasi. Jika image
   lama tidak memahami format data atau kredensial scoped, hentikan dengan
   worker tetap tertahan; jangan mengaktifkan provider lama demi probe.

## Rollout pemisahan token (terpisah dari restore)

Deploy kode kompatibel lebih dahulu tanpa merotasi rahasia. Mode lama tetap
aktif selama `WA_GATEWAY_QUEUE_TOKEN` belum diset di sisi gateway. Pada
jendela tersendiri, putar/cabut token admin lama yang pernah dibagikan ke
consumer; atur admin hanya di gateway dan token antrean scoped yang baru
secara konsisten pada gateway, backend, dan worker. Token direktori tetap
berbeda. Preflight menolak konfigurasi parsial, token duplikat, atau token
admin di consumer saat scoped. Uji `status` berhasil dan token antrean
mendapat `403` saat membaca rute admin, tanpa membuat job.

## Hasil jendela staging — 10 Desember 2026

Pemilik membuka jendela staging. Dipilih cara yang tidak mengubah rute
pengguna atau menghentikan layanan bersama. VM tetap pada `5c9df5a`.

- **A — Refresh, lulus untuk route dengan data nyata.** Proses uji terpisah
  di container backend mendaftarkan route WA Monitor dari image runtime
  (tanpa menjalankan entrypoint backend/worker) dan membaca hanya log
  kontrol GW-13. Dua refresh normal: `delivered`, segar. Snapshot akhir
  menunjukkan job ranting kontrol, jumlah notifikasi koleksi kontrol,
  dan satu percobaan pada job kontrol tidak berubah. Tidak ada submit,
  kirim ulang, OTP, atau pesan uji.
- **B — Status path, lulus pada proses uji staging.** Tujuan status pada
  proses uji dialihkan sementara ke fixture HTTP loopback miliknya sendiri.
  Endpoint pengambilan job dan pembacaan status berhenti mengembalikan HTTP
  503. Log tetap `delivered` dengan `stale: true` dan waktu pemeriksaan
  sebelumnya tetap. Setelah tujuan asli dipulihkan, log yang sama kembali
  `stale: false`. Gateway live tidak dihentikan; ini bukan uji outage
  seluruh layanan atau verifikasi visual browser.
- **C — Cakupan route, lulus pada simulasi identitas di staging.** Ranting
  log kontrol mendapat 200; konteks actor ranting lain mendapat 403 pada
  query yang sama dan tidak memicu permintaan gateway. Proses uji
  memasang konteks peran sintetis; tidak melakukan login akun nyata
  dan tidak menguji perjalanan browser.
- **D — Rehearsal artefak gateway terisolasi, lulus.** Tulis fixture sintetis
  dengan image runtime `sha256:ad8665fc17e0…`, ambil salinan ciphertext,
  lalu jalankan image rollback yang dipin dari VM
  `sha256:bbb47c08e3ad…`, kemudian kembali ke image runtime. Kedua image
  membuka salinan dengan health 200; pemetaan, akun, dan outcome
  `unknown` tetap sama, tidak direplay, dan checksum ciphertext tidak
  berubah. Container one-shot memiliki `--network none` dan tidak memakai
  env/volume staging; fixture dibersihkan setelah tes. Ini menguji image
  gateway yang benar-benar tersedia, bukan rollback backend/web live
  atau pemulihan backup staging lintas komponen.
- **Gerbang live:** snapshot global baca-saja (agregasi dari file antrean
  terenkripsi di container, tanpa mengambil lease atau menyalin data)
  mencatat 2 job live, 0 arsip, 0 pending/running/unconfirmed/handoff.
  BullMQ juga tidak memiliki job aktif/menunggu; 7 job gagal historis
  tetap ada. Saat pengecekan, backend, worker dan gateway berjalan.
  Snapshot idle tidak membuktikan ingress/producer tertahan atau adanya
  backup DB + Redis + gateway yang konsisten. Karena dua prasyarat itu
  belum terbukti, **tidak** dilakukan penghentian stack, rollback live,
  restore data nyata, atau pemutaran token.

## Status penutupan

- Audit, uji gangguan jalur monitor dengan data staging, dan rehearsal
  image gateway terisolasi selesai.
- Dukungan token antrean scoped, preflight/probe, dan ringkasan antrean
  global ter-deploy ke staging melalui [PR #232](https://github.com/bagus01darmawan-wq/lazisnu/pull/232) (`8bf0f9b`).
  [Deploy staging](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48451930978/job/148832716790) lulus. Temuan audit
  saat itu ditangani di [PR #233](https://github.com/bagus01darmawan-wq/lazisnu/pull/233), lalu [Security](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48467577201) lulus.
  Aktivasi dan rotasi token scoped mengikuti prosedur terpisah di atas.
  Status aktivasi belum dikonfirmasi melalui pemeriksaan konfigurasi VM.
- **Tahap 5 belum lulus penuh:** sisa uji akun/browser yang disetujui,
  rehearsal rollback stack aktif, serta pembuktian backup/restore nyata
  lintas DB, Redis, dan gateway ke target terisolasi. Siapkan cara menahan
  ingress/worker dan backup konsisten sebelum operasi live; izin jendela
  tidak menggantikan gerbang teknis. [Uji kapasitas live GW-15](RENCANA-UJI-KAPASITAS-GW-15.md) menunggu gerbang tersebut.
