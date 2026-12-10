# Workflow dan peta pekerjaan Gateway WhatsApp

**Fungsi:** pintu masuk untuk menelusuri pekerjaan gateway, aplikasi terkait,
keputusan, rencana, dan bukti. Dokumen ini adalah **daftar kerja dan indeks
manual**, bukan otomatisasi CI dan bukan izin menjalankan perubahan.

> **Catatan arsip (9 Desember 2026):** salinan ini diarsipkan ke `staging`
> bersama ringkasan sesi `docs/implementation/SESSION-2026-12-09-GW01-GW10.md`.
> Snapshot awal di bawah adalah titik 6 Desember 2026; status pekerjaan
> terkini ada di §5 dan §7. Sebagian laporan rujukan yang disebut di §2
> (khususnya `HASIL-UJI-STAGING-GATEWAY-PRAKTIS.md` dan
> `AKSES-VAULT-OBSIDIAN.md`) serta vault Obsidian masih khusus perangkat
> pemilik sampai diarsipkan terpisah; tautan `file:///` hanya terbuka di
> perangkat tersebut.

**Snapshot awal:** 6 Desember 2026. Checkout utama berada di
`feat/staff-notifications-push-only` (`26ff5ee`) dengan perubahan lokal yang
belum seluruhnya terlacak. Referensi `origin/staging` yang tersedia secara
lokal berada di `34ae138` dan sudah memuat PR #204–#212. Referensi tersebut
belum diperbarui dari remote selama peninjauan ini; kondisi GitHub dan layanan
sekarang dapat berbeda. Periksa ulang sebelum bekerja.

> **Mulai dari sini:** cari ID pekerjaan pada [daftar kerja](#5-daftar-kerja-awal),
> buka sumber yang ditautkan, lalu ikuti [pemeriksaan sebelum mulai](#3-sebelum-memulai-pekerjaan).
> Setelah pekerjaan berakhir, perbarui ID yang sama dan dokumen terkait.
> Workflow ini hanya efektif jika dipakai dan dipelihara; ia tidak otomatis
> mendeteksi semua perubahan atau menjamin pekerjaan ganda tidak terjadi.

**Membaca lewat Obsidian Android:** lihat [akses vault salinan dan sinkronisasi manual](AKSES-VAULT-OBSIDIAN.md). Repo tetap menjadi sumber dokumen; isi vault tidak tersinkron otomatis.

## 1. Aturan yang tidak boleh tertukar

- **Kebutuhan dan keputusan pemilik** menjelaskan perilaku yang diinginkan.
  Keputusan terbaru yang jelas menggantikan butir lama yang bertentangan;
  catat sumber dan waktunya, jangan diam-diam mengubah keputusan produk.
- **Kode pada ref tertentu dan perubahan lokal** menunjukkan apa yang
  diimplementasikan di sana, bukan otomatis apa yang berjalan di staging.
- **Hasil uji atau pengamatan bertanggal** menunjukkan apa yang benar-benar
  diamati, pada lingkungan dan cakupan tersebut. Rencana, simulasi, typecheck,
  health, `202`, `submitted`, receipt, dan konfirmasi penerima adalah bukti
  yang berbeda.
- **Rencana** menjelaskan langkah dan kriteria; rencana bukan bukti langkah
  sudah dilakukan, dan bukan persetujuan untuk menjalankannya.
- Jika sumber bertentangan atau tidak tersedia, tandai **perlu ditinjau**.
  Jangan memilih berdasarkan tanggal semata atau mengisi celah dengan asumsi.
  Simpan catatan historis dan tambahkan koreksi/tautan yang jelas.

Keputusan yang sudah berlaku untuk pekerjaan ini:

1. Notifikasi staf hanya melalui aplikasi, termasuk ketika push gagal; jangan
   mengembalikan fallback WhatsApp staf.
2. Utama dan cadangan tetap pada slot yang ditetapkan. Cadangan boleh dipakai
   tanpa pertukaran slot; pesan baru memprioritaskan utama yang tersedia.
3. Gunakan reconnect praktis untuk sesi tertaut dan terpetakan, termasuk yang
   memiliki penanda sebelumnya. Jaga kredensial, satu socket per sesi,
   perintah berhenti, dan keterlihatan kegagalan; jangan mensyaratkan
   pembuktian semua pekerjaan Signal berhenti sebagai penghalang otomatis.
4. Hasil `unknown` dilaporkan jujur. Retry pengiriman yang sudah disepakati
   dapat menyebabkan duplikasi; jangan diam-diam mengubah kebijakan tersebut.
   Perlakuan OTP perlu dikaji khusus karena dokumen rencana yang ada
   menyebut batasan tambahan.
5. Perpindahan nomor WhatsApp antar-ranting by design **tidak pernah ada**
   (keputusan pemilik, 9 Desember 2026). Bila pemilik kaleng pindah ranting,
   ia didata sebagai data baru pada ranting baru; data ranting lama dibekukan
   atau diarsipkan dan tidak digunakan lagi. Sesi/nomor WhatsApp tidak pernah
   diambil alih atau dipindahkan diam-diam ke ranting lain.

Sumber keputusan reconnect dan slot pada checkout lokal:
[`apps/whatsapp-gateway/AGENTS.md`](../apps/whatsapp-gateway/AGENTS.md).
Jika file lokal tersebut tidak ada pada ref yang dipakai, gunakan keputusan
di atas dan telusuri sumber produk/keputusan terbaru sebelum mengubahnya.

## 2. Peta sumber dan perannya

| Sumber | Peran | Cara memakai |
| --- | --- | --- |
| [PRD Gateway WhatsApp Internal](file:///storage/emulated/0/Documents/Pi-Memory/Lazisnu/PRD%20Gateway%20WhatsApp%20Internal.md) | Kebutuhan gateway dan FR-01–FR-09 | Dokumen vault; beberapa status dan aturan pertukaran slot sudah tertinggal. Cocokkan dengan keputusan terbaru, jangan hapus kebutuhan yang masih berlaku. |
| [Rencana Gateway WhatsApp](file:///storage/emulated/0/Documents/Pi-Memory/Lazisnu/Rencana%20Gateway%20WhatsApp.md) | Peta produk dan pembagian tanggung jawab | Dokumen vault; memuat bagian historis yang bertentangan dengan kode dan keputusan slot. |
| [Rencana Aplikasi Penjemputan dan OTP](file:///storage/emulated/0/Documents/Pi-Memory/Lazisnu/Rencana%20Aplikasi%20Penjemputan%20dan%20OTP.md) | Pekerjaan backend/mobile, offline, rekonsiliasi, OTP, dan WA Monitor | Baca bersama PRD gateway; jangan membuat backlog aplikasi terpisah tanpa menghubungkan ID di sini. |
| [Rencana Penyatuan Nomor WhatsApp Pemilik](file:///storage/emulated/0/Documents/Pi-Memory/Lazisnu/Rencana%20Penyatuan%20Nomor%20WhatsApp%20Pemilik.md) dan [temuan/keputusan nomor](file:///storage/emulated/0/Documents/Pi-Memory/Lazisnu/Temuan%20dan%20Keputusan%20Penyatuan%20Nomor%20WhatsApp%20Pemilik.md) | Keputusan data nomor pemilik dan rollout-nya | Pekerjaan terpisah yang memengaruhi snapshot tujuan, offline, dan rollback. |
| [Rancangan Uji Konsep Gateway](file:///storage/emulated/0/Documents/Pi-Memory/Lazisnu/Rancangan%20Uji%20Konsep%20Gateway%20WhatsApp.md) | Sejarah PoC dan batas bukti | Bedakan hasil PoC dari gateway baru; beberapa status awal telah disusul hasil berikutnya. |
| [`apps/whatsapp-gateway/`](../apps/whatsapp-gateway/) dan kode backend/web | Implementasi pada checkout yang sedang diperiksa | Catat ref, file, dan perubahan lokal. Periksa juga ref staging yang tersedia; jangan menganggap satu checkout mewakili semua lingkungan. |
| [Audit lokal Tahap 1](../apps/whatsapp-gateway/AUDIT-TAHAP-1-LOKAL.md) | Peta kontrak dan hasil audit historis | Beberapa gap sudah mendapat tindak lanjut; cocokkan dengan kode/ref dan bukti yang lebih baru. |
| [Rencana integrasi dan Tahap 1–6 pada snapshot staging `34ae138`](https://github.com/bagus01darmawan-wq/lazisnu/tree/34ae1385a5330ad2514d00142758a666b39295dd/docs/whatsapp-gateway) | Rencana rollout dan gerbang | Tautan dikunci pada snapshot, **bukan** klaim ref terkini. Pada checkout utama, salinan awal berada di `apps/whatsapp-gateway/`; pada snapshot staging berada di `docs/whatsapp-gateway/`. |
| [Hasil uji staging praktis](HASIL-UJI-STAGING-GATEWAY-PRAKTIS.md) | Bukti staging yang dilaporkan pada 4–5 Desember | Baca juga §7–8; pembuka/§5 masih menggambarkan titik berhenti yang lebih awal. File ini belum terlacak pada checkout utama. |
| [Penelusuran advisory dan tes gateway](HASIL-PENELUSURAN-ADVISORY-DAN-TES-GATEWAY.md) | Bukti pemeriksaan Node 24 pada snapshot `05cef33` | Angka tes dan advisory berlaku pada waktu/ref pemeriksaan, bukan otomatis kondisi sekarang. File ini belum terlacak pada checkout utama. |
| [Peta PR integrasi](PETA-PR-INTEGRASI-GATEWAY.md) | Riwayat pemisahan PR dan pekerjaan lokal | Berisi snapshot serta pembaruan; jangan membuat ulang PR yang sudah masuk. File ini belum terlacak pada checkout utama. |
| [`docs/API_DOCUMENTATION.md`](API_DOCUMENTATION.md) | Kontrak API aplikasi yang didokumentasikan | Cocokkan dengan route dan bentuk respons aktual sebelum mengubah kontrak atau UI. |

Tautan `file:///storage/...` adalah lokasi vault pada perangkat ini. GitHub,
perangkat lain, atau lingkungan tanpa vault mungkin tidak dapat membukanya:
cari judul yang sama di vault atau minta dokumen kepada pemilik. Jangan
menyalin data pribadi atau rahasia ke repo agar tautan menjadi portabel.

**Pekerjaan yang sudah ada di worktree lain:** saat snapshot ini dibuat,
`/tmp/opencode/docs-calibration` memiliki perubahan belum di-commit pada
rencana Tahap 1–6 dan berkas
`docs/whatsapp-gateway/STATUS-KALIBRASI-2026-12-05.md` yang belum terlacak.
Itu **draf yang harus ditinjau**, bukan status final. Lokasi `/tmp` bersifat
sementara; bila pekerjaan akan dipertahankan, tentukan cara menyimpannya
dengan aman bersama pemilik. Jangan menimpa, menghapus, atau menyalinnya
secara membabi buta. Lihat GW-01.

Sebelum workflow ini dipindah ke ref lain atau dipublikasikan, periksa ulang
semua tautan lokal, keberadaan laporan yang belum terlacak, dan kepantasan
isi laporan untuk dibagikan. Jangan menganggap file lokal/vault otomatis
tersedia di GitHub.

## 3. Sebelum memulai pekerjaan

1. **Tentukan hasil kecil dan lingkungannya.** Tuliskan kebutuhan yang akan
   dipenuhi, bagian yang tidak termasuk, serta apakah hanya membaca,
   mengubah kode, melakukan tes lokal, atau mengusulkan tindakan staging.
2. **Cari ID yang sudah ada.** Periksa daftar kerja di bawah, PR/issue yang
   diketahui, rencana, hasil, dan pekerjaan yang masih berjalan. Cocokkan
   berdasarkan tujuan dan perilaku, bukan hanya nama file. Jika sama, lanjutkan
   ID yang ada; jangan membuat implementasi atau rencana kedua.
3. **Catat basis aktual tanpa membuang pekerjaan.** Periksa `git status
   --short --branch`, `git worktree list`, ref dan diff file terkait. Bandingkan
   checkout dengan ref target yang tersedia. Status remote yang belum
   diperiksa ulang harus disebut snapshot; jika perlu pemeriksaan GitHub,
   pahami akses yang digunakan. Jangan checkout, reset, membersihkan, atau
   menimpa perubahan pengguna untuk menyamakan branch.
4. **Telusuri empat tautan minimum:** kebutuhan/keputusan → kode/ref →
   rencana/PR → bukti hasil. Catat juga dependensi, dokumen lain yang harus
   diselaraskan, dan apakah tugas sudah dikerjakan di worktree lain.
5. **Pisahkan fakta, dugaan, dan pekerjaan tersisa.** Jika hasil lama hanya
   sebagian, gunakan bukti yang ada dan tuliskan bagian yang belum terbukti;
   jangan mengulang pengiriman atau uji hanya karena dokumen lama tertinggal.
6. **Tentukan cara verifikasi dan izin sebelum bertindak.** Prioritaskan
   pemeriksaan yang sesuai cakupan; pengguna sebelumnya meminta melewati tes
   koneksi WhatsApp palsu. Akses/perubahan VM atau produksi, migrasi, Compose,
   pairing, reconnect terarah, pengiriman, gangguan, dan rollback memerlukan
   persetujuan sesuai tindakannya. Merge ke `staging` dapat memicu deploy.
7. **Catat pengampu atau sesi/branch yang mengerjakan.** Jika belum ada,
   tulis `belum ditetapkan`. Jika satu pekerjaan terbagi dalam beberapa PR,
   gunakan satu ID induk dengan subbagian, bukan klaim selesai terpisah yang
   menutupi dependensi.

## 4. Status dan cara menutup pekerjaan

Gunakan status kerja berikut, disertai tanggal, ref/lingkungan, dan tautan
bukti:

- **Perlu ditinjau:** ada kebutuhan, konflik, atau temuan yang belum cukup
  diperiksa; tidak otomatis berarti bug sudah terjadi.
- **Siap dikerjakan:** lingkup, keputusan, dependensi, dan verifikasi sudah
  cukup jelas untuk pekerjaan yang dipilih.
- **Sedang dikerjakan:** catat pengampu, branch/worktree atau tautan PR.
- **Sebagian:** jelaskan bagian yang ada/lulus dan bagian yang masih terbuka.
- **Terhalang / ditunda:** catat alasan, keputusan yang diperlukan, dan
  pekerjaan lain yang masih bisa berjalan.
- **Selesai untuk cakupan tertentu:** tulis misalnya `kode lokal`, `tes
  lokal`, atau `uji staging`; sertakan bukti. Jangan menyamakan salah
  satunya dengan kesiapan produksi.

Ketika selesai, perbarui **baris ID yang sama** dengan hasil dan batasnya,
tautkan PR/commit atau laporan, lalu perbarui ringkasan dokumen yang memang
terdampak. Jika dua catatan ternyata duplikat, pertahankan satu ID sebagai
induk dan beri rujukan dari ID/catatan lain; jangan menghapus bukti sejarah.

Template saat menambah atau melanjutkan pekerjaan:

```text
ID / judul:
Tujuan dan kriteria selesai:
Kebutuhan / keputusan:
Kode / ref / perubahan lokal:
Rencana atau PR / pekerjaan terkait:
Bukti yang sudah ada dan batasnya:
Yang belum dilakukan / dependensi:
Dokumen yang harus diselaraskan:
Pengampu / branch / status / tanggal:
Verifikasi yang direncanakan dan persetujuan yang diperlukan:
```

## 5. Daftar kerja awal

Ini adalah **inventaris awal**, bukan klaim seluruh kebutuhan telah selesai
ditelusuri. Status berikut berlaku untuk snapshot pada bagian pembuka; setiap
pekerjaan harus diperiksa ulang sebelum dimulai. ID di bawah adalah ID kerja
dokumen ini, bukan nomor issue GitHub.

| ID | Pekerjaan dan kaitan | Status/bukti awal | Langkah berikutnya |
| --- | --- | --- | --- |
| GW-01 | **Selaraskan dokumen dan draf kalibrasi.** Menghubungkan seluruh GW-02–GW-19. | **Selesai untuk cakupan pencocokan dan kalibrasi; dicocokkan 7 Desember 2026 dan digabung ke staging melalui PR #213.** Draf kalibrasi (worktree docs-calibration, basis staging `34ae138`) diberi koreksi Tahap 4 tertanggal: laporan uji praktis di checkout utama (§7–§8) mencatat bukti parsial service-level sampai receipt/API, jadi pernyataan “tidak ada pesan backend-originated” tidak lagi dipakai sebagai status terkini; laporan praktis diberi ringkasan pembuka menunjuk §7–§8 dengan §1–§6 dipertahankan sebagai kronologi. Konflik lain di §7 terverifikasi masih terbuka. Keputusan pemilik 7 Desember 2026: pendekatan token bertahap disetujui, draf kalibrasi di-commit dan di-push (`fb16a73` pada branch `docs/calibrate-status-20261205`), dan pengampu verifikasi serta draf edit repo adalah sesi/agent; keputusan vault FR-04 tetap pada pemilik. | Sisa di luar cakupan penutupan ini, masing-masing pada ID-nya: vault PRD/Rencana FR-04 bersama rancangan retry GW-08; perbaikan README token pada branch `docs/gateway-token-contract` menunggu filter `*.md` CI diperbaiki atau penerimaan pemicu pipeline/deploy oleh pemilik; pemisahan token antrean scoped sebagai hardening GW-14. Penyimpanan workflow induk ini dan penyelarasan salinan lokal yang berbeda versi adalah housekeeping terpisah. |
| GW-02 | **Otorisasi dan statistik WA Monitor.** [Route backend](../apps/backend/src/routes/admin/wa.ts), [PRD](file:///storage/emulated/0/Documents/Pi-Memory/Lazisnu/PRD%20Gateway%20WhatsApp%20Internal.md). | **Selesai untuk cakupan otorisasi dan statistik; terverifikasi 7 Desember 2026 pada staging `0b88ce2`, diperbaiki dan ter-deploy 7 Desember 2026:** ranting tanpa `branchId` ditolak di `/wa/logs` tetapi cakupan `/wa/summary`-nya kosong sehingga total dan tren harian bersifat global; kecamatan tanpa `districtId`, kecamatan dengan `branch_id` di luar distriknya, dan daftar `/wa/logs` untuk kecamatan juga tidak dibatasi distrik pada kode yang diperiksa. Summary menghitung status DB `SENT/FAILED/PENDING` — termasuk `submitted`, bukan receipt `delivered/read` — dan success rate dihitung dari status itu. Belum ada bukti akses nyata yang melanggar. Perbaikan selesai di branch `fix/gw02-wa-monitor-access` (`fba7f93`) dan PR #214 seluruh check-nya hijau (CI, backend, web, CodeQL); digabung ke staging melalui PR #214 (merge `3d1d160`) dan ter-deploy pada 7 Desember 2026: pipeline CI dan Security sukses, migrasi selesai, container backend/worker/web/gateway healthy, dan probe auth lolos. | Verifikasi perilaku logs/summary dengan akun staging ranting/kecamatan (termasuk akun tanpa penetapan bila tersedia secara aman); penyelarasan label dan tindakan lanjutan WA Monitor tetap pada GW-11. |
| GW-03 | **Kedaluwarsa ucapan offline.** [Backend pengiriman](../apps/backend/src/services/whatsapp.ts), [sinkronisasi mobile](../apps/backend/src/services/mobileSyncService.ts), rencana aplikasi §B. | **Selesai untuk cakupan ucapan normal; terverifikasi 7 Desember 2026 pada staging `0b88ce2`, diperbaiki dan ter-deploy 7 Desember 2026:** `prepareGatewayNotification` menghitung `expires_at = timestamp job + 24 jam`; `collectedAt` dari HP sudah ada di semua jalur normal dan dipakai untuk tanggal pesan tetapi diabaikan untuk deadline. Gateway sudah menegakkan `expires_at` absolut (tolak yang lewat, tandai `expired` saat menunggu percobaan). Bila deadline terlewat, worker sekarang melempar error sehingga BullMQ retry sampai 10 kali dan baris notifikasi tetap `PENDING/waiting`. Jalur resubmit memakai `collectedAt` penjemputan lama, jadi deadline pesan koreksi harus tetap dihitung dari waktu koreksi (GW-05). Perbaikan selesai di branch `fix/gw03-collection-expiry` (`a45101e`) dan PR #215 digabung ke staging (merge `b74ead1`) dan ter-deploy pada 7 Desember 2026: pipeline CI dan Security sukses, migrasi selesai, semua container staging healthy, dan probe auth lolos. Keputusan pemilik 7 Desember 2026 untuk pesan koreksi (detail di GW-05): batas pesan tetap dari `corrected_at + 24 jam` sendiri, dan FINAL periode tunduk pada koreksi yang tercatat sah meskipun sinkronisasinya setelah FINAL. | Penerusan `corrected_at` dari HP beserta kelayakan koreksi dan pengecualian FINAL berdasarkan keputusan 7 Desember 2026 dikerjakan di GW-05; perilaku jalur provider langsung dan hasil terlambat tetap GW-08/GW-11. |
| GW-04 | **Rekonsiliasi notifikasi yang gagal dibuat.** [Sinkronisasi mobile](../apps/backend/src/services/mobileSyncService.ts), rencana aplikasi §B. | **Selesai untuk cakupan pemulihan penjemputan urutan pertama; terverifikasi 7 Desember 2026 pada staging `3d1d160`, diperbaiki dan ter-deploy 7 Desember 2026:** belum ada proses rekonsiliasi. Titik hilang utamanya adalah kegagalan `addWhatsAppJob` (Redis/BullMQ) setelah transaksi commit — di sinkronisasi mobile error itu ditelan tanpa log, di route online hanya tercatat di log server; keduanya tetap membalas sukses sehingga HP menganggap selesai dan jalur `ALREADY_SYNCED` (mobile sync maupun online) tidak pernah mencoba membuat ucapan lagi. Kegagalan sesudah job masuk antrean relatif aman karena worker mengulang dengan payload stabil, dan identitas anti-duplikasinya sudah kuat (jobId `collection-{id}`, `gatewayRequestId` unik + hash, gateway menolak request_id sama dengan isi berbeda). | Verifikasi perilaku rekonsiliasi di staging saat kandidat nyata muncul; cron staging sudah terpasang. Rancangan endpoint scheduler internal berkala (pola cron yang sudah ada) yang memindai transaksi tersimpan: hanya urutan penjemputan terbaru per assignment+kaleng, nominal > 0, deadline `collectedAt + 24 jam` masih di masa depan, nomor tujuan valid — lalu panggil jalur pengiriman yang sama; duplikasi dicegah identitas deterministik yang sudah ada. Catat hitungan hasil (dibuat/dilewati kedaluwarsa/dilewati lain) di log administratif. Snapshot nomor tujuan saat penjemputan tetap bergantung pada GW-06; koreksi Rp0 dan `corrected_at` mengikuti GW-05. Perbaikan selesai di branch `fix/gw04-notification-reconciliation` (`5460d3f`) dan PR #216 digabung ke staging (merge `6e669bc`) dan ter-deploy pada 7 Desember 2026: pipeline CI dan Security sukses, migrasi selesai, semua container staging healthy, probe auth lolos; cron staging terpasang dan dry-run pertama menghasilkan 0 kandidat. |
| GW-05 | **Koreksi nominal dan pembatalan.** [Route koleksi](../apps/backend/src/routes/mobile/collections.ts), rencana aplikasi §B, PRD FR-07. | **Selesai untuk cakupan koreksi kecuali Rp0 (by design); terverifikasi 8 Desember 2026, diperbaiki dan ter-deploy 8 Desember 2026:** belum ada `corrected_at` yang dikirim atau disimpan di mana pun (HP sudah punya `created_at` antrean koreksi offline, tetapi payload sinkron dan skema resubmit tidak membawanya; untuk koreksi online pun tidak ada), backend belum pernah memanggil pembatalan gateway, dan route melewatkan koreksi Rp0. Gateway sudah punya endpoint cancel untuk job yang belum terminal, dan kolom `finalizedAt` pada submission periode sudah tersedia untuk pengecualian FINAL berdasarkan waktu koreksi. Perbaikan selesai di branch `fix/gw05-correction-window` (`d4687b9` + `ad50281`, tanpa perubahan perilaku Rp0) dan PR #217 digabung ke staging (merge `0053b48`) dan ter-deploy pada 8 Desember 2026: CI attempt-2 dan Security sukses (kegagalan attempt-1 hanya unduhan plugin Gradle pada job build APK), migrasi 0026 selesai, semua container staging healthy, dan probe auth lolos. | Verifikasi perilaku koreksi di staging dengan akun petugas (termasuk `corrected_at` offline dan pengecualian FINAL) — pemilik melewati verifikasi manual ini pada 8 Desember 2026, dicatat sebagai pengingat untuk nanti; jadikan `corrected_at` wajib setelah versi aplikasi lama habis; hasil unknown/terlambat tetap GW-08/GW-11. Rancangan yang diterapkan: rantai `corrected_at` (payload mobile online+offline seiring `operation_id`, validasi skema, kolom tersimpan, kelayakan <= penjemputan+24 jam, pengecualian FINAL berdasar `finalizedAt`, deadline pesan dari `corrected_at`), kirim pesan koreksi Rp0, dan panggil pembatalan gateway untuk job nominal lama sebelum mengirim koreksi (best effort; yang sudah submitted/unknown/sending tidak diklaim batal). Keputusan pemilik 7 Desember 2026: koreksi petugas hanya sah bila `corrected_at` (waktu dicatat di HP, diteruskan saat sinkron dan disimpan server) berada dalam 24 jam sejak penjemputan dicatat; keterlambatan sinkronisasi tidak membatalkan koreksi yang tercatat sah. Periode FINAL tunduk pada koreksi yang `corrected_at`-nya masih dalam batas tersebut dan tidak melewati waktu FINAL, meskipun sinkronisasinya tiba setelah FINAL. Pesan koreksi tetap tunduk pada batasnya sendiri: `corrected_at + 24 jam` — sinkronisasi setelah itu menyimpan data koreksi tetapi pesan ditandai expired dan tidak dikirim. Berikutnya: pembatalan yang sah, Rp0, serta hasil `unknown`/percobaan yang sudah berjalan. |
| GW-06 | **Snapshot dan kelayakan nomor tujuan.** Rencana aplikasi §A.1/B dan dokumen penyatuan nomor. | **Selesai untuk cakupan snapshot penerima; terverifikasi 8 Desember 2026 pada staging `0053b48`, diperbaiki dan ter-deploy 8 Desember 2026:** bekuan tujuan saat ini baru terjadi saat tugas dibuat (payload job, baris notifikasi, dan job gateway), sedangkan baris penjemputan tidak menyimpan nomor/nama penerima — pengirim pertama membaca profil sesudah transaksi dan pemindai GW-04 membaca profil terkini saat pemindaian. `lockCanRow` di `submitCollection` dan `resubmitCollection` sudah mengunci baris kaleng dalam transaksi yang sama, jadi titik tangkap snapshot tersedia tanpa penguncian tambahan. Perbaikan selesai di branch `fix/gw06-recipient-snapshot` (`e788bfe`) dan PR #218 digabung ke staging (merge `55f9b5b`) dan ter-deploy pada 8 Desember 2026: pipeline CI dan Security sukses, migrasi 0027 selesai, semua container staging healthy, probe auth lolos. Dry-run pemindai sesudah deploy menemukan bug parameter tanggal pada fragmen SQL deadline (masuk sejak GW-05); diperbaiki lewat PR #219 (merge `4cd41b5`) dan dry-run staging sesudahnya berhasil. | Verifikasi perilaku snapshot di staging saat kandidat nyata muncul. Rancangan yang diterapkan: kolom snapshot penerima di `collections` (migrasi baru; backfill dari profil terkini untuk baris lama), isi dari `lockedCan` pada `submitCollection` dan `resubmitCollection`, dan pakai snapshot itu — bukan profil terkini — pada semua pengirim pertama dan pemindai GW-04. Baris koreksi membekukan profil terkini saat koreksi dibuat (keputusan pemilik 8 Desember 2026), snapshot kosong berarti tidak dikirim selamanya, dan snapshot terisi diperlakukan apa adanya seperti jalur saat ini tanpa klasifikasi tambahan. Koordinasikan dengan GW-19 untuk penyatuan nomor pemilik. |
| GW-07 | **Retensi dan kapasitas antrean.** [Store gateway](../apps/whatsapp-gateway/src/session-store.ts), [antrean](../apps/whatsapp-gateway/src/message-queue.ts), PRD FR-07/08. | **Selesai untuk cakupan retensi/kapasitas antrean; terverifikasi 9 Desember 2026, diperbaiki dan ter-deploy 9 Desember 2026:** tidak ada pruning/penghapusan otomatis; job terminal (`submitted`, `unknown`, `expired`, `cancelled`) tetap di file antrean. Batas keras saat ini 1.000 job dan file terenkripsi 8 MiB di `readQueue`/`saveQueue`; submit sesudah penuh gagal sebagai 503 generik. Riwayat `attempts` job juga tidak pernah dipangkas. Pada asumsi perencanaan 100 job/hari, batas sekarang hanya sekitar 10 hari. Retensi penuh 60 hari sesudah `expires_at` membutuhkan steady-state sekitar 6.100 job; payload tipikal terenkripsi sekitar 1,3–1,5 KiB/job dan job multi-attempt sekitar 2–3 KiB/job. Keputusan pemilik 9 Desember 2026: retensi penuh 60 hari sesudah kedaluwarsa, OTP dihapus 5 detik sesudah kedaluwarsa, penghapusan bertahap tertua lebih dulu, kapasitas aman 10.000 job/32 MiB. Perbaikan selesai di branch `fix/gw07-queue-retention` (`ba7ac77`) dan PR #220 digabung ke staging (merge `9d92640`) dan ter-deploy pada 9 Desember 2026: pipeline CI dan Security sukses, migrasi selesai, semua container staging healthy, probe auth lolos, dan container gateway staging telah direkreasi dari image deploy tersebut dalam keadaan healthy. | Verifikasi perilaku pemangkasan di staging saat kandidat nyata melewati retensi. Alarm eksternal/metrik kapasitas tetap GW-16; receipt yang datang setelah job terhapus lewat retensi tidak lagi dapat dicocokkan di gateway. |
| GW-08 | **Retry, failover, hasil terlambat, dan reconnect.** [Pemilihan sender](../apps/whatsapp-gateway/src/sender-selection.ts), [antrean](../apps/whatsapp-gateway/src/message-queue.ts), PRD FR-03–06. | **Selesai untuk cakupan retry/failover/hasil terlambat/reconnect kecuali redaksi PRD vault dan tampilan unknown; terverifikasi 9 Desember 2026 pada staging `9d92640`, diperbaiki dan ter-deploy 9 Desember 2026:** jalur antrean sudah memilih cadangan tanpa tukar slot (`chooseSender`), maksimum 3 percobaan terhitung per pengirim per siklus, jeda 60 detik untuk hasil `unknown` saat pengirim masih terhubung, langsung pindah bila pengirim terputus/habis, dan `waiting_event` minimum 5 menit yang hanya mulai siklus baru setelah perubahan relevan. Hasil `unknown` boleh retry dengan risiko ganda; late `submitted` menghentikan job yang belum terminal dan receipt terlambat tetap dicatat pada attempt (termasuk sesudah `expired`/`cancelled`) tanpa menurunkan bukti lebih kuat. Reconnect otomatis hanya untuk kode 408/428/503/515 atau `waiting_for_ready` dengan sesi pernah terhubung, terpetakan atau pending pair, tidak paused/retired, delay eksponensial 3–30 detik; startup `reconnectMappedSessions` mencakup sesi dirty yang masih tertaut dan terpetakan. Belum sesuai: PRD FR-04 masih memerintahkan tukar peran (sudah digantikan keputusan slot tetap); jalur direct `send-text` hanya satu percobaan per pengirim dan bukan siklus retry antrean; tes `send-text` lama masih mengharapkan `switched` dan pemetaan tertukar; backend `fetchGatewayBranchJobs` masih menolak daftar job per ranting lebih dari 1000 sehingga status WA Monitor bisa stale bila retensi per ranting melewati itu; protokol berhenti penerima belum ada (GW-09). Perbaikan selesai di branch `fix/gw08-retry-failover` (`2587a29`) dan PR #221 digabung ke staging (merge `521b081`) dan ter-deploy pada 9 Desember 2026: pipeline CI dan Security sukses, migrasi selesai, semua container staging healthy, probe auth lolos, dan container gateway staging telah direkreasi dari image deploy tersebut dalam keadaan healthy. | Verifikasi perilaku retry/failover di staging hanya dengan transport/status palsu bila diperlukan. Teks PRD FR-04 di vault masih memerintahkan tukar peran dan menunggu penyelarasan pemilik; jangan mengulang uji WhatsApp nyata tanpa tujuan dan izin. Perintah berhenti tetap GW-09. |
| GW-09 | **BERHENTI / SETUJU / AKTIFKAN.** PRD FR-07A dan rencana aplikasi §B/D. | **Selesai untuk cakupan protokol berhenti di gateway+backend; terverifikasi 9 Desember 2026 pada staging `521b081`, diperbaiki dan ter-deploy 9 Desember 2026:** belum ada protokol perintah, penyimpanan status berhenti, pemeriksaan sebelum percobaan kirim, maupun endpoint status berhenti; pencarian BERHENTI/SETUJU/AKTIFKAN di gateway dan backend nol hasil. Transport hanya meneruskan `messages.upsert` untuk status tanda terima/diagnostik tanpa callback pesan masuk ke manager, dan manager hanya punya listener receipt/observation. Template ucapan backend juga belum memuat petunjuk BERHENTI. Titik integrasi tersedia: listener baru dapat mengikuti pola receipt yang sudah terserialisasi lewat session store; branch asal sesi dapat diturunkan dari pemetaan; `serialize` store menjamin urutan mutasi antrean dan status bila disimpan di domain yang sama; cancel job yang ada dapat dipakai untuk job tertunda. Perbaikan selesai di branch `feat/gw09-stop-protocol` (`4349d04`) dan PR #222 digabung ke staging (merge `19757f0`) dan ter-deploy pada 9 Desember 2026: pipeline CI dan Security sukses, migrasi selesai, semua container staging healthy, probe auth lolos, container gateway staging direkreasi dalam keadaan healthy, dan smoke endpoint eligibility dari dalam container backend membalas 200 eligible:false untuk ranting dummy. | Verifikasi perilaku protokol di staging hanya dengan pesan uji yang disetujui dan nomor uji terkendali bila diperlukan. Yang diterapkan: (1) callback pesan masuk yang hanya mengambil pesan pribadi non-fromMe dengan teks persis perintah, dedup per message ID, dan normalisasi nomor; (2) store status berhenti terenkripsi per nomor+ranting di gateway (status aktif/berhenti + pending konfirmasi, tanpa riwayat perubahan) untuk eligibility kondisi (c), dengan lookup backend internal untuk nomor profil terkini/snapshot dalam retensi 3 bulan dan fail-closed bila lookup tidak tersedia untuk BERHENTI baru; (3) pemeriksaan berhenti di dalam mutasi yang sama dengan pembuatan attempt (OTP dan balasan layanan dikecualikan melalui kind/kategori khusus); (4) pada SETUJU yang sah, batalkan job antrean tertunda nomor+ranting itu dan cegah job sejenis berikutnya, attempt yang sudah berjalan tidak diklaim tertarik; (5) balasan verifikasi/petunjuk/konfirmasi sebagai job layanan internal dengan kedaluwarsa 24 jam dan pemeriksaan ulang status sebelum kirim, kegagalan balasan tidak membalikkan status; (6) urutan event receipt vs SETUJU diserialkan lewat store yang sama termasuk restart dan event pada kedua nomor; (7) footer BERHENTI pada template backend. Tanpa uji WhatsApp nyata baru tanpa tujuan dan izin terpisah. |
| GW-10 | **Keamanan dan integrasi OTP.** [OTP backend](../apps/backend/src/services/otp.ts), [pengiriman OTP](../apps/backend/src/services/whatsapp.ts), rencana aplikasi §C dan Tahap 6. | **Selesai untuk cakupan keamanan OTP dan integrasi gateway kecuali keputusan enumerasi/pemulihan; terverifikasi 9 Desember 2026 pada staging `521b081`, diperbaiki dan ter-deploy 9 Desember 2026:** OTP dibuat dengan `Math.random()`, disimpan plaintext di Redis/in-memory dengan kunci string nomor mentah, verifikasi membandingkan plaintext lalu delete terpisah (tidak atomik), rate limit 3/5 menit per string mentah dan fail-open tanpa Redis, tidak ada cooldown kirim ulang 5 menit di server, `request-otp` membocorkan `USER_NOT_FOUND`, dan pengiriman langsung ke provider Meta/Fonnte dengan dry-run `SENT` bila provider belum dikonfigurasi. Gateway queue sudah mendukung `kind: otp` dengan prioritas, penegakan kedaluwarsa, dan pruning 5 detik sesudahnya (GW-07), tetapi backend tidak memakainya. Verifikasi percobaan salah dibatasi 5 kali per string mentah dan kode terhapus sesudah sukses, namun kunci generate/verify/attempts bisa berbeda format nomor. Perbaikan selesai di branch `fix/gw10-otp-security` (`b8266ff`) dan PR #223 seluruh check-nya hijau sesudah satu rerun (kegagalan attempt pertama hanya cleanup FK suite assignments-integrity yang tidak terkait); PR #223 digabung ke staging (merge `c2edc13`) dan ter-deploy pada 9 Desember 2026: pipeline CI dan Security sukses, migrasi selesai, semua container staging healthy, probe auth lolos, dan container gateway staging telah direkreasi dari image deploy tersebut dalam keadaan healthy. | Verifikasi perilaku OTP di staging hanya dengan nomor uji terkendali bila diperlukan. Yang diterapkan: keputusan pemilik 9 Desember 2026: generator tetap `Math.random()` by design; penyimpanan hash terlindungi dengan konsumsi atomik satu kali; kunci kanonis 62 untuk generate/verify/attempts/rate dengan fallback legacy terbaca saat rollout; cooldown server 5 menit + `Retry-After`/sisa waktu dan batas generasi per jam; kebijakan Redis mati (fail-closed produksi) dan respons enumerasi; pengiriman via gateway `kind: otp` dengan branchId petugas, nomor kanonis dari DB, request_id per generasi, `expires_at` absolut, tanpa baris notifikasi berisi kode; kebijakan retry OTP dalam TTL 5 menit dan penanganan `unknown`/resend (kode baru menggantikan dan membatalkan job lama); provider/gateway belum dikonfigurasi = gagal jelas di luar dev. Jangan mencatat kode di log/DB/dashboard. |
| GW-11 | **Status dan tindak lanjut WA Monitor.** [Route](../apps/backend/src/routes/admin/wa.ts), [pemetaan status](../apps/backend/src/services/gatewayDeliveryStatus.ts), [halaman web](../apps/web/src/app/dashboard/wa-monitor/page.tsx), rencana aplikasi §D. | **Selesai untuk cakupan GW-11; digabung ke staging melalui PR #225 (merge `8d34ac8`) dan ter-deploy 9 Desember 2026:** retry manual dinonaktifkan (endpoint lama `410`); statistik, daftar, pembersihan antrean, dan transaksi tanpa catatan dibatasi wilayah; status/riwayat Monitor menyimpan konteks terminal, riwayat `unknown`, hasil terlambat, metadata per percobaan, kegagalan penyimpanan, dan status berhenti; gateway menyerahkan arsip metadata minimal tanpa teks/nomor sebelum pruning 60 hari dengan ACK terikat versi snapshot. CI PR #225 hijau seluruhnya termasuk backend pada PostgreSQL 16 (migrasi `0028`, konkurensi snapshot paralel, integrasi retensi). Di staging: `SHOW timezone` = UTC, `WA_MONITOR_RETENTION_ENABLED=true` diaktifkan, cron retensi mode run harian 03:17 WIB terpasang; purge pertama menghapus 6 catatan kedaluwarsa. Lihat [hasil verifikasi GW-11](HASIL-VERIFIKASI-GW-11-2026-12-09.md) untuk bukti dan kronologi. | **Keputusan pemilik 9 Desember 2026:** pengiriman/percobaan ulang otomatis; hapus tombol retry manual; `Bersihkan Semua` tetap ada tetapi hanya kecamatan admin; rincian riwayat disimpan tiga bulan kalender sejak catatan pertama; transaksi dan status berhenti dipertahankan; laporan lama tidak menyatakan `NOT_SENT` secara palsu. Keputusan pemilik 9 Desember 2026 (setelah merge): aktifkan retensi di staging setelah `SHOW timezone` diperiksa, dan ubah cron retensi menjadi mode run. Sisa di luar cakupan ini: promosi production (keputusan pemilik), alarm kapasitas GW-16, dan verifikasi visual Monitor dengan akun staging bila diperlukan. |
| GW-12 | **Penautan, akun, dan dashboard gateway.** PRD FR-01–02, README/handoff lokal. | **Terverifikasi untuk cakupan kode dan CI pada 9 Desember 2026 (bukti pindai QR nyata ditunda sebagai pengingat pemilik); digabung melalui PR #227 (merge `bd41505`), ter-deploy ke staging, dan diverifikasi live:** akses per ranting ditegakkan di server (403 lintas ranting, `runAuthorized`, CSRF, mustChange, nonaktif mencabut sesi dashboard) dan keunikan sesi/nomor per ranting ditegakkan `setBranchMapping` dalam satu kunci store. Perbaikan lokal GW-12: semantik `close()` koneksi (gagal -> perlu pemeriksaan), finish manual idempotent setelah penyimpanan otomatis (menghilangkan 404 yang tercatat), harness tes dashboard-ui, serta dukungan penautan QR di manager/transport/dashboard API (QR hanya di memori, hanya untuk aktor pembuat/admin, tidak disimpan/dilog). Suite gateway penuh kini 157/157 lulus berurutan di lokal; tes pairing/dashboard/adapter/safe-operation ditambahkan ke daftar CI gateway. Bukti pindai QR nyata dengan nomor uji terkendali pemilik **ditunda atas keputusan pemilik 9 Desember 2026 dan dicatat sebagai pengingat** agar tidak lupa. Atas keputusan pemilik 9 Desember 2026, dashboard UI kini menampilkan gambar QR (SVG dari gateway, diperbarui mengikuti rotasi QR) di samping alur kode penautan. Rincian dan bukti: [hasil verifikasi GW-12](HASIL-VERIFIKASI-GW-12-2026-12-09.md). | Pengingat pemilik: buktikan pemindaian QR nyata di staging dengan nomor uji terkendali bila sudah waktunya (dilewati dulu per 9 Desember 2026). Perpindahan nomor antar-ranting selesai diputuskan: by design tidak pernah ada (§1 butir 5) — pemilik kaleng yang pindah didata baru di ranting baru dan data ranting lama dibekukan/diarsipkan. |
| GW-13 | **Bukti alur staging sampai WA Monitor.** [Hasil uji praktis §7–8](HASIL-UJI-STAGING-GATEWAY-PRAKTIS.md), rencana Tahap 4. | **Selesai untuk cakupan bukti alur normal API; diverifikasi 10 Desember 2026:** penjemputan uji Rp1.000 dikirim lewat endpoint sync mobile normal di staging (assignment uji 2027-01, token petugas server-side, penerima terkendali pemilik), tersimpan sebagai koleksi `COMPLETED`, job gateway `submitted` dengan receipt `delivered` (1 percobaan), dan WA Monitor API menjawab `SENT/delivered/stale=false` tersimpan di database. Bukti parsial 5 Desember 2026 (service-level) dipertahankan sebagai kronologi. Satu anomali dicatat: percobaan sync pertama menjawab `COMPLETED` tanpa baris koleksi yang tersimpan (tidak ada yang terkirim ke gateway); pengulangan dengan `offline_id` yang sama berhasil permanen. Tindak lanjut lokal di `fix/gw13-collection-commit`: mekanisme `COMMIT` ber-tag `ROLLBACK` disimulasikan terpisah dan ada pengaman baca ulang sebelum ACK/job WA. Ini bukan bukti penyebab insiden staging atau deploy perbaikan; lihat [hasil verifikasi GW-13](HASIL-VERIFIKASI-GW-13-2026-12-10.md). | Pengingat pemilik: pemeriksaan visual halaman WA Monitor di browser staging (baris Rp1.000, 10 Desember 2026). Tindak lanjut: log Postgres/Supavisor staging membuktikan `26000` (*prepared statement* hilang dalam sesi transaction pooler) sebelum `23503` untuk koleksi uji. Reproduksi lokal `26000 → retry COMMIT → ROLLBACK` mengembalikan ACK semu; kontrol `prepare: false` berhasil commit. Kandidat penyebab kuat, tetapi log staging tidak mengikat `26000` langsung ke perintah `COMMIT` atau `req-e4`. Patch lokal sudah menonaktifkan `prepare` khusus shared Supavisor transaction pooler (`*.pooler.supabase.com:6543`) dan mempertahankan baca ulang sebelum ACK/job. Reproduksi sintetis dan 21 tes terarah lulus. Probe staging yang disetujui lulus: `prepare: false` efektif pada Supavisor nyata, satu baris dummy terbaca dari klien kedua setelah transaksi, dan skema uji sudah dibersihkan. Ini bukan uji endpoint, pengulangan gangguan, atau bukti deploy; probe tidak mengirim WA. Status rollout harus dikonfirmasi lewat job deploy staging dan image runtime. |
| GW-14 | **Gangguan, rollback, backup/restore, dan keamanan operasi.** [Rencana Tahap 5](whatsapp-gateway/RENCANA-IMPLEMENTASI-TAHAP-5-GANGGUAN-ROLLBACK.md), [runbook dan bukti GW-14](whatsapp-gateway/RUNBOOK-GW-14-STAGING.md). | **Sebagian — kesiapan lokal dan audit baca-saja staging, basis `5c9df5a` (10 Desember 2026).** Tag rollback ada; snapshot direktori tidak menunjukkan job aktif/menunggu saat diperiksa, tetapi ada 7 job BullMQ gagal historis dan token masih mode lama. Branch `chore/gw14-ops-readiness` menambah token antrean scoped, preflight/probe, dan hitungan global admin tanpa payload. Uji lokal stale/pulih tanpa enqueue, restore sintetis terenkripsi, kompatibilitas baca sumber lama, dan 164 tes gateway lulus. | Pada jendela staging yang disetujui, pembacaan data GW-13 lulus untuk refresh, gagal HTTP 503 pada jalur proses terisolasi, pemulihan stale, dan penolakan lintas-ranting dengan konteks akun sintetis. Rehearsal image gateway runtime → rollback → runtime dengan volume dummy tanpa jaringan juga lulus. Patch belum dideploy; rollback stack aktif dan restore backup nyata belum dijalankan karena ingress/worker belum tertahan dan backup konsisten lintas komponen belum terbukti. Tidak ada retry atau WA baru; jangan buka GW-15 dari bukti parsial. |
| GW-15 | **Kapasitas 15–20 ranting.** PRD FR-09/NFR dan rencana Tahap 6A. | Belum terbukti: satu atau beberapa sesi bukan bukti 30–40 sesi. | Tetapkan target, batas sumber daya, cohort, observasi, dan gerbang GW-07/GW-14; naikkan bertahap setelah disetujui. |
| GW-16 | **Monitoring dan alert gateway.** PRD FR-09 dan [runbook GW-16](whatsapp-gateway/RUNBOOK-GW-16-MONITORING.md). | **Implementasi lokal:** snapshot privat, publisher staging, serta aturan Grafana Cloud untuk dua slot offline, pemulihan terkonfirmasi, telemetri hilang, dan kapasitas. UptimeRobot tetap Free. | Verifikasi timer/Alloy, rule cloud, dan pengiriman Discord firing/pulih pada fixture terisolasi. Jangan hapus monitoring lama atau mengklaim alert live dari hasil lab. |
| GW-17 | **Tes, CI, dependensi, dan lisensi.** [Hasil verifikasi GW-17](whatsapp-gateway/HASIL-VERIFIKASI-GW-17.md); [baseline historis](HASIL-PENELUSURAN-ADVISORY-DAN-TES-GATEWAY.md). | **Terbukti lokal pada staging `7726d0e`:** 167/167 tes, 98 file inventaris Baileys sesuai, audit npm dan pnpm masing-masing 0 temuan. `libsignal@6.0.0` ada di rantai runtime dan berlisensi GPLv3. | Review dan jalankan perubahan CI: suite lengkap, audit npm terpisah, serta cek file lisensi di image final. Tinjau kepatuhan sebelum distribusi image; uji ini bukan E2E WhatsApp live. Tidak mengganti library/provider. |
| GW-18 | **Notifikasi staf push-only.** [Hasil verifikasi GW-18](whatsapp-gateway/HASIL-VERIFIKASI-GW-18.md). | Backend FCM staging aktif via PR #237/#238; satu push staging tampil dan ketukan membuka APK uji. Token yang sama ditemukan pada beberapa akun; belum ada bukti salah kirim. | Tahan merge sampai CI meluluskan perbaikan kepemilikan token dan migrasi. Sesudah rollout yang disetujui, buktikan skenario dua akun dan logout offline di satu HP; tidak ada fallback WhatsApp. |
| GW-19 | **Penyatuan nomor pemilik dan integrasi offline.** Dokumen penyatuan nomor di §2, rencana aplikasi §A.1/F, [audit awal](whatsapp-gateway/HASIL-AUDIT-GW-19.md). | Audit kode `56a1c7e`: API profil memakai nomor kanonis. Refaktor lokal GW-09 menghapus pencocokan profil melalui kolom lama; tes retensi dan isolasi ranting lulus. GW-06 membekukan tujuan saat pencatatan server, bukan saat APK mencatat offline. Regresi lokal mobile (mock) dan backend (PostgreSQL terisolasi) lulus. Pemilik mengonfirmasi tidak ada APK yang sedang dipakai. | Ikuti [rencana ringkas](whatsapp-gateway/PENJAJAKAN-OWNER-WHATSAPP-GW-19.md): samakan API dan kode APK ke `owner_whatsapp` tanpa alias atau fallback, lalu hapus kolom lama lewat migrasi staging terpisah. Riwayat tetap utuh; produksi nanti lewat merge dari staging. |

## 6. Peta cakupan agar kebutuhan tidak hilang

| Sumber kebutuhan | ID kerja yang perlu diperiksa bersama |
| --- | --- |
| PRD FR-01–02: akun, akses, penautan, pemetaan | GW-02, GW-08, GW-12, GW-14 |
| PRD FR-03–06: ranting, antrean, retry, waktu, status | GW-03, GW-06, GW-07, GW-08, GW-11 |
| PRD FR-07/07A/07B: integrasi, koreksi, berhenti, profil | GW-04, GW-05, GW-06, GW-09, GW-11, GW-19 |
| PRD FR-08: OTP | GW-07, GW-08, GW-10 |
| PRD FR-09 dan nonfungsional: monitoring, keamanan, kapasitas | GW-14, GW-15, GW-16, GW-17 |
| Rencana aplikasi: offline, rekonsiliasi, OTP, WA Monitor | GW-02–GW-11, GW-13, GW-18, GW-19 |
| Tahap 1–6: audit, persiapan, cutover, E2E, gangguan, skala/OTP | GW-01, GW-07, GW-10, GW-13–GW-17 |

Saat kebutuhan baru ditemukan, tambahkan ID atau tautkan ke ID yang sudah
ada, kemudian tambahkan cakupannya ke tabel ini. Peta ini membantu meninjau
kelengkapan, tetapi tetap harus dicocokkan dengan sumber ketika isinya berubah.

## 7. Konflik dokumentasi yang sudah diketahui — GW-01

| Sumber | Yang perlu diselaraskan | Batas/bukti pembanding |
| --- | --- | --- |
| PRD dan Rencana Gateway di vault | Status “belum diimplementasikan” serta perintah menukar slot sudah tertinggal. | Keputusan slot tetap di §1 dan [pemilihan sender](../apps/whatsapp-gateway/src/sender-selection.ts). Pertahankan kebutuhan lain yang belum selesai. |
| PRD Gateway dan Rencana Aplikasi di vault | Rancangan menyebut admin meminta kirim ulang/batal dalam tujuh hari. | Pemilik mengonfirmasi 9 Desember 2026 bahwa pengiriman dan percobaan ulang ucapan/koreksi otomatis; admin memantau, tidak memutuskan kirim ulang. Jangan menerapkan usulan manual tersebut; penyelarasan vault perlu dilakukan terpisah. |
| [`UJI-ANTREAN-NYATA.md`](../apps/whatsapp-gateway/UJI-ANTREAN-NYATA.md) dan [`RENCANA-UJI-FAILOVER.md`](../apps/whatsapp-gateway/RENCANA-UJI-FAILOVER.md) lokal | Instruksi lama menyebut pertukaran slot; sebagian ringkasan uji restart juga tertinggal. | Baca pembaruan dan hasil lanjutan di `HANDOFF.md`; jangan mengulang uji lama sekadar menyamakan catatan. |
| README dan `HANDOFF.md` lokal | Sebagian paragraf masih menyebut staging/receipt belum ada atau perilaku guard lama. | Perlakukan sebagai catatan menurut waktu; cocokkan dengan kode dan laporan lebih baru. |
| [Hasil uji staging praktis](HASIL-UJI-STAGING-GATEWAY-PRAKTIS.md) | Pembuka menyatakan uji berhenti dan belum ada pesan, sedangkan §7–8 mencatat hasil lanjutan. | Tambahkan ringkasan status dan penunjuk ke §7–8; pertahankan kronologi. Kolom 0025 diamati ada, tetapi laporan tidak memverifikasi journal migrasi secara individual. |
| Draf `STATUS-KALIBRASI-2026-12-05.md` di worktree lain | Menyatakan tidak ada pesan backend yang tertelusuri ke receipt/WA Monitor, sedangkan laporan praktis mencatat service, pemanggilan notifikasi terpisah, receipt dan API. | Bukti tersebut parsial; **jangan** otomatis menyatakan uji normal aplikasi/UI atau seluruh kriteria Tahap 4 lulus. Tinjau draf tanpa menimpa pekerjaan yang ada. |
| README gateway pada snapshot `origin/staging:34ae138` | Uraian token menyiratkan token antrean berbeda dari token administrasi gateway. | Kontrak yang diperiksa memakai token antrean backend yang sama dengan token API gateway; token direktori terpisah. Verifikasi lagi pada ref target sebelum menyunting. |
| Rencana pemulihan/riset lama dan audit Tahap 1 | Ada syarat drain menyeluruh, usulan fallback staf, dan status staging lama yang sudah disusul. | Keputusan di §1 berlaku; beri label historis, jangan menjadikannya alasan otomatis mengubah kebijakan. |

**Hasil pencocokan GW-01 — 7 Desember 2026:** baris STATUS kalibrasi di atas diselaraskan lewat koreksi tertanggal pada draf itu dan ringkasan pembuka laporan praktis (§7–§8); statusnya kini “Sebagian” dengan batas service-level/API seperti pada GW-13. Baris lain terverifikasi masih berlaku pada tanggal pencocokan ini: vault PRD/Rencana masih memuat pertukaran peran (PRD FR-04) dan “tukar peran” (Rencana Gateway), contoh lama di HANDOFF/README dibaca menurut tanggalnya, dan README gateway snapshot staging menyatakan token antrean berbeda dari token administrasi — terverifikasi 7 Desember 2026 pada kode `origin/staging` (`34ae138`) bahwa nilai token antrean backend harus sama dengan `WA_GATEWAY_TOKEN` gateway (hook autentikasi global gateway berlaku juga untuk endpoint jobs yang dipanggil backend/worker dengan `WA_GATEWAY_QUEUE_TOKEN`), dan hanya berbeda dari token direktori (gateway menolak token direktori yang nilainya sama dengan token administrasi), sehingga frasa README staging itu keliru; perbaikannya termasuk dalam commit kalibrasi `fb16a73` yang telah di-push pada 7 Desember 2026, dengan pemisahan token antrean scoped dijadwalkan sebagai hardening GW-14. PR kalibrasi docs-only telah digabung ke staging melalui PR #213 (merge commit `0b88ce2`) tanpa memicu CI/deploy; perbaikan README token tetap pada branch `docs/gateway-token-contract` sampai filter `*.md` CI diperbaiki atau pemicu pipeline diterima pemilik. Jangan menyalin draf dari worktree `/tmp` ke ref lain tanpa cara penyimpanan yang disepakati pemilik. Terkait slot, pemilik menegaskan kembali pada 7 Desember 2026 bahwa “cadangan naik menjadi utama” sudah tidak berlaku; langkah 4 `UJI-ANTREAN-NYATA.md` telah diselaraskan ke perilaku slot tetap pada tanggal yang sama, sedangkan vault PRD/Rencana menunggu penyelarasan FR-04 bersama rancangan retry GW-08.

Jangan menyimpan nomor, isi pesan, QR, OTP, token, kunci, sandi, atau data
sesi dalam workflow, hasil, commit, atau chat. Laporan praktis juga menyebut
ada salinan data penerima di vault; penanganannya memerlukan peninjauan dan
izin pemilik, bukan pembacaan atau penghapusan otomatis.

## 8. Penutupan sesi atau serah-terima

- Perbarui ID yang disentuh, cakupan hasil, ref/PR, pengampu, bukti dan
  pekerjaan berikutnya. Jika tidak ada perubahan status, katakan demikian.
- Tautkan dokumen baru dari ID terkait dan perbarui peta cakupan bila ada
  kebutuhan baru. Hindari membuat dokumen status kedua yang berdiri sendiri.
- Catat konflik dan dokumen yang masih tertinggal sebagai pekerjaan terbuka;
  jangan menyatakan seluruh dokumen konsisten sebelum ditinjau.
- Sebut tindakan yang **tidak** dijalankan jika penting: misalnya tidak ada
  VM, deploy, migrasi, pairing, pengiriman, atau tes koneksi palsu.
- Jangan melakukan commit, push, merge, menghapus data, atau tindakan
  operasional hanya karena checklist dokumentasi selesai.
