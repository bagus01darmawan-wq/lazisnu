software — dashboard internal LAZISNU

Dua halaman melanjutkan sistem Ringkasan: hijau rimba, kertas hangat, Plus Jakarta Sans. Persetujuan menonjolkan antrean yang bisa ditinjau staf serta jalur eskalasi. Laporan menempatkan angka perolehan di samping distribusi hasil penjemputan, dengan rincian dan filter di bawah. Salinan menyebut siapa yang bertindak dan data apa yang masuk laporan.

| Halaman | URL lokal | Alur uji |
|---|---|---|
| Persetujuan tugas | `/dashboard/persetujuan/` | Pilih periode dan status; buka **Tinjau draft** untuk tugas yang menunggu dan simulasikan persetujuan. Draft eskalasi menampilkan rincian saja. |
| Laporan keuangan | `/dashboard/reports/` | Filter periode, ranting, dan petugas; cocokkan ringkasan dengan tabel; unduh CSV contoh hasil filter. |

Jalankan `python -m http.server 4173 --bind 127.0.0.1` dari root proyek. Semua angka, nama, tanggal, dan batas waktu adalah fixture. Persetujuan hanya mengubah keadaan di memori sampai halaman dimuat ulang. CSV dibuat di browser dan hanya memuat data contoh. Tidak ada koneksi backend, mutasi aplikasi, atau deploy. Logo LAZISNU dan font OFL dipakai ulang dari `assets/`.

Acuan aplikasi asli: `apps/web/src/app/dashboard/persetujuan/page.tsx` dan `apps/web/src/app/dashboard/reports/page.tsx`. Saat integrasi nanti, pertahankan aturan persetujuan/eskalasi, cakupan wilayah, batas waktu, rumus laporan, dan ekspor asli dari aplikasi; jangan menyalin fixture atau mengganti aturan server dengan kondisi UI mockup.
