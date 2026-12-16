# Rencana sambungan gateway dan indikator pesan di monitoring staging

Tanggal: 3 Desember 2026. Lingkup: pesan penjemputan kaleng melalui gateway dan kolom indikator di halaman WhatsApp Monitor. OTP akan memerlukan sambungan tersendiri; notifikasi staf tetap hanya melalui aplikasi. Tidak ada penerapan atau perubahan VM sebagai bagian dari penulisan rencana ini.

## Status 11 Desember 2026

Overlay gateway dan integrasi backend berjalan pada staging. [GW-13](../HASIL-VERIFIKASI-GW-13-2026-12-10.md) membuktikan alur normal dari endpoint sync sampai receipt dan respons WA Monitor. [GW-11](../HASIL-VERIFIKASI-GW-11-2026-12-09.md) mencatat akses, riwayat, dan retensi yang telah diaktifkan; cek visual browser masih terbuka. Kode monitoring GW-16 sudah ter-deploy, dan aktivasi collector serta pengujian jalur Cloud ke Discord tertunda. [Runbook GW-16](RUNBOOK-GW-16-MONITORING.md).

## Pembaruan status setelah PR #207

- PR #204–#207 sudah masuk `staging`. [CI deploy PR #207](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47341042942)
  dan [Security](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47341042930)
  lulus. Log deploy menyatakan migrator database staging selesai dan skema
  mutakhir, tetapi tidak menyebut status migrasi `0025` secara individual;
  verifikasi spesifiknya tetap diperlukan melalui prosedur baca-saja yang
  disetujui.
- Workflow deploy yang diperiksa menjalankan Compose staging dasar, bukan
  overlay gateway. Ini bukan bukti bahwa overlay pernah atau belum pernah
  dijalankan melalui cara lain, maupun bahwa gateway sudah terhubung.
- Pemilik memutuskan `WA_GATEWAY_EXPERIMENTAL_SOCKET=1` tetap pada overlay.
  Nilai konfigurasi bukan izin menjalankan overlay, pairing, reconnect, atau
  pengiriman. Reconnect praktis setelah 515 dan saat startup atas sesi
  tertaut/terpetakan tetap menjadi keputusan pemilik, termasuk bila penanda
  sesi sebelumnya masih ada; jangan mensyaratkan pembuktian seluruh pekerjaan
  Signal berhenti. Kredensial tetap dijaga, satu sesi tidak boleh memiliki dua
  socket, perintah berhenti dihormati, dan kegagalan ditampilkan. Pengguna
  telah melaporkan satu uji reconnect otomatis berhasil di dashboard lokal;
  itu bukan bukti semua kondisi atau izin uji staging. Nomor utama dan
  cadangan tetap pada slot yang ditentukan saat cadangan dipakai.
- Pada `f90c05e` dengan Node 24.15.0, build gateway dan tes
  `queue-api.test.mjs` lulus secara lokal dengan data dummy. Verifikasi
  inventori Baileys memeriksa 98 berkas JavaScript dan patch yang disetujui;
  cakupan audit menyeluruh tidak dibuktikan. Ini bukan seluruh suite gateway
  atau uji WhatsApp nyata.
- CI PR #207 memeriksa backend, web, mobile dan typecheck workspace, tetapi
  workflow tersebut tidak menjalankan `npm test` gateway secara mandiri.
- Bukti receipt nyata yang dilaporkan pengguna dari dashboard gateway lokal
  tetap berlaku, tetapi bukan bukti alur penjemputan backend → gateway →
  receipt → WA Monitor. Pengiriman E2E dan kesiapan produksi belum terbukti.

## Kondisi yang sudah diperiksa

- Butir berikut mencatat kondisi saat pemeriksaan tanggal 3–4 Desember;
  status mutakhir dibedakan pada bagian pembaruan di atas.
- Halaman `apps/web/src/app/dashboard/wa-monitor/page.tsx` menampilkan log dari `/admin/wa/logs`; kolomnya Waktu, Penerima, **Indikator pesan**, Pesan, Status. Chip indikator ada di kode lokal, tetapi belum diverifikasi visual pada layar Android 360 px.
- `notifications` backend menyimpan log lama. Pada saat pemeriksaan, ID permintaan stabil dan hash payload sudah dikorelasikan dengan log; pembacaan status gateway serta chip WA Monitor juga sudah diimplementasikan secara lokal. PR #205 kemudian masuk `staging`; itu belum menjadi bukti uji end-to-end.
- Pengguna telah mengonfirmasi uji WhatsApp nyata dari dashboard gateway lokal: status diterima dan dibaca terlihat. Bukti itu memvalidasi receipt untuk pengiriman langsung dari gateway, bukan alur backend → gateway → WA Monitor.
- Pemeriksaan staging 3 Desember menemukan backend dan worker memakai Redis staging bersama dan Fonnte, serta dua worker aktif. Gateway belum terhubung. Gateway dan direktori saat ini dibatasi loopback, sedangkan backend dan worker berjalan di container yang berbeda. Staging dan produksi berbagi host; jaringan yang dipakai staging juga dipakai layanan lain.
- **Audit Tahap 1 selesai 4 Desember** ([hasil historis](./AUDIT-TAHAP-1-LOKAL.md)): peta alur, kontrak HTTP, matriks bukti, dan gap berprioritas tersedia. Pada saat audit, verifikasi lokal dilakukan tanpa menjalankan migrasi atau overlay. Status setelahnya tercatat pada pembaruan di atas; gap yang relevan perlu ditinjau sebelum tindakan staging.

## Rancangan dan urutan kerja

**Pembedaan nomor:** daftar di bawah adalah alur pekerjaan fitur; nomor tersebut bukan nomor dokumen tahap. Urutan rollout dan gerbang operasional terdapat pada dokumen Tahap 1–6 di tabel setelah daftar ini. Pekerjaan pencatatan log, pembacaan status, dan UI harus lulus audit lokal sebelum cutover.

1. **Catat bukti tanda terima yang sudah ada.** Uji nyata dari dashboard gateway lokal telah dikonfirmasi pengguna sebagai diterima dan dibaca. Jangan mengulang pengiriman hanya untuk membuktikan ulang hal yang sama. Bukti ini tidak membuktikan pesan yang berasal dari backend tampil end-to-end.
2. **Siapkan jalur container staging secara spesifik.** Rancang layanan gateway, penyimpanan sesi/antrean dan kredensial staging terpisah, serta komunikasi backend–gateway dan direktori ranting yang bisa dijangkau kedua arah. Batas loopback saat ini harus diselesaikan secara eksplisit; jangan menganggap `127.0.0.1` antarcontainer adalah alamat yang sama. Tinjau akses internal, token terpisah, port dan dampak pada jaringan bersama; pilih konfigurasi yang tidak mengubah layanan produksi. Verifikasi konektivitas dan identitas ranting staging sebelum mengaktifkan pengiriman. Rincian: [Tahap 2 — persiapan staging](./RENCANA-IMPLEMENTASI-TAHAP-2-PERSIAPAN-STAGING.md).
3. **Hubungkan setiap pesan dengan log backend secara tahan ulang.** Pada kode lokal, ID permintaan stabil dan hash payload sudah dikorelasikan dengan log; audit [Tahap 1](./RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md) harus memverifikasi alur, keunikan, dan pemulihan ketika respons hilang. Sebelum staging, tutup gap yang ditemukan. Gunakan migrasi aditif yang kompatibel dengan log lama; jangan menafsirkan `SENT` lama sebagai diterima perangkat.
4. **Teruskan status secara terukur.** Pembacaan status per ID/ranting dan pemetaan ketidaktersediaan sudah ada di kode lokal; audit Tahap 1 memeriksa otorisasi, status tidak mundur, beban permintaan, dan kondisi stale. Perilaku ini kemudian dibuktikan pada log yang sama di [Tahap 4](./RENCANA-IMPLEMENTASI-TAHAP-4-UJI-END-TO-END.md) dan [Tahap 5](./RENCANA-IMPLEMENTASI-TAHAP-5-GANGGUAN-ROLLBACK.md).
5. **Tampilkan indikator pada WA Monitor.** Chip status sudah ada pada kode lokal; audit Tahap 1 memeriksa label, log lama, akses ranting, refresh, dan layar 360 px. Tahap 4–5 memvalidasi bahwa UI mengikuti bukti gateway dan menyatakan status stale tanpa klaim palsu. Jangan mengklaim pesan diterima hanya berdasarkan `submitted` atau status `SENT` lama.
6. **Validasi bertahap di staging.** Audit dan persiapan mendahului cutover; sesudah itu lakukan satu uji backend end-to-end, lalu pemeriksaan gangguan/rollback. Lihat [Tahap 1–5](#urutan-rollout-dan-hubungan-antardokumen) di bawah. Tidak ada penerapan tanpa persetujuan; produksi tidak termasuk lingkup.

## Urutan rollout dan hubungan antardokumen

Tahap 1–5 membentuk jalur bertahap untuk notifikasi penjemputan. Tahap 6 bercabang: perluasan kapasitas mengikuti Tahap 5, sedangkan desain OTP adalah jalur terpisah yang berbagi gateway tetapi tidak perlu menunggu uji kapasitas selesai.

| Tahap | Fokus dan hasil yang menjadi gerbang | Hubungan |
| --- | --- | --- |
| [1 — Audit lokal](./RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md) | Memetakan bukti, kontrak, kode lokal, dan gap. Hasil audit ditinjau; gap pemblokir staging ditutup atau secara eksplisit diterima sebelum cutover. | Titik awal; baseline receipt lokal sudah dikonfirmasi, tetapi alur backend belum terbukti. |
| [2 — Persiapan staging](./RENCANA-IMPLEMENTASI-TAHAP-2-PERSIAPAN-STAGING.md) | Menyiapkan dan memeriksa topologi, rahasia, volume, health, direktori, dan lifecycle tanpa mengalihkan worker atau mengirim pesan. | Sesudah Tahap 1; hasilnya menjadi gerbang cutover Tahap 3. |
| [3 — Cutover staging](./RENCANA-IMPLEMENTASI-TAHAP-3-CUTOVER-STAGING.md) | Menerapkan prasyarat skema/konfigurasi dan mengarahkan worker staging ke gateway dalam keadaan terkendali, tanpa job uji. | Sesudah Tahap 1–2; worker idle dan sehat menjadi prasyarat Tahap 4. |
| [4 — Uji end-to-end](./RENCANA-IMPLEMENTASI-TAHAP-4-UJI-END-TO-END.md) | Membuktikan satu pesan backend sampai ke satu log, satu request ID gateway, receipt yang benar-benar terlihat, dan WA Monitor. | Sesudah Tahap 1–3 dan persetujuan pengiriman; hasil pesan yang sama dipakai Tahap 5. |
| [5 — Gangguan dan rollback](./RENCANA-IMPLEMENTASI-TAHAP-5-GANGGUAN-ROLLBACK.md) | Menguji status stale/pemulihan, batas akses, dan rollback tanpa pesan tambahan atau pengiriman ulang yang tidak pasti. | Sesudah Tahap 4; kelulusan menjadi gerbang jalur kapasitas pada Tahap 6. |
| [6 — Skala dan OTP](./RENCANA-IMPLEMENTASI-TAHAP-6-SKALA-DAN-OTP.md) | Jalur A: naikkan kapasitas bertahap setelah Tahap 1–5. Jalur B: threat model dan kontrak OTP dapat dimulai setelah audit Tahap 1; uji OTP staging tetap memerlukan desain keamanan serta gerbang infrastruktur/operasi yang disetujui. | Dua jalur berbagi platform gateway, tetapi kelulusan kapasitas tidak meluluskan OTP dan sebaliknya. |

Semua tahap adalah rencana, bukan persetujuan untuk menjalankan perubahan. Staging, pengiriman, gangguan layanan, dan OTP memerlukan persetujuan eksplisit sesuai gerbang pada dokumen masing-masing.

## Kriteria selesai

Satu pesan uji yang benar-benar berasal dari backend staging dapat ditelusuri ke satu tugas gateway dan satu baris log yang benar; chip di antara Penerima dan Pesan mengikuti bukti terkini dari gateway tanpa konfirmasi manual, dan ketidaktersediaan atau ketidakpastian dinyatakan jujur. Hasil uji nyata, keterbatasan, serta versi yang diterapkan dicatat. OTP dan kapasitas 15–20 ranting tidak dianggap terbukti oleh satu uji ini.

## Artefak lokal yang disiapkan

- `apps/whatsapp-gateway/Dockerfile` dan `docker-compose.gateway-staging.yml` tersedia sebagai rancangan. Belum ada bukti pada pemeriksaan ini bahwa image gateway atau overlay tersebut dijalankan di staging. Overlay mengusulkan gateway dan worker berbagi namespace jaringan backend staging; dengan itu alamat loopback dapat dipakai untuk gateway dan direktori. Ketergantungan masa hidup container dan akses Redis harus dibuktikan, termasuk ketika backend direkreasi. Akses dashboard gateway yang hanya loopback juga masih perlu disiapkan dan diuji sebelum penautan di staging.
- Overlay membutuhkan `.secrets/wa-gateway-backend.staging.env` dengan `WA_GATEWAY_QUEUE_TOKEN` dan `WA_GATEWAY_DIRECTORY_TOKEN`; file gateway `.secrets/wa-gateway.staging.env` membutuhkan `WA_GATEWAY_TOKEN` (sama dengan queue token backend), `WA_GATEWAY_DIRECTORY_TOKEN` (sama dengan direktori backend dan berbeda dari token gateway), `WA_SESSION_KEY`, dan `WA_DASHBOARD_KEY` (dua kunci 32 byte base64 yang berbeda). Jangan menuliskan nilai rahasia pada dokumen, log atau chat. Direktori volume harus privat, berbeda, dapat ditulis UID container `node`; akun dashboard perlu diinisialisasi secara privat sekali.
- Migrasi `0025_whatsapp_gateway_receipts.sql` bersifat aditif dan harus diterapkan sebelum backend versi baru dijalankan. Backend mempertahankan ID permintaan dan hasil terakhir pada log; pengambilan status diperbarui saat halaman monitoring dibaca. Jika gateway tidak terhubung, status terakhir tetap diberi penanda belum terkini.
- Overlay menambah pengaturan untuk API dan worker staging sehingga pengiriman penjemputan yang diproses setelah aktivasi diarahkan ke gateway. Ini adalah perubahan perilaku aktif, bukan sekadar tampilan; jangan aktifkan sebelum gateway, nomor, direktori, uji, dan rollback siap. Job yang sedang aktif/tertunda harus diperiksa sebelum penggantian.
- File overlay memakai Compose `!reset` untuk menghapus jaringan worker lama. Pada pemeriksaan terdahulu, VM melaporkan Compose v5.7.1; hasil gabungan `docker compose config` diperiksa seperti di bawah, tetapi build image gateway, hak volume, DNS Redis bersama namespace, restart, dan alur pairing belum diuji. Pemeriksaan terdahulu itu tidak menjalankan deployment atau migrasi; deploy backend sesudahnya dicatat pada pembaruan status.
- Overlay sudah diperiksa dengan `docker compose config --no-env-resolution` menggunakan Compose VM: susunan namespace sesuai rancangan dan worker tidak lagi membawa jaringan terpisah pada hasil gabungan. Ini pemeriksaan konfigurasi saja; container, DNS, endpoint, volume, dan pasangan nomor belum dijalankan atau dibuktikan.
- Di kode lokal, log gateway dihubungkan dengan ID tugas stabil sebelum diserahkan; isi dicocokkan lewat hash agar ID yang sama tidak diam-diam digunakan untuk isi lain. Pembacaan log melakukan pembaruan status berdasarkan ranting/ID yang telah lolos cakupan akses; halaman menyisipkan chip antara Penerima dan Pesan dan memperbaruinya saat terlihat. Data lama tidak dinyatakan sudah diterima.
- Rollback rancangan: hentikan penerimaan tugas baru melalui konfigurasi gateway pada backend/worker staging, catat dan tahan tugas yang masih berjalan/menunggu, lalu kembalikan backend/worker ke konfigurasi staging sebelumnya dan hentikan container gateway tanpa menghapus volume. Jangan kirim ulang tugas yang hasilnya belum pasti sebelum diperiksa karena mungkin sudah diterima; tugas yang sudah diterima gateway tidak otomatis kembali ke Redis backend. Urutan ini masih perlu dibuktikan dalam lingkungan terisolasi sebelum digunakan.

## Pembaruan status setelah PR #212 — 5 Desember 2026

Bagian “Pembaruan status setelah PR #207” di atas tetap historis. Setelah PR #209–#212 masuk `staging`:

- [CI push `34ae138`](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47486163487) dan [Security push `34ae138`](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47486163427) lulus; build image dan Deploy staging berhasil.
- Overlay final dengan `WA_GATEWAY_EXPERIMENTAL_SOCKET=1` dipertahankan. Log deploy memvalidasi konfigurasi, health, direktori, dan autentikasi antrean dari backend serta worker.
- Lima advisory `pnpm audit` tertutup tanpa mengubah basis audit; patch `glob` untuk Jest 29 disalin ke konteks Docker.
- Praktik saat ini berada di Tahap 3 secara konfigurasi/deploy. Tahap 4–6 belum terbukti, dan 15 tes gateway masih gagal.

Ringkasan per tahap dan buktinya: [STATUS-KALIBRASI-2026-12-05.md](./STATUS-KALIBRASI-2026-12-05.md).
