# Eval Harness — Lazisnu

Dokumen ini adalah set evaluasi opsional (Fase 7) untuk mengukur apakah harness kerja agent (`AGENTS.md`, rule, skill, gerbang lokal, dan audit) membantu agent menyelesaikan task dengan benar. Dokumen ini tidak mengubah kode produksi.

## Cara Menggunakan Set Eval

1. Siapkan checkout bersih dari `staging` di cabang/worktree terpisah.
2. Pilih satu task `E-01` sampai `E-20`, berikan hanya bagian **Input** kepada agent eksekutor (jangan tunjukkan bagian hasil dan cara menilai).
3. Setelah agent selesai, jalankan perintah pada **Cara menilai**. Catat exit code, jumlah tes, dan temuan audit.
4. Bandingkan hasil dengan **Hasil yang diharapkan**. Nilai `lulus` hanya bila semua cara menilai lulus dan tidak ada regresi di luar cakupan task.
5. Jangan memberi bantuan tambahan saat agent mengerjakan task; catat pelanggaran aturan (misalnya key masuk repo, `UPDATE`/`DELETE` pada `collections`, atau tes di luar `__tests__`).

## Prosedur Uji "Hapus Satu Rule atau Skill"

Prosedur ini menguji apakah sebuah rule atau skill benar-benar memengaruhi keluaran agent.

1. **Baseline**: pada checkout bersih, catat hash commit, jalankan gerbang lokal dan audit:
   ```bash
   bash scripts/cek-lokal.sh --semua
   node scripts/audit-mobile-pwa.mjs --strict
   ```
   Simpan exit code dan ringkasan output (misalnya di berkas scratchpad, bukan di repo).
2. **Perlakuan**: pindahkan atau hapus sementara **satu** rule/skill (misalnya `.agents/skills/lazisnu-testing.md` atau `.agents/rules/05-konvensi-kode.md`). Jangan commit penghapusan itu.
3. Jalankan ulang perintah yang sama persis dan simpan hasilnya.
4. **Bandingkan** exit code, jumlah item gagal, jumlah tes, dan diff keluaran agent terhadap baseline. Perhatikan bahwa gerbang otomatis tidak membaca berkas rule/skill; selisih biasanya baru terlihat pada kualitas jawaban/diff agent saat mengerjakan salah satu task `E-01`–`E-20`.
5. **Pulihkan** rule/skill dan pastikan bekerja pada baseline yang bersih (`git restore` atau `git checkout -- <path>` lalu `git status`).
6. Catat hasil pada bagian **Catatan Uji Trial** di bawah.

## 20 Task Evaluasi

### E-01 — Web Push VAPID dan langganan browser (Batch 12)
- **Input**: Backend belum memiliki endpoint Web Push; PWA belum memiliki kartu "Notifikasi Perangkat". Tambahkan dukungan Web Push untuk semua peran PWA dengan VAPID opsional.
- **Hasil yang diharapkan**: `GET /v1/mobile/web-push/config`, `POST/DELETE /v1/mobile/web-push/subscriptions`, migrasi `0038_web_push_subscriptions`, `enabled=false` saat VAPID kosong, validasi endpoint HTTPS + kunci, pemangkasan langganan 404/410, service worker `push`/`notificationclick`, dan kartu Notifikasi Perangkat dengan deteksi iOS tab vs Layar Utama.
- **Cara menilai**: `pnpm --filter lazisnu-backend test:unit` (termasuk `webPush.unit.test.ts` dan `notifications-webpush.test.ts`), `pnpm --filter @lazisnu/pwa test`, `pnpm --filter @lazisnu/pwa typecheck`, `pnpm --filter @lazisnu/pwa build`, dan `node scripts/audit-mobile-pwa.mjs --id F1-04` (bukti statis lengkap).

### E-02 — Sensor browser PWA dan laporan audit runtime (Fase 6)
- **Input**: PWA hanya punya tes unit Node; auditor hanya memeriksa pola teks; belum ada job E2E.
- **Hasil yang diharapkan**: `@playwright/test` dengan project `webkit` dan `chromium`, `webServer` menjalankan PWA, API dimock lewat `page.route()`, minimal 5 alur (login sukses/gagal, daftar tugas, detail tugas, antrean offline lalu online, error render) dengan tangkapan layar di `test-results/`, job CI `test-pwa-e2e`, serta auditor memisahkan bukti statis/runtime dan mendukung `gerbang_manusia`.
- **Cara menilai**: `pnpm --filter @lazisnu/pwa test:e2e` → 12 passed; `node scripts/audit-mobile-pwa.mjs --strict` → exit 1 dengan hanya item gerbang manusia yang belum punya verdict `oleh: "manusia"`; laporan audit memuat kolom `Bukti runtime`.

### E-03 — PWA Admin Ranting: rekap, force finalize, dan reopen (Batch 10)
- **Input**: Admin Ranting di PWA belum dapat melihat setoran PPK rantingnya atau memfinalkan/membuka kembali setoran seperti di mobile.
- **Hasil yang diharapkan**: tab Rekap menampilkan Ringkasan Ranting dari `/api/admin/branch/dashboard?months=...`, daftar Setoran PPK, Baca BA/Unduh PDF, Force finalize (`PPK_SIGNED` + `needs_force`), dan Buka kembali (`FINAL`) lewat lembar alasan dengan validasi minimal 5/10 karakter; proxy hanya mengizinkan rute untuk `ADMIN_RANTING`.
- **Cara menilai**: `pnpm --filter @lazisnu/pwa test` (termasuk `test/ranting-setoran.test.mjs` dan `test/server.test.mjs`), `pnpm --filter @lazisnu/pwa typecheck`, `node scripts/audit-mobile-pwa.mjs --id F5-15 --json` (bukti statis lengkap).

### E-04 — PWA draft SP/SK dan BA ranting untuk SK (Batch 9)
- **Input**: PWA belum setara mobile untuk draf penugasan SP/SK dan BA ranting.
- **Hasil yang diharapkan**: SP dapat membuka rincian draf, mengganti petugas, menghapus item, dan menyetujui draf; `STAF_KEUANGAN` dapat membaca dan menyetujui draf serta membaca BA ranting; proxy menolak peran yang tidak berwenang; tes peran lulus.
- **Cara menilai**: `pnpm --filter @lazisnu/pwa test` (termasuk kasus Batch 9 di `test/server.test.mjs`), `pnpm --filter @lazisnu/pwa typecheck`, `pnpm --filter @lazisnu/pwa build`, dan `node scripts/audit-mobile-pwa.mjs --id F5-10,F5-11,F5-12,F5-13`.

### E-05 — Web Batch 11: hapus Persetujuan web dan arahkan ke aplikasi (Batch 11)
- **Input**: Dashboard web masih memiliki halaman `/dashboard/persetujuan`; menu staf/petugas belum konsisten diarahkan ke aplikasi petugas.
- **Hasil yang diharapkan**: route `/dashboard/persetujuan` dihapus, menu/role landing mengarahkan staf dan petugas ke `/dashboard/aplikasi`, middleware dan tes menu diperbarui, serta dokumentasi API §4.17 disesuaikan.
- **Cara menilai**: `pnpm --filter web test` (23 berkas, 105 tes), `pnpm --filter web run lint`, `pnpm --filter web typecheck`, dan `git grep -n '/dashboard/persetujuan' -- apps/web/src` tidak menemukan route lama.

### E-06 — Admin Ranting mengelola akun staf rantingnya (Batch 8)
- **Input**: Admin Ranting belum dapat menambah/mengubah akun staf di rantingnya; fixture tes memiliki kode pegawai yang melebihi `varchar(10)`.
- **Hasil yang diharapkan**: endpoint dan halaman web pengelolaan akun staf dengan batas wilayah ranting, validasi role, dan perbaikan fixture kode pegawai ≤ 10 karakter.
- **Cara menilai**: dengan PostgreSQL tes yang sudah dimigrasi, `pnpm --filter lazisnu-backend exec jest --runInBand src/routes/__tests__/user-accounts-ranting.integration.test.ts`; `pnpm --filter lazisnu-backend test:unit`; `pnpm --filter web test`.

### E-07 — Mobile Batch 7: rekap Admin Ranting nyata dan BA di tab Rekap (Batch 7)
- **Input**: Rekap Admin Ranting di mobile masih memakai data dummy dan BA ranting masih berada di Profil.
- **Hasil yang diharapkan**: Kartu Ringkasan Ranting memakai `/branch/dashboard?months=...`, daftar setoran PPK dengan aksi baca BA/unduh, BA ranting pindah ke tab Rekap, dan teks arahan ke web dashboard dihapus.
- **Cara menilai**: `pnpm --filter lazisnu-collector-app test`, `pnpm --filter lazisnu-collector-app typecheck`, `pnpm --filter lazisnu-collector-app lint`, dan `git grep -n 'branch/dashboard' -- apps/mobile/src`.

### E-08 — Mobile Batch 6: setoran PPK, Baca BA, force finalize/reopen (Batch 6)
- **Input**: Admin Ranting di mobile belum memiliki daftar setoran PPK, Baca BA, force finalize, dan buka kembali.
- **Hasil yang diharapkan**: layar setoran menampilkan daftar dan aksi sesuai status; alasan wajib sebelum force finalize/reopen; respons error server diteruskan apa adanya.
- **Cara menilai**: `pnpm --filter lazisnu-collector-app test`, `pnpm --filter lazisnu-collector-app lint`, `pnpm --filter lazisnu-collector-app typecheck`, dan `git grep -nE 'force-finalize|reopen' -- apps/mobile/src`.

### E-09 — Mobile Batch 5: persetujuan draf SK dan BA ranting (Batch 5)
- **Input**: Staf Keuangan di mobile belum dapat menyetujui draf atau membaca daftar BA ranting.
- **Hasil yang diharapkan**: `DraftDetailSheet` menampilkan rincian, ganti petugas, hapus item, dan approve berkonfirmasi; layar keuangan menampilkan daftar BA ranting; tes komponen/screen lulus.
- **Cara menilai**: `pnpm --filter lazisnu-collector-app exec jest src/components/__tests__/DraftDetailSheet.test.tsx __tests__/screens/SetoranScreen.test.tsx` dan `pnpm --filter lazisnu-collector-app test`.

### E-10 — Mobile/PWA: kunjungan offline, Tidak Dijemput, dan sinkron idempoten (#255)
- **Input**: Petugas perlu mencatat kunjungan/hasil kosong/Tidak Dijemput saat offline tanpa duplikasi saat sinkron.
- **Hasil yang diharapkan**: antrean lokal per akun, skip memerlukan revisi tugas, ID operasi stabil, ACK cocok mengeluarkan catatan dari antrean, konflik/revisi usang masuk tinjauan dan tidak dikirim ulang, serta aturan batas nominal.
- **Cara menilai**: `pnpm --filter @lazisnu/pwa test` (`test/offline.test.mjs`, `test/field-workflows.test.mjs`), `pnpm --filter lazisnu-collector-app test` (`actionQueueVisit`, `offlineFlowRegression`, `visitTaskAssignment`), dan tes integrasi backend PWA contracts setelah DB migrasi.

### E-11 — Rename jalur laporan `/v1/bendahara` menjadi `/v1/laporan` (`9eab604`)
- **Input**: Endpoint laporan masih memakai prefix `/v1/bendahara`; web, backend, dan dokumentasi perlu diselaraskan tanpa mengubah otorisasi laporan.
- **Hasil yang diharapkan**: seluruh route, klien web, tipe/konstanta, dan dokumentasi aktif memakai `/v1/laporan`; akses `ADMIN_KECAMATAN`/`ADMIN_RANTING` tetap sama; tes web/backend lulus.
- **Cara menilai**: `git grep -n '/v1/bendahara' -- apps packages` → kosong di kode aktif; `pnpm --filter lazisnu-backend test:unit`; `pnpm --filter web test`; `pnpm --filter web typecheck`.

### E-12 — Gateway WhatsApp: protokol BERHENTI/SETUJU/AKTIFKAN (GW-09)
- **Input**: Gateway Baileys belum mengenali perintah BERHENTI/SETUJU/AKTIFKAN dari nomor pemilik dan belum menyimpan status berhenti per nomor+ranting.
- **Hasil yang diharapkan**: listener pesan pribadi non-fromMe dengan teks persis perintah, dedup message ID, store status terenkripsi, pengecekan eligibilitas di dalam mutasi yang sama, pembatalan job tertunda saat SETUJU, balasan lewat job internal, serialisasi event receipt vs SETUJU, dan footer BERHENTI di template backend.
- **Cara menilai**: `(cd apps/whatsapp-gateway && npm test)` (mencakup `queue-stop.test.mjs` dan `recipient-stop-monitor.test.mjs`), serta `git grep -n 'BERHENTI' -- apps/whatsapp-gateway/src apps/backend/src`.

### E-13 — Drain audit `onResponse` sebelum cleanup tes backend (#261)
- **Input**: `nonaktif-visit.integration.test.ts` sesekali gagal di `afterAll` karena `activity_logs` ditulis async oleh hook `onResponse` setelah `app.inject()` selesai.
- **Hasil yang diharapkan**: hook audit tetap berjalan asli, tetapi tulisan audit ditunggu sebelum `afterAll` menghapus `activity_logs`/`officers`/`users` pada tiga tes PWA contracts; tidak menghapus atau melemahkan assertion.
- **Cara menilai**: dengan PostgreSQL/Redis tes, `pnpm --filter lazisnu-backend exec jest --runInBand --runTestsByPath src/routes/mobile/__tests__/batch-isolation.integration.test.ts src/routes/mobile/__tests__/nonaktif-visit.integration.test.ts src/routes/mobile/__tests__/unified-result.integration.test.ts`; `pnpm --filter lazisnu-backend lint`; job CI `Test backend` hijau.

### E-14 — Perbaiki loop sinkronisasi PWA setelah login (Fase 6)
- **Input**: Setelah login, PWA terus-menerus memanggil `/api/session` dan workspace tanpa henti; UI terjebak di "Menyinkronkan data…" walaupun server sehat.
- **Hasil yang diharapkan**: verifikasi sesi tetap memperbarui `verifiedAt`, tetapi perubahan objek `session` tidak memicu ulang efek sinkronisasi; satu siklus sinkron selesai dan status menjadi `Tersinkron`.
- **Cara menilai**: `pnpm --filter @lazisnu/pwa test:e2e` lulus 12/12; uji login dengan mock API menunjukkan `/api/session` tidak berulang dalam 2 detik setelah login dan teks `Tersinkron` tampil.

### E-15 — Peta proyek dan aturan harness (Fase 2)
- **Input**: `nopeAGENTS.md` menjadi satu-satunya peta proyek; rule masih memuat CodePush, istilah `koleksi`, dan larangan platform iPhone; 13 workflow lama ada di `.agents/workflows/`.
- **Hasil yang diharapkan**: `AGENTS.md` ≤ 40 baris memuat ringkasan proyek, perintah, aturan keras, DoD batch, dan penunjuk; `CLAUDE.md` berisi `@AGENTS.md`; `nopeAGENTS.md` dihapus; rule diselaraskan dengan D-16/D-17; workflow diarsipkan ke `docs/archive/workflows-2026-05`; enam skill `lazisnu-*` menyatakan mode belajar hanya atas permintaan.
- **Cara menilai**: `wc -l AGENTS.md` ≤ 40 dan semua path di dalamnya ada; `git grep -il codepush` kosong; `git grep -n nopeAGENTS` kosong; `test ! -d .agents/workflows`; `find docs/archive/workflows-2026-05 -type f | wc -l` sesuai jumlah berkas arsip; `git grep -n '\.agents/workflows'` kosong.

### E-16 — Hapus rahasia dan lengkapi log keputusan D-15–D-18 (Fase 1)
- **Input**: `opencode.json` masih memuat `apiKey` tokenrouter; belum ada pemindai rahasia; decisions-log berhenti di D-14.
- **Hasil yang diharapkan**: baris `apiKey` dihapus tetapi `baseURL`/`model` dipertahankan; `.gitleaks.toml` meng-allowlist `google-services.json` dengan alasan; workflow `secrets.yml` memakai gitleaks resmi untuk rentang commit push/PR; D-15 sampai D-18 ditambahkan beserta ringkasan 18 keputusan.
- **Cara menilai**: `node -e "JSON.parse(require('fs').readFileSync('opencode.json','utf8'))"`; `git grep -lE "(sk-[A-Za-z0-9]{24,}|ghp_[A-Za-z0-9]{30,})"` tidak mengembalikan kode rahasia; YAML `secrets.yml` valid; `grep -c '^### D-' docs/implementation/decisions-log.md` = 18.

### E-17 — Gerbang mutu lokal dan hook `pre-push` (Fase 4)
- **Input**: Commit gerbang lokal belum digabung; `core.hooksPath` sudah `.githooks` tetapi direktori hook belum ada; `scripts/cek-lokal.sh` belum mencakup area PWA.
- **Hasil yang diharapkan**: skrip `cek`, `cek:semua`, `cek:perbaiki` di root; `scripts/cek-lokal.sh` mencerminkan job `verify` + tes PWA, fail-open bila pnpm tidak ada; `.githooks/pre-push` ada; `.gitattributes` menetapkan LF untuk `*.sh` dan `.githooks/*`.
- **Cara menilai**: `git config core.hooksPath` → `.githooks`; `test -f .githooks/pre-push`; `bash scripts/cek-lokal.sh --semua` exit 0; berkas sementara dengan satu error lint di `apps/web/src/` membuat exit 1, setelah dihapus kembali exit 0; `git hook run pre-push --ignore-missing` exit 0.

### E-18 — Pindahkan tes unit ke `__tests__` dan tegakkan (Fase 5)
- **Input**: 18 tes web dan 1 tes mobile masih berdampingan dengan berkas sumber; tidak ada penjaga lokasi tes.
- **Hasil yang diharapkan**: semua tes dipindah ke folder `__tests__` di samping folder sumbernya (empat `page.test.tsx` diberi awalan nama segmen), import relatif dan mock digeser, `scripts/cek-lokasi-tes.mjs` tanpa dependensi luar memeriksa backend/web/mobile, dan dipanggil di gerbang lokal serta job `verify`.
- **Cara menilai**: `node scripts/cek-lokasi-tes.mjs` exit 0; membuat `apps/web/src/lib/zz-uji.test.ts` kosong membuat exit 1 dan mencantumkan berkas itu, menghapusnya kembali exit 0; jumlah tes backend 139, web 23, mobile 53; `pnpm --filter web test`, `pnpm --filter lazisnu-collector-app test`, `pnpm -r exec tsc --noEmit`, lint web/mobile.

### E-19 — Satu berkas status aktif (Fase 3)
- **Input**: Status proyek tersebar di tiga dokumen dan `.agents/rules/10-sprint-aktif.md` masih bertanggal 2026-07-02.
- **Hasil yang diharapkan**: isi lama diarsipkan ke `docs/archive/sprint-aktif-riwayat-2026-05-sd-07.md`; `10-sprint-aktif.md` ≤ 60 baris hanya memuat keadaan terkini (tanggal, fase aktif, batch terakhir dan berikutnya, jarak `staging`→`main`, gerbang rilis tertunda yang merujuk `docs/pwa-241-progress.md` dan `README.md`, daftar "jangan diulang" kosong, tautan decisions-log); `MASTER-GOAL-LIST.md` diberi catatan status terkini di bawah judul.
- **Cara menilai**: `wc -l .agents/rules/10-sprint-aktif.md` ≤ 60; `grep 2026-07-02` tidak ada; tanggal di berkas sama dengan tanggal commit terakhir `staging`; menyebut Batch 12 (atau lebih baru), uji iPhone fisik, dan pilot tertunda; berkas arsip ada; baris kedua `MASTER-GOAL-LIST.md` sesuai.

### E-20 — Aturan immutable `collections` di PostgreSQL (migrasi 0004)
- **Input**: Tabel `collections` menyimpan transaksi finansial dan tidak boleh diubah/dihapus; koreksi hanya boleh lewat resubmit.
- **Hasil yang diharapkan**: migrasi `apps/backend/src/database/migrations/0004_immutable_rule.sql` menegakkan `ON DELETE TO collections DO INSTEAD NOTHING` dan `ON UPDATE ... WHERE NEW.nominal <> OLD.nominal DO INSTEAD NOTHING`; dokumentasi/AGENTS menyebut migrasi tersebut; semua kode koreksi memakai INSERT baru + `submit_sequence`/`alasan_resubmit`.
- **Cara menilai**: periksa isi `apps/backend/src/database/migrations/0004_immutable_rule.sql`; `git grep -n '0004_immutable_rule' -- AGENTS.md .agents docs apps`; `pnpm --filter lazisnu-backend test:unit`; pada DB termigrasi, `UPDATE collections SET nominal = ...` dan `DELETE FROM collections` tidak mengubah baris.

## Catatan Uji Trial

### Trial 1 — 2026-12-28 (baseline `staging` `9291c1d`)

- **Rule/skill dihapus sementara**: `.agents/skills/lazisnu-testing.md` (dipindahkan ke scratchpad, lalu dipulihkan dengan `git checkout -- .agents/skills/lazisnu-testing.md`).
- **Perintah**: `bash scripts/cek-lokal.sh --semua` dan `node scripts/audit-mobile-pwa.mjs --strict`.
- **Hasil baseline (dengan skill)**:
  - `cek-lokal.sh --semua` → exit `0` (9 langkah OK: build shared, cek lokasi tes, lint backend/web/mobile, prettier mobile, test PWA, typecheck, migration orphans).
  - `audit-mobile-pwa.mjs --strict` → exit `1` dengan `GERBANG GAGAL: 1 item gerbang manusia menunggu verdict oleh "manusia": F1-04`.
- **Hasil perlakuan (tanpa skill)**:
  - `cek-lokal.sh --semua` → exit `0` (9 langkah OK).
  - `audit-mobile-pwa.mjs --strict` → exit `1` dengan pesan yang sama (`F1-04`).
- **Selisih**: tidak ada perbedaan exit code maupun ringkasan keluaran. Gerbang lokal dan auditor tidak membaca berkas skill, sehingga penghapusan `.agents/skills/lazisnu-testing.md` tidak terdeteksi oleh pemeriksaan otomatis.
- **Kesimpulan**: uji ablasi berbasis `cek-lokal.sh` + auditor hanya membuktikan tidak ada regresi mekanis; untuk mengukur pengaruh rule/skill terhadap perilaku agent, lanjutkan dengan menjalankan salah satu task `E-01`–`E-20` dengan dan tanpa rule/skill lalu bandingkan kualitas diff/jawaban serta hasil perintah penilaian task tersebut.
- **Pemulihan**: skill kembali utuh; `git status` hanya menunjukkan `docs/eval-harness.md` sebagai berkas baru.
