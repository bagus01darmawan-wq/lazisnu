software — UI internal LAZISNU

Hijau rimba, kertas hangat dan Plus Jakarta Sans mengikuti Ringkasan Kaleng yang telah disetujui. Formulir akses dan data inventaris jadi fokus; alur tiga langkah pada login dan kartu wilayah pada Cans menjadi visual pendamping, tanpa foto stok atau shader.

| Halaman | Preview lokal | Coba |
|---|---|---|
| Login | `/login/` | **Isi akun demo → Masuk ke dashboard**. Uji tampil/sembunyi kata sandi dan pesan kesalahan. |
| Daftar wilayah | `/dashboard/cans/` | **Lihat kaleng** pada salah satu ranting atau dukuh. |
| Daftar kaleng per wilayah | `/dashboard/cans/?wilayah=melati` | Cari nama/kode, ganti kondisi, atur ulang filter, lalu buka rincian kaleng. Kondisi awal **Aktif**. |

Dari root `lazisnu-taste-lab`: `python -m http.server 4173 --bind 127.0.0.1`. Tidak ada autentikasi, panggilan API atau penyimpanan kredensial. Gunakan akun demo saja. Data inventaris berupa contoh; kode, nama pemilik, dan wilayah bukan data operasional. Logo resmi dan font lokal berlisensi OFL dipakai dari `assets/`.

Untuk integrasi nanti, sumber rujukan adalah `apps/web/src/app/(auth)/login/page.tsx`, `apps/web/src/app/dashboard/cans/page.tsx`, dan `apps/web/src/app/dashboard/cans/[id]/page.tsx`. Pertahankan auth/device ID, validasi scope server, akses per peran, aksi CRUD/QR, dan semantik kondisi aset. Mockup Cans hanya-baca; aksi mutasi asli tidak disimulasikan. Tidak ada penerapan ke aplikasi atau VM.
