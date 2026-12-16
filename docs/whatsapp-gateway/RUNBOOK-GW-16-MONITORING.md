# GW-16 — Monitoring gateway melalui Grafana Cloud dan Discord

Kode monitoring masuk staging melalui [PR #234](https://github.com/bagus01darmawan-wq/lazisnu/pull/234) (`7726d0e`) dan
[deploy staging lulus](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48492924278/job/148970967296) pada 10 Desember 2026.
Aktivasi collector ditunda atas keputusan pemilik. Verifikasi alur aktual
Alloy, Grafana Cloud, dan Discord masih terbuka. UptimeRobot Free memantau
API/web dari luar VM tiap lima menit. Pertahankan Uptime Kuma,
Prometheus/Alertmanager lama, serta konfigurasi Alloy yang ada selama validasi.

## Alur dan batas data

1. `WA_GATEWAY_MONITOR_ENV=staging` mengaktifkan `/v1/ops/metrics` pada listener API loopback yang sudah ada. Endpoint admin-only, tidak mendapat akses dari token antrean scoped, tidak menerima parameter yang mengubah state, dan tidak memulai pengiriman. Jika store tidak terbaca, balas `503` generik; bila manager mati/disengaja kosong atau fenced, jangan ekspor status seolah semua ranting putus.
2. Satu timer host staging memanggil `docker exec` pada **container gateway yang sudah ada**. Program ekspor membaca token admin dari env container itu, mengakses loopback, lalu hanya mengeluarkan metrik. Jangan memberikan token itu kepada Alloy, menyalinnya ke VM lain, atau membuat port gateway publik. File dipublikasikan secara atomik setelah pembacaan sukses; kegagalan meninggalkan file lama agar konfigurasi kosong tidak disalahartikan sebagai snapshot nol.
3. Alloy membaca file di `/var/lib/lazisnu-gw16/` lalu mengirim ke **remote writer Grafana Cloud yang sudah ada**. Pembaca rekening umur snapshot dari isi, bukan sekadar waktu scrape atau nama file. Label yang dibolehkan: `environment`, ID ranting internal (`branch`), dan slot `primary`/`backup`. Jangan membuat dashboard publik atau mencantumkan nomor, kredensial, sesi ID, isi pesan, OTP, atau ID job. Akses metrik khusus operator.
4. Status worker `...worker_container_running` hanya kondisi container; `...queue_running` hanya runner gateway diaktifkan. Keduanya bukan bukti receipt atau bahwa BullMQ sedang maju. Untuk investigasi lihat jumlah pending, usia tertua, unconfirmed, ukuran file, dan handoff arsip. Job expired sendiri **bukan** alert Discord.

## Aturan dan jalur Discord

| Kejadian | Aturan |
| --- | --- |
| Satu nomor putus, atau slot cadangan belum tertaut | Status terlihat sebagai metrik slot, **tanpa pesan Discord per ranting**. Slot yang tertaut dan sengaja dijeda tetap tidak terhubung; atur silencing untuk tindakan maintenance yang disetujui. |
| Kedua slot tertaut dan terpantau tidak terhubung | `LazisnuGatewayBranchBothOffline` setelah minimal 1 menit pengamatan yang memenuhi aturan. Timer dan evaluasi 15 detik menambah toleransi deteksi dari waktu gangguan fisik. |
| Setelah rule ranting firing, minimal satu nomor terlihat terhubung lagi | `LazisnuGatewayBranchRecovered` hanya jika pengamatan online berasal dari snapshot tepercaya dan lebih baru dari firing. Tidak mengklaim kedua nomor pulih. Korelasi tersimpan dalam jendela 24 jam; bila telemetri hilang lebih lama dari itu, operator merekonsiliasi insiden lama secara manual. |
| Gateway/VM tidak melapor, snapshot lama, atau manager tidak dapat diamati | `LazisnuGatewayTelemetryUnavailable` untuk staging, **bukan** alert massal per ranting. Snapshot dianggap kedaluwarsa setelah 45 detik; telemetri tidak tersedia 2 menit menjadi firing. Padankan dengan rule VM yang sudah ada sebelum mengaktifkan notifikasi; prioritaskan insiden VM bila keduanya mengacu pada kegagalan yang sama. |
| Runner gateway/worker berhenti atau antrean mendekati batas | Dua alert operasional terpisah, hanya ketika pengamatan gateway segar. Ambang kapasitas mengikuti warning yang sudah ada: minimal 7.000 job live atau 70% ukuran berkas selama 5 menit. |

**Penting untuk routing Grafana Cloud:**

- Gunakan aturan **data-source-managed** Prometheus/Mimir [`alerts-staging.yml`](../../observability/gw16/alerts-staging.yml) pada namespace staging tersendiri. Rule recovery memakai seri `ALERTS` dari ruler yang sama: buktikan seri ini bisa ditanya di datasource Cloud. Jangan pasang aturan yang sama di ruler lokal dan Cloud. Satu publisher aktif per environment.
- Buat route `notification=gateway_branch_event` menuju contact point Discord dengan **Disable resolved message** aktif. Kelompokkan berdasarkan `alertname`, `environment`, dan `branch`; usulkan `group_wait` 0 s, `group_interval` 15 s, `repeat_interval` 25 jam. Aturan recovery sendiri adalah event firing terpisah. Notifikasi resolved generik dari alert offline **tidak** boleh dikirim karena data hilang atau mapping berubah juga bisa meresolve rule offline tanpa pemulihan yang sebenarnya. Rule firing adalah bukti rule aktif, bukan bukti Discord menerima; cocokkan dua pesan dalam uji penerimaan.
- Route `notification=gateway_infrastructure` menggunakan jalur infrastruktur yang sudah ada dengan notifikasi resolved aktif. Periksa apakah alert VM aktif dapat dibisukan relasinya terhadap telemetry loss (inhibition dengan label lingkungan/host yang cocok jika didukung, atau pertahankan satu paging rule prioritas). Jangan menduplikasi ping VM atau mengubah route alert lama tanpa audit.
- Jalankan uji rule dan contact point sebelum mengaktifkan notifikasi nyata. Pertahankan token notification sebagai rahasia di Grafana, bukan di Git atau chat.

## Rollout staging (hanya dengan persetujuan operator)

1. Setelah aktivasi disetujui, pilih jendela operator dan konfirmasi versi serta health gateway staging. Gunakan fixture pada namespace uji untuk menguji alert.
2. Setelah gateway staging sehat, pastikan checkout VM `/opt/lazisnu` sudah memuat [template publisher dan unit](../../observability/gw16/). Verifikasi bahwa service Alloy berjalan dengan grup `alloy` atau sesuaikan `Group=` ke grup pembacanya pada host. Pasang unit khusus GW-16. Uji sekali **sebelum** mengaktifkan timer:

   ```bash
   sudo install -m 0644 /opt/lazisnu/observability/gw16/lazisnu-gw16-staging.service /etc/systemd/system/
   sudo install -m 0644 /opt/lazisnu/observability/gw16/lazisnu-gw16-staging.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl start lazisnu-gw16-staging.service
   sudo stat /var/lib/lazisnu-gw16/gateway-staging.prom
   ```

   Unit mengasumsikan nama container `lazisnu-whatsapp-gateway-staging-1` dan `lazisnu-worker-staging-1`. Cocokkan nama aktual tanpa mencetak env container. Jika uji gagal, lihat status unit; jangan memasang alert sebelum pipa metrik sehat.
3. Gabungkan [`alloy-staging.alloy.example`](../../observability/gw16/alloy-staging.alloy.example) ke konfigurasi Alloy yang ada. Sesuaikan nama `prometheus.remote_write` ke komponen Cloud yang benar; validasi konfigurasi lengkap dengan `alloy validate <path-config>` sebelum apply. Jangan membuat remote writer baru atau mengganti aturan yang sudah aktif. Nyalakan timer `sudo systemctl enable --now lazisnu-gw16-staging.timer`. Verifikasi di Cloud usia `time() - lazisnu_wa_gateway_snapshot_timestamp_seconds{environment="staging"}` tetap di bawah 45 detik, `sessions_observable` bernilai 1, dan jumlah slot sesuai data operator. Pastikan tidak ada metrik gateway di endpoint publik.
4. Impor group aturan ke namespace staging pada Grafana Cloud; verifikasi group benar-benar memakai interval 15 detik dan periksa konfigurasi policy tanpa notifikasi staging yang tidak diinginkan. Bila Cloud menolak interval atau tidak menyimpan seri `ALERTS`, **jangan tandai selesai**: konfirmasi interval efektif dan desain ulang korelasi sebelum aktivasi.

## Bukti penutupan

- [x] **Regresi kode dan aturan.** [CI GW-16](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48491082934/job/148961852590)
  lulus untuk sintaks publisher dan fixture aturan `promtool`, termasuk
  dua slot putus, pemulihan, dan snapshot beku. Cakupan endpoint diuji
  dalam [suite gateway](../../apps/whatsapp-gateway/test/).
- [ ] **Integrasi aktual:** amati metrik segar dari staging dan uji contact point. Untuk menguji rule tanpa memutus akun nyata, gunakan fixture di **namespace/label uji tersendiri** dan contact point uji; jangan injeksi seri staging sebenarnya. Jalankan skenario satu nomor putus, dua nomor pulih sebelum satu menit, dua putus sampai Discord, satu kembali online sampai Discord, dan telemetry hilang sampai **satu** alert infrastruktur tanpa alert/pemulihan ranting palsu. Catat waktu, label lingkungan, judul, firing/resolved yang diharapkan, dan hasil. Bandingkan dengan alert VM/old monitoring sebelum pensiun.
- [ ] **Status final:** nomor uji, otorisasi, pemulihan, dan tidak ada gangguan staging diverifikasi operator. Jangan menandai produksi siap dari fixture atau dari `200` liveness.

**Rollback observability:** nonaktifkan rule/route khusus GW-16 terlebih dahulu agar penghentian data tidak memicu alarm palsu; lalu matikan timer via `sudo systemctl disable --now lazisnu-gw16-staging.timer`. Hapus hanya blok Alloy GW-16 setelah validasi konfigurasi. Tidak perlu menghentikan gateway, memutar token, menghapus volume atau menonaktifkan monitoring lama. Endpoint dapat dinonaktifkan pada deploy biasa berikutnya dengan menghapus `WA_GATEWAY_MONITOR_ENV`.
