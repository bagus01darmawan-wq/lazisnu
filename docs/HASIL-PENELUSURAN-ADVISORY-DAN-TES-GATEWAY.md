# Hasil Penelusuran Advisory dan Kegagalan Tes Gateway

Tanggal: 5 Desember 2026  
Rencana: [`RENCANA-PENELUSURAN-ADVISORY-DAN-TES-GATEWAY.md`](./RENCANA-PENELUSURAN-ADVISORY-DAN-TES-GATEWAY.md)  
Batas: penelusuran lokal saja. Tidak ada perubahan dependensi/kode, PR, akses VM, merge/deploy, pairing, reconnect, atau pesan nyata.

Pemeriksaan ini merupakan baseline historis. Untuk suite lengkap, audit lockfile di CI, dan lisensi image akhir setelah PR #235, gunakan [hasil GW-17](whatsapp-gateway/HASIL-VERIFIKASI-GW-17.md).

## 0. Kondisi checkout dan lingkungan

- Worktree terisolasi: `/tmp/opencode/advisory-tests`, detached HEAD `05cef33b07fc40499fbf7b7bc37ca6d8e2e56d04` (staging sesudah PR #210, sesuai rencana). Working tree utama tidak disentuh.
- Host: Linux aarch64; Node sistem `v18.19.1`, npm `9.2.0`, pnpm via corepack `10.33.2`. Untuk tes gateway dipakai Node `24.15.0` dan npm `11.21.3` melalui `npx -p node@24.15.0 -p npm@11` (tanpa mengubah instalasi sistem).
- Instalasi gateway memakai `npm ci --ignore-scripts --legacy-peer-deps --omit=optional --no-audit --no-fund` di checkout baru; hanya folder `node_modules` di checkout itu yangdisiapkan. Build memakai `npm run build` agar `prebuild` menerapkan patch Baileys yang disetujui.
- Fixture tes memakai `TMPDIR=/tmp/opencode/gateway-fixtures`. Tes hanya menghapus direktori dummy yang baru mereka buat di `TMPDIR` itu; tidak ada sesi, volume, antrean, atau data uji yang sudah ada yang dihapus.
- Hasil audit mentah disimpan privat di luar repo (`/tmp/opencode/audit.json`, `/tmp/opencode/gateway-npm-audit.json`). Log tes: `/tmp/opencode/jalur-b-*.log`.

## 1. Jalur A — lima advisory

### 1.1 Audit terkini

- `pnpm audit --json` → `AUDIT_EXIT=1` (wajar karena ada temuan), 5 advisory terbaca.
- `node scripts/audit-baseline.mjs --input /tmp/opencode/audit.json` → `BASELINE_EXIT=1`. Basis `security/audit-baseline.json` pada commit ini berisi **0 advisory** (`updatedAt 2026-12-04T12:45:21Z`), sehingga kelima temuan dihitung "baru" dan gerbang gagal. Tidak ada `muted` yang dilaporkan skrip; kegagalan ini bukan gagal registri/parse.
- Audit npm terpisah untuk `apps/whatsapp-gateway/package-lock.json` → `NPM_AUDIT_EXIT=0`, `vulnerabilities: (none)`. Jadi lima temuan pnpm **tidak** otomatis berlaku untuk image gateway. Tidak ada `npm audit` yang dijalankan dengan `|| true`.

### 1.2 Matriks GHSA

| GHSA | Paket/versi terpasang | Jalur (dari `pnpm -r why` / findings) | Penggunaan | Kondisi eksploitasi & dampak aktual | Alternatif perbaikan (belum diterapkan) |
| --- | --- | --- | --- | --- | --- |
| `GHSA-w3gc-668g-rf8f` (high) | `cross-spawn@7.1.0`; patched `>=7.1.1` | `apps__backend > jest > @jest/core > jest-changed-files > execa > cross-spawn`; juga jalur React Native CLI | Dev/test tooling (bukan image gateway) | Advisory: command injection **hanya di Windows**, bila perintah bukan nama/path program polos dan argumen berasal dari input tidak tepercaya. Runner dan VM staging Linux; jalur yang teramati adalah tooling. Paparan aktual rendah, tetapi tetap high di audit. | Override sempit `cross-spawn@7.1.0 → 7.1.1`, lalu audit + tes ulang. Tidak mengubah API mayor. |
| `GHSA-mxfr-rg9v-vp3c` (high) | `websocket-driver@0.8.2`; patched `0.8.3` | `apps__backend > firebase-admin > @firebase/database-compat > @firebase/database > faye-websocket > websocket-driver`; juga jalur web/mobile Firebase | Transitif pada Firebase; berpotensi runtime backend/web | Server WebSocket crash bila klien mengirim data pesan dalam chunk TCP yang sama dengan header handshake. | Perlu uji kompatibilitas Firebase/WebSocket dengan `0.8.3`; override hanya jalur `websocket-driver@<0.8.3` bila aman. |
| `GHSA-pgmr-8h6h-x8vv` (high) | `websocket-driver@0.8.2`; patched `0.8.3` | Sama seperti di atas | Sama | Klien mengabaikan Close frame lalu membanjiri data; `maxLength` tidak ditegakkan saat socket setengah terbuka → memory exhaustion. Dua GHSA Websocket-driver diperbaiki versi yang sama. | Sama; satu perubahan versi menyelesaikan keduanya jika kompatibel. |
| `GHSA-c6wh-w8c3-cv3g` (moderate) | `glob@7.2.3`; patched `>=14.0.6` | `apps__mobile > babel-jest > babel-plugin-istanbul > test-exclude > glob` | Dev/test tooling mobile | `ignore` dengan root/cwd mengandung kurawal bisa dilewati; relevan bila path berasal dari data eksternal. Lockfile juga memuat `glob@14.0.6` (aman) untuk jalur lain. | Batasi override ke jalur `test-exclude > glob` atau naikkan tooling; uji suite mobile. |
| `GHSA-3924-r96c-gp9w` (low) | `minimatch@11.0.8` (override) dan `3.1.5`; patched `>=11.0.10` | `. > ts-morph > @ts-morph/common > minimatch`; banyak jalur ESLint/Jest | Build/dev tooling; versi `5.1.8` dan `11.0.8` juga ada di lockfile | Cache matcher global bisa diracun kunci `__proto__` dari JSON tidak tepercaya; membalik hasil pencocokan satu boolean, bukan RCE. Paparan tergantung apakah opsi minimatch dibangun dari input eksternal. | Naikkan override `minimatch@11.0.8 → 11.0.10` untuk jalur yang terkena; uji lint/build. Jangan mengubah basis audit. |

Catatan override: `pnpm-workspace.yaml` sudah memiliki banyak override per-major (termasuk `minimatch` untuk beberapa jalur lain). Nama paket saja tidak menentukan jalur; matriks di atas memakai findings audit dan `pnpm -r why`, bukan asumsi override global.

### 1.3 Kesimpulan Jalur A

- Kelima advisory terverifikasi ulang dan sesuai daftar rencana. Tidak ada advisory baru di luar lima itu.
- Tidak ada bukti bahwa advisory menyebabkan kegagalan tes gateway: jalur advisory berada di pnpm workspace (tooling/backend Firebase), sedangkan suite gateway memakai lockfile npm terpisah dengan 0 vulnerability.
- Belum ada perbaikan yang diterapkan. Perubahan dependensi memerlukan PR/persetujuan terpisah; status Security tetap merah apa adanya.

## 2. Jalur B — 15 tes gateway gagal

### 2.1 Reproduksi

| Lingkup | Hasil |
| --- | --- |
| File individual (Node 24.15.0, `TMPDIR` terisolasi) | adapter `12/14`, safe-operation `6/7`, send-text `3/6`, pairing `10/16`, dashboard-ui `1/3`, dashboard `20/20` |
| Enam file bersama, `--test-concurrency=1` | 14 nama unik gagal (dashboard lolos pada run ini) |
| Suite lengkap, build via `npm run build` (prebuild patch aktif) | `tests 137 / pass 122 / fail 15 / skipped 0` — sesuai baseline rencana |
| Suite lengkap ulang (default concurrency) | `118/19`; muncul tambahan listener/demo dashboard dan antrean |
| Suite lengkap ulang, `--test-concurrency=1` | `120/17`; listener/demo dashboard masih muncul |
| Dashboard test diulang 3× | `18/20`, `19/20`, `20/20` — jelas tidak konsisten |

Kesimpulan: 15 kegagalan baseline dapat direproduksi setelah patch Baileys diterapkan. Beberapa tes tambahan bersifat tidak konsisten/urutan-dependen; itu bukan alasan untuk menaikkan timeout atau menghapus assertion.

### 2.2 Pemetaan 15 kegagalan

| Kelompok | Bukti assertion pertama (sanitasi) | Penilaian kontrak | Arah perbaikan yang diusulkan (belum diterapkan) |
| --- | --- | --- | --- |
| adapter 2 + safe-operation 1 + pairing 6 (9 tes) | `Missing expected rejection` pada `assert.rejects(manager.close())` / `assert.rejects(app.close())`. Kode `connection-manager.ts:400-404` hanya melempar bila salah satu `stop()` menolak; dengan transport dummy yang menutup bersih, tidak ada penolakan. | Ekspektasi usang: kontrak `close()` sekarang gagal-tertutup hanya bila penutupan benar-benar bermasalah. Pengamanan (fence, socket ganda, status `failed`) masih diuji assertion lain. | Perbarui ekspektasi menjadi `close()` resolve untuk penutupan bersih, dan tambahkan assertion negatif untuk kasus transport gagal. Jangan menghapus pemeriksaan fence. |
| send-text 3 | `:41` expected `{switched:true}` actual `{used_backup:true}`; `:60` expected `primary_unavailable` actual `undefined` (respons memakai cadangan); `:70` expected `switched:true` actual `used_backup:true` + `previous_unknown:true`. | Ekspektasi pertukaran slot bertentangan dengan keputusan produk: cadangan boleh dipakai tanpa menukar posisi. `send-text.ts:83` memang mengembalikan `used_backup`. Kegagalan terjadi di assertion tersebut, bukan di pemanggilan pengirim. | Ubah tes ke `used_backup:true`, pastikan mapping tetap `{primary, backup}`, dan pertahankan assertion `previous_unknown`. Jangan mengubah aturan slot. |
| dashboard-ui 2 | `:83` mengharapkan teks "Hasil pengiriman belum pasti", sedangkan UI `dashboard-ui.ts:99` menampilkan "Hasil pengiriman belum diketahui"; `:114` mengharapkan "Nomor tertaut dan tersimpan…" tetapi DOM tiruan menghasilkan "Kode penautan siap." | Label dan alur pembaruan UI berubah; ada juga peringatan `setTimeout is not defined` pada DOM tiruan di run awal. | Samakan ekspektasi dengan label terkini dan lengkapi DOM tiruan (`setTimeout`) agar pembaruan otomatis benar-benar diuji. |
| dashboard 1 | `:210` expected `200`, actual `404` pada finish pairing admin; tes yang sama lolos 20/20 saat dijalankan sendiri, gagal di sebagian run suite. | Tidak ada bukti cacat otorisasi produksi; ini ketidakonsistenan urutan/waktu pada fixture dashboard. | Isolasi port/state antar tes dan konfirmasi ulang sebelum menyimpulkan; jangan melemahkan 403 branch-scope assertion. |

Lima belas tes di atas semuanya memakai data/socket dummy. Tidak ada koneksi WhatsApp, pairing nyata, atau pengiriman pesan yang dilakukan.

### 2.3 Hubungan dengan advisory

Tidak ditemukan bukti yang menghubungkan kelima advisory pnpm dengan 15 kegagalan gateway. Audit gateway npm terpisah bersih (0 temuan), dan kegagalan dapat dijelaskan oleh kontrak tes yang usang (`close()`, `used_backup`, label UI) serta ketidakonsistenan fixture. Hipotesis dependensi tidak dijadikan kesimpulan tanpa reproduksi.

## 3. Status dan keputusan

- Tidak ada perubahan kode/dependensi, baseline audit, PR, VM, merge, deploy, pairing, reconnect, atau pesan yang dibuat dari penelusuran ini. Worktree terisolasi dapat dihapus kapan saja tanpa menyentuh data nyata.
- Usulan perubahan (jika disetujui terpisah): override sempit untuk tiga jalur advisory, penyesuaian 15 tes ke kontrak terkini, dan penyelidikan terpisah untuk tes dashboard yang tidak konsisten.
- Security tetap gagal pada lima advisory; tidak boleh dinyatakan hijau. Semua tes suite lengkap belum lulus; tidak ada yang di-skip atau dilemahkan dalam penelusuran ini.
- Sebelum PR/perubahan: minta persetujuan eksplisit, terutama karena merge ke `staging` dapat memicu deploy otomatis.

## Catatan kalibrasi — 5 Desember 2026

Bagian di atas adalah hasil penelusuran pada saat pemeriksaan. Status
sesudahnya:

- Lima advisory sudah diperbaiki di PR #211 dan diverifikasi oleh `pnpm audit`
  di CI. PR #212 memperbaiki Dockerfile agar patch pnpm ikut tersalin.
- Security dan CI pada `staging` `34ae138` keduanya lulus, termasuk Deploy
  staging. Itu tidak mengubah status 15 tes gateway yang masih gagal.
- Tidak ada hubungan yang dibuktikan antara advisory dan kegagalan tes.
- Pemilik menetapkan fallback `unknown` tetap diinginkan; risiko duplikasi
  dicatat, bukan dihapus dari kontrak.
- Rincian posisi terhadap rencana implementasi:
  [`whatsapp-gateway/STATUS-KALIBRASI-2026-12-05.md`](./whatsapp-gateway/STATUS-KALIBRASI-2026-12-05.md).
