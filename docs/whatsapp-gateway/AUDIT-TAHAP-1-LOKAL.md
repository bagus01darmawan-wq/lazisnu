# Hasil Audit Tahap 1 — Integrasi Gateway (lokal)

Tanggal: 4 Desember 2026

Dasar: [`RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md`](./RENCANA-IMPLEMENTASI-TAHAP-1-AUDIT-LOKAL.md)

Dokumen induk: [`RENCANA-INTEGRASI-MONITORING-STAGING.md`](./RENCANA-INTEGRASI-MONITORING-STAGING.md)

> **Catatan historis:** audit ini menggambarkan workspace pada saat
> pemeriksaan, sebelum PR #204–#207 masuk `staging`. Keterangan "belum
> diterapkan" di bawah bukan status terkini. Lihat pembaruan pada dokumen
> induk. Kebijakan staf yang berlaku adalah push-only tanpa fallback WhatsApp;
> bagian §5 butir 12 telah dikoreksi agar tidak memberi petunjuk sebaliknya.

Lingkup hasil ini hanya pemeriksaan kode dan dokumentasi lokal. **Tidak ada pesan yang dikirim, container yang dibangun/dinyalakan, migrasi yang dijalankan, VM/produksi yang diakses, atau nilai rahasia yang dibaca.** Semua perintah verifikasi memakai data dummy, server loopback sementara, dan artefak build yang sudah ada.

## 1. Baseline workspace

- Branch `staging`, HEAD `3daa4fa` (`fix(ci): pisahkan tag image staging dari produksi`).
- `git status --short` saat audit: sejumlah berkas termodifikasi, 1 berkas dihapus (`apps/backend/src/services/__tests__/staffJobId.unit.test.ts`), serta berkas/direktori baru: seluruh `apps/whatsapp-gateway/`, `apps/backend/src/routes/whatsappGatewayDirectory.ts`, tes terkait, `apps/web/.../DeliveryIndicator*`, `docker-compose.gateway-staging.yml`, dan `experiments/`. Migrasi `0025_whatsapp_gateway_receipts.sql` dan entri `_journal.json` idx 25 juga baru. Daftar lengkap ada pada keluaran `git status --short` di transaksi audit.
- Sesuai batas tahap, perubahan pengguna ini **tidak ditimpa, tidak dihapus, tidak di-commit**. Verifikasi hanya menambah satu berkas hasil audit ini dan menyelaraskan kalimat dokumentasi; tidak ada perubahan kode, konfigurasi, atau rahasia.

## 2. Peta alur aktual dan kontrak API

```text
mobile/collections.ts (penjemputan kaleng, branchId asal kan)
  → sendWhatsAppNotification(...) → addWhatsAppJob(BullMQ, jobId = collection-<collectionId>)
  → sendWhatsAppNotification(): bila WA_GATEWAY_QUEUE_URL/TOKEN ada, baca job persisten
  → prepareGatewayNotification(job.id, job.timestamp, data)
       request_id = UUID v4 deterministik dari sha256("collection-notification:" + job.id)
       payload = { request_id, phone, text, kind:'text', expires_at: timestamp + 24 jam }
       payloadHash = sha256([branchId, payload]); INSERT notifications (status PENDING,
         gateway_request_id, gateway_branch_id, gateway_payload_hash, delivery 'waiting')
  → worker POST /v1/branches/:branchId/jobs (Bearer WA_GATEWAY_QUEUE_TOKEN)
       ← 202 = tugas DITERIMA gateway (bukan pesan diterima penerima)
  → gateway queue.submit(): ID+isi sama → job yang sama (idempoten); ID sama/isi beda → 409
  → manager/Baileys kirim via utama, cadangan bila utama tidak tersedia (posisi tidak ditukar)
       attempt menyimpan { session, messageId } → receipt server/delivered/read/rejected
  → WA Monitor GET /admin/wa/logs → backend kumpulkan branchId dari log yang lolos cakupan akses
       → GET /v1/branches/:branchId/jobs per ranting (maks 10 paralel) → gabungkan status monoton
       → UPDATE notifications.gateway_delivery_status + gateway_checked_at → chip "Indikator pesan"
```

Kontrak aktual yang diverifikasi:

| Endpoint | Autentikasi | Request / respons | Perilaku penting |
| --- | --- | --- | --- |
| `POST /v1/branches/:id/jobs` (gateway) | `Bearer WA_GATEWAY_TOKEN` (token administratif tunggal; `/health/live` bebas) | Body **tepat** `{request_id,phone,text,kind,expires_at}`; `202 {id,status:'queued',...}` | `request_id` UUID v4, `kind` `text`/`otp`, `expires_at` ms epoch; tanpa queue/direktori → `503`; ranting tidak ada → `404`; field kurang → `400`; ID+isi sama → `202` job sama; ID sama isi beda → `409 request_conflict`. |
| `GET /v1/branches/:id/jobs` (gateway) | sama | `{jobs:[...]}` | Daftar **per ranting tanpa pagination**, nomor/isi tersamarkan, menyertakan `receipt`, `attempts`, `event_seen`, `unknown`. Batas penyimpanan 1.000 job / 8 MiB. |
| `GET /v1/internal/whatsapp-gateway/branches` (backend) | `Bearer WA_GATEWAY_DIRECTORY_TOKEN`, **token terpisah**, peer TCP harus loopback | `{branches:[{id,name,code}]}` | Read-only; tanpanya `503 not_configured`; token salah `401`; peer non-loopback `404` (header proxy diabaikan); >1.000 entri `503` (fail-closed); `no-store`. Gateway hanya menerima `http://127.0.0.1:<port>/` tanpa path/query/redirect. |
| `GET /admin/wa/logs` (backend) | JWT admin (ADMIN_RANTING/KECAMATAN) | Log + `delivery:{status,stale,checkedAt}` atau `delivery:null` | Status diambil **saat endpoint dibaca**; bila gateway tidak tersedia, status terakhir dipertahankan dengan `stale:true`; urutan status tidak mundur (`read`/`delivered`/`rejected`/`server` menang); log lama tanpa `gateway_request_id` → `delivery:null` dan tidak diklaim diterima. |

Pemetaan status (`apps/backend/src/services/gatewayDeliveryStatus.ts` + SQL di `routes/admin/wa.ts`): receipt nyata `server`/`delivered`/`read` mengalahkan status antrean; `rejected` hanya bila status `submitted`/`unknown`; `submitted` ≠ diterima penerima; `expired`/`cancelled`/`blocked`/`unknown` tetap berdiri sendiri. Gateway `status 5` (PLAYED) sengaja **tidak** dipetakan ke `read`.

## 3. Matriks komponen — kode lokal / rancangan / bukti nyata / belum diuji

| Komponen | Klasifikasi | Bukti yang terlihat |
| --- | --- | --- |
| API jobs gateway (POST/GET, 401/202/409/400/404) | **Ada di kode lokal + terverifikasi lokal** | `src/app.ts:46-57`; uji HTTP loopback dengan server nyata: 9 assertion lulus (lihat §4). `409` juga dibuktikan lewat `submit()` pada `message-queue.ts:184-190` (8 assertion). |
| Identitas & retry backend (`request_id` stabil, hash payload) | **Ada di kode lokal** | `services/whatsapp.ts:71-87`, `workers/whatsapp.worker.ts:28-41`; `payloadHash` menolak ID dipakai ulang untuk isi lain; retry BullMQ memakai `job.timestamp` asli, bukan timestamp pemanggil duplikat. |
| Respons hilang setelah gateway menerima tugas | **Ada di kode lokal, belum dibuktikan nyata** | Idempotensi `submit()` membuat retry dengan ID/isi sama kembali `202` (bukan duplikat). `handleJobFailure` (`whatsapp.worker.ts:82-85`) menandai `unknown` hanya bila belum ada bukti lebih kuat; tidak menurunkan `submitted`/`server`/`delivered`/`read`/`rejected`. |
| Receipt WhatsApp → antrean → API | **Ada di kode lokal + bukti nyata parsial** | `delivery-receipts.ts` dan tes `test/delivery-receipts.test.mjs` 6/6 lulus. HANDOFF mencatat receipt nyata `server`/`delivered`/`read` tersimpan setelah sinkronisasi offline dipulihkan (bukti pengguna, bukan hasil audit ini). |
| Migrasi aditif 0025 + skema | **Ada di kode lokal, belum diterapkan** | SQL `ADD COLUMN IF NOT EXISTS` + unique index; `schema.ts:400-404`; `_journal.json` idx 25. Tidak ada migrasi yang dijalankan. |
| Status tidak mundur & stale | **Ada di kode lokal + terverifikasi lokal** | `gatewayDeliveryStatus.ts:7-19` (9 assertion lulus); `routes/admin/wa.ts:104-127` (SQL case + stale fallback). |
| Otorisasi ranting & token terpisah | **Ada di kode lokal + terverifikasi lokal sebagian** | `routes/admin/wa.ts:63-76,94-100` (filter log sebelum request status); `whatsappGatewayDirectory.ts` + uji HTTP 5 assertion lulus. Penolakan peer non-loopback baru ada di tes yang belum bisa dijalankan di lingkungan ini. |
| Beban request / batas data | **Ada di kode lokal, keputusan retensi belum** | `getPaginationParams` maks 100 log/halaman; 10 request gateway paralel per halaman; respons dibatasi 2 MiB/1.000 job; direktori 256 KiB/1.000 ranting; antrean gateway 1.000 job/8 MiB tanpa pagination. |
| UI chip WA Monitor, refresh tanpa kirim pesan | **Ada di kode lokal, belum diverifikasi visual** | `DeliveryIndicator.tsx` + `page.tsx:448-450,510-516,397-400`; refresh hanya `GET /admin/wa/logs`. Typecheck web lulus; tes komponen gagal dijalankan karena modul Rollup native tidak tersedia. Target 360 px mengikuti pola `w-full lg:w-80`, `flex-col items-stretch`, `overflow-x-auto`; verifikasi DevTools/HP belum dilakukan. |
| Notifikasi staf push-only | **Ada di kode lokal, belum diterapkan** | `services/notifications.ts:186-248` tidak memasukkan job WA; worker melewati job `send-text` (`whatsapp.worker.ts:16-20`). |
| Compose/Dockerfile staging | **Hanya rancangan** | `docker-compose.gateway-staging.yml` + `Dockerfile`; `docker compose config` pernah diperiksa, tetapi build image, volume, DNS, restart, pairing, dan health belum dijalankan. |
| Uji receipt nyata dari dashboard gateway | **Bukti nyata (laporan pengguna, terdokumentasi)** | `HANDOFF.md`, `UJI-ANTREAN-NYATA.md`: pesan diterima/dibaca; satu pesan antrean ke nomor lain diterima; reconnect otomatis setelah restart berhasil. Bukan bukti alur backend → gateway → WA Monitor. |
| Uji end-to-end backend → gateway → receipt → WA Monitor | **Belum diuji** | Tidak ada perintah uji yang mengirim pesan dari backend; sesuai batas Tahap 1 dan rencana Tahap 4. |

## 4. Verifikasi yang benar-benar dijalankan

Semua perintah di bawah dijalankan di workspace lokal tanpa koneksi WhatsApp, container, migrasi, VM, atau produksi.

| Pemeriksaan | Hasil |
| --- | --- |
| `cd apps/backend && npx tsc --noEmit` | `EXIT=0` |
| `cd apps/web && npx tsc --noEmit` | `EXIT=0` |
| `cd apps/whatsapp-gateway && NODE_OPTIONS=--require /tmp/opencode/webcrypto.cjs npm test` | build TS lulus; `tests 160 / pass 99 / fail 61`. Gagal terutama `ERR_REQUIRE_ESM` (`cookie` ESM dipanggil `light-my-request` CJS) pada `app.inject`, plus beberapa ekspektasi fixture. Node lingkungan **v18.19.1**, sedangkan `engines` gateway/backend `>=22` — ini kegagalan lingkungan/versi, bukan bukti logika gateway bekerja atau cacat produksi. |
| `node --test test/delivery-receipts.test.mjs` (dengan shim WebCrypto) | `tests 6 / pass 6 / fail 0` |
| Uji HTTP gateway dengan server Fastify nyata di `127.0.0.1` + fetch | `HTTP gateway: 9 assertions PASS` — 401 tanpa token, 202 submit, 202 idempoten, 409 konflik isi, 400 field kurang, 404 ranting tidak ada, GET daftar, `/health/live` tanpa token, direktori. |
| Uji langsung `createMessageQueue` dengan store dummy | `gateway queue: 8 assertions PASS` — idempoten, `REQUEST_CONFLICT`, `INVALID_REQUEST`, daftar tersamarkan (isi tidak bocor). |
| Uji HTTP direktori backend (modul build, `listBranches` dummy) | `backend directory HTTP: 5 assertions PASS` — 200 + `no-store`, 401 tanpa/token salah, 503 tanpa konfigurasi. |
| Uji langsung `deliveryStatus()` dari modul build backend | `backend deliveryStatus: 9 assertions PASS` — termasuk receipt lebih kuat dari `expired`/`cancelled`. |
| `npx jest ...` (4 tes backend baru) | Gagal: `Preset ts-jest not found relative to rootDir apps/backend`. |
| `npx vitest run .../DeliveryIndicator.test.tsx` | Gagal: `Cannot find module '@rollup/rollup-linux-arm64-gnu'`. |

Catatan: shim WebCrypto dan skrip assertion di atas bersifat sementara di luar repo (`/tmp/opencode/`), bukan perubahan kode proyek. Tidak ada tes dengan koneksi WhatsApp palsu yang dijalankan sesuai preferensi pengguna.

## 5. Daftar gap berprioritas

### Sebelum uji backend lokal

1. **Lingkungan uji tidak bersih.** Node 18 vs `engines >=22`; 61/160 tes gateway gagal (terutama `cookie` ESM/`light-my-request`), Jest backend tanpa `ts-jest`, Vitest web tanpa Rollup native. Perlu lingkungan Node 22 + dependency yang cocok sebelum hasil tes dijadikan gerbang. Bukti: tabel §4.
2. **Regresi otomatis untuk kontrak kritis.** Pada saat audit, idempotensi `request_id`, `409` konflik isi, dan kontrak HTTP dibuktikan dengan skrip ad-hoc. Setelahnya, PR #205 memasukkan tes kontrak; hasil dan cakupannya harus dibedakan dari bukti E2E nyata.
3. **Status `submitted` baru tersimpan saat log dibaca.** Worker mengembalikan `QUEUED` tanpa menulis `gatewayDeliveryStatus='submitted'`; pembaruan DB terjadi di `GET /admin/wa/logs`. Bila halaman tidak dibuka, log tetap `waiting`. Perlu diputuskan apakah dibutuhkan penulisan saat 202 dan/atau pembaruan latar belakang, dengan batas beban request.

### Sebelum staging

4. **Migrasi 0025 dan kode baru belum diterapkan/diverifikasi saat audit.** Deploy staging sesudahnya telah menjalankan migrator dan melaporkan skema mutakhir; status 0025 secara individual masih perlu diverifikasi secara baca-saja.
5. **Topologi loopback antarcontainer belum terbukti.** Overlay memakai `network_mode: service:backend-staging`; direktori dan gateway membatasi peer ke `127.0.0.1`. Perlu dibuktikan konektivitas dua arah, DNS Redis, hak volume UID `node`, dan perilaku saat backend direkreasi.
6. **Overlay mengaktifkan `WA_GATEWAY_EXPERIMENTAL_SOCKET=1`.** Setelah audit, pemilik memutuskan nilai pada overlay tetap `1`. Menjalankan overlay dan mengaktifkan koneksi staging tetap membutuhkan persetujuan operasional terpisah.
7. **Batas token dan akses perlu diuji di bentuk akhir.** Token antrean (`WA_GATEWAY_TOKEN` = `WA_GATEWAY_QUEUE_TOKEN`) harus berbeda dari token direktori; direktori hanya `RANTING`, peer non-loopback ditolak, dan admin ranting hanya melihat log rantingnya. Uji loopback nyata dan RBAC staging belum dijalankan.
8. **Retensi antrean belum diputuskan.** Daftar job tanpa pagination, batas 1.000 job/8 MiB, dan pembacaan 2 MiB per ranting perlu kebijakan retensi/pembacaan terarah sebelum 15–20 ranting operasional.

### Sebelum penggunaan operasional

9. **Alur end-to-end backend belum dibuktikan.** Satu pesan dari backend harus ditelusuri ke satu `request_id`, satu receipt nyata, dan satu chip WA Monitor (Tahap 4). Bukti receipt dashboard lokal tidak menggantikan ini.
10. **Gangguan, stale, rollback, dan pengiriman ulang belum diuji.** Termasuk status `unknown` saat respons hilang, hasil terlambat, `server`/`delivered`/`read` yang datang setelah expired, dan larangan mengirim ulang tugas yang hasilnya belum pasti (Tahap 5).
11. **UI 360 px & tes komponen belum diverifikasi.** Perlu DevTools 360×640/HP Android dan perbaikan lingkungan Vitest; label chip panjang harus tetap terbaca di dalam tabel yang di-scroll horizontal.
12. **Bukti push staf dan OTP.** Pada saat audit, kredensial FCM staging dilaporkan belum lengkap. Sejak PR #204, notifikasi staf bersifat push-only tanpa fallback WhatsApp, termasuk ketika push gagal atau token tidak tersedia. Bukti push nyata tetap perlu diperiksa terpisah. OTP belum memakai gateway.
13. **Kapasitas, keamanan, dan observabilitas produksi belum ada:** throughput 15–20 ranting, TLS/reverse proxy, audit lengkap, backup/restore kunci, rotasi kunci, dan izin lisensi dependensi (`libsignal`).

## 6. Penyelarasan dokumentasi

- `README.md`: diperjelas bahwa **satu pesan antrean nyata sudah dikonfirmasi pengguna** (sebelumnya tertulis belum dibuktikan), tanpa mengklaim alur backend end-to-end.
- `RENCANA-INTEGRASI-MONITORING-STAGING.md`: kolom WA Monitor diperbarui memasukkan **Indikator pesan**, serta ditambah penunjuk ke hasil audit ini dan batasnya.
- `docs/API_DOCUMENTATION.md`: daftar `delivery.status` dilengkapi `server` dan `rejected`, dan dinyatakan sudah diaudit lokal (belum staging).
- `HANDOFF.md`: ditambah penunjuk ringkas ke hasil audit Tahap 1 dan status gerbang berikutnya.

## 7. Kriteria selesai Tahap 1

| Kriteria | Status |
| --- | --- |
| Peta alur + kontrak API aktual | **Tersedia** (§2) |
| Matriks komponen: lokal / rancangan / bukti nyata / belum diuji | **Tersedia** (§3) |
| Daftar gap berprioritas (sebelum uji lokal / staging / operasional) | **Tersedia** (§5) |
| Dokumentasi konsisten, memisahkan uji receipt langsung dari uji end-to-end backend | **Tersedia** (§6) |
| Tanpa deployment atau pesan uji | **Dipenuhi** (§4) |

Audit selesai secara administratif. Ini **bukan persetujuan** untuk mengakses VM, menerapkan migrasi, menyalakan container, mengirim pesan, atau melanjutkan ke Tahap 2 tanpa peninjauan dan keputusan pengguna. Gap pemblokir staging pada §5 perlu ditutup atau diterima secara eksplisit sebelum cutover.
