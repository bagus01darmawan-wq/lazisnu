# GW-17 — Suite gateway, audit lockfile, dan lisensi runtime

**Basis:** `origin/staging` `7726d0e`, 10 Desember 2026. Uji dari worktree bersih `~/projects/lazisnu-gw17`, Ubuntu Proot arm64, Node `24.24.0`, npm `11.21.3`, pnpm `10.33.2`. Tidak ada pengujian memakai akun WhatsApp nyata, akses VM, perubahan staging, atau perubahan collector GW-16.

## Bukti lokal

| Pemeriksaan | Hasil |
| --- | --- |
| Instalasi gateway dari `apps/whatsapp-gateway/package-lock.json` | `npm ci --ignore-scripts --legacy-peer-deps --omit=optional --no-audit --no-fund` berhasil; lifecycle dependensi tidak dijalankan. |
| Build dan suite gateway lengkap | TypeScript lulus dan **167/167 tes lulus** dari **26 file**, tanpa skip. Ini regresi kode/fixture, bukan bukti pengiriman WhatsApp, 40 sesi, atau alert Discord live. |
| Inventaris Baileys | **98 file JavaScript** cocok sebelum build; setelah `prebuild` menerapkan patch yang sudah ditinjau, verifier tetap lulus dengan pengecualian yang diizinkan hanya pada file patch itu. Pemeriksaan konsistensi bukan bukti cakupan audit upstream. |
| Audit npm gateway | `npm audit --package-lock-only --ignore-scripts --legacy-peer-deps`: **0 temuan**. Varian `--omit=dev --omit=optional` juga **0**. Audit lockfile penuh diuji lagi di direktori tanpa `node_modules` dan lulus. |
| Audit pnpm monorepo | Gerbang `node scripts/audit-baseline.mjs` pada pnpm `10.33.2` lulus: **0 temuan**; baseline tidak diubah. |

Angka historis 122/137 pada commit `05cef33` tidak menggambarkan staging saat ini. Audit nol temuan hanya berarti tidak ada advisory yang dilaporkan registri yang diperiksa pada saat audit, bukan jaminan aman atau hasil peninjauan lisensi.

## Celah CI yang diperbaiki

- [`whatsapp-gateway-image.yml`](../../.github/workflows/whatsapp-gateway-image.yml) sebelumnya menyebut **18 dari 26 file tes** satu per satu. Delapan yang terlewat di job tersebut: `baileys-lifecycle`, `branch-mapping`, `delivery-receipts`, `gateway`, `inventory-verification`, `offline-batch-patch`, `session-crash-atomicity`, `transport`. Kini CI memanggil `npm test`: build, verifikasi inventaris Baileys terpasang, lalu jalankan semua `test/*.test.mjs` secara serial. Tidak ada assertion yang dilemahkan dan tes Compose/smoke image tetap berjalan.
- [`security.yml`](../../.github/workflows/security.yml) kini mengaudit **lockfile npm gateway sebagai job terpisah** dari audit pnpm. Job memakai Node 24, permission baca, dan berjalan tanpa instalasi/lifecycle script. Dipicu saat manifest/lockfile gateway atau workflow audit berubah di PR; juga berjalan pada push yang memicu workflow, jadwal, dan dispatch. Kegagalan filter tidak dianggap skip. Tidak ada `audit fix`, tambahan baseline, atau override.
- [PR #235](https://github.com/bagus01darmawan-wq/lazisnu/pull/235) (`11ef6ad`) digabung pada 10 Desember 2026.
  [Suite gateway di CI](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48497480060/job/148983251175) dan
  [audit lockfile npm](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48497480089/job/148983311780) lulus.
  [Smoke test image akhir](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48497480060/job/148983250665) lulus, termasuk
  pemeriksaan metadata serta file `LICENSE` untuk Baileys dan `libsignal`
  setelah `npm prune`.

## Lisensi runtime dan keputusan distribusi

| Artefak | Bukti | Implikasi |
| --- | --- | --- |
| `@whiskeysockets/baileys@7.0.0-rc14` | Lockfile, manifest terpasang, dan file `LICENSE` menyatakan MIT. Build memakai patch lokal yang sudah dipin dan diverifikasi. | Pertahankan pemberitahuan lisensi dan dokumentasikan patch saat meninjau paket yang dibagikan. |
| `libsignal@6.0.0` | `npm ls libsignal --all --omit=dev` membuktikan rantai runtime `gateway → @whiskeysockets/baileys → libsignal`. Manifest bertuliskan `GPL-3.0`; file `LICENSE` dan README mengonfirmasi GPLv3. | Bukan dev dependency. Jangan memperlakukan seluruh image sebagai MIT hanya karena Baileys MIT. Sebelum membagikan image/biner ke pihak luar, pemilik perlu meninjau cakupan GPLv3, pemberitahuan lisensi, dan ketersediaan *Corresponding Source* yang relevan. |
| `qrcode-generator@2.0.4` | Entri lockfile tidak memuat metadata lisensi, tetapi manifest riil menyatakan MIT dan header berkas JavaScript menyertakan atribusi MIT. | Jangan simpulkan “tanpa lisensi” dari lockfile yang tidak lengkap. Pertahankan atribusi. |

Menjalankan layanan secara internal berbeda dari memberikan salinan image atau paket ke pihak lain. Ini inventaris teknis, **bukan persetujuan distribusi atau nasihat hukum**. Tidak mengganti Baileys, `libsignal`, atau provider dalam GW-17. Bila distribusi direncanakan, tentukan penanggung jawab kepatuhan dan tinjau pula dependensi sistem dari base image; pemeriksaan ini tidak mencakup CVE/lisensi OS image.

## Cara mengulang

Di `apps/whatsapp-gateway`:

```bash
npm ci --ignore-scripts --legacy-peer-deps --omit=optional --no-audit --no-fund
node scripts/verify-baileys-inventory.mjs
npm test
npm audit --package-lock-only --ignore-scripts --legacy-peer-deps
npm ls libsignal --all --omit=dev
```

Di root monorepo dengan pnpm sesuai `packageManager`: `node scripts/audit-baseline.mjs`. Bandingkan dua hasil audit; mengganti satu lockfile tidak otomatis mengubah pohon dari lockfile lain.

Pemeriksaan kode dan CI GW-17 selesai. Jika distribusi image ke pihak luar direncanakan, tindak lanjutnya adalah tinjauan kepatuhan lisensi runtime.
