software — dashboard internal LAZISNU

**Status:** Mockup Penugasan dan Setoran disetujui. Simpan sebagai acuan; belum diterapkan ke aplikasi asli.

Dua mockup melanjutkan sistem Ringkasan: Plus Jakarta Sans, latar kertas hangat, dan navigasi hijau rimba. Penugasan memakai panel mint dan bar progres per wilayah; Setoran memakai panel nominal hijau gelap dan pratinjau dokumen. Copy menyebut periode, cakupan, dan status secara langsung. Tidak ada foto stok atau shader.

| Halaman | URL lokal | Alur uji |
|---|---|---|
| Penugasan Rutin | `/dashboard/assignments/` | Pilih wilayah, cari kode kaleng, filter status tugas dan petugas. |
| Setoran / Berita Acara | `/dashboard/setoran/` | Ganti periode, buka rincian setoran, lalu lihat BA untuk baris yang sudah diterbitkan. April memperlihatkan periode tanpa setoran. |

Jalankan `python -m http.server 4173 --bind 127.0.0.1` dari root `lazisnu-taste-lab`. Semua nama, angka, dan dokumen adalah data simulasi. Mockup hanya-baca: tidak ada mutasi, penerbitan BA, unduhan PDF resmi, atau koneksi backend. Logo asli dan font OFL dipakai ulang dari `assets/`.

## Acuan penerapan

- Penugasan: `apps/web/src/app/dashboard/assignments/page.tsx` dan `assignments/[id]/page.tsx`. Pertahankan periode operasional, validasi wilayah/peran, serta alur transfer dan penghapusan di aplikasi asli. Status tugas bukan kondisi aset di Cans.
- Setoran: `apps/web/src/app/dashboard/setoran/page.tsx`. Pertahankan validasi server dan riwayat BA, dan jangan menampilkan tindakan baca dokumen untuk entri yang belum diterbitkan. Nominal pada mockup bukan rumus bisnis baru.
