# Paritas mockup dengan LAZISNU staging

**Acuan:** deployment staging yang tercatat berhasil pada `91e4b49`, diverifikasi dari kode peran, rute, dan alur utama. Ini bukan hasil uji end-to-end di VM. Lihat [inventaris seluruh rute](INVENTARIS-MOCKUP.md).

Dari root repo, jalankan `python -m http.server 4173 --bind 127.0.0.1`, buka <http://127.0.0.1:4173/dashboard/>, lalu klik ikon **Atur skenario mockup** di bilah atas. **Jelajah desain** memperlihatkan semua modul. Pilih salah satu peran staging untuk melihat menu sesuai perannya. Perubahan data contoh berlaku selama halaman tetap terbuka; pilihan peran/cakupan disimpan per tab. Untuk keluar pilih **Keluar dari akun demo**. Pada Login, gunakan **Isi akun demo**, pilih peran dan cakupan, lalu masuk.

| Urutan | Alur | Cakupan mockup | Yang belum diuji atau belum disetarakan |
|---|---|---|---|
| 1 | Peran, menu, wilayah, sesi | Menu mengikuti daftar peran staging; Produktivitas tetap jalur turunan dashboard. Ranting dibatasi ke wilayahnya, staf ke rantingnya atau Program MWC. Ada skenario langsung untuk sesi habis dan akses ditolak. | Tidak menjalankan auth, refresh token, cookie, perangkat, route guard server, atau cakupan akun produksi. Mockup menampilkan alasan lalu memberi tautan; staging bisa mengalihkan langsung. |
| 2 | Kaleng | Tambah/edit contoh, validasi isian, QR tunggal/massal, pengembalian dan aktif/nonaktif dengan pilihan periode, hapus permanen hanya untuk kaleng yang dikembalikan. Daftar berubah setelah tindakan lokal. | Formulir belum mereplikasi seluruh aturan perangkat, format nomor, konflik penugasan, dan detail aset produksi. QR hanya label contoh. |
| 2 | Penugasan | **Kelola** dan **Riwayat** dengan bulan pada URL, pilih kelompok dan petugas → konfirmasi → tugas masuk Riwayat. Transfer menolak petugas yang sama. Simulasi hapus tersedia untuk admin kecamatan. | Belum mencakup hasil batch sebagian berhasil, seluruh jenis penugasan, kalkulasi beban kerja produksi, atau konflik saat banyak operator bekerja serentak. |
| 2 | Persetujuan | Draft mengikuti cakupan staf. Escalated tetap bisa ditinjau; contoh penolakan periode sebelumnya yang belum tuntas tidak mengubah draft. Persetujuan yang berhasil memperbarui status lokal. | Tidak membuat penugasan sungguhan maupun menyinkronkan draft lintas modul; tidak menyimulasikan seluruh aturan periode, `force`, atau transaksi server. |
| 2 | Berita Acara | Rincian dan riwayat sesuai cakupan, BA hanya tersedia untuk baris yang sudah diterbitkan. Generate sukses membuka unduhan; skenario gagal mempertahankan unduhan tertutup. | PDF statis bertanda contoh, bukan hasil rendering server, bukan tanda tangan dan bukan penerbitan resmi. |
| 3 | Memuat, kosong, gagal, coba lagi | Kondisi bisa dipilih dari dialog skenario pada seluruh dashboard, tanpa mengubah data lokal lainnya. | Indikator tidak berasal dari waktu respons atau kegagalan API sungguhan. |
| 3 | CSV, PDF, WhatsApp | CSV bawaan dengan dua baris valid vs tanpa WhatsApp; hasil valid bisa ditambahkan ke tabel contoh. PDF contoh bisa diunduh setelah berhasil dibuat. Monitor menunjukkan tahap penerimaan; DLQ hanya untuk admin kecamatan dalam mode peran, dan konfirmasi pembersihan hanya mengosongkan antrean contoh. | Tidak membaca berkas pengguna, menghubungi API, mengirim pesan, menandatangani BA, atau menjalankan tugas server. |
| Lainnya | Manajemen Petugas, Data Master, laporan, log | Rute, filter, rincian, dan dialog tersedia sebagaimana inventaris. | Belum menyamakan seluruh mutasi dan validasi backend, pagination, keadaan balapan, atau audit lintas modul. |

Contoh URL: [Admin Ranting Melati](http://127.0.0.1:4173/dashboard/?peran=ranting&cakupan=melati), [Antrean Penugasan Melati](http://127.0.0.1:4173/dashboard/assignments/?wilayah=melati&tab=kelola&month=6), [Staf Keuangan dengan draft eskalasi](http://127.0.0.1:4173/dashboard/persetujuan/?peran=keuangan&cakupan=anggrek), dan [Simulasi sesi habis](http://127.0.0.1:4173/dashboard/?state=expired). Gunakan sesi tab baru atau kembali ke peran **Jelajah desain** saat mengikuti URL yang berbeda.

## Hasil mockup terakhir

Snapshot ini memuat padanan 18 rute web, navigasi yang konsisten pada 13 halaman dashboard, ikon hero yang mengikuti ikon sidebar, mode terang/gelap, serta skenario peran, cakupan, dan kondisi halaman. Alur inti yang dapat dicoba: Kaleng, Penugasan, Persetujuan, Berita Acara, dan WhatsApp Monitor. Seluruhnya tetap lokal dan memakai data contoh.

**Verifikasi terakhir:** 6 uji regresi DOM lulus. Copy lint tidak menemukan kegagalan; satu peringatan deretan angka di Ringkasan dipertahankan karena itu indikator utama dashboard. `GATE: ERROR` karena Chrome/Chromium tidak tersedia; verifikasi visual dan pengujian langsung di staging masih tertunda.

## Uji regresi lokal

`tests/preview-parity.cjs` menggunakan jsdom 29. Pasang `jsdom@29` di folder sementara, lalu jalankan `NODE_PATH=/lokasi/sementara/node_modules node --test tests/preview-parity.cjs`. Uji ini memeriksa perilaku DOM, bukan screenshot atau koneksi staging.
