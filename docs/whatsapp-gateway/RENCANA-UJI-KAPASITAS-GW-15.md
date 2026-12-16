# GW-15 — Rencana uji kapasitas notifikasi 15–20 ranting

**Status:** draf untuk ditinjau. Audit kode terhadap `staging` `321508c` (10 Desember 2026) dan pilot penyimpanan sintetis selesai. Kapasitas live belum diuji atau disetujui. Rujukan: [Tahap 6A](RENCANA-IMPLEMENTASI-TAHAP-6-SKALA-DAN-OTP.md#jalur-a--perluasan-kapasitas-notifikasi-penjemputan).

PR #232 sudah di-deploy dan [Security pascamerge #233 lulus](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48467577201). Sesuai keputusan pemilik, validasi operasional GW-14 digabung dengan uji manual lainnya. [Gerbang GW-14](RUNBOOK-GW-14-STAGING.md#status-penutupan) tetap berlaku: perencanaan dan uji komponen terisolasi boleh disiapkan, tetapi **jangan menambah sesi, menjalankan beban, atau mengirim pesan di staging** sampai gerbang live lulus dan operator menyetujui jendela serta batas uji.

## 1. Tetapkan target dari data agregat

| Masukan | Cara menetapkan | Status |
| --- | --- | --- |
| Ranting dan jumlah koneksi | Sasaran 15–20 ranting. Pemilik mengonfirmasi nomor cadangan ikut online: target **30 sesi untuk 15 ranting** dan **40 sesi untuk 20 ranting**, dengan satu utama dan satu cadangan terhubung bersamaan per ranting. | Target disepakati; belum diuji. Cadangan online menambah koneksi, bukan menggandakan target pengiriman. |
| Kedatangan job | Ambil agregat job notifikasi penjemputan unik per 5 menit **dan** per jam, dari periode yang mencakup hari ramai. Catat puncak gabungan dan puncak satu ranting; pisahkan koreksi, backlog dari sinkronisasi offline, dan retry dari job baru. Bila baru ada hitungan pengambilan, tandai sebagai proksi, bukan jumlah job atau pesan. | Belum ada ukuran jam puncak yang terverifikasi. |
| Penggunaan WA Monitor | Tetapkan jumlah tab aktif bersamaan dan cakupan operator (satu ranting atau lintas ranting yang diizinkan). Pakai pola refresh normal, bukan polling tambahan di staging. | Belum diukur. |
| Kapasitas host dan durasi | Catat anggaran vCPU/RAM/disk staging, periode puncak yang ingin dicakup, dan waktu pemulihan. Catat konsumsi layanan bersama agar headroom tidak dihitung dua kali. | Perlu persetujuan operator. |

Angka sekitar **2.500 pengambilan/bulan** bukan target load test siap pakai. Jika dalam contoh satu bulan 30 hari seluruh pengambilan menghasilkan satu job, rata-ratanya sekitar **83 job/hari**. Dengan TTL penjemputan 24 jam dan retensi 60 hari setelah kedaluwarsa, pendekatan konservatif 61 hari memberi sekitar **5.100 job live** pada laju rata-rata itu. Ini belum memasukkan koreksi, hari sibuk, arsip, status berhenti, dan variasi ukuran percobaan; bukan bukti kapasitas. Untuk sizing, ukur hitungan **dan** byte:

- Kapasitas hard limit GW-07: **10.000 job live**, **10.000 arsip**, dan **32 MiB untuk satu berkas gabungan job, arsip, dan status berhenti**. Tidak berarti 10.000 job selalu muat. Kode sudah memiliki warning pada 7.000 job live dan 70% ukuran berkas (≈22,4 MiB).
- Job terminal teks dapat dipangkas setelah 60 hari dari `expires_at` (OTP setelah 5 detik dari kedaluwarsa). Laju pemangkasan dan handoff arsip perlu diamati, bukan dianggap tuntas di bawah beban. Jangan menghapus antrean agar tes terlihat lulus.

## 2. Hipotesis beban dari kode

1. **Dua antrean.** Worker BullMQ memiliki `concurrency: 1` per worker dan setelan limiter 2 job/detik; ini bukan throughput terukur atau laju pesan sampai ke penerima. Di gateway, satu pekerjaan diproses pada suatu waktu per ranting, beberapa ranting bisa berjalan bersamaan, dan operasi berkas antrean diserialkan dalam proses. Ukur antrean tertua dan lama drain di kedua sisi; rata-rata global bisa menyembunyikan satu ranting macet.
2. **Pertumbuhan riwayat bisa memperlambat pembacaan.** Store membaca/dekripsi berkas gabungan; daftar job per ranting mengambil job live dan arsip. WA Monitor refresh saat tab terlihat setiap 10 detik; tiap ranting yang memenuhi syarat pada halaman dapat memicu hingga dua panggilan gateway (job dan status berhenti). Uji durasi halaman satu/banyak ranting, termasuk riwayat tidak merata. Klien backend membatasi baca daftar satu ranting pada 4 detik, 20.000 entri, dan 16 MiB; kegagalan baca dapat membuat Monitor stale. Jangan mengalikan jumlah seluruh ranting tanpa memperhitungkan ranting yang terwakili pada halaman.
3. **Health proses bukan hasil kirim.** `/health/live` hanya pemeriksaan proses; `202` hanya penerimaan job; `server`, `delivered`, dan `read` dicatat terpisah. Waktu tanpa receipt tetap dicatat sebagai tidak diketahui, bukan dianggap sukses, dan tidak menjadi alasan kirim ulang.

Rujukan kode: [worker BullMQ](../../apps/backend/src/workers/whatsapp.worker.ts), [scheduler gateway](../../apps/whatsapp-gateway/src/message-queue.ts), [store gateway](../../apps/whatsapp-gateway/src/session-store.ts), [route WA Monitor](../../apps/backend/src/routes/admin/wa.ts), [klien status gateway](../../apps/backend/src/services/gatewayDeliveryStatus.ts), [halaman WA Monitor](../../apps/web/src/app/dashboard/wa-monitor/page.tsx).

## 3. Data yang dicatat

| Sinyal | Sumber dan batas |
| --- | --- |
| Ranting, sesi utama/cadangan terhubung, reconnect, health | Agregat status slot di gateway melalui operator/jalur privat, plus health dan restart container. Respons slot mengandung ID sesi: simpan hitungan saja, bukan respons mentah. |
| BullMQ dan gateway | Hitungan BullMQ `wait`, `active`, `delayed`, `prioritized`, `paused`, `waiting-children`, dan **delta** `failed`; usia job tertua dari sampel yang dibatasi. `GET /v1/ops/queue-summary` khusus admin gateway memberi hitungan global job live/arsip, pending, running, unconfirmed dan handoff tertunda, bukan umur, receipt, atau ukuran file. Ambil snapshot berkala secukupnya karena pembaca terkunci bersama operasi store. |
| Waktu jalur pengiriman | Untuk pesan kontrol yang disetujui saja, cocokkan waktu enqueue → `202` → `server` → `delivered` jika tersedia; catat jumlah sampel dan berapa yang tidak mempunyai receipt. Simpan pemetaan internal terbatas, laporkan hanya agregat. |
| WA Monitor | Catat durasi dan status HTTP, jumlah/rentang ukuran respons panggilan gateway, dan stale yang terlihat. Backend menyediakan histogram `http_request_duration_ms` per route untuk sisi HTTP; ini bukan metrik latensi socket/pengiriman. Jika penghitungan fan-out tidak tersedia, ukur di lab atau tandai belum terukur. |
| Sumber daya dan retensi | CPU, batas RAM/anggaran dan puncaknya, restart/OOM, disk bebas, byte file antrean terenkripsi, penggunaan Redis terhadap `maxmemory` runtime, delta eviction/OOM Redis, dan kesehatan DB. Ambil ukuran file lewat metadata, bukan isi atau salinan. Instalasi exporter/alert bukan bagian draf GW-15. |

Simpan hanya waktu, versi, durasi, hitungan, rasio, dan ukuran. Jangan ekspor nomor, nama, isi pesan, token, backup, atau ID sesi. Metrik yang belum dapat dibaca tetap ditandai kosong, bukan `0`. Jangan membuka port gateway untuk observasi.

## 4. Pelaksanaan bertahap

| Fase | Pelaksanaan | Bukti yang boleh diklaim |
| --- | --- | --- |
| A — lab terisolasi | Setelah profil beban ditetapkan, siapkan DB/Redis/store lokal baru, data sintetis, egress ditolak, transport/worker pengiriman tidak berjalan, tanpa env atau volume staging. Ukur komponen baca/tulis store serta jalur baca Monitor/akses ranting dengan riwayat bertingkat (kosong, proyeksi normal, mendekati ambang 70%). Jangan buat socket WhatsApp palsu. Rekam spek mesin lab. | Biaya penyimpanan/akses pada kondisi lab; **bukan** throughput kirim, kapasitas koneksi WhatsApp, atau hasil pada VM. |
| B — 1 ranting / 2 sesi | Setelah gerbang live lulus, verifikasi baseline sekitar 30 menit: koneksi utama dan cadangan, log kontrol yang sudah ada, resource, queue, serta latensi Monitor. Mulai dengan observasi, bukan submit. | Baseline satu ranting, bukan hasil multi-ranting. |
| C — 3–5 ranting / 6–10 sesi | Naik hanya setelah operator meninjau B. Pakai sesi utama dan cadangan milik tim uji. Observasi usulan ≥60 menit, disusul 15 menit pemulihan. | Stabilitas koneksi dan pembacaan pada jumlah sesi dan durasi yang benar-benar diuji. |
| D — 15 ranting / 30 sesi, lalu 20 ranting / 40 sesi | Naik per langkah yang disetujui dengan kedua slot terhubung. Ulangi pengukuran pada periode representatif dan tinjau sebelum naik lagi. Jangan isi tahap dengan pesan massal. Jika pesan kontrol diperlukan, minta izin terpisah, paling banyak satu per penerima uji yang dikendalikan per tahap, dalam kuota total yang disetujui. | Catat mana yang benar-benar diuji: koneksi, monitoring, volume job, dan receipt. Uji utama saja hanya untuk pembanding; 40 sesi terhubung tanpa volume puncak **bukan** bukti throughput pengiriman puncak. |

## 5. Ambang usulan — setujui sebelum uji

| Area | Lulus untuk beban yang dicatat | Tahan / hentikan kenaikan |
| --- | --- | --- |
| Integritas | Nol duplikasi, salah ranting, dan pengiriman di luar daftar uji. Tidak ada job uji `unknown`/`blocked` yang belum direkonsiliasi. | Hentikan kegiatan uji saat ada salah tujuan, duplikasi, akses lintas ranting, atau outcome tak pasti. Pertahankan bukti; tidak ada retry, failover, atau restart ad hoc. |
| Koneksi | Semua sesi yang dinyatakan aktif berhasil terhubung. Tidak ada restart tak terencana atau sesi target terus offline. | Tahan bila sesi target offline ≥2 menit atau reconnect berulang (usulan ≥3 kali dalam 10 menit pada sesi yang sama). |
| Antrean | Tidak terus tumbuh pada laju yang diuji. Setelah input uji berhenti, pending kembali ke baseline dalam ≤15 menit; tidak ada job tertunda yang tidak terjelaskan. | Tahan bila backlog dan usia tertua sama-sama meningkat selama 5 menit, ada antrean penuh/503 dari store, atau handoff tertunda terus naik. |
| Monitor | Usulan p95 HTTP WA Monitor ≤2 detik pada sampel yang memadai (≥100 respons representatif; jangan menambah trafik live hanya untuk mengejar sampel). Catat `n`, rentang waktu, dan kesalahan; bila sampel sedikit, laporkan rentang tanpa kelulusan p95. | Tahan bila timeout/stale tak terencana berulang atau refresh sering tumpang tindih dengan interval 10 detik. |
| Headroom | Usulan CPU host dan penggunaan anggaran RAM masing-masing ≤70% selama periode stabil, disk bebas ≥20%, dan berkas queue <70% dari 32 MiB serta job live <7.000. Hitungan arsip juga dicatat terpisah. Tidak ada OOM, kenaikan eviction, atau gangguan DB/layanan sekitar. | Jangan menambah cohort saat anggaran terlampaui. Hentikan aktivitas uji bila CPU host ≥85% selama 5 menit, terjadi OOM/eviction baru, atau health layanan bersama memburuk. |

Sebelum menyatakan lulus, tulis satu baris per tahap: `ref/digest | waktu WIB | ranting | sesi utama + cadangan aktif | job baru dan laju puncak | refresh dan latensi | backlog awal/puncak/akhir | resource puncak | temuan | go/no-go`. Jika ada gerbang gagal, berhenti menambah rangsangan atau sesi uji, biarkan operator mengikuti runbook GW-14, dan jangan menghentikan layanan atau memulihkan data tanpa izin. Keputusan akhir harus menyebutkan klaim yang **belum** terbukti.

## 6. Hasil pilot lab — penyimpanan saja

Benchmark store dijalankan secara lokal dengan kode store asli, direktori sementara privat, kunci sekali pakai, 20 ranting sintetis, dan teks 512 byte (batas teks saat ini). Tidak membuat sesi tertaut, tidak menyalakan scheduler/worker, dan tidak membaca env atau volume staging. Pengukuran di Ubuntu Proot aarch64 / Node `24.24.0`; pemanggilan `socket`/`connect` ditolak dengan seccomp dan diverifikasi sebelum Node dijalankan. Fixture dihapus setelah setiap profil. Angka p95 di sini bersifat eksploratif, **30 sampel serial per operasi** setelah 3 pemanasan, bukan ambang penerimaan HTTP yang memerlukan sampel representatif.

| Profil: job / arsip / entri berhenti | Ukuran terenkripsi | Ringkasan operasi p95 | Baca job + arsip p95 | Tulis ulang p95 |
| --- | ---: | ---: | ---: | ---: |
| 0 / 0 / 0 | 106 B | 7 ms | 10 ms | 14 ms |
| 5.100 / 1.000 / 500 | 8,41 MiB (26,3%) | 123 ms | 201 ms | 250 ms |
| 7.000 / 3.000 / 1.500 | 12,75 MiB (39,9%) | 158 ms | 334 ms | 311 ms |
| Sama, dengan 4 attempt per job/arsip | 20,64 MiB (64,5%) | 256 ms | 455 ms | 461 ms |

Dua profil terakhir punya hitungan yang persis sama, tetapi lebih banyak riwayat percobaan membuat file **sekitar 62% lebih besar**. Pembacaan job + arsip mengukur dua operasi store yang dipakai daftar per ranting; angka itu tidak mencakup HTTP, serialisasi respons, query backend, atau banyak tab. Tulis ulang mengukur satu siklus baca dan penulisan ulang file tanpa mengubah data. Hasil ini belum menjawab stabilitas 40 koneksi, kapasitas VM, atau latensi halaman WA Monitor.

Skrip pilot belum tersedia di repo ini. Angka di atas adalah catatan hasil
lab, bukan uji yang bisa langsung dijalankan ulang dari checkout ini. Revisi
skrip dan petunjuk reproduksi perlu ditinjau terpisah. Jika pilot diulang,
gunakan penyimpanan sintetis di lab terisolasi tanpa akses jaringan keluar,
bukan pada host staging.

**Masukan berikutnya:** angka agregat job pada 5 menit dan 1 jam tersibuk, jumlah tab aktif, anggaran host, dan persetujuan ambang sebelum pengukuran lab penuh. Lanjutkan dengan pengujian fan-out WA Monitor di lab, bukan dari hasil pilot store langsung ke staging. Tidak ada pengukuran staging atau pengiriman dalam pilot ini.
