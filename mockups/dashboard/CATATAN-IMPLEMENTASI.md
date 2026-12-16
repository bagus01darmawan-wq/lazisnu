# Redesain Gateway WhatsApp — catatan penerapan

**Status:** Mockup disetujui. Penerapan ke gateway asli ditunda. Tidak ada perubahan pada aplikasi asli, PR #242, atau VM dari mockup ini.

## Mockup yang disetujui

- [index.html](index.html), [style.css](style.css), [app.js](app.js), dan [assets/](assets/) adalah versi statis interaktif dengan data simulasi.
- Ringkasan: pemilih ranting, status nomor **Utama / Cadangan**, sambung ulang, penautan, dan pesan terbaru. **Ranting Anggrek** memperlihatkan kondisi sebelum kedua nomor tertaut.
- Antrean: tampilan pantau dengan filter status, tanpa formulir kirim pesan uji maupun pilihan masa berlaku OTP.
- Akun & audit: contoh tampilan admin hanya-baca. Hak akses dan tindakan admin yang diperlukan di gateway asli tetap harus ditinjau saat penerapan.
- Dialog penautan: **Pindai QR** dan **Kode pairing**. QR, `ABCD-1234`, serta tombol simulasi hanya untuk demo.

## Saat penerapan dilanjutkan

1. Ambil basis terbaru repo `bagus01darmawan-wq/lazisnu` dan cek status [draft PR #242](https://github.com/bagus01darmawan-wq/lazisnu/pull/242). Pertahankan tiga perbaikannya: QR baru dianggap siap setelah gambar termuat, respons lama tidak menimpa ranting aktif, dan pembaruan antrean tidak membuat ulang tombol pembatalan yang masih bisa dipakai.
2. Terapkan desain di `apps/whatsapp-gateway/src/dashboard-ui.ts` dengan API gateway yang sudah ada. Pertahankan pemisahan admin/pengurus. Ganti data demo dengan status dan nomor tersamar dari server; minta nomor WhatsApp yang akan ditautkan sebelum meminta kode pairing dari server. Jangan salin QR, kode, data contoh, atau tombol simulasi ke gateway asli.
3. Pisahkan alat uji dari tampilan operator tanpa menghapus API atau alur operasional yang masih dipakai. Konfirmasi tindakan antrean dan akun mana yang perlu tetap tersedia untuk tiap peran.
4. Uji kedua metode penautan, slot kosong, perpindahan ranting, fokus keyboard saat polling, dan tata letak ponsel di browser. Browser headless tidak tersedia saat pemeriksaan mockup. Jangan merge, pasang label `preview-staging`, atau jalankan deploy tanpa persetujuan terpisah.

## Melihat mockup lagi

Dari folder ini, jalankan `python -m http.server 4173 --bind 127.0.0.1`, lalu buka <http://127.0.0.1:4173> di perangkat yang sama.
