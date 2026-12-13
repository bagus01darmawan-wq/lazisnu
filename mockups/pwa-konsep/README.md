# Konsep baru PWA petugas LAZISNU

## Status dan tujuan

Mockup lokal terpisah untuk meninjau alternatif tampilan aplikasi petugas. Konsep ini dibuat berbeda dari PWA dan aplikasi mobile yang ada; bukan implementasi siap produksi dan belum diterapkan ke keduanya. Seluruh nama wilayah, angka, periode, kode kaleng, status, dan nominal di layar adalah data simulasi.

## Cara membuka

Dari root repositori `lazisnu`:

```sh
python -m http.server 4180 --bind 127.0.0.1
```

Buka `http://127.0.0.1:4180/mockups/pwa-konsep/` pada browser di perangkat yang sama. Jika port sudah dipakai, ganti `4180` dengan port lain dan gunakan nomor yang sama pada alamat browser. Hentikan server dengan Ctrl+C.

## Cakupan mockup

- Beranda: status perangkat, antrean simulasi, ringkasan tugas dan akses cepat.
- Tugas: contoh daftar penjemputan dan kunjungan, pencarian, filter dan rincian.
- Catat: rancangan pemindaian dan input kode manual; kode manual membuka rincian visual saja.
- Riwayat dan antrean: contoh status tersimpan di perangkat dan dikonfirmasi server.
- Setoran dan akun: rancangan awal informasi dan navigasi.

Navigasi antarhalaman dan interaksi dasar berjalan di browser. Kamera tidak dinyalakan, dan tombol rincian setoran hanya menampilkan pesan. Tidak ada login, penyimpanan offline, service worker, pemasangan PWA, backend, sinkronisasi, transaksi, tanda tangan, atau data nyata. Nilai pada layar tidak berubah mengikuti tindakan dan tidak mewakili data organisasi.

## Berkas

- `index.html`: struktur dan tampilan simulasi.
- `style.css`: desain responsif, termasuk navigasi bawah dan ruang aman perangkat.
- `app.js`: navigasi, filter, pencarian dan interaksi visual lokal.
- `assets/lazisnu.svg` dan `assets/jakarta.woff2`: logo dan font lokal. Lisensi font tersedia di `assets/OFL-Jakarta.txt`.

## Verifikasi dan pekerjaan berikutnya

`node --check app.js` berhasil. Gate desain berstatus **GATE: ERROR** karena Chrome/Chromium tidak tersedia, sehingga tata letak, aksesibilitas visual, kinerja dan tampilan pada berbagai ukuran layar belum diperiksa di browser. Copy lint memberi peringatan `copy-eyebrows` karena beberapa layar memakai label kecil; label tersebut membedakan konteks layar dalam mockup aplikasi.

Sebelum diterapkan pada PWA asli, minta persetujuan desain, periksa semua layar dan status pada ponsel, lalu sesuaikan dengan peran serta kontrak backend. Pertahankan alur offline, antrean dan pemulihan gagal, konfirmasi Rp0, batas nominal, dan aturan peran server. Perlu uji Safari dan Layar Utama pada iPhone fisik serta staging HTTPS sebelum PWA dinyatakan siap menggantikan APK.
