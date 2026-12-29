# Laporan Verifikasi Batch Dokumentasi Sisir Aturan (PR #275)

- **Tanggal:** 29 Desember 2026
- **Status:** Pekerjaan dokumen selesai di branch `docs/sisir-aturan-verifikasi` — menunggu CI pada commit akhir dan keputusan merge dari pemilik.
- **Basis awal branch:** `origin/staging` (`d1c60c6`), dengan `origin/main` di `a2b3394`.
- **Tautan PR:** https://github.com/bagus01darmawan-wq/lazisnu/pull/275

---

## 1. Ringkasan untuk Pemilik (bahasa sederhana)

Batch yang tertulis sebagai **"Batch berikutnya"** di berkas status sprint sebenarnya **sudah dikerjakan dan masuk ke branch `staging` hari ini (29 Desember 2026)** sebelum PR #275 dibuat:

1. **Temuan ke-2** (pola pencarian tes integrasi yang melewatkan 7 berkas tes di subfolder `routes/admin/__tests__` dan `routes/mobile/__tests__`) sudah masuk lewat **PR #271** (commit `5d2d6bb`).
2. **Temuan ke-1 dan ke-3 sampai ke-15** sudah masuk lewat **PR #272** (commit `af07d24`, 18 berkas: aturan `.agents/rules/`, `AGENTS.md`, `decisions-log.md`, dan dua berkas `.env.example`). Kode aplikasi tidak disentuh di PR #272.
3. **Mengapa berkas sprint menyesatkan:** PR #272 menuliskan label *"batch dokumentasi sisir aturan yang menyeleweng"* tanpa menjelaskan arti label itu di berkas. Lalu **PR #273** menetapkan nama batch yang sama sebagai **"Batch berikutnya"**, padahal isinya sudah di-merge. Setelah itu **PR #274** menimpa baris `Diperbarui` untuk urusan CI, tetapi meninggalkan baris `Batch berikutnya` tersebut.

Karena itu PR #275 **tidak mengulang penyuntingan massal dari nol**. PR ini memeriksa ulang hasil #271/#272 terhadap kode aktual, memperbaiki selisih nyata yang masih tersisa, dan merapikan berkas status sprint supaya agent berikutnya tidak mengerjakan ulang pekerjaan yang sudah selesai.

Makna label *"menyeleweng"* tidak ditulis sebagai fakta karena tidak terdokumentasi di repo dan tidak diasumsikan oleh agent.

---

## 2. Batas Pekerjaan (apa yang boleh dan tidak boleh disentuh)

- Hanya berkas **Markdown (`.md`)**: aturan `.agents/rules/`, `AGENTS.md`, `README.md`, `ARCHITECTURE.md`, `docs/`.
- **Tidak mengubah kode aplikasi** di `apps/*/src`, kode `packages/`, berkas workflow CI (`.github/`), skrip `scripts/`, `.env.example`, database, maupun migrasi.
- Tidak menjalankan migrasi database.
- Tidak mengulang perubahan PR #271 dan #272.
- Dokumen UI `07-pedoman-web.md`, `11-design-critique.md`, dan `12-standar-ui-web.md` **tidak diubah sama sekali** dan tetap berstatus **PAUSE** (terverifikasi labelnya masih ada di baris 8 `07`, baris 7 `11`, baris 7 `12`).
- Tidak merge PR ke `staging` tanpa instruksi eksplisit pemilik.
- Karena seluruh perubahan berupa `.md` / `docs/` / `.agents/`, job `decide` di `.github/workflows/ci.yml` (baris 228–243) mengklasifikasikannya sebagai **dokumen murni**: semua job kode/tes di-skip, sedangkan `changes`, `CI status`, dan Gitleaks tetap berjalan.

---

## 3. Cara Menghitung 15 Butir (jujur soal nomor urut)

**Daftar bernomor 1–15 asli tidak ditemukan sebagai berkas di repo** (sudah dicari di `docs/`, `.agents/`, isu, dan PR GitHub). Bukti yang tersedia di repo adalah:

- Body **PR #271** secara eksplisit menyebut *"Temuan sisir aturan 29 Desember 2026, temuan kedua"*. Jadi **hanya nomor "Temuan 2"** yang terverifikasi nomor aslinya.
- Body **PR #272** menyatakan: *"keputusan pemilik per temuan 1 dan 3-15 (temuan 2 sudah masuk lewat #271)"*, disertai 8 butir ringkasan dan diff nyata pada 18 berkas, ditambah ringkasan satu paragraf di baris 14 `10-sprint-aktif.md`.

Oleh karena itu tabel di bawah menyusun **15 topik yang mencakup seluruh bukti tersebut tanpa menambah atau mengurangi**, dengan aturan nomor:
- Baris **No. 2** adalah **Temuan 2 asli (nomor terverifikasi)**.
- Baris bernomor **1, 3, 4, …, 15** adalah **nomor urut susunan tabel ini** untuk 14 butir dari PR #272, **bukan klaim nomor urut asli di dokumen temuan yang tidak tersimpan**.

---

## 4. Tabel Verifikasi 15 Topik

Singkatan bukti: `B/` = `apps/backend/src/`, `M/` = `apps/mobile/src/`, `P/` = `apps/pwa/`. Nomor baris merujuk ke keadaan setelah penyuntingan di branch PR #275 (untuk berkas yang disunting, isi dibandingkan dengan kode sumber).

| No. urut | Topik | Asal bukti | Status hasil verifikasi terhadap kode/dokumen | Bukti sumber yang diperiksa & tindakan di PR #275 |
|---|---|---|---|---|
| 1 | Immutable `collections`: kebijakan tetap append-only, pagar database `0004` ditulis jujur | PR #272 (bullet 1) | **Sudah benar di `04-business-rules.md` dan `AGENTS.md`; dilengkapi di `ARCHITECTURE.md` (#275)** | `B/database/migrations/0004_immutable_rule.sql` hanya `DO INSTEAD NOTHING` untuk `DELETE` dan `UPDATE` dengan `WHERE NEW.nominal <> OLD.nominal`. `is_latest` benar di-drop di `0002_great_virginia_dare.sql:25`. **#275:** menambah catatan pembeda kebijakan vs pagar DB di `ARCHITECTURE.md` bagian 1. |
| 2 | Pola tes integrasi menjangkau subfolder `routes/*/__tests__` | **Temuan 2 asli** — body PR #271, commit `5d2d6bb` | **Sudah masuk dan sesuai kode; tidak diubah** | `apps/backend/package.json:16` kini memakai `jest --testPathPatterns='src/routes/.*/__tests__' --runInBand`, sesuai deskripsi PR #271. Tidak diulang. |
| 3 | Kontrak `BERISI`/`KOSONG` (`BR-06`) dan resubmit minimal 1, alasan minimal 5 karakter | PR #272 (bullet 3, `04-business-rules.md` BR-06) | **Sudah sesuai kode; tidak perlu diubah** | `B/routes/mobile/schemas.ts:79–108` (`refineResultAndNominal`: `BERISI` wajib > 0; `KOSONG` menolak nominal > 0; tanpa `result_outcome` wajib `nominal` ada; `visit_outcome === 'ISI'` menolak nominal ≤ 0), baris 180–185 (`nominal` `.int().min(0)` opsional), baris 203 & 214 (`.strict()` juga terverifikasi pada item, meneguhkan `BR-04`). `resubmitSchema` baris 225 & 227 memakai `.min(1)` dan `alasan_resubmit` `.min(5)`. |
| 4 | Dua jalur penugasan resmi; `generate-tasks` ditutup di batch kode tersendiri (D-05/D-06/D-29) | PR #272 (bullet 2 & bullet 5, D-29 di `decisions-log.md`) | **Keputusan sudah di `decisions-log.md`, tetapi belum tertulis di aturan area backend & API doc — dilengkapi di #275** | `decisions-log.md` D-05/D-06/D-29 sudah memuat koreksi. Di kode, `POST /scheduler/generate-tasks` masih hidup di `B/routes/scheduler.ts:79` dan `POST /scheduler/prepare-draft` di baris 163 (jadwal cron host komentar tgl 10 & 20 00:00 WIB di baris 153–160). `/v1/admin/period-drafts` terbukti terdaftar (`app.ts:317` prefix `/v1/admin` + `routes/admin/index.ts:15,40` + `routes/admin/periodDrafts.ts:44,73`). **#275:** menambah seksi `Scheduler & Penugasan (D-29)` di `08-pedoman-backend.md`, memberi penanda larangan pakai D-29 dan melengkapi contoh field response di `docs/API_DOCUMENTATION.md` §5.1 (`periodKey` berformat `YYYY-MM` dari `periodCalendar.ts:51–52`), melabeli ringkasan D-05 di `decisions-log.md`, dan menambah entri `Jangan Diulang` di `10-sprint-aktif.md`. Route kode tidak dihapus (batas batch). |
| 5 | Sesi permanen sliding & Redis denylist fail-open (D-02/D-08/D-30) | PR #272 (bullet 2, `decisions-log.md` D-02/D-08/D-30) | **Ditemukan sisa aturan lama yang bertentangan — diperbaiki di #275** | Kode `B/services/tokenService.ts:13–16,29–32,68–82` membuktikan rotasi lunak dan `isDeviceRevoked` fail-open (Redis null/error → `false`, hanya `console.warn`). `B/services/otp.ts:126–154` membuktikan gerbang OTP mengembalikan `unavailable` saat perintah Redis melempar error (route menjawab 503 di `routes/auth.ts:333–335`), sedangkan `redis === null` memakai penyimpanan memori lokal (`otp.ts:142–151`). **#275:** memperbaiki baris `Redis Fallback` di `00-project-overview.md` yang masih tertulis `Fail-closed di production (503)` menjadi perilaku fail-open khusus sesi + pembeda gerbang OTP; menambah aturan D-30 (jangan logout saat jaringan/5xx/gangguan Redis; hanya `REFRESH_REVOKED`/`ACCOUNT_DISABLED`/`OFFICER_DISABLED`/logout user) di `03-api-conventions.md`; melabeli ringkasan D-08 di `decisions-log.md`; menambah `Jangan Diulang`. |
| 6 | Daftar endpoint, skema, dan contoh kode salah diganti penunjuk ke sumber kebenaran | PR #272 (bullet 4 + bullet 7) | **Mayoritas sudah diganti penunjuk; 4 contoh/daftar salah ditemukan dan diperbaiki di #275** | (a) `08-pedoman-backend.md` punya contoh `jwtAuthMiddleware` hanya `jwtVerify()` dan `requireRole` membaca `req.user.role` — kode asli `authenticate` memeriksa `users.isActive` di DB dan mengisi `request.currentUser` (`B/middleware/auth.ts:51–70`), guard bernama `authorize` (baris 83). Diganti penunjuk. (b) `06-pedoman-mobile.md` menampilkan fungsi `toBatchPayload` yang menghilangkan `result_outcome`, `physical_condition`, `condition`, `visit_outcome`, `device_info` — kode aslinya di `M/services/offline/sync.ts:8–33` mengirim semuanya. Diganti penunjuk. (c) `06-pedoman-mobile.md` menulis jenis push `ASSIGNMENT_NEW` (tiap tanggal 1), `SYNC_FAILED`, `ANNOUNCEMENT` — ketiganya **0 kemunculan** di `apps/backend/src`. Push staf aktual dikirim dari `B/services/notifications.ts:229–256` dengan `data: { template, entity, recipient_user_id }`; `sendAssignmentNotification` di `fcm.ts:81` berisi `NEW_ASSIGNMENT` tetapi tidak punya pemanggil di `src`. Diganti penunjuk. (d) `ARCHITECTURE.md` menulis kolom audit `action` dan `timestamp` — kode skema `B/database/schema.ts:510,518` memakai `action_type` dan `created_at`. Dikoreksi. File penunjuk lama (`tasks.ts`, `scanClassification.ts`, `role-scope.ts`, `scope.ts`, `ownership.ts`) diverifikasi ada. |
| 7 | WhatsApp satu-satunya jalur resmi gateway Baileys; Fonnte/Meta dihapus di batch kode (D-32) | PR #272 (bullet 5, D-32, BR-03, `09-environment-variables.md`, `rules.md`) | **Arah Baileys sudah tertulis dan cocok dengan keputusan; aturan pemicu WA perlu diluruskan (lihat butir 8)** | `04-business-rules.md` BR-03, `00-project-overview.md` tabel stack & OTP, `08-pedoman-backend.md`, `09-environment-variables.md:59–77`, dan `rules.md:28` sudah menyatakan Baileys satu-satunya jalur dan melarang penambahan pemakaian Fonnte/Meta baru. Kode provider lama di `B/services/whatsapp.ts` (masih memuat cabang Fonnte/Meta dan membaca variabel `WA_PROVIDER`, `WA_BUSINESS_API_URL`, `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN` di baris 21–24) dan fallback OTP langsung di `B/routes/auth.ts:328–371` **memang masih ada** menunggu batch kode D-32 — didokumentasikan jujur, tidak dihapus di PR ini. |
| 8 | Kapan notifikasi WA ke pemilik kaleng dikirim (konsistensi `BR-03` dengan kode) | Bagian dari bullet 5 / `BR-03` di PR #272 | **Selisih nyata ditemukan: aturan lama menulis SEMUA insert kirim WA; diperbaiki di #275** | `B/routes/mobile/collections.ts:322–347` (submit) dan `B/services/mobileSyncService.ts:434–450` (batch sync) hanya memanggil `sendWhatsAppNotification` bila `can` + `recipientPhone` ada **dan `nominal > 0`**, dengan komentar eksplisit `Nominal Rp 0 tidak memicu WA ke pemilik`. Resubmit di `collections.ts:706` menambah syarat `!replayed`. Worker (`B/workers/whatsapp.worker.ts:24–53`) melewati job staf `send-text` (`staff_push_only`) dan melempar error di production/staging bila gateway tidak terkonfigurasi (teruji di `whatsappWorkerDirectGate.test.ts:47–63`). **#275:** `BR-03`, pilar 2 & alur inti di `00-project-overview.md`, dan bagian `BullMQ — WhatsApp Queue` di `08-pedoman-backend.md` diluruskan sesuai syarat kode tersebut. Bila pemilik menginginkan WA juga untuk KOSONG, itu keputusan kode baru (di luar batch dokumen ini). |
| 9 | Nama variabel environment selaras kode + `.env.example` PWA dan gateway | PR #272 (bullet 6, `09-environment-variables.md`, 2 berkas `.env.example`) | **Terverifikasi cocok; tidak ada perubahan diperlukan** | `apps/pwa/.env.example` memuat 6 variabel (`PORT`, `PWA_HOST`, `PWA_ORIGIN`, `PWA_REQUIRE_HTTPS`, `PWA_REVISION`, `LAZISNU_API_URL`) — sama persis dengan yang dibaca `P/server.mjs:448–456`, dan `LAZISNU_API_URL` memang wajib (`server.mjs:187` melempar error bila kosong). `apps/whatsapp-gateway/.env.example` memuat **16 nama variabel berbeda**: **15 baris `KEY=` aktif** (terhitung lewat pencarian pola `^[A-Z0-9_]+=`) plus **1 variabel tambahan yang dikomentari** (`WA_DASHBOARD_DEMO_PORT` di baris 62; baris komentar 37 mengulang variabel `WA_GATEWAY_EXPERIMENTAL_SOCKET` yang sudah terhitung) — semuanya cocok dengan `process.env` di `apps/whatsapp-gateway/src/index.ts:15–30`, `export-metrics.ts:2–4`, `dashboard-init.ts:5–8`, dan `dashboard-demo.ts:13`. Daftar WA lama di `09-environment-variables.md` hanya muncul sebagai catatan larangan pakai (`baris 61–67`). |
| 10 | Versi runtime Node (`>=22` engines lokal, Node 24 di CI/Docker) | PR #272 (bullet 7, `08-pedoman-backend.md:13–26`) | **Sudah benar; tidak perlu diubah** | Root `package.json:7–8` dan `apps/backend/package.json:6–8` keduanya `"node": ">=22"`. `ci.yml:67` `NODE_VERSION: '24'`. `Dockerfile` backend (`apps/backend/Dockerfile:1`), web (`apps/web/Dockerfile:1`), dan gateway (`apps/whatsapp-gateway/Dockerfile:1,11`) memakai `node:24-alpine`. |
| 11 | Platform mobile: 2 varian APK rilis + PWA untuk iPhone (D-17/D-24) | PR #272 (baris 14 sprint "APK 2 varian", `06-pedoman-mobile.md:20–21`, D-17/D-24) | **Aturan di `06` sudah benar, tetapi `00` dan `ARCHITECTURE.md` masih menulis 3 APK; diperbaiki di #275** | `.github/workflows/release.yml:88–102` matriks `build-release-apks` hanya punya 2 entri: `arm64-v8a` dan `armeabi-v7a` (tanpa `universal`). **#275:** memperbaiki `matriks 3 APK (…universal)` di `00-project-overview.md` dan `ARCHITECTURE.md` menjadi 2 APK per-ABI. Sekalian memperbaiki `Min SDK` di `06-pedoman-mobile.md` dari `Android 8.0 (API 26)` menjadi `API 24 (Android 7.0)` karena `apps/mobile/android/build.gradle:4` menyetel `minSdkVersion = 24`. |
| 12 | Peran non-PPK (label Staf Keuangan, tanpa BENDAHARA, web admin-only) dan keputusan D-19–D-28, D-31 | PR #272 (bullet 2: pencatatan D-19–D-32, `decisions-log.md`, `00-project-overview.md` tabel role) | **Keputusan sudah tercatat; label role lama di `ARCHITECTURE.md` dan ringkasan menu web di `README.md` diperbaiki di #275** | Enum `UserRole` di `packages/shared-types/src/index.ts:8–15` berisi 5 role tanpa `BENDAHARA` (D-11, D-22). Menu web di `apps/web/src/lib/menu-config.ts:16–18,30–99` hanya untuk `ADMIN_KECAMATAN` dan `ADMIN_RANTING` (sebagian menu khusus salah satu peran); `PETUGAS`/`STAF_*` diarahkan ke `/dashboard/aplikasi` (juga diuji di `apps/web/src/__tests__/middleware.test.ts`). **#275:** mengganti daftar role `(…, Bendahara)` di `ARCHITECTURE.md` menjadi 5 role aktual dengan penunjuk enum; menyelaraskan deskripsi menu web dan penjelasan peran di `README.md`. Catatan keputusan D-19–D-28/D-31 tetap dirujuk lewat `decisions-log.md` sesuai tangga wasit (tidak disalin penuh ke semua berkas). |
| 13 | Definisi selesai sebesar gerbang yang benar-benar jalan (sinkron dengan `cek-lokal.sh` dan `ci.yml` terbaru) | PR #272 (bullet 7: `AGENTS.md` definisi selesai) + konteks perubahan CI di PR #274 | **Deskripsi `AGENTS.md` tidak tepat — diperbaiki di #275** | `scripts/cek-lokal.sh:152–160` menjalankan `Test PWA` bila `B_PWA=1` dan `db:check-orphans` bila `B_BACKEND=1`, sehingga tulisan `AGENTS.md` dari #272 *"skrip ini tidak menjalankan tes"* keliru untuk PWA. Sebaliknya job Verify CI (`ci.yml:322–329`) menjalankan 3 tes skrip `node --test` yang tidak ada di `cek-lokal.sh`. Filter lokal `cek-lokal.sh:80–92` tidak mengecualikan `*.md` dan fallback `BASE` baris 59 memilih `origin/main` lebih dulu bila `@{push}` belum ada — berbeda dari `ci.yml` pasca #274 (baris 139–185 dan 228–243) yang mengabaikan `*.md` dan memperlakukan `docs/` serta `.agents/` sebagai dokumen murni. **#275:** menulis perilaku aktual itu secara jujur di `AGENTS.md` (termasuk anjuran `--base origin/staging` di branch baru), tanpa mengubah berkas skrip `.sh` maupun `.yml`. |
| 14 | Dokumen UI web `07`, `11`, `12` ditandai PAUSE menunggu tampilan mengikuti mock dashboard | PR #272 (bullet 7, baris 14 sprint) | **Terverifikasi masih PAUSE; sengaja tidak diubah isinya** | Label `⏸ PAUSE — 29 Desember 2026` dengan instruksi jangan dipakai sebagai acuan baru ada di `07-pedoman-web.md:8–12`, `11-design-critique.md:7`, dan `12-standar-ui-web.md:7`. PR #275 tidak menyunting ketiga berkas itu, hanya menambahkan pengingat di `10-sprint-aktif.md` (`Jangan Diulang`). |
| 15 | Tangga wasit hierarki aturan & model dua jalur `staging`/`main` di `AGENTS.md` | PR #272 (`AGENTS.md` diff: menambah "Hierarki aturan (tangga wasit)") | **Sudah ada dan konsisten dengan `ci.yml`; dipertahankan** | `AGENTS.md:15–25` memuat urutan wasit (`decisions-log` nomor terbaru → `04-business-rules.md` → aturan area lain → contoh/daftar salinan) dan prinsip kode aktual untuk "apa yang ada" vs keputusan untuk "apa yang seharusnya", serta model `staging` integrasi dan `main` lewat PR `CI status` hijau. Cocok dengan kontrak `ci.yml:11–15,28–35` (PR ke `staging` ikut di-CI, `main` deploy produksi otomatis saat push). |

---

## 5. Selisih Dokumen Non-Aturan yang Ikut Diluruskan di PR #275

Selain berkas aturan, pemeriksaan menemukan dokumen pintu masuk yang dibaca orang pertama kali ternyata masih merujuk keadaan lama:

1. **`README.md` (akar):**
   - Menyebut PWA masih *"Draft PR #241"* dan *"PWA belum ada di branch default"*, serta menautkan `docs/WORKFLOW-PWA-LAZISNU.md` yang **tidak ada di `staging`**. Faktanya lewat `gh pr view` dan `git log`: PR #241 berstatus **CLOSED tanpa merge (`mergedAt: null`)**, dan PWA masuk `staging` lewat **PR #253 (`9ff8e2d`, merged 17 Des 2026 01:48 UTC)**, **#256 (`1922b49`, merged 17 Des 2026 03:06 UTC)**, dan **#257 (`68c2d6b`, merged 17 Des 2026 14:55 UTC)**. `apps/pwa/package.json` pertama kali ditambahkan di commit `9ff8e2d` (#253).
   - Menyebut paket awal PWA tidak mencakup Web Push atau tombol **Generate PDF**: Web Push sudah ada sejak Batch 12 (`80a60df` membuat `apps/pwa/src/push.ts`, handler push di `service-worker.js`, dan kartu Notifikasi Perangkat di `account-profile.tsx`), dan tombol **Generate PDF** sudah ada di `apps/pwa/src/account-profile.tsx:421–424` yang ditampilkan untuk `isAk || isFinance` (`ADMIN_KECAMATAN` dan `STAF_KEUANGAN`, baris 553) pada baris BA `FINAL` (baris 402, 417–419).
   - Kartu biometrik di PWA ternyata ada (`account-profile.tsx:555–573`, judul "Keamanan Biometrik"), tetapi isinya menjelaskan passkey/WebAuthn **belum diaktifkan karena server belum menyediakan endpoint verifikasi WebAuthn** — sekarang ditulis apa adanya.
   - Pernyataan lama bahwa koreksi nomor WhatsApp dari layar riwayat Android/PWA masih di PR #241 diluruskan: di PWA UI ubah nomor sudah ada (`OwnerContact` di `apps/pwa/src/history.tsx:818–875` + `api.ts:304–311`); di aplikasi Android layar riwayat/detail baru **menampilkan** nomor (`CollectionHistoryDetailScreen.tsx:42` hanya meneruskan `owner_whatsapp` untuk tampilan; tidak ditemukan form ubah nomor di `apps/mobile/src/screens`).
   - Ditambahkan cara menjalankan PWA lokal dari `staging` yang cocok dengan `apps/pwa/package.json` (`build` → `start` menjalankan `node server.mjs`, port default `4173` dari `server.mjs:448`, wajib `LAZISNU_API_URL`).
2. **`docs/pwa-241-progress.md`:** ditambah blok catatan status terkini di bagian paling atas (tanpa menghapus/mengubah baris log sejarah di bawahnya) agar pembaca tidak mengira #241 masih draft dan Web Push masih backlog, sementara syarat rilis yang tertunda tetap ditegaskan belum lulus.
3. **`.agents/rules/10-sprint-aktif.md` dan `docs/implementation/decisions-log.md` (tabel Ringkasan Status):** sudah dijelaskan pada bagian 1 dan tabel di atas.
4. **`ARCHITECTURE.md` bagian audit & role & APK:** sudah dijelaskan pada tabel di atas.

---

## 6. Hal yang Ditemukan tetapi Sengaja Tidak Diubah di PR Ini

Agar batas batch dokumen tidak dilanggar (sesuai aturan batch eksplisit):

1. **Kode provider Fonnte/Meta dan variabel `WA_PROVIDER`, `WA_BUSINESS_API_URL`, `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`, `WA_TEMPLATE_*`** masih ada di `apps/backend` dan berkas konfigurasi non-markdown — memang menunggu **batch kode D-32**. Penghapusannya tidak dilakukan di sini. Catatan risiko penting untuk batch itu nanti: selama `WA_GATEWAY_QUEUE_URL`/`WA_GATEWAY_QUEUE_TOKEN` tidak terisi, OTP saat ini masih dapat jatuh ke `sendOtpMessage` jalur provider langsung (`routes/auth.ts:328–371`), sehingga gateway Baileys di server **wajib aktif** sebelum kode penghapusan Fonnte/Meta di-deploy.
2. **Endpoint `POST /scheduler/generate-tasks` masih hidup di kode** (`scheduler.ts:79`) — penutupannya menunggu **batch kode D-29**. Dokumen hanya diberi penanda jangan dipakai untuk fitur baru.
3. **Pengelolaan akun staf ranting oleh Admin Ranting (D-27)** masih berstatus `implementasi menyusul` di `decisions-log.md` dan tidak diimplementasikan di sini.
4. **Komentar/teks basi di berkas non-Markdown atau catatan keputusan historis** dibiarkan utuh di PR ini (mengubah `.yml`/`.ts` akan mematikan status "dokumen murni" di CI dan mengeluarkan batch dari batas dokumen):
   - Komentar `.github/workflows/release.yml:32–33` masih menyebut *"matrix tiga target"* padahal matriks di bawahnya 2 target.
   - Komentar/narasi lama pada teks keputusan D-05 di detail `decisions-log.md` baris 78 menyebut "BullMQ cron" sedangkan jadwal draf di kode dijalankan lewat panggilan HTTP cron ke `/prepare-draft` (baris pembaruan D-29 sudah ada di baris yang sama; baris komentar `release.yml` cocok untuk dibersihkan sekalian di batch kode/CI berikutnya).
5. **Skrip `scripts/cek-lokal.sh` tidak diubah** meskipun deteksi area `*.md` dan fallback `BASE`-nya berbeda dari filter `ci.yml` pasca #274 — karena perubahan pada `scripts/**` memicu area `infra` (semua job CI jalan). Perilaku nyatanya sudah didokumentasikan dengan jujur di `AGENTS.md` dan tabel butir 13.
6. **Syarat rilis PWA tidak diklaim lulus.** Smoke Docker/DNS di host uji, HTTPS staging, uji iPhone fisik, dan pilot tetap berstatus tertunda.

---

## 7. Hasil Pemeriksaan & Bukti Gerbang

### Pemeriksaan lokal yang sudah dijalankan dan hasilnya

1. **Gerbang pre-push pertama (commit wadah `afe8a33`, push pertama branch):**
   - Percobaan pertama lewat wrapper perintah terhenti pada batas waktu 120 detik di langkah *Typecheck semua workspace* (bukan kegagalan tes/typecheck — proses dipotong timeout setelah langkah sebelumnya OK).
   - Push dijalankan ulang tanpa `--no-verify` dan selesai dengan **exit code 0** (seluruh langkah hook `scripts/cek-lokal.sh` lulus). Percobaan timeout pertama tidak menghasilkan push parsial.
2. **Gerbang lokal eksplisit setelah semua penyuntingan `.md` selesai (sebelum commit batch utama):**
   - Perintah: `"C:\Program Files\Git\bin\bash.exe" scripts/cek-lokal.sh --base origin/staging`
   - Deteksi area: `backend=0 web=0 mobile=0 pwa=0 infra=0` (murni dokumen).
   - Hasil: `Build shared types` **OK**, `Cek lokasi berkas tes` **OK**, `Typecheck semua workspace` **OK** → **"Semua langkah hijau"**.
   - `git diff --check`: **bersih (exit 0, tanpa output)**.
   - Penjelasan batas gerbang ini: karena area kode terdeteksi `0`, skrip lokal memang tidak menjalankan lint paket maupun unit test paket; ini sesuai isi `scripts/cek-lokal.sh` dan definisi selesai untuk perubahan dokumen murni. Semua berkas TypeScript yang dirujuk di dokumen diverifikasi keberadaannya lewat pembacaan kode, bukan hanya tebakan path.
3. **Tes paket & migrasi database:** tidak dijalankan secara terpisah karena **0 berkas kode aplikasi berubah** dan tidak ada migrasi database yang diubah/dijalankan.
4. **Catatan teknis `git add` pada `.agents/rules/*`:** `.gitignore:86` memuat pola `.agents/` (komentar baris 85 menyatakan maksudnya untuk berkas skill yang dikelola di repo skill terpisah), padahal 15 berkas `.agents/rules/*.md` **sudah terlacak** di Git (`git ls-files .agents/rules/`). Ketika 6 berkas `.agents/rules/*.md` diubah ikut diberikan ke `git add` bersama berkas lain, Git meng-stage semua berkas terlacak tersebut dengan benar tetapi tetap mencetak peringatan `paths are ignored` dan keluar dengan kode 1, sehingga rangkaian `git add ... && git commit` berhenti sebelum `git commit`. Verifikasi dengan `git status --short` menunjukkan 13 berkas sudah berstatus `M ` (ter-stage) tanpa perlu `-f` dan tanpa mengubah `.gitignore` di PR ini.

### CI pada PR #275

- **Commit pembuka wadah `afe8a33`:** `CI status` **pass**, `changes` **pass**, `Gitleaks` **pass**; seluruh job kode/tes/build/deploy terdeteksi `skipping` sesuai jalur dokumen murni setelah PR #274.
- **Commit akhir pekerjaan:** status CI dan Security terbaru dilaporkan di deskripsi PR #275 (tab *Checks*) dan di laporan akhir ke pemilik. Aturan status di PR ini: tidak boleh di-merge sebelum `CI status` dan Security hijau pada commit terakhir dan pemilik memberi instruksi merge.

---

## 8. Daftar Berkas yang Berubah di PR #275 (keseluruhan, termasuk commit wadah)

1. `docs/laporan-verifikasi-sisir-aturan-2026-12-29.md` (baru — dibuat di commit pembuka wadah, diisi lengkap di commit pekerjaan)
2. `AGENTS.md`
3. `ARCHITECTURE.md`
4. `README.md`
5. `.agents/rules/00-project-overview.md`
6. `.agents/rules/03-api-conventions.md`
7. `.agents/rules/04-business-rules.md`
8. `.agents/rules/06-pedoman-mobile.md`
9. `.agents/rules/08-pedoman-backend.md`
10. `.agents/rules/10-sprint-aktif.md`
11. `docs/API_DOCUMENTATION.md`
12. `docs/implementation/decisions-log.md` (hanya dua label di tabel Ringkasan Status D-05 dan D-08; teks keputusan detail tidak diubah)
13. `docs/pwa-241-progress.md` (hanya menambah blok catatan status terkini di bagian atas)

Total: **13 berkas**, seluruhnya Markdown.
