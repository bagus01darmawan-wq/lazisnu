# Ringkasan kaleng LAZISNU — prototipe lokal

**Status:** Desain mockup disetujui. Simpan sebagai acuan; belum diterapkan ke dashboard asli.

**Jenis:** software, dashboard operasional untuk admin kecamatan. Fokus tindakan: lihat rincian ranting. Hijau rimba, kertas hangat, dan Plus Jakarta Sans menyambungkan identitas LAZISNU dengan tampilan yang berbeda dari mockup gateway. Panel infak memakai satu ilustrasi garis berbentuk kaleng; visual selebihnya adalah data dashboard. Tidak ada shader, foto stok, atau bagian setinggi layar yang memisahkan indikator operasional.

1. **Ringkasan:** cakupan wilayah, pilihan periode, perolehan infak, dan indikator kerja.
2. **Penjemputan:** tren bulanan (perolehan/kaleng dijemput) dan hasil seluruh penugasan pada periode terpilih.
3. **Kondisi kaleng:** status fisik pada akhir periode, terpisah dari hasil penjemputan.
4. **Perbandingan ranting:** lihat angka tiap ranting lalu buka rincian yang memfilter ringkasan; tombol di atas mengembalikan cakupan ke kecamatan.

Copy menyebut metrik, cakupan dan periode secara eksplisit. Data contoh menggunakan bentuk data dari `apps/web/src/app/dashboard/overview/page.tsx` dan `apps/web/src/components/overview/overviewView.ts`, tetapi angka serta nama ranting sepenuhnya simulasi. Tidak ada login, panggilan API, perubahan Next.js, atau deploy. Logo asli LAZISNU dan font lokal (OFL) dipakai ulang dari `../assets/`.

## Saat desain diterapkan

Gunakan mockup ini sebagai acuan visual untuk `apps/web/src/app/dashboard/overview/page.tsx` dan komponen `overview/`. Pertahankan pemilihan periode yang sudah ada di aplikasi, cakupan admin kecamatan/ranting yang divalidasi server, dan definisi metrik dari API. Jangan bawa nama ranting, angka simulasi, atau penghitungan fixture ke aplikasi asli. Uji filter periode, tampilan kosong dan gagal muat, rincian ranting, serta navigasi keyboard dan tata letak di perangkat seluler. Uji interaksi dengan DOM simulasi sudah lulus; pemeriksaan visual belum dijalankan karena Chrome/Chromium tidak tersedia.

## Buka kembali mockup

Dari root `lazisnu-taste-lab`, jalankan `python -m http.server 4173 --bind 127.0.0.1`, lalu buka <http://127.0.0.1:4173/dashboard/>. Mockup WhatsApp Gateway tetap di `/`.
