# LAZISNU Collector

Sistem pengumpulan infak kaleng untuk LAZISNU. Petugas mencatat penjemputan di lapangan, admin mengelola kaleng dan penugasan, dan staf keuangan memproses setoran serta Berita Acara (BA).

## Status pengembangan

| Komponen | Cakupan | Lokasi |
| --- | --- | --- |
| **APK Android** | Daftar tugas, scan QR, penjemputan dan kunjungan, antrean offline, koreksi nominal, riwayat, serta alur setoran sesuai peran. | [`apps/mobile`](apps/mobile/) · [Riwayat rilis GitHub](https://github.com/bagus01darmawan-wq/lazisnu/releases) |
| **Dashboard web** | Data kaleng dan petugas, penugasan dan periode, setoran, rekap wilayah, BA, serta pemantauan WhatsApp. | [`apps/web`](apps/web/) |
| **Backend dan gateway** | Otorisasi per peran dan wilayah, sinkronisasi penjemputan, penyimpanan transaksi, dan pengiriman bukti penjemputan ke WhatsApp pemilik melalui antrean. | [`apps/backend`](apps/backend/) · [`apps/whatsapp-gateway`](apps/whatsapp-gateway/) |
| **PWA petugas** | Alternatif yang dikembangkan untuk petugas pengguna iPhone. Mencakup antrean offline, **Tidak Dijemput**, pemulihan per catatan, detail kaleng, serta pengingat periode dan tanda tangan. | [Draft PR #241](https://github.com/bagus01darmawan-wq/lazisnu/pull/241) · [Workflow PWA](https://github.com/bagus01darmawan-wq/lazisnu/blob/d554cf17ef5c8b10dda9119cc22c171fb80eb0a4/docs/WORKFLOW-PWA-LAZISNU.md) |

`staging` adalah branch default dan jalur integrasi; `main` adalah jalur produksi. Isi branch tidak otomatis mencerminkan versi yang sedang berjalan. PWA dan koreksi nomor WhatsApp dari layar riwayat Android/PWA masih di Draft PR #241, belum dirilis. Aktivasi PWA di staging HTTPS, penerimaan Safari dan Layar Utama pada iPhone fisik, serta pilot belum selesai. APK tetap didukung untuk Android.

Paket awal PWA tidak mencakup Web Push, biometrik, atau tombol **Generate PDF** terpisah. Pengingat di aplikasi tetap tersedia, dan backend menyiapkan PDF BA saat diminta untuk diunduh.

## Arsitektur

```mermaid
flowchart LR
    Android["APK Android · antrean offline"] --> API["Backend Fastify · API dan otorisasi"]
    Web["Dashboard web · Next.js"] --> API
    PWA["PWA petugas · Draft PR #241"] -.-> Proxy["Proxy satu origin PWA"]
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
| PWA (Draft PR #241) | React, Vite, TypeScript, Node.js untuk proxy, IndexedDB, service worker |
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

Untuk Android, jalankan `pnpm start:mobile` dan `pnpm android:mobile` di terminal terpisah. Gateway memiliki lockfile npm dan [petunjuk build/tes tersendiri](apps/whatsapp-gateway/README.md#build-dan-tes). PWA belum ada di branch default; ikuti [README PWA pada branch fitur](https://github.com/bagus01darmawan-wq/lazisnu/blob/d554cf17ef5c8b10dda9119cc22c171fb80eb0a4/apps/pwa/README.md) untuk menjalankannya secara lokal.

## Dokumentasi

- [Kontrak API](docs/API_DOCUMENTATION.md) dan [skema database](docs/DATABASE_SCHEMA.sql)
- [Workflow gateway WhatsApp](docs/WORKFLOW-GATEWAY-WHATSAPP.md)
- [Hasil uji dan batas penerimaan PWA](https://github.com/bagus01darmawan-wq/lazisnu/blob/d554cf17ef5c8b10dda9119cc22c171fb80eb0a4/docs/HASIL-UJI-PWA-12-2026-12-11.md)
- [GitHub Actions](https://github.com/bagus01darmawan-wq/lazisnu/actions) untuk status build dan tes per commit
