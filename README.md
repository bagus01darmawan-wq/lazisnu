# LAZISNU Collector

Sistem pengumpulan infak kaleng untuk LAZISNU. Petugas mencatat penjemputan di lapangan, admin mengelola kaleng dan penugasan, dan staf keuangan memproses setoran serta Berita Acara (BA).

## Status pengembangan

| Komponen | Cakupan | Lokasi |
| --- | --- | --- |
| **APK Android** | Daftar tugas, scan QR, penjemputan dan kunjungan, antrean offline, koreksi nominal, riwayat, serta alur setoran sesuai peran. | [`apps/mobile`](apps/mobile/) · [Riwayat rilis GitHub](https://github.com/bagus01darmawan-wq/lazisnu/releases) |
| **Dashboard web** | Menu admin: overview, kaleng, penugasan, user, laporan, re-submit, log aktivitas, WA Monitor, data master, dan BA (akses mengikuti peran). Sumber daftar menu: `apps/web/src/lib/menu-config.ts`. | [`apps/web`](apps/web/) |
| **Backend dan gateway** | Otorisasi per peran dan wilayah, sinkronisasi penjemputan, penyimpanan transaksi, dan pengiriman bukti penjemputan ke WhatsApp pemilik melalui antrean. | [`apps/backend`](apps/backend/) · [`apps/whatsapp-gateway`](apps/whatsapp-gateway/) |
| **PWA petugas dan staf** | Ada di branch `staging` (`apps/pwa`) untuk pengguna iPhone dan peran non-admin di web. Mencakup antrean offline, **Tidak Dijemput**, pemulihan per catatan, detail kaleng, koreksi nomor WhatsApp pemilik dari riwayat, tanda tangan, serta notifikasi perangkat Web Push. | [`apps/pwa`](apps/pwa/) · [README PWA](apps/pwa/README.md) · [Checklist penerimaan](docs/pwa-241-progress.md) |

`staging` adalah branch default dan jalur integrasi; `main` adalah jalur produksi. Isi branch tidak otomatis mencerminkan versi yang sedang berjalan. PWA sudah masuk `staging` melalui PR #253 (`9ff8e2d`), #256 (`1922b49`), dan #257 (`68c2d6b`) pada 17 Desember 2026 yang menggantikan PR #241 (ditutup tanpa merge), dan Web Push ditambahkan pada Batch 12 (26 Desember 2026). PWA belum dirilis untuk dipakai luas/pilot: smoke Docker dan DNS antarcontainer di host uji Docker, aktivasi PWA di staging HTTPS, penerimaan Safari dan Layar Utama pada iPhone fisik, serta pilot belum selesai. APK tetap didukung untuk Android.

Pada PWA, Web Push perangkat sudah tersedia (kartu **Notifikasi Perangkat** di Profil, Batch 12). Tombol **Generate PDF** sudah ada di kartu BA bagian Profil untuk `ADMIN_KECAMATAN` dan `STAF_KEUANGAN` pada BA berstatus `FINAL` (`apps/pwa/src/account-profile.tsx`), di samping tombol **Unduh PDF**. Kartu **Keamanan Biometrik** (passkey/WebAuthn) di PWA saat ini hanya kartu informasi — pendaftaran passkey belum diaktifkan karena server belum menyediakan endpoint verifikasi WebAuthn. Pengingat di aplikasi tetap tersedia. Khusus koreksi nomor WhatsApp pemilik: sudah ada di PWA dan backend, tetapi di aplikasi Android layar riwayat baru menampilkan nomor (UI ubah nomor di Android belum dibuat). Dashboard web hanya menampilkan menu untuk `ADMIN_KECAMATAN` dan `ADMIN_RANTING`; `PETUGAS`, `STAF_PENGUMPULAN`, dan `STAF_KEUANGAN` diarahkan ke `/dashboard/aplikasi`.

## Arsitektur

```mermaid
flowchart LR
    Android["APK Android · antrean offline"] --> API["Backend Fastify · API dan otorisasi"]
    Web["Dashboard web · Next.js"] --> API
    PWA["PWA petugas/staf · apps/pwa di staging"] -.-> Proxy["Proxy satu origin PWA"]
    Proxy -.-> API
    API --> DB[(PostgreSQL)]
    API --> PDF["Cloudflare R2 · Berita Acara"]
    API --> Queue["Redis · antrean BullMQ"]
    Queue --> Worker["Worker WhatsApp"]
    Worker --> Gateway["Gateway WhatsApp"]
    Gateway --> Owner["WhatsApp pemilik kaleng"]
    Gateway -. Status pengiriman .-> API
    API --> FCM["Firebase Cloud Messaging"]
    FCM --> Staff["Notifikasi staf di Android"]
```

Android dan PWA memakai kontrak API mobile yang sama. PWA menyimpan antrean di IndexedDB dan mengakses API melalui server pada origin yang sama. Jalur WhatsApp pemilik terpisah dari push untuk staf; dashboard membaca status pengiriman melalui backend.

## Tech stack

| Bagian | Teknologi yang digunakan |
| --- | --- |
| APK Android | React Native, TypeScript, MMKV, Gradle |
| Dashboard web | Next.js, React, TypeScript |
| Backend | Node.js, Fastify, TypeScript, Drizzle ORM |
| Data dan antrean | PostgreSQL, Redis, BullMQ |
| Gateway WhatsApp | Node.js, Fastify, Baileys |
| Push Android | Firebase Cloud Messaging |
| Dokumen BA | `pdf-lib` dan Cloudflare R2 |
| PWA (`apps/pwa` di `staging`) | React, Vite, TypeScript, Node.js untuk proxy, IndexedDB, service worker (termasuk Web Push) |
| Infrastruktur dan CI | Docker Compose, Nginx, GitHub Actions |

## Cara kerja penjemputan

1. Petugas membuka tugas, memindai QR atau memasukkan kode kaleng, lalu mencatat nominal dan kondisi fisik.
2. Catatan yang dibuat tanpa koneksi disimpan di perangkat dan dikirim saat terhubung. Backend memeriksa penugasan dan menangani kirim ulang agar satu pencatatan tidak menjadi dua transaksi.
3. Untuk nominal positif yang memenuhi syarat, backend mengantrekan bukti penjemputan ke nomor WhatsApp pemilik melalui gateway yang dikonfigurasi. Rp0 dan **Tidak Dijemput** tidak memicu pesan bukti. **Transaksi tersimpan tidak berarti pesan sudah diterima**; status pengiriman diperiksa di WA Monitor. Notifikasi staf di aplikasi Android memakai push, bukan WhatsApp.

## Menjalankan secara lokal

Monorepo memakai TypeScript dan **pnpm 10.33.2**. Gunakan **Node.js 24** seperti CI, PostgreSQL dan Redis lokal, serta JDK 17 dan Android SDK bila mengembangkan APK.

Dari root repo:

```sh
pnpm install --frozen-lockfile
pnpm build:shared
cp apps/backend/.env.example apps/backend/.env
cp apps/web/.env.example apps/web/.env.local
```

Isi konfigurasi database dan Redis di `apps/backend/.env`. Untuk menjalankan backend dan web bersamaan, gunakan `PORT=3001` di backend dan `NEXT_PUBLIC_API_URL=http://localhost:3001` di web. Gunakan database uji, jangan arahkan migrasi atau tes lokal ke produksi.

```sh
pnpm --filter lazisnu-backend db:migrate
pnpm dev:backend  # Terminal 1
pnpm dev:web      # Terminal 2
```

Untuk Android, jalankan `pnpm start:mobile` dan `pnpm android:mobile` di terminal terpisah. Gateway memiliki lockfile npm dan [petunjuk build/tes tersendiri](apps/whatsapp-gateway/README.md#build-dan-tes). Untuk PWA dari branch `staging`: jalankan `pnpm --filter @lazisnu/pwa build` terlebih dahulu, lalu isi environment `LAZISNU_API_URL=http://127.0.0.1:3001` dan jalankan `pnpm --filter @lazisnu/pwa start` (server mendengarkan di `http://127.0.0.1:4173` secara bawaan; rincian variabel di [`apps/pwa/.env.example`](apps/pwa/.env.example) dan [README PWA](apps/pwa/README.md)).

## Dokumentasi

- [Kontrak API](docs/API_DOCUMENTATION.md) dan [skema database](docs/DATABASE_SCHEMA.sql)
- [Workflow gateway WhatsApp](docs/WORKFLOW-GATEWAY-WHATSAPP.md)
- [Hasil uji dan batas penerimaan PWA](https://github.com/bagus01darmawan-wq/lazisnu/blob/d554cf17ef5c8b10dda9119cc22c171fb80eb0a4/docs/HASIL-UJI-PWA-12-2026-12-11.md)
- [GitHub Actions](https://github.com/bagus01darmawan-wq/lazisnu/actions) untuk status build dan tes per commit
