# Inventaris cakupan mockup LAZISNU Web

Software — dashboard internal. Audit sumber: `../lazisnu-gw19/apps/web/src/app`, `lib/menu-config.ts`, dan komponen yang dipanggil oleh masing-masing halaman. Jalur navigasi, tampilan rincian, dialog, sheet, konfirmasi, serta kondisi kosong/gagal dipisahkan di bawah. Prototipe lokal, bukan implementasi backend. Lihat [matriks paritas staging](PARITAS-STAGING.md) untuk kondisi, perilaku yang sudah disimulasikan, dan batas yang masih tersisa. `/` tetap milik mockup WhatsApp Gateway yang terpisah; rute pembuka aplikasi utama dimodelkan lewat `/portal/`.

| Rute aplikasi | Preview lokal | Tampilan turunan / dialog yang dicakup |
|---|---|---|
| `/` (redirect) | `/portal/` | Arah ke Ringkasan mockup |
| `/login` | `/login/` | Validasi akun demo dan tampil/sembunyi kata sandi |
| `/dashboard/overview` | `/dashboard/` dan `/dashboard/overview/` | Filter periode, tren, cakupan ranting, tautan detail Produktivitas |
| `/dashboard/cans` | `/dashboard/cans/` | Daftar ranting dan dukuh |
| `/dashboard/cans/[id]` | `/dashboard/cans/?wilayah=melati` | Rincian, tambah/edit, impor massal, pemilih periode, QR tunggal/massal dan label, pengembalian dan hapus permanen tunggal/massal, nonaktifkan/aktifkan kembali |
| `/dashboard/assignments` | `/dashboard/assignments/` | Daftar wilayah dan progres |
| `/dashboard/assignments/[id]` | `/dashboard/assignments/?wilayah=melati` | Filter tugas, petugas & beban kerja, pemilihan petugas dan konfirmasi tugas, transfer, konfirmasi hapus |
| `/dashboard/users` | `/dashboard/users/` | Tambah/edit, aktifkan kembali, nonaktif/hapus tunggal dan massal, pilihan wilayah/status |
| `/dashboard/users/[id]` | `/dashboard/users/?petugas=a` | Profil petugas, donasi terbesar/terkecil, edit dan konfirmasi perubahan status |
| `/dashboard/produktivitas` | `/dashboard/produktivitas/` | Rincian per petugas, periode dan wilayah |
| `/dashboard/persetujuan` | `/dashboard/persetujuan/` | Antrean staf dan eskalasi, tinjau/konfirmasi simulasi |
| `/dashboard/setoran` | `/dashboard/setoran/` | Rincian setoran, riwayat BA, pratinjau, generate, dan unduh berkas contoh |
| `/dashboard/reports` | `/dashboard/reports/` | Filter, rincian penjemputan, ekspor CSV contoh |
| `/dashboard/resubmit` | `/dashboard/resubmit/` | Riwayat koreksi nominal, alasan, versi; tanpa form koreksi baru |
| `/dashboard/rekap-mwc` | `/dashboard/rekap-mwc/` | Perolehan ranting/program, bagian MWC, status dan penanda selisih |
| `/dashboard/audit-log` | `/dashboard/audit-log/` | Detail aktivitas dan nilai sebelum/sesudah |
| `/dashboard/master` | `/dashboard/master/` | Daftar ranting → dukuh, tambah/edit/hapus ranting dan dukuh, tambah/edit/aktif/nonaktif/hapus akun, contoh kontrol backup |
| `/dashboard/wa-monitor` | `/dashboard/wa-monitor/` | Log, bukti penerimaan, notifikasi hilang, DLQ admin, konfirmasi bersihkan contoh |

Pratinjau keadaan shell dashboard: gunakan ikon **Atur skenario mockup**, atau parameter `?state=loading`, `empty`, `error`, `expired`, dan `denied` pada halaman dashboard. Keadaan kosong tersedia lewat filter. Modal tindakan memakai konfirmasi lokal saja; formulir tidak mengirim data, menerbitkan dokumen resmi, memproses QR asli, atau mengubah akun. Varian peran ditunjukkan pada layar terkait, bukan simulasi otorisasi produksi.

## Navigasi dan tampilan ponsel

Ketiga belas halaman dashboard memakai komponen yang sama (`dashboard/shell.js` dan `dashboard/shell.css`). Grupnya **Dashboard**, **Operasional**, **Laporan**, dan **Pengelolaan**. Tautan aktif mengikuti halaman, termasuk saat membuka rincian. Ikon panel di header sidebar meringkas atau melebarkan sidebar desktop tanpa menggeser ikon atau baris menu; pilihan disimpan di browser saja. Di ponsel, ikon menu membuka dialog layar penuh yang bisa ditutup dengan tombol X atau Escape. Tabel berubah menjadi daftar kartu dengan label kolom dan tindakan yang sama. Mockup Login dan WhatsApp Gateway tetap terpisah.

Hero menggunakan ikon halaman dari sumber yang sama dengan sidebar. Ikon latar dekoratif tidak dibaca pembaca layar. Tombol matahari/bulan di bilah atas memilih mode terang atau gelap dan menyimpan pilihannya di browser; tanpa pilihan manual, tema mengikuti perangkat. Palet gelap membedakan warna latar, permukaan, teks, kontrol, status, dan dialog secara terpisah.

## Verifikasi

- 16 dokumen statis utama dan 37 URL lokal/aset merespons HTTP 200. Rute rincian `[id]` dimodelkan lewat parameter URL pada halaman modul, bukan direktori statis terpisah untuk setiap data contoh.
- Uji DOM membuka 20 tampilan dan menjalankan 71 langkah dialog, termasuk alur konfirmasi bertingkat, filter, dan aktivasi unduhan PDF contoh. Uji ini bukan pemeriksaan browser visual.
- Uji DOM navigasi mencakup 13 halaman, penanda halaman aktif, penyimpanan preferensi sidebar, pembukaan/penutupan menu, pemindahan fokus, dan label kartu setelah tabel difilter. Lebar 320, 390, 768, dan 820 disimulasikan untuk logika breakpoint, bukan untuk memeriksa hasil render.
- Uji DOM memeriksa kecocokan ikon hero dan sidebar di 13 halaman, serta perilaku tema sistem, tombol tema, dan penyimpanan pilihan. Dari pasangan warna gelap yang diuji, rasio terendah adalah 4,65:1 untuk 19 pasangan teks dan 3,91:1 untuk 4 pasangan kontrol/fokus.
- Gate visual terhenti karena Chrome/Chromium tidak tersedia.

Sistem visual mengikuti mockup Ringkasan yang disetujui: Plus Jakarta Sans, panel hijau rimba/mint, latar kertas hangat, kartu kerja dan tabel yang dapat dipindai. Logo asli dan font berlisensi OFL dari `assets/`. Sumber aplikasi, PR GitHub, dan VM tidak diubah.
