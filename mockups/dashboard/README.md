# Mockup dashboard LAZISNU

Prototipe statis dari `lazisnu-taste-lab` (commit sumber `8db54c2`). Data dan akun demo hanya untuk peninjauan desain. Tidak ada koneksi ke backend, deploy, atau perubahan aplikasi produksi.

Dari root repositori `lazisnu`, jalankan:

```sh
python -m http.server 4180 --bind 127.0.0.1 --directory mockups/dashboard
```

- Dashboard: <http://127.0.0.1:4180/dashboard/>
- Login: <http://127.0.0.1:4180/login/>
- Portal: <http://127.0.0.1:4180/portal/>
- Mockup WhatsApp Gateway: <http://127.0.0.1:4180/>

Catatan di folder ini merujuk pada snapshot desain dan paritas saat dibuat; status staging dapat berbeda. Untuk mengikuti instruksi lama yang menyebut root `lazisnu-taste-lab`, gunakan folder ini sebagai root server statis.

Lihat [inventaris layar](INVENTARIS-MOCKUP.md), [matriks paritas](PARITAS-STAGING.md), dan [catatan dashboard](dashboard/README.md).

## Menjalankan ulang tes DOM

Dari root repositori, gunakan Node.js 22+ dan npm. Instal `jsdom` ke direktori sementara agar tidak mengubah dependensi repositori:

```sh
tmp=$(mktemp -d)
npm install --prefix "$tmp" --ignore-scripts --no-package-lock jsdom@26.1.0
NODE_PATH="$tmp/node_modules" node --test mockups/dashboard/tests/preview-parity.cjs
```

Hasil yang diharapkan: sembilan tes lulus. Tes ini tidak membuka browser atau menghubungi backend; pemeriksaan visual tetap dilakukan terpisah.

Mockup PWA petugas adalah artefak terpisah di branch [`design/pwa-konsep-baru`](https://github.com/bagus01darmawan-wq/lazisnu/tree/design/pwa-konsep-baru/mockups/pwa-konsep).
