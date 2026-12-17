# Konteks Rilis Pertama & Data Kosong — Acuan Penyesuaian Paket Tindak Lanjut Tinjauan Penyatuan Penjemputan

**Tanggal:** 2026-11-19
**Audiens:** AI/eksekutor lain yang diminta mengoreksi [paket 00–05](./tindak-lanjut-tinjauan-penyatuan-2026-11-19/) berdasarkan keadaan faktual sistem saat ini.
**Acuan:** [keputusan pemilik](./keputusan-penyatuan-penjemputan-2026-11-19.md); [laporan eksekusi sebelumnya](./laporan-eksekusi-penyatuan-penjemputan-2026-11-19.md) (hasil kerja utama yang ingin diperbaiki paket-paket ini); [dokumentasi paket 01–05](./tindak-lanjut-tinjauan-penyatuan-2026-11-19/).

Tujuan dokumen ini: menampung **fakta besar** yang membedakan rilis pertama (greenfield usable) dari migrasi data riil, mendaftarkan keputusan pemilik yang sudah tercatat, dan memberi arahan apa yang harus disesuaikan pada setiap paket — tanpa melonggarkan invarian yang benar-benar dibutuhkan sebelum aplikasi pertama dirilis.

---

## 1. Fakta yang dinyatakan pemilik (tidak boleh diubah tanpa konfirmasi pemilik)

1. Sistem **belum pernah dipakai untuk penjemputan riil**; belum beredar; **tidak ada petugas** yang memiliki/memakai aplikasi;
2. Semua data saat ini hasil rekayasa/uji coba;
3. Pemilik berencana menghapus semua data yang ada kelak — tidak diperlukan pembangunan "rekonsiliasi uang riil";
4. Aplikasi **baru** akan dirilis pertama kali oleh pemilik sendiri; staging tempat uji coba untuk pemilik sendiri; produksi di luar cakupan AI — diambil alih pemilik;
5. Keputusan berikut (dicatat di §2) berasal dari pemilik, bukan dari AI.

**Peringatan:** fakta ini hanya berlaku untuk HARI INI. Setelah rilis pertama, data menjadi riil secara permanen. Invarian kode dan paket 01–04 tetap diperlukan untuk **fitur** yang akan dipakai petugas nantinya — tidak untuk "menyelamatkan" data masa lalu, melainkan agar rilis pertama benar sejak awal.

---

## 2. Keputusan pemilik (tercatat 2026-11-19, sebelum eksekusi)

| ID | Keputusan |
|---|---|
| A1 | Tidak ada "perataan anggaran" di sistem ini; di luar cakupan rilis (pernyataan pemilik). |
| A2 | `allowFinalOverride` **dihapus** dari kode. |
| A3 | Jalur **force-FINAL dihapus** dari sistem (bukan hanya dinonaktifkan). |
| A4 | **Semua** reopen setoran FINAL cukup oleh Admin Ranting; MWC tidak diperlukan; risiko diterima pemilik. |
| A5 | Antrean APK lama tak terbukti → **30 hari** dari tanggal penjemputan, dianggap batal/tidak terkirim. |
| A6 | Kompatibilitas payload APK lama **dilepas sekarang** (tidak ada APK lama beredar). |
| A7 | Pengembalian historis tanpa bukti aktor → default **`DIKEMBALIKAN_ADMIN`**. |
| B1 | Rekonsiliasi cukup oleh Admin Ranting di rantingnya sendiri. |
| B2 | Tidak ada integrator; tanggung jawab administratif rilis: **Divisi IT UPZIS-LAZISNU MWC**. |
| B3 | Tombol "go" produksi: **pemilik** (pembuat sistem), kapan pun dirasa semua sudah siap. |
| C1 | `lazisnu_test` (localhost:5432) boleh di-reset untuk verifikasi; staging/produksi hanya read-only + izin terpisah. |
| C2 | Semua tahap **staging** disetujui bertahap (read-only → test → migrasi → deploy → aktivasi writer); **STOP di staging** — produksi diambil alih pemilik. |
| C3 | Freeze/staging boleh kapan pun; tidak ada petugas nyata — hanya pemilik yang aktif uji coba. |
| C4 | Rollback/forward-fix: **forward-fix** sebagai default; rollback hanya bila forward-fix tidak mungkin dalam batas waktu disepakati. |
| D1 | Cutover ditekan saat semua siap; tidak ada data penting sampai detik ini. |
| D2 | Tidak ada petugas yang memiliki aplikasi (belum beredar/rilis). |
| D3 | Petugas **tidak melihat** identitas penutup tugasnya (internal only). |
| D4 | Urutan paket: **01 → 02 → 03 → 04 → 05**. |
| D5 | Snapshot otomatis malam hari, disimpan 30 hari, hanya untuk verifikasi. |

---

## 3. Implikasi per paket — apa yang harus disesuaikan

### Paket 00 — Indeks & gerbang

- Pertahankan urutan **01 → 02 → 03 → 04 → 05** (D4).
- Sesuaikan G0–G5 menjadi **"gerbang rilis pertama"**:
  - G0 integrasi — tetap (paket terintegrasi + bukti terarah).
  - G1 test — tetap, di `lazisnu_test`.
  - G2 staging read-only — diperkuat oleh izin terpisah (C2).
  - G3 migrasi staging — hanya setelah izin tertulis; snapshot malam (D5).
  - G4 APK lama — **tidak diperlukan** (D2/A6); ganti target menjadi smoke test dengan APK baru bila APK sudah dibuat.
  - G5 produksi — **milik pemilik**; AI tidak mengeksekusi.
- Tambahkan di indeks catatan: **"buku ini dibaca dengan asumsi data kosong & belum rilis; fakta bisa berubah; konfirmasi ulang sebelum mengeksekusi aksi yang menyentuh lingkungan luar."**
- Dependensi paket tetap. Distribusi persiapan: pemilik mengizinkan staging bebas kapan pun (C3).

### Paket 01 — Transaksi, FINAL, & urutan lock

- **Inti tidak berubah:** lock protocol selalu ada, FINAL selalu membekukan — aplikasi baru tetap wajib benar.
- **Perubahan mandated oleh keputusan pemilik:**
  - `allowFinalOverride` **dihapus** (A2) — termasuk `AssignmentClosureMeta`, semua call site, dan tes yang mengizinkannya.
  - Jalur **force-FINAL dihapus** (A3) — `forceFinalizePpkSchema`, route/handler, tombol UI, tes terkait.
  - Reopen: semua final oleh Admin Ranting (A4).
- **Perataan anggaran** dinyatakan **di luar cakupan** (A1) — jangan mencoba membuat penulis/antarmuka/endpoint "perataan" di rilis ini; bila muncul kebutuhan, catatan ulang ke pemilik, bukan dibuat sendiri.
- **Aspek yang tetap kritis:** barrier latch, inventaris writer (semua writer tetap didata), urutan lock identitas, dan revalidasi di bawah kunci.
  - Karena data kosong, rekonsiliasi/pembersihan data lama tidak perlu dilakukan di DB mana pun; tapi **invarian dan tes wajib hijau** sebelum rilis.
- **Pool starvation (F02) dan self-deadlock (F01)** harus diperbaiki di rilis pertama — keduanya adalah bug yang pasti terpicu saat petugas dipakai — bukan opsional.

### Paket 02 — Antrean, koreksi, legacy

- **Kompatibilitas payload legacy dilepas sekarang** (A6/D2):
  - Hapus semua abstraksi kompatibilitas payload APK lama (mis. `payload_has_result_outcome` di mana tujuannya hanya kompatibilitas; hash legacy path; pengujian APK lama E2E).
  - Catatan: kode yang ada boleh tetap menganggap field optional selama migrasi (bukan sebagai fitur kompatibilitas, tapi sebagai kontrak opsional yang jelas).
- **Integritas antrean offline untuk APK baru tetap wajib** (fitur offline petugas): persist-then-freeze sebelum kirim, dedupe, karantina eksplisit, ticket handoff ACK→correctionQueue — semua tetap dikerjakan.
- **F03–F05 dan replay legacy >Rp10 juta (F12):**
  - F12: berlaku sebagai batas nominal koreksi petugas (dan form), tetapi **tidak perlu** pengecualian replay legacy >Rp10 juta (tidak ada legacy). Sederhanakan bagian itu.
  - F03: `mergeCollectionsWithQueues` pencocokkan berbasis assignment — perbaiki hanya pencocokan identitas operasi; ini tetap bug nyata.
  - F04, F05 — tetap relevan (kerentanan nyata offline use).
- **Aturan 30-hari antrean tak pasti (A5)** dicatat sebagai karakteristik sistem, bukan sebagai perintah untuk menghapus data (keterangan: ini relevan hanya setelah ada pengguna nyata — sinyal saja).
- **APK lama end-to-end (G4/L05) tidak relevan** sampai APK baru dirilis; setelah itu baru berlaku.

### Paket 03 — Status, provenance & perlu diperiksa

- Tetap diperlukan **untuk fitur aplikasi baru**:
  - Rebuild provenance-only, event observasi bernilai sama — harus tercatat.
  - Walau tidak ada uang riil, penandatangan selalu memakai ledger — bug ledger harus diperbaiki sekarang, atau laporan pertama aplikasi langsung menyesatkan.
- **Migrasi 0028 (`needs_review`) dan event provenance-only step** tetap diterapkan di test DB. Tidak ada rekonsiliasi data historis (data kosong).
- **Needs review** tetap ditampilkan ke permukaan (UI/API) — merupakan fitur, bukan sekadar transisi migrasi.
- **Constraint `can_state_history_dimension_check`** harus diperbaiki/diganti (F06) — ini bug, bukan opsional.
- **Gate 21 ditiadakan sementara:** tidak ada revisi FINAL historis riil untuk dikerjakan.

### Paket 04 — Proyeksi laporan & riwayat

- **Mengacu pada fitur**, bukan rekonsiliasi historis:
  - F13 closure_outcome NULL → kebijakan A7: default `DIKEMBALIKAN_ADMIN` untuk kasus NULL (fitur sederhana).
  - Satu definisi hasil efektif tetap diperlukan agar laporan benar sejak rilis pertama.
  - Suppression visit Kosong tertaut tetap wajib (bug nyata).
- **Statistik pengembalian (month_stats, stats-range, CSV, produktivitas per PPK)** tetap diekspos; aktor admin vs petugas tetap dipisahkan (D3 — petugas tidak lihat detail; admin lihat semua).
- **Label "kaleng unik lintas periode"** tetap ditambahkan (`UNIK_LINTAS_PERIODE`) bila perlu, bukan dibandingkan dengan total tugas.

### Paket 05 — Preflight, rekonsiliasi, rollout

- **Ubah narasi besar** dari "migrasi/audit data riil" → **"rilis pertama yang aman"**:
  - Preflight `ON_ERROR_STOP` tetap berlaku sebagai kelengkapan kode; Q2 hasilnya dipakai sebagai check terhadap data hasil uji (bukan rekonsiliasi uang).
  - Q2 pra/pasca-0026: skema fresh (baru dilepas legacy) memakai Q2 pasca-0026; cabang pra-0026 boleh **ditinggalkan/didocumented saja** karena tidak ada data pra-0026.
  - **Inventaris & rekonsiliasi (§4)** dihapus/didemosi menjadi opsional; tidak ada data riil dan tidak ada migrasi lintas versi di sistem kosong.
  - Pengecualian rollback C4 tetap di atas meja (forward-fix default; rollback hanya bila forward-fix tidak mungkin).
  - Snapshot otomatis malam (D5) tetap berlaku untuk verifikasi walau data uji (baseline mudah).
  - G4: tidak relevan sebelum APK baru ada; setelah APK dibuat, G4 menjadi tes asap APK baru, bukan "APK lama regresi".
  - G5 produksi: milik pemilik (B3); AI tidak mengeksekusi.
- **Jangan menghapus preflight script** — tetap berguna sebagai ceklist rilis di masa depan.

### Saku migrasi

- Migrasi 0025–0028 **immutable** di repo (integritas versi). Tapi karena DB disposable, sepanjang mana pun itu, boleh di-`db:reset-test` — sebagai operasi internal lokal, bukan migrasi production.

---

## 4. Yang TIDAK boleh dilonggarkan (karena data kosong bukan alasan)

- FINAL membekukan mutasi tanpa reopen resmi. Hapus jalur yang bisa memintasnya (force-FINAL, `allowFinalOverride`, bug guard).
- Idempotensi offline (setiap operasi retry sama tidak boleh menggandakan uang/hasil).
- Audit tiap aksi penandatangan dan admin.
- Fitur `needs_review` dan penahanan otomatisasi berbasis ketidakpastian.
- Test terarah yang jujur (termasuk barrier/latch); jangan mengatur tes agar lulus tapi tidak membuktikan.
- Kontrol akses admin lintas ranting (`assertCanAccess`/scope ranting).

Kalau salah satu dari ini diarahkan untuk dipangkas ala "tidak ada data, tidak berbahaya", tolak & laporkan pemilik lagi.

---

## 5. Panduan mengedit paket untuk AI lain (checklist)

1. Baca dokumen ini terlebih dulu. Konfirmasi kepada pemilik bahwa fakta §1 masih berlaku sebelum membuat perubahan.
2. Jangan menghilangkan invarian/perbaikan bug yang nyata (F01–F13) dengan alasan "tidak ada data" — jelaskan mana yang tetap dikerjakan dan mana yang dilepas.
3. Setiap paket hasil koreksi harus menyebutkan: perubahan yang dipilih (hapus/sederhanakan/tetap/ganti), alasan (merujuk §3 di sini), bukti yang dibutuhkan (tes/evidence), dan batasan eksekusi (tidak ada deploy/migrasi production tanpa izin terpisah).
4. Setelah koreksi paket selesai: mintalah pemilik meninjau sebelum paket mana pun dieksekusi.
5. Pada akhir koreksi, buat dokumen tindak lanjut koreksi yang memetakan paket → perubahan, mirip format laporan eksekusi lain di `docs/`.

---

## 6. Urutan eksekusi yang disepakati

**01 → 02 → 03 → 04 → 05** (D4). Paket 01 tetap duluan karena semua paket lain menumpang pada kontrak lock/FINAL.

---

## 7. Yang belum terbukti (jujur)

- Belum ada APK; belum dipakai petugas; belum ada verifikasi visual/perangkat di lapangan; perilaku runtime baru bisa dibuktikan setelah build APK pertama.
- Penghapusan jalur force-FINAL (A3) belum diverifikasi: kode masih memuatnya dan belum ada tes regresi pengganti.
- Snapshot otomatis malam (D5) belum diimplementasikan/diverifikasi.
- `reopen` Admin Ranting dan jalur setoran FINAL belum diuji end-to-end oleh pengguna nyata.
- Migrasi 0025–0028 tetap tercatat di jurnal; perpindahan ke DB fresh diperbolehkan; berkas migrasi tidak boleh diedit.
- Tidak ada data produksi untuk diuji; semua verifikasi yang ada adalah hasil rekayasa.
