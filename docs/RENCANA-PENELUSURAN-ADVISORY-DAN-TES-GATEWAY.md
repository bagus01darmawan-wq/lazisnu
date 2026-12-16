# Rencana penelusuran advisory dan kegagalan tes gateway

Tanggal: 5 Desember 2026

Dokumen ini adalah **rencana**, bukan persetujuan untuk mengubah dependensi atau
kode, membuat PR, mengakses VM, melakukan merge/deploy, reconnect, pairing, atau
mengirim pesan. Masing-masing tindakan di luar penelusuran lokal perlu
persetujuan sesuai lingkupnya.

## 1. Kondisi awal dan bukti

- PR #210 telah di-merge ke `staging` pada commit
  `05cef33b07fc40499fbf7b7bc37ca6d8e2e56d04`. GitHub mencatat deploy staging
  berhasil; probe konfigurasi, health, direktori, dan autentikasi consumer
  berhasil pada saat deploy. Itu **bukan** bukti kondisi sesi saat ini atau
  keberhasilan pengiriman E2E.
- [Security setelah merge](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47467781915)
  gagal pada `pnpm audit`: lima advisory di luar basis, tiga di antaranya high.
  CodeQL lulus. Lima advisory yang sama sudah muncul pada pemeriksaan staging
  sebelum PR #210. Audit di PR #210 di-skip karena filter tidak menemukan
  perubahan dependensi; pada push ke staging audit dijalankan.
- Suite gateway lengkap **lokal** pada Node 24.15.0 dengan data dummy
  menghasilkan 122 lulus dan 15 gagal dari 137. Nama 15 tes yang gagal sama
  dengan baseline sebelumnya; itu belum membuktikan semua penyebabnya sama atau
  bahwa kode bebas dari regresi. Log sementara:
  `/tmp/opencode/pr210-review.uoyGyL/full-suite.log`.
- Tes gateway terarah 27/27 dan Compose terisolasi lulus pada PR #210, tetapi
  bukan pengganti suite lengkap. Perbandingan GitHub menunjukkan pohon file
  head PR `22748c3` dan commit merge `05cef33` identik. Catat ulang commit
  `staging` sebelum pelaksanaan karena branch bisa berubah.
- Belum ada bukti bahwa advisory menyebabkan kegagalan tes. Keduanya
  ditelusuri terpisah; kemungkinan hubungan hanya dinilai jika ada bukti.

## 2. Batas keselamatan

- Jangan menghapus atau mengubah sesi, volume, data uji, antrean, atau file
  lokal yang sudah ada. Working tree utama berisi pekerjaan yang belum di-commit;
  jangan reset, bersihkan, atau menimpanya.
- Gunakan checkout/worktree baru yang terisolasi dari data nyata, dengan
  lingkungan bersih dan tanpa secret, `.env`, volume, sesi, atau antrean
  staging/produksi. `npm ci` dapat menghapus `node_modules` pada direktori
  target; hanya gunakan pada checkout baru yang memang disiapkan untuk itu.
- Tes gateway memakai fixture sementara; beberapa fixture secara otomatis
  menghapus direktori sesi **dummy yang baru dibuat tes** saat selesai. Sebelum
  menjalankan tes, jelaskan perilaku ini dan mintakan izin khusus untuk
  pembersihan fixture baru, atau siapkan pendekatan yang tidak menghapusnya.
  Ini tidak memberi izin menghapus data uji, sesi, atau volume yang sudah ada.
- Pastikan proses tes tidak dapat mengakses WhatsApp, VM, atau jaringan layanan
  nyata, tetapi tetap dapat memakai loopback untuk server palsu. Registry
  diperlukan terpisah untuk instalasi/audit; jangan menjalankan suite jika
  isolasi proses tes belum dapat dipastikan. Docker belum tersedia lokal pada
  pemeriksaan sebelumnya; runner terisolasi lain dapat dipertimbangkan dengan
  izin yang sesuai.
- Jangan menampilkan nomor, ID sesi, isi pesan, token, kunci, kode pairing,
  respons privat, atau environment. Gunakan ringkasan hasil dan data dummy.
- Keputusan yang tetap berlaku: overlay staging
  `WA_GATEWAY_EXPERIMENTAL_SOCKET=1`; notifikasi staf **push-only**; slot utama
  dan cadangan tidak ditukar otomatis. Reconnect praktis sesi tertaut tetap
  diperbolehkan meski ada penanda sesi sebelumnya, tanpa mensyaratkan bukti
  seluruh pekerjaan Signal berhenti. Cegah socket ganda dan hormati penghentian.

## 3. Jalur A — lima advisory dependensi

### 3.1 Inventaris awal

Versi tertambal berikut adalah yang dilaporkan audit pada saat run tersebut,
bukan instruksi untuk langsung memaksa versi atau jaminan kompatibilitas.
Periksa ulang detail advisory dan hasil audit saat pekerjaan dimulai.

| Prioritas awal | Paket | Advisory | Tingkat | Versi tertambal menurut run |
| --- | --- | --- | --- | --- |
| A1 | `cross-spawn` | `GHSA-w3gc-668g-rf8f` | high | `>=7.1.1` |
| A1 | `websocket-driver` | `GHSA-mxfr-rg9v-vp3c` | high | `>=0.8.3` |
| A1 | `websocket-driver` | `GHSA-pgmr-8h6h-x8vv` | high | `>=0.8.3` |
| A2 | `glob` | `GHSA-c6wh-w8c3-cv3g` | moderate | `>=14.0.6` |
| A2 | `minimatch` | `GHSA-3924-r96c-gp9w` | low | `>=11.0.10` |

Ada override yang sudah berlaku di `pnpm-workspace.yaml`, sehingga nama paket
saja tidak menunjukkan jalur atau versi yang terkena. Contohnya, lockfile
memuat lebih dari satu versi beberapa paket. Jangan menyimpulkan satu override
global aman untuk semua jalur tanpa memeriksa API, rentang versi, dan tes.

### 3.2 Langkah penelusuran

1. Di checkout terisolasi dari commit yang dicatat, rekam Node, pnpm, npm,
   platform, lockfile, tanggal, dan hasil audit. Gunakan pnpm `10.33.2` sesuai
   `package.json`; mulai dengan konfigurasi dan lockfile yang sama dengan CI.
2. Ambil hasil `pnpm audit --json` dan jalankan gerbang
   `node scripts/audit-baseline.mjs`. Simpan hasil audit secara privat di luar
   repo, lalu buat ringkasan aman per GHSA. Kode keluar audit yang menunjukkan
   temuan berbeda dari kegagalan memperoleh atau mem-parse hasil audit; jangan
   menyembunyikan kegagalan dengan `|| true`.
3. Untuk setiap paket, telusuri semua jalur masuk dan versi yang terpasang,
   misalnya `pnpm -r why cross-spawn`, `pnpm -r why websocket-driver`,
   `pnpm -r why glob`, dan `pnpm -r why minimatch`. Catat workspace pemilik,
   dependensi langsung/transitif, apakah jalurnya untuk build/test atau
   runtime, dan bukti apakah ia ada pada image/deploy yang relevan.
4. Periksa advisory resmi: rentang terdampak, kondisi eksploitasi, patch,
   kompatibilitas, serta apakah ada alternatif jika patch belum bisa dipakai.
   Tentukan dampak aktual berdasarkan jalur penggunaan, bukan severity saja.
5. Perhatikan dua mekanisme dependency yang berbeda: audit CI memakai
   `pnpm-lock.yaml`, sedangkan image gateway memakai
   `apps/whatsapp-gateway/package-lock.json` dan `npm ci`. Periksa cakupan
   keduanya; jika menjalankan audit npm gateway secara terpisah, laporkan
   hasilnya terpisah dan jangan menganggap lima temuan pnpm otomatis sama.
6. Usulkan pembaruan dependensi induk atau override **sesempit mungkin** setelah
   jalurnya terbukti. Perubahan major atau override lintas major memerlukan
   telaah kompatibilitas, terutama Firebase/WebSocket, build, dan tooling.
   Utamakan tiga advisory high, lalu moderate dan low; ubah urutan bila bukti
   paparan nyata menunjukkan prioritas lain.
7. Jalankan audit ulang dan tes/build untuk setiap workspace yang terdampak.
   Laporkan GHSA yang hilang, yang tersisa, temuan baru, dan risiko kompatibilitas.
   Jangan menambah advisory ke `security/audit-baseline.json`, memakai
   `ignoreCves`, atau mematikan audit hanya agar Security hijau. Jika belum ada
   perbaikan aman, catat alasannya dan minta keputusan penerimaan risiko secara
   terpisah; status yang masih merah harus dilaporkan apa adanya.

**Keluaran jalur A:** matriks GHSA → jalur/versi → penggunaan → risiko →
alternatif perbaikan → hasil audit dan tes. Usulkan PR terpisah setelah
persetujuan untuk perubahan kode/dependensi.

## 4. Jalur B — 15 tes gateway yang gagal

### 4.1 Peta kegagalan yang sudah teramati

Nomor baris menunjuk pada pohon PR #210 dan dapat berubah setelah ada edit.
Prioritas merupakan urutan pemeriksaan, bukan kesimpulan bahwa bug produksi
telah terbukti.

| Prioritas | Kelompok dan jumlah | Fokus |
| --- | --- | --- |
| B1 | `test/adapter.test.mjs` — 2 | Kepemilikan sesi, penghentian dan fence; kegagalan tercatat pada baris 232 dan 267. |
| B1 | `test/safe-operation.test.mjs` — 1 | Kegagalan penyimpanan penghentian dan status tidak pasti; baris 116. |
| B1 | `test/send-text.test.mjs` — 3 | Pilihan pengirim, keadaan tidak tersedia, dan hasil tidak pasti; baris 41, 60, dan 70. |
| B1 | `test/pairing.test.mjs` — 6 | Penautan dummy, kredensial belum lengkap, timeout, penutupan, dan pelaporan kegagalan; baris 125, 165, 211, 255, 276, dan 447. |
| B2 | `test/dashboard-ui.test.mjs` — 2; `test/dashboard.test.mjs` — 1 | Tampilan hasil tidak pasti, pembaruan dashboard, penyimpanan pemetaan dan pembatasan akses; baris 83, 114, dan 210 pada masing-masing file. |

Sembilan kegagalan pada kelompok adapter, pairing, dan safe-operation
melaporkan *missing expected rejection*; sedikitnya lima berada pada ekspektasi
penolakan `manager.close()`. Ini petunjuk untuk membandingkan kontrak
penghentian dengan implementasi, **bukan** bukti bahwa semuanya punya satu
penyebab atau bahwa pengamanan boleh dilemahkan.

Ada pula ekspektasi di `test/send-text.test.mjs:43` dan `:71` yang mengharapkan
slot utama/cadangan ditukar. Itu bertentangan dengan keputusan pengguna bahwa
slot tetap. Namun log yang tersedia menunjukkan tiga tes pengiriman tersebut
gagal lebih awal, pada baris 41, 60, dan 70. Jadi jangan menyimpulkan bahwa
ekspektasi pertukaran adalah satu-satunya penyebab; periksa juga assertion yang
benar-benar gagal dan perilaku hasil tidak pasti.

### 4.2 Hipotesis untuk diuji, bukan kesimpulan

1. Sebagian ekspektasi tes tertinggal setelah perubahan kontrak penghentian,
   dashboard, atau pemilihan slot; bandingkan dengan keputusan produk dan kode.
2. Ada cacat implementasi pada status, shutdown, otorisasi, atau pemilihan
   pengirim yang membuat assertion gagal; tes dummy saja belum membuktikan
   apakah dampaknya terjadi di staging.
3. Ada pengaruh lingkungan, urutan, timeout, atau konkurensi. Bandingkan tes
   individual, kelompok serial, dan suite penuh pada commit dan runtime yang
   sama sebelum menyebutnya flaky.
4. Versi atau jalur dependensi berbeda antar-lockfile dapat memengaruhi hasil.
   Selidiki hanya jika hasil reproduksi menunjukkan hubungan; jangan
   mengasumsikan advisory adalah penyebab.

### 4.3 Urutan pemeriksaan

1. Siapkan checkout terisolasi sesuai §2. Catat commit, sistem/arsitektur,
   Node 24.15.0, versi npm, lockfile, dan perintah. Pasang dependensi gateway
   sesuai langkah CI, kemudian build; pastikan proses tes memakai lingkungan
   bersih dan pembatasan jaringan yang dijelaskan di §2.
2. Reproduksi setiap file yang gagal secara terpisah; catat assertion pertama,
   expected/actual yang sudah disanitasi, stack, durasi, dan apakah hasilnya
   konsisten. Jangan mencetak data dummy yang menyerupai nomor, isi pesan,
   token, kunci, atau kode pairing.
3. Bandingkan hasil kelompok dengan konkurensi satu dan konkurensi default,
   lalu jalankan suite penuh. Ulangi secara terbatas untuk mendeteksi hasil
   tidak konsisten; jangan hanya menaikkan timeout atau menghapus assertion.
4. Petakan tiap tes ke kontrak yang benar. Pertahankan pencegahan socket ganda,
   penghentian yang diminta, status kegagalan yang jelas, pembatasan akses,
   prioritas utama, dan slot tetap. Uji juga penggunaan cadangan tanpa
   pertukaran slot serta kembali memprioritaskan utama saat tersedia.
5. Untuk hasil pengiriman `unknown`, telaah risiko duplikasi dan perilaku
   retry/failover yang diinginkan. Bila kontraknya belum jelas, minta keputusan
   pengguna sebelum mengubah perilaku; jangan mengirim pesan nyata untuk
   menjawabnya.
6. Pisahkan akar masalah dari ekspektasi yang usang. Perbaiki kode jika
   perilaku melanggar kontrak; perbarui tes hanya jika terbukti tidak sesuai
   keputusan pengguna, dengan assertion pengganti yang tetap menjaga perilaku
   penting. Jangan men-disable tes, menurunkan pengamanan, atau mengubah aturan
   slot hanya untuk memperoleh hasil hijau.
7. Setelah perbaikan yang disetujui, ulangi file terkait, tes terarah recovery
   dan antrean, lalu suite lengkap. Pertimbangkan menambahkan suite lengkap
   sebagai job CI setelah cara menjalankannya aman dan stabil; jangan mengganti
   gerbang yang ada dengan subset yang lebih sempit.

Contoh perintah **setelah** prasyarat keselamatan dan izin fixture §2 terpenuhi,
dari `apps/whatsapp-gateway` pada checkout terisolasi:

```bash
npm run build
node --test --test-concurrency=1 test/adapter.test.mjs test/safe-operation.test.mjs test/send-text.test.mjs test/pairing.test.mjs test/dashboard-ui.test.mjs test/dashboard.test.mjs
node --test test/*.test.mjs
```

`npm test` juga menjalankan build sebelum suite lengkap. Sebagian tes membuat
proses dan server loopback dummy; tidak semuanya murni tes fungsi tanpa proses
lain. Hasil tes ini tetap bukan pengujian WhatsApp atau pengiriman nyata.

**Keluaran jalur B:** daftar 15 tes → assertion dan penyebab yang dibuktikan →
keputusan kontrak → perubahan yang diusulkan → hasil individual, serial, dan
suite lengkap. Usulkan PR terpisah setelah persetujuan untuk perubahan kode/tes.

## 5. Kriteria selesai dan keputusan operasional

- Kelima GHSA diverifikasi ulang terhadap audit terkini. Setiap temuan sudah
  diperbaiki dan audit menunjukkan hasilnya, atau secara eksplisit dilaporkan
  masih terbuka beserta alasan dan keputusan risiko pemilik. Jangan mengklaim
  Security hijau jika masih gagal; advisory baru juga harus dilaporkan.
- Semua tes suite lengkap yang berlaku lulus tanpa di-skip atau dilemahkan
  untuk menutupi kegagalan. Jika jumlah tes berubah karena penambahan atau
  penyesuaian kontrak yang disetujui, catat jumlah lama dan baru serta alasannya.
- Build, lint/typecheck, tes workspace yang terdampak, tes gateway terarah,
  dan tes image/Compose dummy yang relevan lulus pada revisi yang diusulkan.
  Catat secara terpisah hasil lokal, CI, dan pemeriksaan staging nyata.
- Minta review dan persetujuan tersendiri sebelum membuat/menggabungkan PR atau
  melakukan tindakan pada VM. **Merge ke `staging` dapat memicu deploy
  otomatis**, termasuk recreate, reconnect, dan pemrosesan antrean yang sudah
  ada; Security saat ini merupakan workflow terpisah dan tidak otomatis
  menghentikan deploy.
- Tidak ada pengujian pairing, pengiriman pesan nyata, atau klaim E2E tanpa
  izin eksplisit dan bukti terpisah. Status proses sehat bukan bukti sesi
  terhubung; status sesi terhubung pun bukan bukti pesan diterima.

## 6. Learning checkpoint

Audit menjawab **“dependensi apa yang punya advisory?”**; tes menjawab
**“apakah perilaku yang diuji sesuai harapan?”**. Keduanya dapat berhubungan,
tetapi hubungan itu harus direproduksi atau dibuktikan. Latihan yang disarankan:
pilih satu GHSA, telusuri satu jalur dependensinya, lalu pilih satu assertion
gagal dan jelaskan apakah expected-nya masih sesuai keputusan produk—tanpa
mengubah konfigurasi atau menjalankan layanan nyata.

## Tindak lanjut kalibrasi — 5 Desember 2026

- Jalur A selesai untuk advisory: [PR #211](https://github.com/bagus01darmawan-wq/lazisnu/pull/211)
  menutup kelima GHSA; `pnpm audit` lulus di CI dan lokal. PR #212
  memperbaiki konteks Docker agar patch pnpm tersedia saat install.
- Jalur B belum selesai: 15 tes gateway masih gagal. Hasil penelusuran
  tersedia di `HASIL-PENELUSURAN-ADVISORY-DAN-TES-GATEWAY.md`; perubahan tes
  atau kode belum diterapkan.
- Pemilik memutuskan fallback saat hasil utama `unknown` tetap diinginkan;
  ini bukan persetujuan untuk mengirim pesan uji nyata.
- Rincian hubungan dengan Tahap 1–6:
  [`whatsapp-gateway/STATUS-KALIBRASI-2026-12-05.md`](./whatsapp-gateway/STATUS-KALIBRASI-2026-12-05.md).
