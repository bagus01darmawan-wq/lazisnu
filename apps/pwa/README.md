# Lazisnu Petugas PWA — alur inti

**Status: pratinjau untuk pengembangan dan pengujian. Ini belum siap menggantikan APK.** Basis integrasinya adalah `staging` setelah penyatuan penjemputan (#243); port ini mengambil alur inti dari draft #241 saja.

## Cakupan

Akun `PETUGAS` dapat masuk dengan kata sandi atau OTP bila backend mendukungnya, membuka Beranda dan daftar tugas penjemputan, membaca QR atau memasukkan kode manual, serta mencatat hasil Berisi atau Kosong. Tugas dan catatan tersimpan per akun di perangkat. Riwayat dan panel pemulihan membedakan catatan lokal, konfirmasi server, serta penolakan yang perlu ditinjau.

`Tidak Dijemput` offline **tidak diaktifkan**. Versi ini tidak menambah migrasi atau rute backend untuk fitur tersebut. Kunjungan, koreksi, penyelesaian periode, setoran, pengelolaan akun, dan layar staf/admin tidak termasuk. Catatan prototipe untuk aksi yang belum didukung tetap disimpan untuk diperiksa dan tidak dikirim otomatis. Gunakan APK untuk pekerjaan di luar cakupan ini.

## Demo lokal

Dari root monorepo, dengan Node.js 24 dan pnpm sesuai `package.json`:

```sh
pnpm --filter @lazisnu/pwa install --frozen-lockfile
pnpm --filter @lazisnu/pwa build
pnpm --filter @lazisnu/pwa demo
```

Buka <http://127.0.0.1:4173>. Demo memakai akun `petugas-uji` / `uji-saja`, QR `LAZ-UJI-001`, dan backend fixture di memori. Demo bukan pengujian backend staging dan tidak mengirim pesan sungguhan.

Untuk pengembangan dengan backend lokal, contoh:

```sh
PORT=4173 PWA_ORIGIN=http://127.0.0.1:4173 LAZISNU_API_URL=http://127.0.0.1:3001 pnpm --filter @lazisnu/pwa start
```

Gunakan data uji dan sesuaikan port backend. Tidak ada konfigurasi deploy baru di PR ini.

## Kontrak dan gerbang penerimaan

- Catatan baru mengirim `result_outcome` eksplisit; `KOSONG` menghilangkan `nominal` dari payload. Catatan lama yang mungkin pernah dikirim mempertahankan format awalnya agar percobaan ulang tidak mengubah identitas payload.
- CI memeriksa tipe, tes, dan build PWA. Job backend menjalankan tes integrasi batch dengan serializer PWA yang sebenarnya dan Postgres/Redis: hasil Kosong, kegagalan parsial, serta replay tanpa koleksi ganda.
- Sebelum menggantikan APK: selesaikan kontrak **Tidak Dijemput offline** dan buktikan di **iPhone fisik** (Safari dan dari Layar Utama) bahwa catatan bertahan saat mode pesawat dan buka ulang, respons hilang tidak menggandakan transaksi, dan penolakan tetap terlihat di panel pemulihan. Gunakan staging HTTPS serta akun/data uji yang disetujui. Jangan menyimpulkan kesiapan rilis dari CI atau simulasi browser saja.
