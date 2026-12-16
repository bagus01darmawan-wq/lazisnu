# Peta perubahan dan ketergantungan untuk pembagian PR

Tanggal pemetaan: 4 Desember 2026  
Sumber pembanding: `Peta perubahan dan ketergantungan(3).txt` dari Notes, status Git saat ini, diff working tree, dan PR #204 di GitHub.

**Status 11 Desember 2026.** Riwayat pembagian PR di bawah merekam urutan integrasi. [Workflow Gateway WhatsApp](WORKFLOW-GATEWAY-WHATSAPP.md#5-daftar-kerja-awal) mencatat PR yang sudah masuk, status deploy staging, dan pekerjaan berikutnya untuk seluruh ID GW.

## Ringkasan

Pemisahan berdasarkan hasil yang dapat ditinjau dan diuji tetap tepat:

1. **PR #204 — notifikasi staf push-only:** sudah dibuat dan di-push; tetap draft.
2. **PR gateway — pesan pemilik → gateway → WA Monitor:** satu rangkaian fitur yang saling bergantung; buat sebagai PR terpisah dan susun di atas PR #204 atau setelah PR #204 masuk ke `staging`.
3. **PR dokumentasi audit/rencana:** dapat terpisah dari implementasi; README/kontrak minimum yang diperlukan untuk meninjau kode boleh ikut PR gateway.
4. **Eksperimen/PoC dan perubahan lain:** jangan ikut otomatis ke PR gateway.

Peta ini hanya mengelompokkan perubahan. Tidak ada kode yang dipindah, di-stage, di-commit, atau dijalankan.

## Snapshot repo dan PR

### Working tree utama

Diukur sebelum file peta ini dibuat:

- Branch lokal: `feat/staff-notifications-push-only`
- HEAD lokal: `26ff5ee`
- 16 file tracked termodifikasi, 0 terhapus, 154 file baru/tidak tracked, 0 staged.
- Diff tracked: 198 penambahan dan 18 penghapusan baris.
- Rincian file baru: 83 di `apps/whatsapp-gateway/`, 62 di `experiments/`, 5 backend, 3 web, dan 1 Compose overlay.
- File peta ini sendiri menambah satu file tidak tracked setelah snapshot di atas.

Working tree utama masih kotor. **Jangan memakai `git add -A` atau membuat commit dari branch ini untuk PR #204.**

### PR #204

- PR #204: `feat/staff-notifications-push-only` → `staging`, URL: <https://github.com/bagus01darmawan-wq/lazisnu/pull/204>
- Head remote saat pemetaan: `ed5615c`; PR masih draft.
- CI setelah `ed5615c` lulus pada backend, verify, CI status, dan CodeQL; job deploy yang tidak relevan dilewati.
- Working tree utama masih di `26ff5ee`, satu commit di belakang head remote. Worktree tes terpisah berada di `ed5615c`.

Karena itu, branch lokal utama bukan titik awal yang mutakhir untuk PR gateway. Ambil basis terbaru dengan aman di worktree/branch terpisah sebelum menyusun PR berikutnya.

## PR #204 — notifikasi staf push-only

**Status: sudah di-push; jangan masukkan ulang ke PR gateway.**

Perubahan PR ini mencakup:

- `apps/backend/src/services/notifications.ts` dan `periodDrafts.ts`
- Bagian push-only pada `apps/backend/src/services/queues.ts`, `services/whatsapp.ts`, dan `workers/whatsapp.worker.ts`
- Tes `notifications-push-only.test.ts`, `staff-legacy-job.test.ts`, dan perubahan fixture `notifications.integration.test.ts`
- Penghapusan `staffJobId.unit.test.ts` yang menguji antrean staf lama
- Dokumentasi kebijakan staf pada `docs/API_DOCUMENTATION.md` dan dokumen C1 di `docs/implementation/` serta `docs/tinjauan/`

Commit `ed5615c` menambahkan token FCM mock untuk staf keuangan ranting dan MWC pada fixture sapuan. Perubahan ini memperbaiki deduplikasi untuk push yang berhasil; itu bukan perubahan gateway.

## PR gateway — integrasi pesan pemilik end-to-end

### Alur dan dependensi

```text
Penjemputan online/offline
  → collection memiliki branchId
  → addWhatsAppJob (BullMQ)
  → request_id stabil + hash payload disimpan ke notifications
  → whatsapp.worker POST ke antrean gateway
  → gateway queue memilih sesi utama/cadangan dan mengirim melalui Baileys
  → receipt gateway
  → GET /admin/wa/logs membaca status setelah otorisasi ranting
  → WA Monitor menampilkan DeliveryIndicator
```

Kontrak antarbagian yang harus tetap selaras:

1. `branchId` harus ikut dari alur online dan offline hingga job BullMQ.
2. Migration `0025_whatsapp_gateway_receipts.sql` dan `schema.ts` menyediakan ID request unik, ranting, hash payload, status, serta waktu pemeriksaan.
3. Backend worker memakai `WA_GATEWAY_QUEUE_URL` dan `WA_GATEWAY_QUEUE_TOKEN`; token direktori adalah kredensial terpisah.
4. ID request dan payload harus stabil saat retry; ID sama dengan payload berbeda ditolak.
5. `202`/`QUEUED` hanya berarti job diterima gateway, bukan pesan diterima penerima.
6. Backend memeriksa status hanya pada ranting yang sudah lolos batas otorisasi; UI mengikuti bentuk respons `delivery`.
7. Status kuat tidak boleh mundur; bila gateway tidak tersedia, status lama ditampilkan sebagai stale/tidak mutakhir.

### File gateway/backend/web yang saling bergantung

**Perubahan tracked gateway saat ini:**

- Backend sumber peristiwa dan job:
  - `apps/backend/src/routes/mobile/collections.ts`
  - `apps/backend/src/services/mobileSyncService.ts`
  - `apps/backend/src/services/queues.ts`
  - `apps/backend/src/services/whatsapp.ts`
  - `apps/backend/src/workers/whatsapp.worker.ts`
- Backend konfigurasi, skema, dan API:
  - `apps/backend/src/app.ts`
  - `apps/backend/src/config/env.ts`
  - `apps/backend/src/database/schema.ts`
  - `apps/backend/src/database/migrations/meta/_journal.json`
  - Baru: `apps/backend/src/database/migrations/0025_whatsapp_gateway_receipts.sql`
  - Baru: `apps/backend/src/routes/whatsappGatewayDirectory.ts` dan `routes/__tests__/whatsapp-gateway-directory.test.ts`
  - `apps/backend/src/routes/admin/wa.ts`
  - Baru: `apps/backend/src/services/gatewayDeliveryStatus.ts` dan `services/__tests__/gatewayDeliveryStatus.test.ts`
- Web:
  - `apps/web/src/app/dashboard/wa-monitor/page.tsx`
  - Baru: `DeliveryIndicator.tsx`, `DeliveryIndicator.test.tsx`, dan `page.test.tsx` di direktori WA Monitor.
- Infra/kontrak:
  - Baru: `docker-compose.gateway-staging.yml`
  - `.dockerignore` dan `.gitignore`
  - Bagian kontrak gateway pada `docs/API_DOCUMENTATION.md`
- Gateway mandiri: 83 file baru di `apps/whatsapp-gateway/`, termasuk `package.json`, lockfile, Dockerfile, konfigurasi, sumber, tes, skrip, dan dokumentasi.

**PR #204 dan PR gateway menyentuh file yang sama.** Perubahan gateway adalah hunk terpisah di:

- `apps/backend/src/services/queues.ts`
- `apps/backend/src/services/whatsapp.ts`
- `apps/backend/src/workers/whatsapp.worker.ts`
- `docs/API_DOCUMENTATION.md`

Jangan memisahkan berdasarkan nama file saja. PR gateway perlu mempertahankan aturan PR #204 bahwa job staf `send-text` tidak dikirim lewat WhatsApp. Pilihan yang paling bersih adalah membuat PR gateway bertumpuk sementara di atas head PR #204 (base PR gateway = branch PR #204), sehingga diff PR gateway hanya berisi tambahan gateway. Setelah PR #204 di-merge ke `staging`, retarget/rebase PR gateway ke `staging`. Alternatifnya, tunggu PR #204 masuk ke `staging` sebelum membuat PR gateway.

### Isi gateway yang perlu dipilah sebelum PR

Tidak semua 83 file di `apps/whatsapp-gateway/` otomatis merupakan bagian inti fitur:

- **Runtime dan tes kontrak inti:** `src/app.ts`, `message-queue.ts`, `queue-types.ts`, `send-text.ts`, `sender-selection.ts`, `delivery-receipts.ts`, `branch-directory.ts`, `connection-manager.ts`, `session-store.ts`, `ownership-lease.ts`, `recovery.ts`, dashboard/API terkait, serta tes kontrak yang sesuai.
- **Patch Baileys:** `scripts/patch-baileys-offline-sync.mjs` dijalankan oleh `prebuild` dan `prestart`; ia bergantung pada `scripts/offline-batch-patch.mjs` dan versi Baileys yang dipatok. Jika fitur ini diperlukan, keduanya bagian dari runtime/build PR gateway—bukan eksperimen yang boleh tertinggal begitu saja. Perubahan dependensi ini perlu ditinjau dan dites tersendiri.
- **Kandidat eksperimen internal gateway:** `src/lifecycle-experiment.ts`, `src/transaction-lifecycle-experiment.ts`, serta tes `*experiment*`, `instrumented-*`, dan `baileys-real-end-experiment.test.mjs`. Jangan sertakan otomatis; tentukan apakah dipelihara sebagai eksperimen terpisah atau memang diperlukan untuk produk.
- Script `npm test` gateway menjalankan `test/*.test.mjs`, sehingga tes eksperimen ikut dalam test suite saat ini. Jika eksperimen dipisah, pastikan test script dan `tsconfig` tetap mencerminkan suite produk yang dimaksud.

### Gerbang review untuk PR gateway

- Overlay Compose saat ini mengatur `WA_GATEWAY_EXPERIMENTAL_SOCKET: '1'`. Ini mengaktifkan jalur socket eksperimental; tinjau dan putuskan nilainya sebelum merge atau penggunaan staging. **Jangan menjalankan overlay dalam pemetaan ini.**
- Migration 0025 masih belum diterapkan; peta ini tidak memberi izin menjalankannya.
- Belum ada bukti otomatis yang menyeluruh dari peristiwa backend hingga receipt/indikator WA Monitor. Tes unit dan kontrak tiap komponen bukan bukti end-to-end nyata.
- `apps/whatsapp-gateway/package.json` mensyaratkan Node `>=22`. Audit terdahulu menjalankan suite pada Node 18 dan hasilnya tidak layak dianggap sebagai validasi gateway; jalankan ulang dengan Node yang memenuhi syarat sebelum menyatakan tes lulus.
- Tahap 2–4 pada runbook adalah langkah operasional terpisah setelah implementasi ditinjau. Menyimpan atau mem-push runbook **bukan** menjalankan staging, migrasi, pairing, atau pengiriman pesan.

## PR dokumentasi audit dan rencana

Default yang disarankan: pisahkan dokumentasi rollout agar dapat ditinjau tanpa mencampur kode implementasi. Kelompok kandidat:

- `apps/whatsapp-gateway/AUDIT-TAHAP-1-LOKAL.md`
- `RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md` sampai `RENCANA-IMPLEMENTASI-TAHAP-6-SKALA-DAN-OTP.md`
- `RENCANA-INTEGRASI-MONITORING-STAGING.md`
- `RENCANA-PEMULIHAN-PENAUTAN.md`, `RENCANA-UJI-FAILOVER.md`, `RENCANA-UJI-KIRIM.md`
- `RISET-RESTART-515-DAN-PENYEDIA-GATEWAY.md`, `UJI-ANTREAN-NYATA.md`, `UJI-PENAUTAN-515.md`
- `audit/baileys-async-inventory.json`

`README.md` dan `HANDOFF.md` boleh ikut PR gateway bila dibutuhkan untuk menjelaskan instalasi, batas penggunaan, dan kontrak fitur. `AGENTS.md` adalah panduan kerja repo; sertakan hanya bila memang ingin memeliharanya sebagai instruksi proyek. `docs/API_DOCUMENTATION.md` berbeda: kontrak respons gateway diperlukan bersama PR gateway, tetapi hunk push-only milik PR #204 harus tetap dipertahankan.

`docs/ci/checklist-staging-cutover-nomor-pemilik.md` memperbarui status deployment awal backend staging tanggal 29 November, bukan implementasi gateway. Pisahkan dari PR gateway kecuali ada alasan review yang jelas.

## Eksperimen dan perubahan lain

- **62 file** di empat proyek `experiments/` bukan dependensi runtime gateway:
  - `whatsapp-candidate-v7-offline/`
  - `whatsapp-pairing-poc/`
  - `whatsapp-v7-live-poc/`
  - `whatsapp-webjs-adapter-offline/`
  Kelola terpisah; jangan ikut otomatis ke PR gateway.
- `apps/backend/src/services/__tests__/canBranchLock.test.ts` menambah tes alamat kosong yang tidak terkait gateway atau push-only. Pisahkan atau tunda.
- Penghapusan `staffJobId.unit.test.ts` sudah menjadi bagian PR #204; tidak ada penghapusan file itu di diff working tree saat pemetaan ini.

## Urutan PR yang disarankan

1. **PR #204 push-only:** sudah di-push; tunggu review/keputusan draft.
2. **PR gateway:** buat branch/worktree tersendiri dari basis terbaru; idealnya bertumpuk pada PR #204 agar overlap file tidak menggandakan diff. Masukkan hanya kode, tes, Compose, dan kontrak gateway yang sudah diklasifikasikan.
3. **PR dokumentasi:** audit dan runbook Tahap 1–6, bila dipilih terpisah.
4. **PoC/eksperimen dan perubahan C1 lain:** tetap di luar dua PR tersebut sampai diputuskan.
5. Setelah PR gateway tersedia dan disetujui, jalankan runbook sesuai gerbangnya. Uji staging, migrasi, atau pengiriman nyata memerlukan persetujuan tersendiri; peta ini tidak menjalankannya.

## Pembaruan setelah PR #207

Pembaruan ini mencatat bukti per 4 Desember 2026; bagian sebelumnya tetap
merupakan snapshot saat pemetaan, bukan status terkini.

### Status PR dan staging

- PR #204 (staf push-only), #205 (integrasi gateway), #206 (lockfile dan
  14 advisory), dan #207 (dua advisory baseline) sudah di-merge ke `staging`.
- Merge PR #207 menghasilkan commit
  `f90c05e7611f7f91d5b5f7cb152fd0e0d5f200c0`; [CI](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47341042942)
  dan [Security](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47341042930)
  lulus. Job deploy staging melaporkan berhasil.
- Log deploy #207 menunjukkan migrator database staging dijalankan dan
  melaporkan skema mutakhir, serta health dan probe autentikasi lulus. Log
  tersebut tidak menyebut migrasi `0025` secara individual; status spesifik
  0025 masih perlu diverifikasi melalui prosedur baca-saja yang disetujui.
  Pernyataan di bagian awal peta bahwa migrasi belum dijalankan adalah
  snapshot lama, bukan kepastian kondisi saat ini.
- Keputusan pemilik: nilai `WA_GATEWAY_EXPERIMENTAL_SOCKET` pada overlay
  tetap `1`. Nilai itu tidak membuktikan overlay sudah dijalankan atau
  gateway sudah tersambung; overlay dapat mengalihkan worker dan mencoba
  reconnect bila dijalankan dengan konfigurasi yang sesuai.
- Bukti penerimaan/pembacaan pesan dari dashboard gateway lokal yang
  dilaporkan pengguna tetap diakui. Alur nyata dari penjemputan backend
  sampai receipt dan WA Monitor belum dibuktikan.
- Pemeriksaan lanjutan lokal pada `f90c05e`, Node 24.15.0, di worktree
  terpisah: instalasi npm sesuai README dan build gateway lulus;
  `test/queue-api.test.mjs` lulus 1/1 dengan antrean/direktori dummy;
  verifikasi inventori Baileys lulus untuk 98 berkas JavaScript dan patch
  yang disetujui. Ini bukan audit menyeluruh, bukan seluruh suite gateway,
  dan bukan uji koneksi atau pengiriman WhatsApp nyata.

### Langkah berikutnya: dokumentasi rollout

[PR dokumentasi #208](https://github.com/bagus01darmawan-wq/lazisnu/pull/208)
sudah di-merge ke `staging` melalui `601dfaa5bf3f546747e1ee8551cde9e11cf13333`.
PR disiapkan dari `staging` setelah PR #207 dan memuat rencana integrasi
dan Tahap 1–6, beserta audit Tahap 1 sebagai catatan historis. Salinannya
ditempatkan di `docs/whatsapp-gateway/` agar termasuk pengecualian `docs/**`
pada workflow CI/Security; berkas asli pengguna di working tree utama tetap
tidak diubah. Instruksi PoC yang bertentangan atau memerlukan skrip yang tidak
tersedia tidak dimasukkan sebagai runbook aktif. Inventori patch Baileys sudah
masuk PR #205 dan tidak dimasukkan ulang.

PR #208 hanya memuat berkas `docs/**`; CI/Security tidak diharapkan berjalan
pada perubahan tersebut. Hasil validasi tautan dan `git diff --check` dicatat
di deskripsi PR.

Hal yang harus diselaraskan sebelum dokumen dipakai sebagai runbook:

1. **Status historis:** beberapa dokumen menyatakan kode, push-only, atau
   migrasi belum diterapkan. Pertahankan hasil audit sesuai waktu pemeriksaan,
   tetapi beri pembaruan yang membedakan merge/deploy backend dari aktivasi
   gateway dan status migrasi 0025 yang belum diverifikasi secara individual.
2. **Nomor utama/cadangan:** `UJI-ANTREAN-NYATA.md` menyarankan menukar
   posisi; itu tidak sesuai keputusan pengguna maupun pemilihan sender saat
   ini. Nomor tetap pada slot yang ditentukan; cadangan dapat dipakai tanpa
   mengubah posisi.
3. **Reconnect:** `RENCANA-PEMULIHAN-PENAUTAN.md` memuat rancangan
   eksperimental `shutdownAndDrain()` yang bukan syarat reconnect pilihan
   pengguna dan bukan bukti perilaku runtime. Pisahkan sebagai arsip riset;
   jangan jadikan pembuktian seluruh pekerjaan Signal berhenti sebagai
   prasyarat reconnect praktis.
4. **Push-only:** audit lama menyarankan mempertahankan fallback WhatsApp
   staf. Itu tidak sesuai kebijakan PR #204; notifikasi staf tetap push-only,
   termasuk ketika push gagal.
5. **Skrip PoC:** `UJI-PENAUTAN-515.md` merujuk skrip pairing yang tidak
   masuk `staging`. Jangan menerbitkannya sebagai prosedur aktif tanpa
   memperbarui atau memberi label historis.
6. **Flag dan persiapan:** overlay final diputuskan bernilai `1`; usulan
   persiapan terisolasi tanpa socket dalam Tahap 2 adalah langkah terpisah,
   bukan perubahan keputusan nilai overlay. Setiap konfigurasi yang benar-benar
   dijalankan tetap memerlukan persetujuan operasional.
7. **Cakupan CI:** CI PR #207 memeriksa backend, web, mobile dan typecheck
   workspace; workflow tersebut tidak menjalankan `npm test` gateway secara
   mandiri. Jangan menyamakan CI hijau dengan bukti E2E WhatsApp.

Setelah dokumentasi konsisten dan ditinjau, tahap operasional berikutnya
adalah persiapan staging sesuai gerbang Tahap 2. Akses/perubahan VM,
menjalankan overlay, pairing/reconnect, migrasi tambahan, dan pengiriman
pesan memerlukan persetujuan tersendiri.

## Pembaruan setelah PR #212 — 5 Desember 2026

Bagian sebelumnya tetap berupa snapshot saat pemetaan dan pembaruan #207.
Status terkini:

- PR #209–#212 sudah di-merge. #210 mempertahankan overlay dan menambah
  penantian readiness serta probe consumer; #211 menutup lima advisory
  `pnpm audit`; #212 memastikan Dockerfile menyalin `patches/` sebelum
  `pnpm install`.
- [CI `34ae138`](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47486163487)
  dan [Security `34ae138`](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47486163427)
  lulus. Build image dan Deploy staging berhasil; deploy produksi di-skip.
- Praktik berada di Tahap 3 secara konfigurasi/deploy. Tahap 4–6 belum
  terbukti. 15 tes gateway masih gagal, status `0025` belum diverifikasi
  individual, dan eksperimen/PoC masih belum dipisah dari working tree utama.
- Peta ini disertakan dalam perubahan dokumentasi lokal ini; belum di-commit
  ke `staging` dan tidak mengubah keputusan operasional apa pun.

Kalibrasi lengkap: [`whatsapp-gateway/STATUS-KALIBRASI-2026-12-05.md`](./whatsapp-gateway/STATUS-KALIBRASI-2026-12-05.md).
