# Catatan keputusan: reconnect Baileys setelah 515

**Lingkup:** alasan keputusan gateway saat ini dan opsi yang bisa ditinjau
ulang. Ini bukan runbook, bukti kesiapan produksi, atau rekomendasi vendor.

## Keputusan dan bukti

Pada Baileys yang dipatok saat catatan ini disusun (`7.0.0-rc14`), gateway
memperlakukan `restartRequired` (515) setelah pairing sebagai permintaan
mengganti koneksi, bukan alasan untuk menautkan ulang. Jalur gateway menyimpan
kredensial, menunggu penutupan yang dikelolanya, menjaga satu socket per sesi,
dan tidak membuka pengganti bila dihentikan atau penyimpanan gagal. Saat
startup, gateway dapat mencoba sesi tertaut yang masih terpetakan dan layak
dipulihkan; sesi yang diputus manual tidak otomatis disambungkan kembali.
Rujukan: [manager koneksi](../../apps/whatsapp-gateway/src/connection-manager.ts),
[tes pairing](../../apps/whatsapp-gateway/test/pairing.test.mjs), dan
[tes recovery](../../apps/whatsapp-gateway/test/recovery.test.mjs).

Penutupan socket tidak membuktikan seluruh tugas internal Baileys/Signal
selesai. [Tes antrean offline](../../apps/whatsapp-gateway/test/baileys-lifecycle.test.mjs)
dan [tes adapter](../../apps/whatsapp-gateway/test/adapter.test.mjs)
menggambarkan batas tersebut dengan data dummy. Keputusan saat ini tidak
menjadikan pembuktian *drain* total sebagai syarat reconnect. Tes itu juga
tidak membuktikan kerusakan sesi nyata atau keselamatan mutlak. Penggunaan
dan pemulihan di staging mengikuti [runbook GW-14](RUNBOOK-GW-14-STAGING.md).

## Pembanding, bukan bukti implementasi internal

| Opsi | Yang dirujuk | Yang tidak bisa disimpulkan |
| --- | --- | --- |
| SaaS perangkat tertaut | Dokumentasi [Fonnte Device](https://docs.fonnte.com/device/), [Wablas API](https://wablas.com/documentation/api), dan [Z-API Restart](https://developer.z-api.io/en/instance/restart) menjelaskan kontrol perangkat atau restart pada tingkat produk. | Tidak membuktikan library yang dipakai, perilaku pada 515, strategi shutdown, atau isolasi sesi. |
| Gateway self-hosted | [Dokumentasi sesi WAHA](https://waha.devlike.pro/docs/how-to/sessions/) memberi pembanding untuk pengelolaan sesi yang dioperasikan sendiri. | Tidak membuktikan semua engine/versi punya strategi reconnect yang sama, atau perilakunya setara dengan gateway ini. |
| Platform resmi Meta | [Embedded Signup](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview) adalah rujukan untuk onboarding bisnis jika integrasi resmi dievaluasi. | Jangan menganggap alur pendamping Baileys setara dengan onboarding ini. Nilai kelayakan, kebijakan, biaya, dan persyaratan langsung dari dokumentasi resmi saat evaluasi. |

Tidak ada produk eksternal yang diuji untuk catatan ini. Saat meninjau ulang
keputusan, bandingkan bukti reconnect/pemulihan, isolasi sesi, dukungan
operasional, serta ketentuan layanan. Jangan memakai klaim pemasaran atau
hasil tes dummy sebagai pengganti bukti operasional.
