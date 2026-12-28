# Audit Implementasi PWA vs Blueprint Mobile

Dibuat: Senin, 28 Desember 2026 pukul 07.54.27

## Ringkasan

- Total item: 74
- Selesai penuh (centang + bukti statis/runtime lengkap + verdict lulus): 73
- Menunggu verdict manusia (gerbang manusia): 1 dari 1 item gerbang manusia
- Ditunda (tidak memblokir gerbang): 0
- Lulus audit tetapi belum dicentang di dokumen: 0
- Menunggu tinjauan agen (bukti lengkap): 0
- Bukti sebagian: 0
- Belum ada bukti: 0
- Perlu perbaikan (verdict agen): 0
- Konflik verdict lulus vs bukti: 0
- Centang dokumen tidak sinkron: 0

## Ringkasan per Fase

| Fase | Total | Selesai | Belum lulus |
|---|---|---|---|
| F0 | 6 | 6 | 0 |
| F1 | 5 | 4 | 1 |
| F2 | 4 | 4 | 0 |
| F3 | 20 | 20 | 0 |
| F4 | 10 | 10 | 0 |
| F5 | 15 | 15 | 0 |
| F6 | 14 | 14 | 0 |

## Status per Checklist

| ID | Item | Dokumen | Bukti statis | Bukti runtime | Gerbang manusia | Verdict | Status |
|---|---|---|---|---|---|---|---|
| F0-01 | Token warna mobile di CSS variables | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F0-02 | Token spacing | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F0-03 | Token radius | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F0-04 | Token tipografi | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F0-05 | Token shadow & ukuran komponen | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F0-06 | Header stack/auth + bar periode basi | [x] | lengkap (5/5) | - | - | lulus · agen | SELESAI |
| F1-01 | FloatingTabBar pil mengambang + FAB Scan emerald | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F1-02 | Tab per peran & label mengikuti blueprint | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F1-03 | Auto-sync saat aplikasi kembali foreground | [x] | lengkap (2/2) | lengkap (1/1) | - | lulus · agen | SELESAI |
| F1-04 | Push notification membuka layar terkait | [x] | lengkap (6/6) | - | ya (menunggu) | lulus · agen | MENUNGGU VERDICT MANUSIA |
| F1-05 | Update notice melayang di atas semua layar | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F2-01 | Login latar polos + logo berwarna + tagline | [x] | lengkap (2/2) | lengkap (1/1) | - | lulus · agen | SELESAI |
| F2-02 | SegmentedControl masuk + toggle sandi + banner error | [x] | lengkap (3/3) | lengkap (2/2) | - | lulus · agen | SELESAI |
| F2-03 | OTP 6 kotak + auto-verify + paste + backspace + countdown 5 menit | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F2-04 | Teks versi aplikasi di login | [x] | lengkap (1/1) | lengkap (1/1) | - | lulus · agen | SELESAI |
| F3-01 | Beranda hero gradient + sapaan + avatar | [x] | lengkap (2/2) | lengkap (1/1) | - | lulus · agen | SELESAI |
| F3-02 | Banner periode menunggu tanda tangan | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F3-03 | Kartu utama ringkasan + meta sinkron | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F3-04 | Kartu bulanan gradient + ring progress SVG | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F3-05 | Banner error dengan coba lagi + pull-to-refresh | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F3-06 | Dua baris rekap (Setoran & TTD, Rekap lengkap) | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F3-07 | Header Tugas bergradien + badge sinkron + search bar | [x] | lengkap (3/3) | lengkap (1/1) | - | lulus · agen | SELESAI |
| F3-08 | Kartu TaskItem lengkap | [x] | lengkap (4/4) | lengkap (1/1) | - | lulus · agen | SELESAI |
| F3-09 | Empty state terstruktur + infinite scroll | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F3-10 | Komponen KalengInfoCard reusable | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F3-11 | TaskDetail: aksi per jenis tugas + status usulan | [x] | lengkap (4/4) | lengkap (1/1) | - | lulus · agen | SELESAI |
| F3-12 | ScanOverlay: bingkai sudut + header + tombol manual/gambar | [x] | lengkap (4/4) | - | - | lulus · agen | SELESAI |
| F3-13 | ScanResultCard: hasil QR dan aksi bercabang | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F3-14 | Pesan error kode QR | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F3-15 | Izin kamera terstruktur + getaran umpan balik | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F3-16 | Form penjemputan menampilkan detail kaleng lengkap | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F3-17 | Modal konfirmasi kondisi fisik (segmented) | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F3-18 | Tampilan sukses terpisah | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F3-19 | RangeStats: preset chips + kalender rentang kustom | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F3-20 | RangeStats: grid 4 StatBlock + total infak + periode tercakup | [x] | lengkap (4/4) | - | - | lulus · agen | SELESAI |
| F4-01 | Header Riwayat bergradien + kartu ringkasan aktivitas | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F4-02 | Tiga tab filter dengan jumlah (Dijemput/Gagal/Tindakan) | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F4-03 | Swipe kiri/kanan pindah tab filter | [x] | lengkap (1/1) | - | - | lulus · agen | SELESAI |
| F4-04 | Kartu HistoryItem lengkap | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F4-05 | Kartu Tidak Dijemput + tombol Jemput Sekarang | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F4-06 | Item kunjungan: badge hasil + Koreksi ke Berisi | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F4-07 | Layar Detail Penjemputan terpisah | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F4-08 | Modal koreksi nominal + alasan minimal 5 karakter | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F4-09 | Modal kegagalan kirim & koreksi ditolak | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F4-10 | Cache offline kunjungan + muat bertahap | [x] | lengkap (4/4) | - | - | lulus · agen | SELESAI |
| F5-01 | Profil: header gradient + avatar + PeriodChip | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F5-02 | Profil: kartu Informasi akun berikon | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F5-03 | Profil: Berita Acara untuk ADMIN_KECAMATAN/Staf Keuangan; tautan untuk ADMIN_RANTING | [x] | lengkap (4/4) | - | - | lulus · agen | SELESAI |
| F5-04 | Profil: keamanan biometrik (WebAuthn/passkey) | [x] | lengkap (1/1) | - | - | lulus · agen | SELESAI |
| F5-05 | Profil: security notice, Danger Area, versi & cek pembaruan | [x] | lengkap (4/4) | - | - | lulus · agen | SELESAI |
| F5-06 | Setoran: PeriodChip + kartu submission berstatus | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F5-07 | Setoran: baca draf BA lewat sheet | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F5-08 | Setoran: tanda tangan berisi BA + kanvas + persetujuan + ≤50KB | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F5-09 | Setoran: riwayat BA + unduh per periode | [x] | lengkap (4/4) | - | - | lulus · agen | SELESAI |
| F5-10 | Persetujuan: kartu ringkasan + pengingat tenggat | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F5-11 | Persetujuan: daftar draf + status badge + Setujui | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F5-12 | Keuangan: rute/tab Laporan + kartu rekap | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F5-13 | Keuangan: pratinjau + countersign + riwayat per periode | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F5-14 | Rekap: dua kartu MWC + daftar ranting + flags | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F5-15 | Rekap: ADMIN_RANTING — ringkasan, setoran PPK, force/buka kembali, BA ranting | [x] | lengkap (7/7) | - | - | lulus · agen | SELESAI |
| F6-01 | AppButton: primary/secondary/outline/danger/dangerOutline | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F6-02 | AppTextInput: label/error/helper/ikon | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F6-03 | AppCard: varian default/elevated/dark/glass | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F6-04 | SegmentedControl pil | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F6-05 | OptionList radio target sentuh ≥44px | [x] | lengkap (1/1) | - | - | lulus · agen | SELESAI |
| F6-06 | RangeCalendar kustom | [x] | lengkap (1/1) | - | - | lulus · agen | SELESAI |
| F6-07 | PeriodChip toleransi & countdown | [x] | lengkap (1/1) | - | - | lulus · agen | SELESAI |
| F6-08 | StatusBadge 7 nada | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F6-09 | SyncStatusModal + SyncIssuesSheet | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F6-10 | SyncBanner 4 status | [x] | lengkap (2/2) | lengkap (1/1) | - | lulus · agen | SELESAI |
| F6-11 | SkipReasonSheet 4 alasan + catatan | [x] | lengkap (2/2) | - | - | lulus · agen | SELESAI |
| F6-12 | PasswordSheet 4 langkah OTP | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F6-13 | SignaturePad reusable 50KB + consent | [x] | lengkap (3/3) | - | - | lulus · agen | SELESAI |
| F6-14 | Jaring pengaman layar (ScreenBoundary/PageBoundary) | [x] | lengkap (7/7) | lengkap (1/1) | - | lulus · agen | SELESAI |

## Detail Bukti & Penilaian

### F0-01 — Token warna mobile di CSS variables
- Kriteria: `:root` di `styles.css` memuat variabel warna brand/surface/text/border/status; memuat hex brand `#2C473E` dan page `#F4F1EA`
- Dokumen: [x] (baris 1619)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Token warna brand, surface, teks, border, status, dan overlay blueprint sudah tersedia di :root styles.css dengan nilai sesuai.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: #2c473e → apps/pwa/src/styles.css:12 — --color-deep-green: #2C473E;
  - FOUND statis apps/pwa/src/styles.css :: #f4f1ea → apps/pwa/src/styles.css:15 — --color-warm-beige: #F4F1EA;

### F0-02 — Token spacing
- Kriteria: Variabel skala spacing xs=4, sm=8, md=16, lg=24, xl=32, xxl=48 (minimal `--space-xs` s/d `--space-xxl`)
- Dokumen: [x] (baris 1620)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Skala spacing xs sampai xxl (4/8/16/24/32/48) tersedia sebagai variabel CSS.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: --space-xs → apps/pwa/src/styles.css:55 — --space-xs: 4px;
  - FOUND statis apps/pwa/src/styles.css :: --space-xxl → apps/pwa/src/styles.css:60 — --space-xxl: 48px;

### F0-03 — Token radius
- Kriteria: Variabel radius sm=8, md=12, lg=16, card=20, panel=24, hero=32, pill=999 (minimal `--radius-sm` dan `--radius-pill`)
- Dokumen: [x] (baris 1621)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Skala radius sm sampai pill (8/12/16/20/24/32/999) tersedia sebagai variabel CSS.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: --radius-sm → apps/pwa/src/styles.css:62 — --radius-sm: 8px;
  - FOUND statis apps/pwa/src/styles.css :: --radius-pill → apps/pwa/src/styles.css:68 — --radius-pill: 999px;

### F0-04 — Token tipografi
- Kriteria: Skala display/heading/body/label/caption/button dengan fontWeight & letterSpacing button 0.5
- Dokumen: [x] (baris 1622)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Skala tipografi display sampai button termasuk ketebalan dan letter-spacing tombol 0.5px tersedia sebagai variabel CSS.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: --text-display|--type-display → apps/pwa/src/styles.css:71 — --text-display-size: 32px;
  - FOUND statis apps/pwa/src/styles.css :: --text-button|--type-button → apps/pwa/src/styles.css:87 — --text-button-size: 16px;

### F0-05 — Token shadow & ukuran komponen
- Kriteria: Variabel shadow soft/medium/strong + ukuran tinggi tombol/field/tab/touch target
- Dokumen: [x] (baris 1623)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Token shadow soft/medium/strong dan ukuran touch target, tombol, field, serta tab tersedia sebagai variabel CSS.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: --shadow-soft|--shadow-medium|--shadow-strong → apps/pwa/src/styles.css:91 — --shadow-soft: 0 2px 8px rgba(0, 0, 0, 0.06);
  - FOUND statis apps/pwa/src/styles.css :: --button-height|--field-height|--touch-target|--tab-height → apps/pwa/src/styles.css:95 — --touch-target: 44px;

### F0-06 — Header stack/auth + bar periode basi
- Kriteria: Header stack/auth konsisten (AppHeader utama dihapus 2026-12-19 karena tombolnya sudah digantikan hero/Profil sehingga layar petugas langsung dimulai dari hero hijau); bar peringatan "Periode dari penyimpanan — menyinkronkan…" tampil saat periode dari cache
- Dokumen: [x] (baris 1624)
- Bukti statis: lengkap (5/5)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-19)
- Catatan agen: AppHeader utama dihapus (keputusan pemilik 2026-12-19) agar layar langsung dimulai dari hero hijau dan SyncBanner pindah ke bawah hero; StackHeader dan AuthHeader tetap dipisah di app-header.tsx; bar periode dari penyimpanan tampil lewat StalePeriodBar saat workspace cache belum tersinkron.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/app-header.tsx :: export function StalePeriodBar → apps/pwa/src/app-header.tsx:3 — export function StalePeriodBar({ stalePeriod, offline }: { stalePeriod: boolean; offline?: boolean }) {
  - FOUND statis apps/pwa/src/app-header.tsx :: export function StackHeader → apps/pwa/src/app-header.tsx:29 — export function StackHeader({ title, onBack, backLabel = 'Kembali', titleId, disabled, rightAction }: {
  - FOUND statis apps/pwa/src/app-header.tsx :: export function AuthHeader → apps/pwa/src/app-header.tsx:16 — export function AuthHeader({ title = 'Lembaga Amil Zakat', subtitle = 'Infak dan Sedekah Nahdlatul Ulama' }: {
  - FOUND statis apps/pwa/src/app-header.tsx :: Periode dari penyimpanan|stale-period-bar → apps/pwa/src/app-header.tsx:6 — <div className="stale-period-bar" role="status">
  - FOUND statis apps/pwa/src/main.tsx :: stalePeriod → apps/pwa/src/main.tsx:5 — import { StalePeriodBar, StackHeader } from './app-header.tsx';

### F1-01 — FloatingTabBar pil mengambang + FAB Scan emerald
- Kriteria: Bottom nav bergaya pil putih mengambang; tombol Scan di tengah menjadi FAB emerald terangkat dengan label; safe-area bawah tertangani
- Dokumen: [x] (baris 1630)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Bottom nav memakai FloatingTabBar pil mengambang dengan FAB Scan emerald terangkat di tengah; safe-area bawah dan padding konten sudah diatur.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: scan-fab|tab-fab|floating-tab → apps/pwa/src/styles.css:267 — .floating-tab-wrap {
  - FOUND statis apps/pwa/src/main.tsx :: scan-fab|tab-fab|floating-tab → apps/pwa/src/main.tsx:152 — <nav className="floating-tab-wrap" aria-label="Navigasi akun">

### F1-02 — Tab per peran & label mengikuti blueprint
- Kriteria: Rute per peran PETUGAS/STAF_PENGUMPULAN/STAF_KEUANGAN/ADMIN; label tab Setujui, Laporan, Rekap; ikon tab terpusat di peta ikon (padanan Material)
- Dokumen: [x] (baris 1631)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Rute per peran diperbarui (STAF_KEUANGAN memakai halaman laporan), label tab kantor Setujui/Laporan/Rekap sesuai blueprint, dan ikon tab dipusatkan di peta TAB_ICONS.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/navigation.ts :: STAF_PENGUMPULAN → apps/pwa/src/navigation.ts:10 — STAF_PENGUMPULAN: ['persetujuan', 'profil'],
  - FOUND statis apps/pwa/src/navigation.ts :: laporan → apps/pwa/src/navigation.ts:6 — export type PwaPage = (typeof fieldPages)[FieldTab] | 'profil' | 'persetujuan' | 'laporan' | 'rekap';
  - FOUND statis apps/pwa/src/main.tsx :: TAB_ICONS|iconPaths|ICONS → apps/pwa/src/main.tsx:171 — const TAB_ICONS: Record<TabIconKey, readonly string[]> = {

### F1-03 — Auto-sync saat aplikasi kembali foreground
- Kriteria: Listener `visibilitychange` (dan event `online`) memicu sinkronisasi saat app terlihat kembali — sudah ada di PWA, pastikan tetap berjalan
- Dokumen: [x] (baris 1632)
- Bukti statis: lengkap (2/2)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Listener visibilitychange dan online di main.tsx tetap memicu sinkronisasi saat aplikasi kembali terlihat/terhubung.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: visibilitychange → apps/pwa/src/main.tsx:533 — document.addEventListener('visibilitychange', visible);
  - FOUND statis apps/pwa/src/main.tsx :: addEventListener\('online' → apps/pwa/src/main.tsx:138 — window.addEventListener('online', update);
  - LULUS runtime:antrean-offline-online → 2/2 lulus (chromium, webkit)

### F1-04 — Push notification membuka layar terkait
- Kriteria: Web Push Batch 12: backend menyimpan langganan browser per akun (`web_push_subscriptions`, migrasi `0038`, endpoint `/v1/mobile/web-push/config` + `/subscriptions`, VAPID opsional via env), mengirim ke FCM Android + semua langganan browser, dan memangkas langganan mati 404/410. Service worker menangani `push`/`notificationclick`; kartu "Notifikasi Perangkat" di Profil (semua 5 peran) mendeteksi Safari iOS tab vs Layar Utama, mengaktifkan/mematikan, melepas saat logout; klik notifikasi diarahkan sesuai jenis + penjaga peran + `recipient_user_id`
- Dokumen: [x] (baris 1633)
- Bukti statis: lengkap (6/6)
- Bukti runtime: -
- Gerbang manusia: ya — Push nyata, Layar Utama, mode standalone, dan pilot hanya dapat dibuktikan di iPhone fisik.
- Verdict: lulus oleh agen (2026-12-26)
- Catatan agen: Batch 12 (26 Des 2026): Web Push PWA untuk semua 5 peran — backend menyimpan langganan browser (web_push_subscriptions, migrasi 0038, endpoint /v1/mobile/web-push/config + subscriptions, VAPID opsional via env) dan mengirim ke FCM Android + semua langganan browser (404/410 dipangkas otomatis); service worker menangani push/notificationclick; kartu Notifikasi Perangkat di Profil dengan deteksi iOS Safari tab vs Layar Utama, alur aktif/matikan, pelepasan saat logout, dan sinkronisasi kepemilikan akun; klik notifikasi diarahkan sesuai jenis + penjaga peran + recipient_user_id. Bukti: tes unit backend 82 lulus (termasuk webPush.unit + notifications-webpush), PWA 61/61 lulus + typecheck + build; tes integrasi DB/web-push dijalankan di CI (DB termigrasi); pengiriman push nyata di iPhone fisik menunggu deploy staging HTTPS + kunci VAPID diisi pemilik.
- Status akhir: MENUNGGU VERDICT MANUSIA
  - FOUND statis apps/pwa/src/service-worker.js :: addEventListener\('push' → apps/pwa/src/service-worker.js:45 — self.addEventListener('push', event => {
  - FOUND statis apps/pwa/src/service-worker.js :: addEventListener\('notificationclick' → apps/pwa/src/service-worker.js:66 — self.addEventListener('notificationclick', event => {
  - FOUND statis apps/pwa/src/push.ts :: applicationServerKey|pushManager → apps/pwa/src/push.ts:113 — hasPushManager: boolean;
  - FOUND statis apps/pwa/src/account-profile.tsx :: Notifikasi Perangkat → apps/pwa/src/account-profile.tsx:231 — setError('Browser ini belum mendukung notifikasi perangkat.');
  - FOUND statis apps/pwa/src/main.tsx :: releasePushSubscription|NOTIFICATION_OPEN → apps/pwa/src/main.tsx:35 — releasePushSubscription,
  - FOUND statis apps/backend/src/routes/mobile/roles.ts :: web-push/subscriptions → apps/backend/src/routes/mobile/roles.ts:114 — // POST /mobile/web-push/subscriptions — ikat browser ke akun sesi login.

### F1-05 — Update notice melayang di atas semua layar
- Kriteria: Notice pembaruan PWA tampil global di atas layar, punya penjaga tulisan tertunda (`hasPendingWrites`) — sudah ada, pertahankan saat redesign
- Dokumen: [x] (baris 1634)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: UpdateNotice dirender global di App dan memakai hasPendingWrites untuk menahan muat ulang selama ada penulisan tertunda.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: UpdateNotice → apps/pwa/src/main.tsx:24 — import { UpdateNotice, usePwaUpdate } from './pwa-controls.tsx';
  - FOUND statis apps/pwa/src/pwa-controls.tsx :: hasPendingWrites → apps/pwa/src/pwa-controls.tsx:2 — import { hasPendingWrites, subscribeToWrites } from './app-activity.ts';

### F2-01 — Login latar polos + logo berwarna + tagline
- Kriteria: Area atas login memakai logo berwarna (logo.svg) di atas latar polos dengan teks hitam dan tagline "Lembaga Amil Zakat / Infak dan Sedekah Nahdlatul Ulama"; hero hijau dan kartu tumpuk dihapus 2026-12-19
- Dokumen: [x] (baris 1640)
- Bukti statis: lengkap (2/2)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-19)
- Catatan agen: Halaman login memakai logo berwarna (logo.svg) di atas latar polos dengan teks hitam serta tagline Lembaga Amil Zakat / Infak dan Sedekah Nahdlatul Ulama; hero hijau dan kartu tumpuk dihapus atas keputusan pemilik 2026-12-19.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/auth.tsx :: Lembaga Amil Zakat|Infak dan Sedekah → apps/pwa/src/auth.tsx:158 — <AuthHeader title="Lembaga Amil Zakat" subtitle="Infak dan Sedekah Nahdlatul Ulama" />
  - FOUND statis apps/pwa/src/styles.css :: login-hero → apps/pwa/src/styles.css:142 — .login-hero {
  - LULUS runtime:login-sukses → 2/2 lulus (chromium, webkit)

### F2-02 — SegmentedControl masuk + toggle sandi + banner error
- Kriteria: Pilihan Kata Sandi/OTP berbentuk segmented pill; input sandi punya tombol lihat/sembunyikan; error tampil sebagai banner
- Dokumen: [x] (baris 1641)
- Bukti statis: lengkap (3/3)
- Bukti runtime: lengkap (2/2)
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Pilihan Kata Sandi/OTP berbentuk segmented pill; input sandi punya tombol lihat/sembunyikan berlabel; error tampil sebagai banner di dalam kartu login.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/auth.tsx :: mode-switch → apps/pwa/src/auth.tsx:200 — <div className="mode-switch segmented" role="group" aria-label="Metode masuk">
  - FOUND statis apps/pwa/src/auth.tsx :: showPassword|eye-off|toggle.*sandi → apps/pwa/src/auth.tsx:25 — const [showPassword, setShowPassword] = useState(false);
  - FOUND statis apps/pwa/src/auth.tsx :: role="alert" → apps/pwa/src/auth.tsx:183 — {error && <p className="alert" role="alert">{error}</p>}
  - LULUS runtime:login-sukses → 2/2 lulus (chromium, webkit)
  - LULUS runtime:login-gagal → 2/2 lulus (chromium, webkit)

### F2-03 — OTP 6 kotak + auto-verify + paste + backspace + countdown 5 menit
- Kriteria: Enam kotak input OTP, auto verifikasi saat 6 digit, dukungan paste, backspace memindah fokus, countdown 300 detik, tombol kirim ulang setelah kedaluwarsa
- Dokumen: [x] (baris 1642)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: OTP memakai enam kotak input dengan auto-verifikasi saat 6 digit, dukungan paste, backspace memindah fokus, countdown dari retry_after_seconds (default 300 detik), dan tombol Kirim Ulang OTP setelah kedaluwarsa.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/auth.tsx :: otp-cell|otp-box|otp-row|digits.map → apps/pwa/src/auth.tsx:171 — <div className="otp-row" role="group" aria-label="Kode OTP enam digit">
  - FOUND statis apps/pwa/src/auth.tsx :: onPaste → apps/pwa/src/auth.tsx:179 — onPaste={pasteDigits}
  - FOUND statis apps/pwa/src/auth.tsx :: countdown → apps/pwa/src/auth.tsx:35 — const countdown = Math.max(0, Math.ceil((retryAt - now) / 1000));

### F2-04 — Teks versi aplikasi di login
- Kriteria: Halaman login menampilkan versi aplikasi
- Dokumen: [x] (baris 1643)
- Bukti statis: lengkap (1/1)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Halaman login menampilkan teks Versi dari __APP_VERSION__ yang diisi dari package.json lewat vite define.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/auth.tsx :: Versi|APP_VERSION → apps/pwa/src/auth.tsx:253 — <p className="login-version">Versi {__APP_VERSION__}</p>
  - LULUS runtime:login-sukses → 2/2 lulus (chromium, webkit)

### F3-01 — Beranda hero gradient + sapaan + avatar
- Kriteria: Header Beranda bergradien hero berisi sapaan "Assalamu'alaikum, {nama}", tanggal Indonesia, avatar/inisial, dan tombol ikon sinkronisasi
- Dokumen: [x] (baris 1649)
- Bukti statis: lengkap (2/2)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Hero Beranda bergradien dengan logo, watermark, sapaan Assalamu'alaikum, tanggal panjang Indonesia, avatar inisial, dan tombol ikon sinkronisasi berbadge.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: Assalamu|assalamu → apps/pwa/src/dashboard.tsx:339 — <h1 id="dashboard-title" className="dashboard-greeting">Assalamu'alaikum, {firstName}</h1>
  - FOUND statis apps/pwa/src/styles.css :: dashboard-hero|hero-gradient → apps/pwa/src/styles.css:416 — .dashboard-hero {
  - LULUS runtime:login-sukses → 2/2 lulus (chromium, webkit)

### F3-02 — Banner periode menunggu tanda tangan
- Kriteria: Banner peringatan di Beranda saat ada BA menunggu TTD periode tampilan; menekan banner membuka Setoran
- Dokumen: [x] (baris 1650)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: PeriodReminders dirender di Beranda; banner menunggu tanda tangan berupa tombol yang membuka Setoran; gaya period-banner ditambahkan.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: PeriodReminders → apps/pwa/src/dashboard.tsx:8 — import { PeriodReminders } from './field-information.tsx';
  - FOUND statis apps/pwa/src/styles.css :: period-banner → apps/pwa/src/styles.css:457 — .period-banner {
  - FOUND statis apps/pwa/src/field-information.tsx :: menunggu tanda tangan → apps/pwa/src/field-information.tsx:64 — ? 'BA periode aksi menunggu tanda tangan Anda sebagai PPK.'

### F3-03 — Kartu utama ringkasan + meta sinkron
- Kriteria: Kartu utama dengan segmented Hari Ini/Minggu Ini, nilai total besar, chip jumlah penjemputan, dan baris meta status sinkron
- Dokumen: [x] (baris 1651)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kartu utama memakai segmented Hari ini/Minggu ini, total besar 30px, chip jumlah penjemputan, dan baris meta status sinkron yang dapat ditekan.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: dashboard-total → apps/pwa/src/dashboard.tsx:367 — <section className="panel dashboard-total" aria-labelledby="dashboard-infak-title">
  - FOUND statis apps/pwa/src/styles.css :: dashboard-total → apps/pwa/src/styles.css:466 — .dashboard-total {
  - FOUND statis apps/pwa/src/dashboard.tsx :: penjemputan terkonfirmasi → apps/pwa/src/dashboard.tsx:379 — <span>{stats.collected} penjemputan terkonfirmasi</span>

### F3-04 — Kartu bulanan gradient + ring progress SVG
- Kriteria: Kartu bulanan bergradien berisi label bulan, nominal, subteks aktif/selesai, dan ring progress SVG (74×74) persen tugas
- Dokumen: [x] (baris 1652)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kartu bulanan bergradien hero dengan label periode, nominal, subteks aktif/selesai, dan RingProgress SVG 74x74 persen tugas.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: RingProgress|strokeDasharray|stroke-dasharray → apps/pwa/src/dashboard.tsx:56 — function RingProgress({ closed, total }: { closed: number; total: number }) {
  - FOUND statis apps/pwa/src/styles.css :: ring-progress|ring-track → apps/pwa/src/styles.css:502 — .ring-progress { position: relative; flex: none; width: 74px; height: 74px; display: grid; place-items: center; }

### F3-05 — Banner error dengan coba lagi + pull-to-refresh
- Kriteria: Error ringkasan menampilkan aksi coba lagi; daftar Beranda bisa ditarik untuk refresh
- Dokumen: [x] (baris 1653)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Banner error memiliki tombol Coba lagi yang memicu refresh; Beranda mendukung tarik-untuk-refresh lewat touch handler dan indikator pull-refresh.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: Coba lagi → apps/pwa/src/dashboard.tsx:199 — <button className="secondary" type="button" onClick={() => setRetryTick(value => value + 1)}>Coba lagi</button>
  - FOUND statis apps/pwa/src/dashboard.tsx :: PullRefresh|pull-refresh|touchstart|pointerdown → apps/pwa/src/dashboard.tsx:287 — function handleTouchStart(event: TouchEvent<HTMLElement>) {

### F3-06 — Dua baris rekap (Setoran & TTD, Rekap lengkap)
- Kriteria: Dua baris kartu dengan ikon + judul + subjudul menuju Setoran dan RangeStats
- Dokumen: [x] (baris 1654)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Dua baris kartu rekap berikon (Setoran & TTD dan Lihat Rekap Lengkap) menuju Setoran dan RangeStats.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: dashboard-links → apps/pwa/src/dashboard.tsx:405 — <div className="dashboard-links dashboard-rekap-rows">
  - FOUND statis apps/pwa/src/styles.css :: rekap-row|dashboard-row|dashboard-link-card → apps/pwa/src/styles.css:510 — .dashboard-rekap-rows { grid-template-columns: 1fr; }

### F3-07 — Header Tugas bergradien + badge sinkron + search bar
- Kriteria: Header gradient dengan judul/subjudul, ikon sinkronisasi berbadge jumlah masalah, dan search bar bergaya mobile
- Dokumen: [x] (baris 1655)
- Bukti statis: lengkap (3/3)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Halaman Tugas memakai hero bergradien, judul/subjudul jumlah tugas, tombol sinkronisasi berbadge, dan TaskSearchBar bergaya mobile dengan tombol bersihkan.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: task-list-controls → apps/pwa/src/main.tsx:194 — <div className="task-list-controls task-search">
  - FOUND statis apps/pwa/src/styles.css :: tasks-hero|task-header-gradient → apps/pwa/src/styles.css:568 — .tasks-hero {
  - FOUND statis apps/pwa/src/main.tsx :: totalSync|sync-badge|syncBadge → apps/pwa/src/main.tsx:779 — const totalSyncIssues = queued + pendingReview;
  - LULUS runtime:daftar-tugas → 2/2 lulus (chromium, webkit)

### F3-08 — Kartu TaskItem lengkap
- Kriteria: Kartu tugas memuat nama pemilik, alamat, status badge, chip QR bisa disalin, chip periode, info penjemputan terakhir, dan badge Terlewat
- Dokumen: [x] (baris 1656)
- Bukti statis: lengkap (4/4)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: TaskItem memuat pemilik, alamat (owner_address/dukuh/RT-RW), status badge, chip QR yang bisa disalin, chip periode, informasi penjemputan/kunjungan terakhir, dan badge Terlewat bila status UNCOLLECTED.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: task-item → apps/pwa/src/main.tsx:235 — <article className="task-item task-item-card">
  - FOUND statis apps/pwa/src/main.tsx :: Penjemputan terakhir|last_collection|lastCollection → apps/pwa/src/main.tsx:232 — const lastCollection = item.last_collection;
  - FOUND statis apps/pwa/src/main.tsx :: period-chip|periodChip → apps/pwa/src/main.tsx:257 — <span className="period-chip">
  - FOUND statis apps/pwa/src/main.tsx :: Terlewat|uncollectedBadge → apps/pwa/src/main.tsx:223 — ? { label: 'Terlewat', tone: 'warning' }
  - LULUS runtime:daftar-tugas → 2/2 lulus (chromium, webkit)

### F3-09 — Empty state terstruktur + infinite scroll
- Kriteria: Empty state berikon lingkaran dengan judul "Semua tugas selesai" dan subteks; daftar memuat halaman berikutnya saat mendekati bawah
- Dokumen: [x] (baris 1657)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Empty state berikon dengan judul Semua tugas selesai dan subteks; daftar memakai IntersectionObserver untuk memuat 20 tugas berikutnya, dan mode atur urutan menampilkan semua tugas.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: Semua tugas selesai → apps/pwa/src/main.tsx:970 — <strong>Semua tugas selesai</strong>
  - FOUND statis apps/pwa/src/main.tsx :: IntersectionObserver|onEndReached|Muat tugas → apps/pwa/src/main.tsx:825 — if (!node || typeof IntersectionObserver === 'undefined') return;
  - FOUND statis apps/pwa/src/main.tsx :: className="empty" → apps/pwa/src/main.tsx:954 — <p className="empty">Belum ada tugas yang tersedia offline. Sinkronkan selagi terhubung.</p>

### F3-10 — Komponen KalengInfoCard reusable
- Kriteria: Satu komponen/struktur kartu info kaleng (QR, pemilik, HP, alamat, periode, penjemputan terakhir) dipakai ulang di TaskDetail, hasil Scan, dan detail riwayat
- Dokumen: [x] (baris 1658)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: KalengInfoCard reusable dibuat dan dipakai di TaskDetail, form Collection, dan ScanResultCard; panel detail online tetap menampilkan penjemputan terakhir.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/kaleng-info-card.tsx :: export function KalengInfoCard → apps/pwa/src/kaleng-info-card.tsx:35 — export function KalengInfoCard({ task, details, showPeriod = false }: {
  - FOUND statis apps/pwa/src/field-information.tsx :: Penjemputan terakhir → apps/pwa/src/field-information.tsx:27 — <div><dt>Penjemputan terakhir</dt><dd>{details.last_collection

### F3-11 — TaskDetail: aksi per jenis tugas + status usulan
- Kriteria: Detail tugas menampilkan status usulan; tugas kunjungan punya 4 aksi (Kaleng Isi, Kosong, Dikembalikan, Tidak Dikunjungi); tugas biasa punya Tidak Dijemput dan Lanjutkan; alasan tidak dijemput lewat sheet
- Dokumen: [x] (baris 1659)
- Bukti statis: lengkap (4/4)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: TaskDetail menampilkan KalengInfoCard dan status usulan; tugas kunjungan punya 4 aksi dan tugas biasa 2 aksi; alasan tidak dijemput memakai SkipReasonSheet bottom sheet.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/field-tasks.tsx :: TaskInformation → apps/pwa/src/field-tasks.tsx:7 — import { TaskInformation } from './field-information.tsx';
  - FOUND statis apps/pwa/src/field-tasks.tsx :: Kunjungan kaleng → apps/pwa/src/field-tasks.tsx:50 — <StackHeader title={visit ? 'Kunjungan kaleng' : 'Detail penjemputan'} titleId="field-task-title" disabled={busy} onBack={onBack} />
  - FOUND statis apps/pwa/src/field-tasks.tsx :: SkipReasonSheet|bottom-sheet → apps/pwa/src/field-tasks.tsx:6 — import { SkipReasonSheet } from './skip-reason-sheet.tsx';
  - FOUND statis apps/pwa/src/field-tasks.tsx :: Tidak Dikunjungi → apps/pwa/src/field-tasks.tsx:61 — <button className="secondary" type="button" disabled={busy} onClick={() => setSkipMode('visit')}>Tidak Dikunjungi</button>
  - LULUS runtime:detail-tugas → 2/2 lulus (chromium, webkit)

### F3-12 — ScanOverlay: bingkai sudut + header + tombol manual/gambar
- Kriteria: Layar scan memakai overlay gelap, bingkai dengan 4 sudut, teks status dinamis, tombol Tempel Kode dan Pilih Gambar QR
- Dokumen: [x] (baris 1660)
- Bukti statis: lengkap (4/4)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Scanner menampilkan overlay gelap dengan header Scan QR Code, bingkai 264x264 berempat sudut, teks status dinamis, tombol Tempel Kode dan Pilih Gambar QR, serta modal input kode.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/scanner.tsx :: camera-frame → apps/pwa/src/scanner.tsx:190 — <div className="camera-frame" aria-hidden="true">
  - FOUND statis apps/pwa/src/scanner.tsx :: corner|bracket → apps/pwa/src/scanner.tsx:191 — <span className="corner top-left" />
  - FOUND statis apps/pwa/src/scanner.tsx :: type="file" → apps/pwa/src/scanner.tsx:202 — <input type="file" accept="image/*" className="sr-only" disabled={busy}
  - FOUND statis apps/pwa/src/styles.css :: scan-overlay|corner-bracket → apps/pwa/src/styles.css:661 — .scan-overlay {

### F3-13 — ScanResultCard: hasil QR dan aksi bercabang
- Kriteria: Setelah QR terdeteksi tampil kartu "QR Code Terdeteksi!" + KalengInfoCard; aksi bercabang sesuai kunjungan/non-kunjungan
- Dokumen: [x] (baris 1661)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: ScanResultCard menampilkan QR Code Terdeteksi, KalengInfoCard, dan aksi bercabang kunjungan/non-kunjungan; alur scan di FieldApp terhubung ke Collection, simpan kunjungan, dan sheet tidak dijemput.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: QR Code Terdeteksi|ScanResultCard → apps/pwa/src/main.tsx:10 — import { ScanResultCard } from './scan-result-card.tsx';
  - FOUND statis apps/pwa/src/main.tsx :: openTask → apps/pwa/src/main.tsx:546 — function openTask(next: Task) {

### F3-14 — Pesan error kode QR
- Kriteria: Kode QR_INVALID, CAN_NOT_FOUND, CAN_RETURNED, QR_NOT_ASSIGNED, QR_ALREADY_SUBMITTED, QR_WRONG_PERIOD, QR_PERIOD_CLOSED, NETWORK_ERROR dipetakan ke pesan Indonesia yang jelas
- Dokumen: [x] (baris 1662)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Peta QR_ERROR_MESSAGES mencakup delapan kode QR yang diminta dan dipakai saat error scan diproses.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: QR_ALREADY_SUBMITTED|QR_WRONG_PERIOD|QR_INVALID|CAN_RETURNED → apps/pwa/src/main.tsx:48 — QR_INVALID: 'Kode QR tidak valid. Periksa kembali kode kaleng.',
  - FOUND statis apps/pwa/src/main.tsx :: QR_NOT_ASSIGNED|QR_PERIOD_CLOSED → apps/pwa/src/main.tsx:51 — QR_NOT_ASSIGNED: 'Kaleng ini belum ditugaskan kepada Anda untuk periode berjalan.',

### F3-15 — Izin kamera terstruktur + getaran umpan balik
- Kriteria: Status izin kamera (memeriksa/izin ditolak/diblokir) punya tampilan & tombol aksi; umpan balik getaran saat scan sukses/gagal (jika perangkat mendukung)
- Dokumen: [x] (baris 1663)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Scanner memiliki state izin kamera dengan tampilan Izin Kamera Diperlukan dan tombol coba lagi; getaran dipakai saat scan sukses/gagal lewat navigator.vibrate.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/scanner.tsx :: getUserMedia → apps/pwa/src/scanner.tsx:84 — if (!navigator.mediaDevices?.getUserMedia) {
  - FOUND statis apps/pwa/src/scanner.tsx :: NotAllowedError|Izin Kamera|permission → apps/pwa/src/scanner.tsx:5 — type CameraPermission = 'idle' | 'checking' | 'granted' | 'denied' | 'blocked';
  - FOUND statis apps/pwa/src/scanner.tsx :: navigator.vibrate → apps/pwa/src/scanner.tsx:19 — if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);

### F3-16 — Form penjemputan menampilkan detail kaleng lengkap
- Kriteria: Form input penjemputan menampilkan QR, pemilik, nomor HP, alamat, dan penjemputan terakhir — bukan hanya di panel info online
- Dokumen: [x] (baris 1664)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Form penjemputan memakai KalengInfoCard yang menampilkan QR, pemilik, nomor HP, alamat, periode, dan penjemputan terakhir dari data tugas/detail.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/kaleng-info-card.tsx :: Nomor HP → apps/pwa/src/kaleng-info-card.tsx:48 — <InfoRow icon="M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z" label="Nomor HP" value={phone} />
  - FOUND statis apps/pwa/src/main.tsx :: KalengInfoCard → apps/pwa/src/main.tsx:11 — import { KalengInfoCard } from './kaleng-info-card.tsx';
  - FOUND statis apps/pwa/src/field-information.tsx :: Penjemputan terakhir → apps/pwa/src/field-information.tsx:27 — <div><dt>Penjemputan terakhir</dt><dd>{details.last_collection

### F3-17 — Modal konfirmasi kondisi fisik (segmented)
- Kriteria: Sebelum simpan, modal konfirmasi menampilkan pilihan kondisi fisik berbentuk segmented (Aktif/Baik, Rusak, Hilang) dan tombol Batal/Konfirmasi
- Dokumen: [x] (baris 1665)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Sebelum menyimpan (BERISI maupun KOSONG) tampil modal konfirmasi dengan segmented kondisi fisik Aktif/Rusak/Hilang dan tombol Batal/Konfirmasi & Simpan.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: confirmEmpty → apps/pwa/src/main.tsx:300 — const confirmEmpty = confirm?.outcome === 'KOSONG';
  - FOUND statis apps/pwa/src/main.tsx :: condition-segment|role="radiogroup"|SegmentedControl → apps/pwa/src/main.tsx:355 — <div className="condition-segment" role="radiogroup" aria-labelledby="confirm-condition-label">
  - FOUND statis apps/pwa/src/styles.css :: condition-segment → apps/pwa/src/styles.css:739 — .condition-segment { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: var(--radius...

### F3-18 — Tampilan sukses terpisah
- Kriteria: Setelah simpan tampil layar/panel sukses berisi ringkasan (QR, pemilik, hasil/nominal) dan tombol Kembali ke Beranda
- Dokumen: [x] (baris 1666)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Setelah simpan tampil panel sukses terpisah berisi ringkasan QR, pemilik, hasil/nominal, dan tombol Kembali ke Beranda.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: Penjemputan Tersimpan|Hasil Kosong Tersimpan|success-view → apps/pwa/src/main.tsx:870 — <div className="success-view">
  - FOUND statis apps/pwa/src/styles.css :: success-view|success-icon → apps/pwa/src/styles.css:746 — .success-view { display: grid; justify-items: center; gap: 10px; text-align: center; }

### F3-19 — RangeStats: preset chips + kalender rentang kustom
- Kriteria: Empat preset (Hari ini, 7 hari, Bulan ini, Bulan lalu) dan kalender rentang kustom (tanggal masa depan nonaktif, maksimal 366 hari)
- Dokumen: [x] (baris 1667)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: RangeStats memakai empat preset dan RangeCalendar kustom: navigasi bulan, tanggal masa depan nonaktif, seleksi awal-akhir, dan batas 366 hari.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: rangePresets → apps/pwa/src/dashboard.tsx:39 — const rangePresets = ['Hari ini', '7 hari', 'Bulan ini', 'Bulan lalu'] as const;
  - FOUND statis apps/pwa/src/dashboard.tsx :: RangeCalendar → apps/pwa/src/dashboard.tsx:10 — import { RangeCalendar } from './range-calendar.tsx';
  - FOUND statis apps/pwa/src/range-calendar.tsx :: calendar-grid → apps/pwa/src/range-calendar.tsx:91 — <div className="calendar-grid">

### F3-20 — RangeStats: grid 4 StatBlock + total infak + periode tercakup
- Kriteria: Empat blok statistik berikon (dijemput, kosong, selesai, tidak dijemput), total infak rentang, dan daftar periode tugas yang tercakup
- Dokumen: [x] (baris 1668)
- Bukti statis: lengkap (4/4)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: RangeStats menampilkan grid 4 StatBlock berikon, total infak rentang, daftar periode tugas tercakup, dan tombol coba lagi saat error.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: collected_in_range → apps/pwa/src/dashboard.tsx:161 — collected: stats.collected_in_range,
  - FOUND statis apps/pwa/src/dashboard.tsx :: nominal_in_range → apps/pwa/src/dashboard.tsx:217 — <p className="range-total"><strong>{rupiah.format(stats.nominal_in_range)}</strong> Total Infak (rentang)</p>
  - FOUND statis apps/pwa/src/dashboard.tsx :: months_covered → apps/pwa/src/dashboard.tsx:218 — {stats.months_covered.length > 0 && (
  - FOUND statis apps/pwa/src/styles.css :: stat-grid|stat-block → apps/pwa/src/styles.css:556 — .stat-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }

### F4-01 — Header Riwayat bergradien + kartu ringkasan aktivitas
- Kriteria: Header gradient "Riwayat Tugas" + subjudul dan kartu ringkasan jumlah aktivitas periode tampilan
- Dokumen: [x] (baris 1674)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Halaman Riwayat memakai hero bergradien berjudul Riwayat Tugas, subjudul, dan kartu ringkasan jumlah aktivitas periode berjalan.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/history.tsx :: Riwayat Tugas → apps/pwa/src/history.tsx:315 — <h1 id="history-title">Riwayat Tugas</h1>
  - FOUND statis apps/pwa/src/history.tsx :: Aktivitas → apps/pwa/src/history.tsx:326 — <small>Aktivitas {period ? formatPeriod(period) : 'periode berjalan'}</small>
  - FOUND statis apps/pwa/src/styles.css :: history-hero → apps/pwa/src/styles.css:786 — .history-hero {

### F4-02 — Tiga tab filter dengan jumlah (Dijemput/Gagal/Tindakan)
- Kriteria: Tab Dijemput, Gagal (Tidak Dijemput), Tindakan (Kunjungan) dengan count dan empty state masing-masing
- Dokumen: [x] (baris 1675)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Tiga tab filter Dijemput/Gagal/Tindakan memiliki jumlah count, role tablist/tab, panel masing-masing, dan empty state khusus tiap tab.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/history.tsx :: role="tab" → apps/pwa/src/history.tsx:341 — <button key={tab} type="button" role="tab" aria-selected={historyTab === tab}
  - FOUND statis apps/pwa/src/history.tsx :: history-switch → apps/pwa/src/history.tsx:336 — <div className="history-switch history-tabs" role="tablist" aria-label="Filter riwayat">
  - FOUND statis apps/pwa/src/styles.css :: history-tab → apps/pwa/src/styles.css:810 — .history-switch.history-tabs {

### F4-03 — Swipe kiri/kanan pindah tab filter
- Kriteria: Gestur geser horizontal berpindah tab tanpa melingkar dari ujung ke ujung
- Dokumen: [x] (baris 1676)
- Bukti statis: lengkap (1/1)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Gestur geser horizontal pada daftar riwayat berpindah tab dengan ambang 50px dan tidak melingkar dari ujung ke ujung.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/history.tsx :: touchstart|onTouchStart|swipe → apps/pwa/src/history.tsx:109 — const swipeStart = useRef<{ x: number; y: number } | null>(null);

### F4-04 — Kartu HistoryItem lengkap
- Kriteria: Item riwayat memuat tanggal, QR, pemilik, RT/RW, dukuh/alamat, chip kondisi (Kosong/Rusak/Hilang), ikon status sinkron, dan tombol Detail Gagal bila gagal
- Dokumen: [x] (baris 1677)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kartu penjemputan memuat tanggal, QR, pemilik, RT/RW, dukuh/alamat, chip Kosong/Rusak/Hilang, ikon status sinkron, dan tombol Detail Gagal untuk catatan review.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/history.tsx :: dukuh|formatRtRw → apps/pwa/src/history.tsx:28 — dukuh: string;
  - FOUND statis apps/pwa/src/history.tsx :: Kosong → apps/pwa/src/history.tsx:31 — resultOutcome: 'BERISI' | 'KOSONG';
  - FOUND statis apps/pwa/src/history.tsx :: Detail Gagal → apps/pwa/src/history.tsx:411 — <button type="button" className="link compact" onClick={() => setFailureItem(row)}>Detail Gagal</button>

### F4-05 — Kartu Tidak Dijemput + tombol Jemput Sekarang
- Kriteria: Daftar tidak dijemput menampilkan pemilik, QR, alasan, dan tombol "Jemput Sekarang" untuk membuka kembali tugas
- Dokumen: [x] (baris 1678)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kartu Tidak Dijemput menampilkan pemilik, QR, alasan, periode/waktu, serta tombol Jemput Sekarang untuk tugas server yang dapat dibuka kembali.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/history.tsx :: reopenable → apps/pwa/src/history.tsx:474 — {!offline && item.reopenable && item.period === period && (
  - FOUND statis apps/pwa/src/history.tsx :: Jemput Sekarang → apps/pwa/src/history.tsx:476 — onClick={() => onReopen(item)}>Jemput Sekarang</button>

### F4-06 — Item kunjungan: badge hasil + Koreksi ke Berisi
- Kriteria: Item kunjungan menampilkan badge hasil (outcome), deskripsi, tanggal kunjungan, dan tombol "Koreksi ke Berisi" untuk kunjungan KOSONG
- Dokumen: [x] (baris 1679)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kartu kunjungan menampilkan badge hasil, deskripsi, tanggal/periode, dan tombol Koreksi ke Berisi untuk kunjungan KOSONG; koreksi memakai endpoint online visits/:id/correct lewat proxy.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/history.tsx :: visitOutcomes → apps/pwa/src/history.tsx:5 — import { canCorrect, failureMessage, mergeFieldHistory, parseNominal, rupiah, skipReasons, time, validCollectionNominal, visitOutcomes } ...
  - FOUND statis apps/pwa/src/history.tsx :: Koreksi ke Berisi → apps/pwa/src/history.tsx:549 — onClick={() => setCorrection({ kind: 'visit', item: item as VisitHistoryItem })}>Koreksi ke Berisi</button>

### F4-07 — Layar Detail Penjemputan terpisah
- Kriteria: Detail penjemputan memakai KalengInfoCard + nominal diterima + waktu penjemputan + tombol Koreksi
- Dokumen: [x] (baris 1680)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Layar Detail Penjemputan terpisah menampilkan KalengInfoCard, nominal diterima dengan tombol Koreksi, serta waktu penjemputan lengkap.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/field-tasks.tsx :: CollectionHistoryDetail|Detail Penjemputan → apps/pwa/src/field-tasks.tsx:50 — <StackHeader title={visit ? 'Kunjungan kaleng' : 'Detail penjemputan'} titleId="field-task-title" disabled={busy} onBack={onBack} />
  - FOUND statis apps/pwa/src/field-tasks.tsx :: KalengInfoCard → apps/pwa/src/field-tasks.tsx:5 — import { KalengInfoCard } from './kaleng-info-card.tsx';
  - FOUND statis apps/pwa/src/history.tsx :: HistoryCorrectionModal → apps/pwa/src/history.tsx:298 — <HistoryCorrectionModal target={correction} contact={modalContact}

### F4-08 — Modal koreksi nominal + alasan minimal 5 karakter
- Kriteria: Koreksi nominal menampilkan modal/form dengan nominal baru dan alasan (minimal 5 karakter) sebelum kirim
- Dokumen: [x] (baris 1681)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: HistoryCorrectionModal berrole dialog menampilkan nominal baru dan alasan koreksi wajib minimal 5 karakter sebelum dikirim.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/history.tsx :: note.length < 5|minLength=\{5\} → apps/pwa/src/history.tsx:637 — if (value === null || value === 0 || !validCollectionNominal(value) || note.length < 5) {
  - FOUND statis apps/pwa/src/history.tsx :: HistoryCorrectionModal|role="dialog" → apps/pwa/src/history.tsx:298 — <HistoryCorrectionModal target={correction} contact={modalContact}

### F4-09 — Modal kegagalan kirim & koreksi ditolak
- Kriteria: Detail gagal kirim punya aksi Kirim Ulang; daftar koreksi ditolak server bisa dibuka dan dihapus catatannya
- Dokumen: [x] (baris 1682)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Detail Gagal Kirim punya tombol Kirim Ulang yang memicu sinkronisasi; banner koreksi ditolak membuka modal Koreksi Ditolak Server dengan aksi Hapus Catatan.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/sync-recovery.tsx :: Coba kirim ulang → apps/pwa/src/sync-recovery.tsx:44 — {!online && <p className="notice">Sambungkan internet untuk mencoba kirim ulang.</p>}
  - FOUND statis apps/pwa/src/history.tsx :: Detail Gagal|HistoryFailureModal → apps/pwa/src/history.tsx:411 — <button type="button" className="link compact" onClick={() => setFailureItem(row)}>Detail Gagal</button>
  - FOUND statis apps/pwa/src/history.tsx :: Koreksi Ditolak|Hapus Catatan → apps/pwa/src/history.tsx:279 — <span>{failedCorrections.length} koreksi ditolak server</span>

### F4-10 — Cache offline kunjungan + muat bertahap
- Kriteria: Riwayat kunjungan offline digabung dengan antrean lokal dan daftar memuat data berikutnya secara bertahap
- Dokumen: [x] (baris 1683)
- Bukti statis: lengkap (4/4)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Riwayat kunjungan offline digabung dengan antrean lokal lewat mergeFieldHistory dan cache visits; daftar penjemputan memuat halaman berikutnya otomatis lewat IntersectionObserver dengan tombol fallback Muat penjemputan lainnya.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/history.tsx :: mergeFieldHistory → apps/pwa/src/history.tsx:5 — import { canCorrect, failureMessage, mergeFieldHistory, parseNominal, rupiah, skipReasons, time, validCollectionNominal, visitOutcomes } ...
  - FOUND statis apps/pwa/src/storage.ts :: visits\( → apps/pwa/src/storage.ts:157 — async visits(account: string): Promise<VisitEntry[]> {
  - FOUND statis apps/pwa/src/history.tsx :: IntersectionObserver|onEndReached → apps/pwa/src/history.tsx:150 — if (!node || typeof IntersectionObserver === 'undefined') return;
  - FOUND statis apps/pwa/src/history.tsx :: Muat penjemputan lainnya → apps/pwa/src/history.tsx:426 — <button className="secondary after-list" type="button" onClick={() => setPage(value => value + 1)}>Muat penjemputan lainnya</button>

### F5-01 — Profil: header gradient + avatar + PeriodChip
- Kriteria: Header profil bergradien dengan avatar/inisial besar, nama, peran, dan PeriodChip toleransi/sisa hari
- Dokumen: [x] (baris 1689)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Profil memakai hero bergradien berjudul Profil Petugas dengan avatar inisial 92px, nama, peran, dan PeriodChip dari api.periodInfo.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/account-profile.tsx :: Profil → apps/pwa/src/account-profile.tsx:263 — <section className="panel profile-push" aria-labelledby="profile-push-title">
  - FOUND statis apps/pwa/src/account-profile.tsx :: profile-hero|avatar|PeriodChip → apps/pwa/src/account-profile.tsx:12 — import { PeriodChip } from './period-chip.tsx';
  - FOUND statis apps/pwa/src/styles.css :: profile-hero → apps/pwa/src/styles.css:937 — .profile-hero {

### F5-02 — Profil: kartu Informasi akun berikon
- Kriteria: Kartu informasi akun berisi nama lengkap, nomor handphone, nama ranting, dan peran dengan ikon per baris
- Dokumen: [x] (baris 1690)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kartu Informasi akun berisi baris berikon untuk nama lengkap, nomor handphone (masked dari OTP untuk petugas bila tersedia), nama ranting, dan peran akun.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/account-profile.tsx :: full_name → apps/pwa/src/account-profile.tsx:455 — const initials = user.full_name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
  - FOUND statis apps/pwa/src/account-profile.tsx :: Nomor handphone|user.phone|user.whatsapp → apps/pwa/src/account-profile.tsx:524 — label="Nomor handphone" value={maskedPhone || 'Belum tersedia dari sesi'} />
  - FOUND statis apps/pwa/src/account-profile.tsx :: branch_name → apps/pwa/src/account-profile.tsx:409 — <strong>{row.branch_name || periodLabel}</strong>

### F5-03 — Profil: Berita Acara untuk ADMIN_KECAMATAN/Staf Keuangan; tautan untuk ADMIN_RANTING
- Kriteria: Bagian Berita Acara di Profil untuk ADMIN_KECAMATAN dan STAF_KEUANGAN: daftar BA periode berjalan, status final, tombol Generate PDF dan Unduh PDF. ADMIN_RANTING hanya melihat tautan ke tab Rekap (mengikuti mobile Batch 7)
- Dokumen: [x] (baris 1691)
- Bukti statis: lengkap (4/4)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-25)
- Catatan agen: Bagian Berita Acara di Profil (daftar BA periode berjalan dari getBranchSubmissions, status terbit, Generate PDF lewat POST pdf/generate, Unduh PDF lewat GET pdf) tetap untuk ADMIN_KECAMATAN dan STAF_KEUANGAN; ADMIN_RANTING hanya melihat tautan ke tab Rekap (Batch 10, mengikuti mobile Batch 7). Dicek 25 Des 2026 lewat tes proxy PWA dan uji klik demo lokal data tiruan: profil Admin Ranting menampilkan tautan, profil Admin Kecamatan tetap menampilkan daftar BA.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/account-profile.tsx :: Berita Acara|getBranchSubmissions → apps/pwa/src/account-profile.tsx:297 — Aktifkan untuk menerima pemberitahuan tugas, persetujuan draf, dan berita acara di perangkat ini.
  - FOUND statis apps/pwa/src/account-profile.tsx :: tab Rekap → apps/pwa/src/account-profile.tsx:451 — // Batch 10: daftar BA ranting Admin Ranting hidup di tab Rekap (mengikuti mobile
  - FOUND statis apps/pwa/src/office-api.ts :: generateBranchBa|branch.*BaPdf|branch-ba → apps/pwa/src/office-api.ts:115 — generateBranchBaPdf(account: string, id: string) {
  - FOUND statis apps/pwa/src/account-api.ts :: getBranchSubmissions|branchSubmissions → apps/pwa/src/account-api.ts:4 — export interface BranchSubmissionSummary {

### F5-04 — Profil: keamanan biometrik (WebAuthn/passkey)
- Kriteria: Bagian biometrik memakai WebAuthn/passkey (atau keputusan tertulis bahwa fitur ini tidak berlaku di web)
- Dokumen: [x] (baris 1692)
- Bukti statis: lengkap (1/1)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Bagian Keamanan Biometrik mendeteksi dukungan WebAuthn/passkey lewat PublicKeyCredential dan navigator.credentials, dengan keputusan tertulis bahwa pendaftaran passkey belum aktif karena backend belum menyediakan verifikasi WebAuthn.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/account-profile.tsx :: navigator.credentials|webauthn|passkey|biometrik → apps/pwa/src/account-profile.tsx:453 — const webauthnAvailable = typeof window !== 'undefined'

### F5-05 — Profil: security notice, Danger Area, versi & cek pembaruan
- Kriteria: Security notice, area lipat berisi Selesai Periode + Keluar Akun, serta baris versi dengan Cek Pembaruan
- Dokumen: [x] (baris 1693)
- Bukti statis: lengkap (4/4)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Profil menampilkan security notice, Danger Area lipat berisi Selesai Periode dan Keluar dari Akun, baris versi __APP_VERSION__, serta Periksa Pembaruan service worker.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/account-profile.tsx :: Jangan berikan akses|security-notice → apps/pwa/src/account-profile.tsx:577 — <div className="security-notice">
  - FOUND statis apps/pwa/src/account-profile.tsx :: Danger Area|advancedVisible → apps/pwa/src/account-profile.tsx:444 — const [advancedVisible, setAdvancedVisible] = useState(false);
  - FOUND statis apps/pwa/src/account-profile.tsx :: Selesai Periode → apps/pwa/src/account-profile.tsx:610 — Selesai Periode {period} mencakup tugas Aktif periode ini dan sebelumnya.
  - FOUND statis apps/pwa/src/account-profile.tsx :: Periksa Pembaruan|APP_VERSION → apps/pwa/src/account-profile.tsx:625 — <span>Lazisnu Collector • Versi {__APP_VERSION__}</span>

### F5-06 — Setoran: PeriodChip + kartu submission berstatus
- Kriteria: Layar Setoran Saya menampilkan PeriodChip, kartu submission (periode, total, jumlah kaleng, status badge PPK/Bendahara)
- Dokumen: [x] (baris 1694)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Setoran Saya menampilkan PeriodChip dan kartu submission berisi periode, total, jumlah kaleng, bisyaroh/bersih, status PPK/Bendahara, tombol baca draf, dan tanda tangan.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/setoran.tsx :: PeriodChip → apps/pwa/src/setoran.tsx:8 — import { PeriodChip } from './period-chip.tsx';
  - FOUND statis apps/pwa/src/setoran.tsx :: submissionApi.mine → apps/pwa/src/setoran.tsx:317 — const submission = await submissionApi.mine(account);
  - FOUND statis apps/pwa/src/setoran.tsx :: PeriodControls → apps/pwa/src/setoran.tsx:9 — import { currentPeriod, formatPeriod, PeriodControls } from './period-controls.tsx';

### F5-07 — Setoran: baca draf BA lewat sheet
- Kriteria: Draf Berita Acara dibuka dalam lembar preview (judul, nomor, periode, tabel, pernyataan) tanpa meninggalkan Setoran
- Dokumen: [x] (baris 1695)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: BaPreviewSheet membuka draf Berita Acara dalam sheet (judul, nomor, periode, tabel, pernyataan) tanpa meninggalkan halaman Setoran.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/setoran.tsx :: BaDocument → apps/pwa/src/setoran.tsx:147 — export function BaDocument({ account, target, offline, onBack, onSigned, backLabel = 'Kembali ke setoran', initialSigning = false }: {
  - FOUND statis apps/pwa/src/admin-recap.tsx :: BaPreviewSheet|Draf Berita Acara → apps/pwa/src/admin-recap.tsx:9 — import { BaDocument, BaPreviewSheet } from './setoran.tsx';

### F5-08 — Setoran: tanda tangan berisi BA + kanvas + persetujuan + ≤50KB
- Kriteria: Form tanda tangan menampilkan isi BA, kanvas, checkbox persetujuan, batas PNG 50 KB, dan tombol kirim nonaktif sampai lengkap
- Dokumen: [x] (baris 1696)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: BaDocument menampilkan isi BA lalu SignatureForm berisi kanvas, checkbox persetujuan, batas PNG 50 KB, dan tombol kirim nonaktif sampai lengkap.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/signature.tsx :: maxPngBytes → apps/pwa/src/signature.tsx:7 — const maxPngBytes = 50 * 1024;
  - FOUND statis apps/pwa/src/signature.tsx :: consent → apps/pwa/src/signature.tsx:16 — const [consent, setConsent] = useState(false);
  - FOUND statis apps/pwa/src/setoran.tsx :: SignatureForm → apps/pwa/src/setoran.tsx:11 — import { SignatureForm } from './signature.tsx';

### F5-09 — Setoran: riwayat BA + unduh per periode
- Kriteria: Daftar BA final lintas periode dengan tombol unduh/preview PDF per item
- Dokumen: [x] (baris 1697)
- Bukti statis: lengkap (4/4)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: BaHistorySheet menampilkan riwayat BA dengan navigasi periode shiftPeriod dan unduh PDF per item; petugas memakai signedHistory, keuangan memuat arsip per periode.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/setoran.tsx :: Riwayat Berita Acara → apps/pwa/src/setoran.tsx:95 — <h2 id="ba-history-title">Riwayat Berita Acara</h2>
  - FOUND statis apps/pwa/src/setoran.tsx :: signedHistory → apps/pwa/src/setoran.tsx:320 — const archives = await submissionApi.signedHistory(account);
  - FOUND statis apps/pwa/src/setoran.tsx :: preparePdf → apps/pwa/src/setoran.tsx:171 — async function preparePdf() {
  - FOUND statis apps/pwa/src/setoran.tsx :: historyPeriod|shiftPeriod → apps/pwa/src/setoran.tsx:29 — function shiftPeriod(period: string, delta: number) {

### F5-10 — Persetujuan: kartu ringkasan + pengingat tenggat
- Kriteria: Ringkasan draf (menunggu/eskalasi/disetujui), PPK final, tugas aktif, serta teks tenggat/toleransi periode
- Dokumen: [x] (baris 1698)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kartu ringkasan Persetujuan menampilkan draf menunggu/eskalasi/disetujui, PPK final, tugas aktif, serta teks tenggat dan toleransi periode.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/approvals.tsx :: summary.drafts → apps/pwa/src/approvals.tsx:286 — <div><dt>Menunggu persetujuan</dt><dd>{summary.drafts.pending}</dd></div>
  - FOUND statis apps/pwa/src/approvals.tsx :: days_to_lock|days_to_due → apps/pwa/src/approvals.tsx:281 — {summary.in_tolerance && summary.period_status !== 'LOCKED' && ' · ' + summary.days_to_lock + ' hari menuju penguncian'}

### F5-11 — Persetujuan: daftar draf + status badge + Setujui
- Kriteria: Kartu draf berisi ranting, status badge (PENDING/ESCALATED/APPROVED), jumlah kaleng, periode, dan tombol Setujui
- Dokumen: [x] (baris 1699)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kartu draf memuat ranting, status badge, jumlah kaleng, periode, tombol Setujui inline, dan tetap bisa dibuka ke DraftReview.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/approvals.tsx :: Setujui draf → apps/pwa/src/approvals.tsx:176 — <button className="primary" type="button" disabled={busy} onClick={() => { if (window.confirm('Setujui draf ini? Tugas penugasan akan dib...
  - FOUND statis apps/pwa/src/approvals.tsx :: draftStatus → apps/pwa/src/approvals.tsx:10 — const draftStatus = { PENDING: 'Menunggu persetujuan', ESCALATED: 'Menunggu lama', APPROVED: 'Disetujui' };

### F5-12 — Keuangan: rute/tab Laporan + kartu rekap
- Kriteria: Peran STAF_KEUANGAN punya halaman Laporan dengan kartu rekap (draft menunggu + total nilai)
- Dokumen: [x] (baris 1700)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: STAF_KEUANGAN memakai tab/rute Laporan dan halaman Laporan menampilkan kartu rekap draft menunggu serta total nilai dari submissionApi.finance.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/navigation.ts :: laporan → apps/pwa/src/navigation.ts:6 — export type PwaPage = (typeof fieldPages)[FieldTab] | 'profil' | 'persetujuan' | 'laporan' | 'rekap';
  - FOUND statis apps/pwa/src/setoran.tsx :: submissionApi.finance → apps/pwa/src/setoran.tsx:323 — const result = await submissionApi.finance(account, period);

### F5-13 — Keuangan: pratinjau + countersign + riwayat per periode
- Kriteria: Antrean BA membuka pratinjau, menandatangani sebagai bendahara, dan riwayat BA dapat ditelusuri per periode
- Dokumen: [x] (baris 1701)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Antrean BA keuangan membuka BaPreviewSheet lalu tanda tangan countersign lewat BaDocument, dan riwayat BA dapat ditelusuri per periode di BaHistorySheet.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/setoran.tsx :: countersign → apps/pwa/src/setoran.tsx:248 — {target.action.kind === 'countersign' ? 'Tanda tangani sebagai keuangan' : 'Tanda tangani sebagai petugas'}
  - FOUND statis apps/pwa/src/setoran.tsx :: KeuanganHistorySheet|historyPeriod → apps/pwa/src/setoran.tsx:294 — const [historyPeriod, setHistoryPeriod] = useState('');

### F5-14 — Rekap: dua kartu MWC + daftar ranting + flags
- Kriteria: ADMIN_KECAMATAN melihat Perolehan Ranting, Perolehan Program MWC, daftar ranting dengan status badge dan flags
- Dokumen: [x] (baris 1702)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: ADMIN_KECAMATAN melihat kartu Perolehan Ranting, Perolehan Program MWC, daftar wilayah dengan status badge dan flags.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/admin-recap.tsx :: Perolehan ranting → apps/pwa/src/admin-recap.tsx:37 — <h2 id="recap-ranting-title">Perolehan ranting</h2>
  - FOUND statis apps/pwa/src/admin-recap.tsx :: Perolehan Program MWC → apps/pwa/src/admin-recap.tsx:47 — <h2 id="recap-program-title">Perolehan Program MWC</h2>
  - FOUND statis apps/pwa/src/admin-recap.tsx :: flags → apps/pwa/src/admin-recap.tsx:62 — const flags = row.flags.flatMap(flag => Object.hasOwn(flagLabels, flag) ? [flagLabels[flag]] : []);

### F5-15 — Rekap: ADMIN_RANTING — ringkasan, setoran PPK, force/buka kembali, BA ranting
- Kriteria: ADMIN_RANTING melihat kartu Ringkasan Ranting, daftar setoran PPK dengan Baca BA dan Unduh PDF, tombol Force finalize (PPK_SIGNED + needs_force) dan Buka kembali (FINAL) lewat lembar alasan (min 5/10 karakter, pesan server apa adanya), serta Berita Acara Ranting; tanpa arahan ke web dashboard
- Dokumen: [x] (baris 1703)
- Bukti statis: lengkap (7/7)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-25)
- Catatan agen: ADMIN_RANTING di tab Rekap (Batch 10): kartu Ringkasan Ranting dari branch/dashboard dengan parameter months, daftar Setoran PPK dengan Baca BA dan Unduh PDF, Force finalize serta Buka kembali lewat lembar alasan (tombol kirim mati sampai alasan 5/10 karakter; pesan tolak server diteruskan apa adanya), dan Berita Acara Ranting; teks arahan ke web dashboard dihapus; Periode berikutnya mati di bulan berjalan. Proxy membuka rute tersebut khusus ADMIN_RANTING. Dicek 25 Des 2026 lewat tes proxy dan klien PWA (43/43 lulus) serta uji klik demo lokal dengan data tiruan (bukan staging): force mengubah kartu menjadi Final, buka kembali mengembalikan ke Draf.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/admin-recap.tsx :: Ringkasan Ranting → apps/pwa/src/admin-recap.tsx:111 — // Bagian Admin Ranting mengikuti tab Rekap mobile: ringkasan ranting, daftar setoran
  - FOUND statis apps/pwa/src/admin-recap.tsx :: Force finalize → apps/pwa/src/admin-recap.tsx:143 — <button type="button" className="primary" onClick={() => onReason('force', item)}>Force finalize</button>
  - FOUND statis apps/pwa/src/admin-recap.tsx :: Buka kembali → apps/pwa/src/admin-recap.tsx:112 — // PPK, lalu memfinalkan setoran macet / membuka kembali setoran FINAL dengan alasan.
  - FOUND statis apps/pwa/src/admin-recap.tsx :: BranchReports → apps/pwa/src/admin-recap.tsx:85 — function BranchReports({ items, onOpen }: {
  - FOUND statis apps/pwa/src/ranting-api.ts :: force-finalize|reopen → apps/pwa/src/ranting-api.ts:52 — return authenticated<unknown>('submissions/' + encodeURIComponent(id) + '/force-finalize', account, {
  - FOUND statis apps/pwa/server.mjs :: ranting/setoran → apps/pwa/server.mjs:60 — ['/api/ranting/setoran', ['GET', rantingRoles]],
  - FOUND statis apps/pwa/server.mjs :: branch/dashboard → apps/pwa/server.mjs:47 — if (path === '/api/admin/branch/dashboard') return ['GET', rantingRoles];

### F6-01 — AppButton: primary/secondary/outline/danger/dangerOutline
- Kriteria: Gaya tombol memiliki varian primary, secondary, outline, danger, dangerOutline, dan state disabled/loading
- Dokumen: [x] (baris 1709)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Varian tombol primary, secondary, outline, danger, dangerOutline tersedia di CSS beserta state disabled (opacity) dan kelas button-loading; tombol loading memakai teks proses.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: danger-outline|dangerOutline → apps/pwa/src/styles.css:995 — .danger-outline {
  - FOUND statis apps/pwa/src/styles.css :: secondary → apps/pwa/src/styles.css:35 — --color-text-secondary: #5F6F69;

### F6-02 — AppTextInput: label/error/helper/ikon
- Kriteria: Input reusable mendukung label, pesan error, helper text, ikon (termasuk tombol toggle sandi)
- Dokumen: [x] (baris 1710)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Pola input reusable memakai label, input-wrap + input-toggle (termasuk toggle kata sandi di login), serta kelas input-error/field-error dan field-helper.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: field-error|input-error → apps/pwa/src/styles.css:1072 — .field-error, .input-error { color: var(--color-status-error); font-size: .78rem; margin: 0; }
  - FOUND statis apps/pwa/src/auth.tsx :: showPassword|otp-cell → apps/pwa/src/auth.tsx:25 — const [showPassword, setShowPassword] = useState(false);

### F6-03 — AppCard: varian default/elevated/dark/glass
- Kriteria: Kartu memiliki varian dan bayangan bertingkat (default, elevated, dark, glass)
- Dokumen: [x] (baris 1711)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Gaya kartu default (panel), card-elevated, card-dark, dan card-glass tersedia dengan bayangan bertingkat.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: panel → apps/pwa/src/styles.css:66 — --radius-panel: 24px;
  - FOUND statis apps/pwa/src/styles.css :: card-elevated|card-glass|panel-elevated → apps/pwa/src/styles.css:1075 — .card-elevated { background: var(--color-card); box-shadow: var(--shadow-medium); border-radius: var(--radius-card); padding: var(--card-...

### F6-04 — SegmentedControl pil
- Kriteria: Kontrol segmen berbentuk pil dengan segmen aktif berbayangan, dipakai di Dashboard/Login/Konfirmasi
- Dokumen: [x] (baris 1712)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: Kontrol segmen pil memakai kelas mode-switch/segmented dengan radius pill dan segmen aktif berbayangan; dipakai di login dan konfirmasi kondisi.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/styles.css :: mode-switch → apps/pwa/src/styles.css:162 — .mode-switch {
  - FOUND statis apps/pwa/src/styles.css :: segmented → apps/pwa/src/styles.css:1078 — .segmented {

### F6-05 — OptionList radio target sentuh ≥44px
- Kriteria: Daftar opsi radio dengan hint opsional dan tinggi minimal 44px (mis. alasan tidak dijemput/kondisi)
- Dokumen: [x] (baris 1713)
- Bukti statis: lengkap (1/1)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: OptionList reusable dibuat dengan role radiogroup/radio, hint opsional, dan tinggi opsi minimal 44px; dipakai di SkipReasonSheet.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/approvals.tsx :: OptionList|role="radiogroup" → apps/pwa/src/approvals.tsx:8 — import { OptionList } from './option-list.tsx';

### F6-06 — RangeCalendar kustom
- Kriteria: Kalender rentang kustom: navigasi bulan, tanggal masa depan nonaktif, rentang awal–akhir, maksimal 366 hari
- Dokumen: [x] (baris 1714)
- Bukti statis: lengkap (1/1)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: RangeCalendar kustom mendukung navigasi bulan, tanggal masa depan nonaktif, pemilihan awal-akhir, dan batas maksimal 366 hari.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/dashboard.tsx :: RangeCalendar|calendar-grid → apps/pwa/src/dashboard.tsx:10 — import { RangeCalendar } from './range-calendar.tsx';

### F6-07 — PeriodChip toleransi & countdown
- Kriteria: Chip periode menampilkan status toleransi/dikunci dan teks sisa hari penjemputan
- Dokumen: [x] (baris 1715)
- Bukti statis: lengkap (1/1)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: PeriodChip menampilkan chip toleransi/dikunci dan teks countdown sisa hari penjemputan dari PeriodInfo.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/account-profile.tsx :: PeriodChip|toleranceChip|countdownText → apps/pwa/src/account-profile.tsx:12 — import { PeriodChip } from './period-chip.tsx';

### F6-08 — StatusBadge 7 nada
- Kriteria: Badge status mendukung success, pending, offline, syncing, corrected, warning, error
- Dokumen: [x] (baris 1716)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: StatusBadge reusable mendukung tujuh nada: success, pending, offline, syncing, corrected, warning, error beserta kelas CSS-nya.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: StatusBadge|status-badge → apps/pwa/src/main.tsx:13 — import { StatusBadge } from './status-badge.tsx';
  - FOUND statis apps/pwa/src/styles.css :: badge-warning|status-badge → apps/pwa/src/styles.css:607 — .status-badge {
  - FOUND statis apps/pwa/src/styles.css :: status → apps/pwa/src/styles.css:46 — --color-status-success: #176B38;

### F6-09 — SyncStatusModal + SyncIssuesSheet
- Kriteria: Modal triase (menunggu/perlu diperiksa) dan bottom sheet daftar masalah sinkronisasi dengan aksi kirim/buang
- Dokumen: [x] (baris 1717)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: SyncStatusModal triase (menunggu/perlu diperiksa) dan SyncIssuesSheet dengan aksi kirim ulang/buang catatan dibuat dan disambungkan di FieldApp; SyncRecovery tetap tersedia.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/sync-recovery.tsx :: SyncRecovery → apps/pwa/src/sync-recovery.tsx:16 — export function SyncRecovery({ entries, visits, skips, corrections, online, busy, onClose, onRetry }: {
  - FOUND statis apps/pwa/src/main.tsx :: SyncStatusModal|SyncIssuesSheet → apps/pwa/src/main.tsx:17 — import { SyncIssuesSheet, SyncStatusModal } from './sync-modals.tsx';

### F6-10 — SyncBanner 4 status
- Kriteria: Banner sinkronisasi untuk status synced/offline/syncing/failed dengan ikon, teks, subteks, dan aksi klik
- Dokumen: [x] (baris 1718)
- Bukti statis: lengkap (2/2)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: SyncBanner reusable dengan empat status synced/offline/syncing/failed (ikon, teks, subteks, chevron saat bisa ditekan) dipakai di layar utama petugas.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/main.tsx :: SyncBanner → apps/pwa/src/main.tsx:15 — import { SyncBanner } from './sync-banner.tsx';
  - FOUND statis apps/pwa/src/main.tsx :: SyncBanner|sync-banner → apps/pwa/src/main.tsx:15 — import { SyncBanner } from './sync-banner.tsx';
  - LULUS runtime:antrean-offline-online → 2/2 lulus (chromium, webkit)

### F6-11 — SkipReasonSheet 4 alasan + catatan
- Kriteria: Sheet alasan tidak dijemput berisi 4 opsi baku (pemilik tidak di tempat, menolak, akses sulit, lain-lain) + catatan maksimal 255 karakter
- Dokumen: [x] (baris 1719)
- Bukti statis: lengkap (2/2)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: SkipReasonSheet berisi empat alasan baku dari skipReasons dan catatan opsional maksimal 255 karakter, dipakai di TaskDetail dan alur scan.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/field-tasks.tsx :: SkipReasonSheet → apps/pwa/src/field-tasks.tsx:6 — import { SkipReasonSheet } from './skip-reason-sheet.tsx';
  - FOUND statis apps/pwa/src/field-tasks.tsx :: SkipReasonSheet → apps/pwa/src/field-tasks.tsx:6 — import { SkipReasonSheet } from './skip-reason-sheet.tsx';

### F6-12 — PasswordSheet 4 langkah OTP
- Kriteria: Sheet ubah/buat kata sandi: kirim OTP → masukkan OTP → sandi baru → ulangi sandi, dengan validasi kecocokan
- Dokumen: [x] (baris 1720)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: PasswordSheet empat langkah (kirim OTP -> OTP -> sandi baru -> ulangi sandi) dengan validasi kecocokan dan umpan balik error; dipakai dari Profil.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/account-profile.tsx :: PasswordSheet → apps/pwa/src/account-profile.tsx:11 — import { PasswordSheet } from './password-sheet.tsx';
  - FOUND statis apps/pwa/src/password-sheet.tsx :: password-otp → apps/pwa/src/password-sheet.tsx:146 — <label htmlFor="password-otp" className="step-label">2. Masukkan kode OTP</label>
  - FOUND statis apps/pwa/src/account-profile.tsx :: PasswordSheet → apps/pwa/src/account-profile.tsx:11 — import { PasswordSheet } from './password-sheet.tsx';

### F6-13 — SignaturePad reusable 50KB + consent
- Kriteria: Komponen tanda tangan kanvas reusable dengan batas PNG 50KB dan checkbox persetujuan
- Dokumen: [x] (baris 1721)
- Bukti statis: lengkap (3/3)
- Bukti runtime: -
- Verdict: lulus oleh agen (2026-12-18)
- Catatan agen: SignatureForm reusable menangani kanvas tanda tangan, checkbox persetujuan, batas PNG 50KB, dan tombol kirim nonaktif sampai lengkap.
- Status akhir: SELESAI
  - FOUND statis apps/pwa/src/signature.tsx :: SignatureForm → apps/pwa/src/signature.tsx:9 — export function SignatureForm({ onSubmit, onCancel }: {
  - FOUND statis apps/pwa/src/signature.tsx :: signature-pad → apps/pwa/src/signature.tsx:88 — <canvas className="signature-pad" ref={canvas} width={width} height={height}
  - FOUND statis apps/pwa/src/signature.tsx :: maxPngBytes → apps/pwa/src/signature.tsx:7 — const maxPngBytes = 50 * 1024;

### F6-14 — Jaring pengaman layar (ScreenBoundary/PageBoundary)
- Kriteria: Kesalahan render di dalam layar tidak mematikan aplikasi. Mobile: tiap layar dibungkus ScreenBoundary (tab bar/header tetap terlihat) plus satu di akar aplikasi; panel "Halaman ini gagal dimuat" + tombol "Coba lagi". PWA: PageBoundary mengganti isi halaman dengan panel yang sama + tombol "Muat ulang"; navigasi tetap terlihat
- Dokumen: [x] (baris 1722)
- Bukti statis: lengkap (7/7)
- Bukti runtime: lengkap (1/1)
- Verdict: lulus oleh agen (2026-12-25)
- Catatan agen: Jaring pengaman layar. PWA: PageBoundary mengganti isi halaman (main.app-content) pada OfficeApp dan FieldApp dengan key per halaman; saat render gagal tampil panel 'Halaman ini gagal dimuat' + tombol 'Muat ulang', navigasi tetap terlihat. Mobile: ScreenBoundary membungkus 14 layar lewat withScreenBoundary (AppNavigator) dan akar aplikasi (App.tsx); tombol 'Coba lagi' merender ulang isi layar. Dicek 25 Des 2026: tes jest ScreenBoundary 4/4 dan suite mobile 369/369; tes/typecheck/build PWA lulus; uji klik demo lokal (DEMO_BROKEN_RECAP=1, data tiruan, akun kecamatan-uji) — tab Rekap menampilkan panel alih-alih layar kosong, pindah ke Profil memulihkan tanpa muat ulang, tombol Muat ulang memuat ulang halaman, Beranda petugas tetap normal. Mobile belum diuji di perangkat.
- Status akhir: SELESAI
  - FOUND statis apps/mobile/src/components/ScreenBoundary.tsx :: Halaman ini gagal dimuat → apps/mobile/src/components/ScreenBoundary.tsx:39 — <Text style={styles.title}>Halaman ini gagal dimuat</Text>
  - FOUND statis apps/mobile/src/components/ScreenBoundary.tsx :: Coba lagi → apps/mobile/src/components/ScreenBoundary.tsx:17 — * dimuat" + tombol coba lagi; navigasi (tab bar/header) tetap terlihat karena
  - FOUND statis apps/mobile/src/navigation/AppNavigator.tsx :: withScreenBoundary → apps/mobile/src/navigation/AppNavigator.tsx:37 — import {withScreenBoundary} from '../components/ScreenBoundary';
  - FOUND statis apps/mobile/App.tsx :: ScreenBoundary → apps/mobile/App.tsx:15 — import {ScreenBoundary} from './src/components/ScreenBoundary';
  - FOUND statis apps/pwa/src/page-boundary.tsx :: Halaman ini gagal dimuat → apps/pwa/src/page-boundary.tsx:26 — <h2 id="page-error-title">Halaman ini gagal dimuat</h2>
  - FOUND statis apps/pwa/src/page-boundary.tsx :: Muat ulang → apps/pwa/src/page-boundary.tsx:6 — * gagal dimuat" + tombol muat ulang, bukan layar kosong. Navigasi tetap terlihat
  - FOUND statis apps/pwa/src/main.tsx :: PageBoundary → apps/pwa/src/main.tsx:30 — import { PageBoundary } from './page-boundary.tsx';
  - LULUS runtime:error-render → 2/2 lulus (chromium, webkit)
