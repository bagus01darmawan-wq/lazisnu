# Kalibrasi status dokumen terhadap pekerjaan yang sudah selesai

Tanggal kalibrasi: 5 Desember 2026  
Basis: `staging` `34ae1385a5330ad2514d00142758a666b39295dd` (setelah PR #212).

Dokumen ini adalah **pembaruan status**, bukan revisi terhadap catatan historis. Rencana Tahap 1–6 tetap dibaca sebagai gerbang asli; bagian ini menjelaskan mana yang sudah terpenuhi, mana yang baru sebagian, dan mana yang masih terbuka.

Catatan ini memakai bukti yang tersedia pada 5–7 Desember 2026. [Workflow Gateway WhatsApp](../WORKFLOW-GATEWAY-WHATSAPP.md) memuat status 11 Desember untuk Tahap 1–6 dan ID pekerjaan terkait.

## Ringkasan eksekutif

| Tahap | Status kalibrasi | Bukti utama | Yang masih terbuka |
|---|---|---|---|
| 1 — Audit lokal | **Selesai sebagai audit historis**, dengan gap lanjutan | `AUDIT-TAHAP-1-LOKAL.md`; kontrak alur dan matriks bukti tersedia | 15 tes gateway belum hijau; status `0025` belum diverifikasi individual; E2E backend belum dibuktikan |
| 2 — Persiapan staging | **Sebagian** | overlay final `1` dipilih eksplisit; validasi token/health/direktori; tes Compose dummy; build image; deploy staging berhasil | Jalur admin dashboard dan inventaris awal belum terdokumentasi; preflight terpisah dengan socket `0` tidak dilakukan, tetapi ini tidak membatalkan pilihan final `1` |
| 3 — Cutover staging | **Berjalan secara konfigurasi**, gerbang administratif belum lengkap | deploy #210/#212; `gateway_queue=ok` dari backend dan worker; overlay final dipertahankan | Inventaris BullMQ/gateway sebelum cutover, klasifikasi backlog, dan serah-terima tertulis ke Tahap 4 belum ada |
| 4 — Uji end-to-end | **Belum** | — | Tidak ada satu pesan backend-originated yang ditelusuri sampai receipt dan WA Monitor |
| 5 — Gangguan dan rollback | **Belum** | tag rollback ditambahkan di workflow | Rehearsal rollback, uji stale/pemulihan, dan jaminan tanpa pengiriman ulang belum dijalankan |
| 6 — Kapasitas dan OTP | **Belum** | — | Belum ada cohort 15–20 ranting, keputusan retensi antrean, threat model OTP, atau uji OTP |

**Kesimpulan:** praktik saat ini berada di **Tahap 3 secara konfigurasi/deploy**, bukan Tahap 4. CI dan Security hijau tidak otomatis meluluskan E2E.

## PR dan CI yang sudah masuk

- PR #204–#212 sudah di-merge ke `staging`.
- PR #209: perbaikan build/image Alpine dan flock.
- PR #210: overlay staging dipertahankan, health backend ditunggu, retry direktori di latar belakang, probe autentikasi consumer; `WA_GATEWAY_EXPERIMENTAL_SOCKET=1` tetap dipertahankan.
- PR #211: lima advisory `pnpm audit` tertutup lewat override dan patch jembatan `glob` untuk Jest 29; basis audit tidak diubah.
- PR #212: Dockerfile menyalin `patches/` sebelum `pnpm install --frozen-lockfile`.

Bukti CI:
- [CI push `34ae138`](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47486163487): **success**, termasuk build tiga image dan **Deploy staging**.
- [Security push `34ae138`](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/47486163427): **success**, termasuk `pnpm audit`.

Log deploy staging menunjukkan: `staging_gateway_config=ok`, migrasi selesai, `gateway_health=ok`, `backend_ready=ok`, `gateway_directory=ok`, `gateway_queue=ok` untuk backend dan worker, `Staging healthy`, dan `Probe auth lolos`. Ini adalah bukti **deploy-time**, bukan bukti sesi terhubung atau pesan diterima penerima.

## Keputusan dan batas yang tetap

- Overlay final tetap `WA_GATEWAY_EXPERIMENTAL_SOCKET=1`.
- Notifikasi staf tetap **push-only**, termasuk saat push gagal.
- Nomor utama dan cadangan tetap pada slotnya; cadangan boleh dipakai tanpa pertukaran posisi.
- Fallback saat hasil utama `unknown` tetap diinginkan, dengan risiko duplikasi yang sudah dinyatakan; status harus tetap jujur dan tidak mengklaim receipt.
- Reconnect praktis sesi tertaut diperbolehkan meski penanda sesi sebelumnya ada. Satu uji nyata pernah dikonfirmasi pengguna, tetapi bukan bukti otomatis dan bukan E2E.
- Pencegahan socket ganda dan perintah berhenti tetap wajib.

## Temuan lanjutan yang memengaruhi kalibrasi

- Suite gateway lengkap Node 24: **122 lulus, 15 gagal dari 137**. Penyebab kelompok sudah ditelusuri; perbaikan belum diterapkan.
- Penelusuran advisory: lima GHSA tertutup di PR #211; tidak ada hubungan yang dibuktikan antara advisory dan 15 kegagalan tes.
- Simulasi dashboard menunjukkan penyimpanan otomatis yang mendahului penyelesaian manual dapat menghasilkan `404` meski pemetaan tersimpan. Perilaku ini belum diubah.
- `pnpm audit` kini lulus; status Security tidak lagi merah.

## Cara memakai dokumen ini

Baca dokumen Tahap 1–6 untuk **gerbang asli**, lalu gunakan bagian “Status kalibrasi” di masing-masing dokumen untuk mengetahui posisi terkini. Jangan menghapus catatan historis: catatan tersebut merekam kondisi saat rencana dibuat dan tetap berguna untuk audit.

Setiap tindakan operasional lanjutan—mengirim pesan uji, pairing, reconnect terarah, menghentikan gateway, rollback, atau menambah ranting—masih memerlukan persetujuan terpisah. Dokumen ini tidak memberi izin menjalankannya.

## Pembaruan pasca-draf — pencocokan dengan laporan uji staging praktis (7 Desember 2026)

Pernyataan pada tabel ringkasan di atas bahwa Tahap 4 “Belum” dan “tidak ada satu pesan backend-originated yang ditelusuri sampai receipt dan WA Monitor” telah tertinggal terhadap `HASIL-UJI-STAGING-GATEWAY-PRAKTIS.md` §7–§8 (checkout utama, belum terlacak; uji 4–5 Desember 2026), sehingga statusnya **diselaraskan menjadi Sebagian**:

- Satu penjemputan dibuat melalui service backend (`submitCollection`), lalu `sendWhatsAppNotification` dipanggil terpisah dengan collectionId yang sama. Satu job BullMQ dan satu baris `notifications` terbentuk; gateway menampilkan 1 tugas dengan receipt `delivered`; `/v1/admin/wa/logs` mengembalikan `delivery=delivered, stale=false`; penerima dikonfirmasi pemilik pada 5 Desember 2026. Tidak ada pengiriman ulang.
- Batasnya: pemanggilan notifikasi terpisah berarti alur normal dari aplikasi/mobile belum terbukti; pemeriksaan WA Monitor pada level visual UI/refresh halaman belum dicatat (bukti yang ada pada level API); keberadaan kolom migrasi `0025` teramati, tetapi journal migrasinya tidak diverifikasi individual lewat role baca saja.
- Karena itu Tahap 4 dicatat **sebagian terpenuhi (satu pesan service-level)**, bukan selesai/lulus penuh. Kesimpulan bahwa praktik berada di Tahap 3 secara konfigurasi/deploy tetap dipakai, dengan tambahan bukti parsial ini.
- Jangan mengulang pesan yang sama hanya untuk menyamakan catatan. Kebutuhan uji alur normal aplikasi dan/atau visual UI ditentukan terpisah (GW-13 pada workflow induk) dengan persetujuan tersendiri bila diperlukan.

## Keputusan kontrak token antrean — 7 Desember 2026

Terverifikasi pada kode basis `34ae138`: gateway memeriksa semua endpoint `/v1` — termasuk endpoint jobs — dengan satu nilai `WA_GATEWAY_TOKEN`, sedangkan backend/worker memanggilnya dengan `WA_GATEWAY_QUEUE_TOKEN`; karena itu nilai keduanya harus sama, dan hanya token direktori yang harus berbeda (gateway menolak token direktori yang sama dengan token administrasi). Kalimat lama pada README gateway yang menyatakan token antrean berbeda dari token administrasi telah diperbaiki pada branch terpisah `docs/gateway-token-contract` (`fb16a73`) dan sengaja tidak ikut PR kalibrasi ini, karena perubahan di luar `docs/**` dapat memicu pipeline CI sampai deploy staging; penggabungannya menunggu perbaikan filter `*.md` pada CI atau penerimaan pemicu pipeline tersebut oleh pemilik. Pemilik menyetujui pendekatan bertahap: dokumentasikan kontrak aktual sekarang, dan jadwalkan pemisahan token antrean dengan cakupan endpoint jobs sebagai hardening GW-14 sebelum produksi/eksposur jaringan — bukan perilaku saat ini.
