# Blueprint Aplikasi Mobile → PWA (Lazisnu Collector)

Sumber: `apps/mobile` (React Native 0.88). Dipakai sebagai rujukan pembuatan PWA semirip mungkin.

## 0. Konteks PWA (Kenapa, Untuk Siapa, dan Batasan)

Bagian ini merangkum alasan PWA dibuat dan batasannya, dihimpun dari `README.md`, `apps/pwa/README.md`, `docs/PWA-STAGING-LAZISNU.md`, `docs/pwa-241-progress.md`, dan dokumen workflow lama `docs/WORKFLOW-PWA-LAZISNU.md` (riwayat git commit `d554cf1` / `6dbf1ed`).

### 0.1 Tujuan dan sasaran pengguna

- PWA dibuat sebagai **calon pengganti APK bagi petugas penjemputan (`PETUGAS`/PPK) yang memakai iPhone**.
- Aplikasi native `apps/mobile` hanya untuk Android (iOS tidak dikembangkan), sehingga petugas iPhone tidak punya jalur APK. PWA dibuka lewat **Safari iPhone** dan dipasang dari **Layar Utama** (Home Screen) melalui HTTPS.
- **iOS adalah target utama**; Chrome Android hanya target kompatibilitas sekunder. **APK tetap didukung untuk Android**; kedua kanal berjalan berdampingan selama masa transisi.
- Fokus keberhasilan lapangan: satu penjemputan **bisa dicatat saat sinyal hilang**, **tetap ada setelah aplikasi ditutup**, dan **tercatat tepat satu kali di server** saat koneksi pulih. Petugas harus bisa membedakan data yang tersimpan di perangkat, sedang dikirim, sudah dikonfirmasi server, dan perlu ditinjau.

### 0.2 Status dan gerbang rilis

- Status PWA adalah **pratinjau untuk pengembangan dan pengujian; belum siap menggantikan APK**.
- Sebelum menggantikan APK, wajib ada bukti **staging HTTPS** dan **uji fisik iPhone** (Safari dan PWA dari Layar Utama): login, kamera/QR, mode pesawat, tutup–buka ulang, sinkronisasi, ACK hilang, penolakan permanen, lintas peran/wilayah, BA/PDF/tanda tangan, serta upgrade/rollback dengan antrean IndexedDB tetap utuh. CI/lokal saja bukan bukti penerimaan perangkat.
- PWA dilayani dari **satu origin HTTPS kanonis di root** (bukan subpath); origin staging dan produksi terpisah agar sesi, cache, dan antrean tidak tercampur.

### 0.3 Ruang lingkup yang belum masuk

- Paket awal PWA belum mencakup **biometrik** dan tombol **Generate PDF** terpisah. **Web Push** untuk notifikasi staf sudah tersedia untuk semua 5 peran PWA sejak Batch 12 (keputusan pemilik 26 Des 2026) lewat langganan browser/VAPID, service worker, dan kartu "Notifikasi Perangkat" di Profil. Pengingat dalam aplikasi tetap tersedia; backend menyiapkan PDF BA saat diminta untuk diunduh.
- Kunci periode tetap kewenangan backend (bukan UI PWA). Finalisasi paksa (*force finalize*) dan pembukaan kembali setoran PPK oleh Admin Ranting tersedia di tab Rekap PWA mengikuti mobile (keputusan pemilik 23 Des 2026 atas N-01; dijalankan Batch 10). Padanan biometrik (WebAuthn/passkey) masih berstatus backlog keputusan.
- Perilaku yang bergantung perangkat (getaran, izin kamera, pemasangan/pembaruan service worker) perlu padanan web yang aman dan tidak wajib identik dengan Android.

### 0.4 Implikasi untuk implementasi checklist

- Utamakan kompatibilitas **Safari iPhone / PWA Layar Utama** dan jangan merusak perilaku offline-first, antrean per akun, idempotensi sinkronisasi, maupun pemulihan catatan yang sudah terbukti.
- Item checklist adalah **penyelarasan tampilan dan alur** ke blueprint mobile, bukan alasan menyalin API native yang tidak tersedia di browser; gunakan padanan web yang dijelaskan di tiap bagian.
- Setiap perubahan tetap harus lulus tes/typecheck/build PWA yang ada dan tidak mengubah kontrak API mobile yang dipakai APK.

## 1. Theme Tokens

### Colors (`src/theme/colors.ts`)
- Brand: deepGreen `#2C473E`, heroStart `#153F34`, heroEnd `#0B5740`, warmBeige `#F4F1EA`, emerald `#1F8243`, mutedSand `#EAD19B`, accentGold `#7A571E`, mutedTeal `#6B9E9F`, whatsapp `#1B8F4D`.
- Surface: page `#F4F1EA`, card `#FFFCF7`, cardMuted `#FFFAF1`, sunken `#F1EBDD`, avatar `#F8F1E5`, successSubtle `#E8F0E9`, warningSoft `#F5E8CE`, errorSoft `#FDECEC`, progressTrack `#E9E2D5`, dark `#2C473E`, glass `rgba(255,255,255,0.8)`.
- Text: primary `#2C473E`, secondary `#5F6F69`, muted `#5F6A75`, white `#FFFFFF`, inverse `#F4F1EA`.
- Border: default `#E2E8F0`, warm `#E5D9C7`, accent `#E8D2A8`, summary `#DDCDB2`, focus `#1F8243`.
- Status: success `#176B38`, warning `#8A5A00`, error `#B42318`, info `#1D5FA7`.
- Overlay: shadow `#000000`, dark `rgba(0,0,0,0.6)`, light `rgba(255,255,255,0.6)`, dll.

### Spacing (`src/theme/spacing.ts`)
xs 4, sm 8, md 16, lg 24, xl 32, xxl 48.

### Radius (`src/theme/radius.ts`)
sm 8, md 12, lg 16, card 20, panel 24, hero 32, pill 999.

### Typography (`src/theme/typography.ts`)
display 32/800, heading1 24/800, heading2 20/700, heading3 18/600, body 16/400, bodySmall 14/400, label 14/600, caption 12/500, button 16/700 (letterSpacing 0.5).

### Layout/ComponentSizes
Lihat `src/theme/layout.ts`, `componentSizes.ts`, `shadows.ts`.

## 2. Navigasi

### Stack (AppNavigator)
- Auth: Login → OTP.
- Main: MainTabs (bottom tab) + stack screens: Collection, TaskDetail, RangeStats, Setoran.
- Tab bar: `FloatingTabBar` (pil putih mengambang, Scan sebagai FAB emerald terangkat di tengah, safe area bottom).

### Tab per peran (`roles/roleMap.ts`)
- PETUGAS: Dashboard, Tasks, Scan, History, Profile.
- STAF_PENGUMPULAN: Persetujuan, Profile.
- STAF_KEUANGAN: Laporan, Profile.
- ADMIN_RANTING / ADMIN_KECAMATAN: Rekap, Profile.
- Title tab: Beranda, Tugas, Scan, Riwayat, Profil, Setujui, Laporan, Rekap.

### Ikon tab (MaterialCommunityIcons)
Dashboard home-variant, Tasks clipboard-text-clock, History history, Profile account-circle, Persetujuan clipboard-check, Laporan file-document, Rekap chart-box, Scan line-scan (FAB).

## 3. Screen (daftar)

- LoginScreen, OTPScreen
- DashboardScreen (Beranda)
- TasksScreen, TaskDetailScreen
- ScanScreen, CollectionScreen
- HistoryScreen, CollectionHistoryDetailScreen
- ProfileScreen
- RangeStatsScreen
- SetoranScreen
- PersetujuanScreen
- KeuanganScreen (Laporan)
- RekapScreen

## 4. Komponen UI Reusable

`components/ui/*`: AppHeader, AppButton, AppPressable, AppTextInput, SegmentedControl, OptionList, RangeCalendar, SyncBanner, SyncStatusModal, SyncIssuesSheet.
Komponen domain: FloatingTabBar, SignaturePad, SignSheet, BaPreviewSheet, BaHistorySheet, PeriodChip, KeuanganHistorySheet, SkipReasonSheet, PasswordSheet, UpdateModal.

## 5. Perilaku Kunci

- Scan = FAB emerald (hanya PPK/petugas).
- Auto-sync saat app kembali foreground.
- Push notification membuka Setoran.
- Update modal (Tingkat 1) melayang di atas semua layar.
- Splash screen saat initializeAuth.
- Period countdown & reminder (reminderFor, countdownText, toleranceChip).
- Offline: MMKV cache, action queue, sync issues sheet.

## 6. Aset

- Branding: `src/assets/branding/logo-lazisnu-mark.png`, `logo-lazisnu-putih.png`.
- Ikon: react-native-vector-icons MaterialCommunityIcons (web: gunakan material-symbols atau lucide).

## 7. Mapping ke PWA yang Ada (`apps/pwa`)

> Catatan: bagian "Mapping ke PWA" dan "Gap PWA vs Mobile" pada §8–§26 mendokumentasikan kondisi PWA saat ekstraksi awal. Status penyelarasan terkini dicatat di checklist §27 (F0–F6).

PWA saat ini sudah memiliki: bottom-nav (Beranda/Tugas/Scan/Riwayat/Profil), Dashboard, Tugas, Scan, Riwayat, Profil, Setoran. Yang bisa diselaraskan dari blueprint ini:
- Warna/spacing/radius/typography (theme mobile) → CSS variables PWA.
- FloatingTabBar (pil putih + FAB emerald) → styling bottom-nav PWA.
- Ikon MaterialCommunityIcons → pilih padanan web.
- Screen Setoran/Keuangan/Rekap/Persetujuan → sudah ada di PWA office app.

## 8. DashboardScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/DashboardScreen.tsx`.

### 8.1 Layout (top→bottom)
1. **Hero gradient** (LinearGradient heroStart→deepGreen→heroEnd):
   - Watermark logo (opacity 0.12, absolute right -140, bottom -92, 440×233).
   - Top row: logo (131×70, tintColor white) kiri; kanan: iconButton sync (44×44) + avatar (48×48 pill, border 2px white, bg avatar) dengan inisial.
   - Greeting: "Assalamu'alaikum, {firstName}" (heading1 23px).
   - Date (body, white 0.86 opacity).
   - paddingTop insets.top + Spacing.md; paddingBottom Spacing.md; borderBottomRadius hero (32).
2. **Body** (paddingHorizontal screenPadding):
   - Period banner (kondisional, jika ada awaiting_signature untuk display period): warningSoft bg, border accent, radius lg, icon alert-circle 22, title+body, chevron-right. Tekan → navigate Setoran.
   - Main card (card bg, border warm, radius panel 24, padding cardPadding, shadow medium):
     - SegmentedControl (Hari Ini / Minggu Ini) bg sunken.
     - Total label (caption, secondary, letterSpacing 0.6).
     - Total value (30px, weight 800, letterSpacing -0.8, adjustsFontSizeToFit) + trendChip (successSoft bg, "N penjemputan").
     - Meta row (border top dashed warm): penjemputan count + sync status (AppPressable, menunggu count) — tekan sync issue → SyncStatusModal.
   - Month card (gradient heroStart→heroEnd, radius panel, padding cardPadding+4, shadow medium):
     - monthLabel (caption white 0.72), monthValue (24px 800), monthSub (caption white 0.72: "{active} belum dijemput / {closed} dari {total} selesai").
     - RingProgress (74×74, stroke 7, track lightSubtle, fill mutedSand, start jam 12, persen + "TUGAS").
   - Error banner (jika error & !loading): errorSoft bg, radius md, icon alert, teks "Ringkasan gagal diperbarui. Ketuk untuk mencoba lagi." → refresh.
   - Rekap row "Setoran & TTD" (card bg, border warm, radius lg, padding cardPadding): icon file-sign (emerald) + title/sub + chevron → navigate Setoran.
   - Rekap row "Lihat Rekap Lengkap" (icon chart-bar gold) → navigate RangeStats.
3. **Modals**: SyncStatusModal (visible syncStatusVisible), SyncIssuesSheet (visible issuesVisible).

### 8.2 State & Data
- Stores: useAuthStore (user), useDashboardStore (todayStats, weekStats, monthStats, fetchDashboard, isLoading, error), useTasksStore (fetchStats), useSyncStore (pendingCount, permanentFailedCount, pendingCorrectionsCount, failedCorrectionsCount, pendingActionsCount, failedActionsCount, checkStatus, triggerSync), usePeriodStore (context, refresh).
- totalWaiting = pending + pendingCorrections + pendingActions; totalReview = permanentFailed + failedCorrections + failedActions; totalSyncIssues = sum.
- period filter 'today'|'week' (default today).
- monthTaskTotal = monthStats.task_total || 0; monthTaskClosed = task_closed ?? task_completed ?? 0; monthTaskActive = task_active ?? max(0, total-closed); progress = closed/total.
- periodNominal/periodCollected dari todayStats/weekStats.
- periodBanner: dari context.awaiting_signature, find item dengan period === display period. Jika ada → banner.

### 8.3 Interaksi
- useFocusEffect: saat tab fokus → refreshPeriod, fetchDashboard(display), fetchStats(display), checkStatus. Cleanup cancelled.
- refresh(): refreshPeriod → fetchDashboard/Stats/checkStatus.
- Pull-to-refresh (RefreshControl) colors emerald.
- SegmentedControl onChange setPeriod.
- Avatar → navigate Profile.
- Sync icon → openSyncIssue (jika totalSyncIssues>0 → setSyncStatusVisible).
- SyncStatusModal.onDetail → setIssuesVisible.
- Period banner → navigate Setoran.
- Rekap rows → navigate Setoran / RangeStats.
- Error banner → refresh.

### 8.4 Perilaku Penting
- Auto-refresh statistik saat tab kembali fokus (karena tab tidak di-unmount).
- Sync status ikon berubah: cloud-alert (jika ada failed), cloud-sync-outline (jika pending), cloud-check-outline (jika bersih).
- Badge merah pada sync icon menampilkan totalSyncIssues.
- Month card menampilkan ring progres tugas (0-100%).
- Format tanggal Indonesia panjang (weekday, day, month, year).

### 8.5 Mapping ke PWA (`apps/pwa`)
PWA Dashboard sudah punya: total infak, periode aksi, progress, tugas penjemputan (diganti Setoran), statistik rentang. Yang bisa diselaraskan:
- Hero gradient + greeting + avatar + sync icon (PWA header saat ini lebih sederhana).
- Period banner (menunggu tanda tangan) → belum ada di PWA; bisa ditambah.
- Ring progress bulanan → PWA pakai progress bar; bisa diganti ring SVG.
- Meta row (penjemputan + menunggu sinkron) → PWA Dashboard punya "Tugas penjemputan" & "Statistik"; bisa disesuaikan.
- Rekap rows (Setoran & TTD, Lihat Rekap Lengkap) → sudah ada di PWA (Setoran button + Statistik range).
- Sync status modal + issues sheet → PWA punya SyncRecovery; bisa diselaraskan.

### 8.6 Gap PWA vs Mobile
- PWA tidak menampilkan hero gradient/greeting/date di Beranda (PWA pakai section title sederhana).
- PWA tidak menampilkan period banner (menunggu TTD).
- PWA tidak menampilkan ring progress (pakai progress bar).
- PWA sync status hanya teks di sync-bar, tidak ada modal detail + issues sheet terpisah (ada SyncRecovery tapi berbeda).
- PWA tidak menampilkan avatar + sync icon di header Beranda (header PWA punya account link + logout).

---

## 9. TasksScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/TasksScreen.tsx`, `screens/tasks/TaskItem.tsx`, `TaskSearchBar`.

### 9.1 Layout
1. **Header gradient** (heroStart→deepGreen→heroEnd), borderBottomRadius hero (32):
   - titleRow: titleColumn (flex 1) "Daftar Tugas" (heading1 23px white) + subtitle (body white 0.86: "Memuat penugasan..." atau "N tugas ditampilkan"); kanan: ActivityIndicator (saat refreshing/pulling) + iconButton sync 44×44 dengan badge merah totalSyncIssues.
   - TaskSearchBar di bawah titleRow.
2. **Error banner** (kondisional, !isLoading): errorSoft bg, radius md, icon alert + teks + "Coba lagi" → fetchTasks.
3. **listWrap** (flex 1, relative):
   - FlatList data filteredTasks, keyExtractor id, contentContainer paddingHorizontal screenPadding, paddingTop TASK_FILTERS_HEIGHT+xl (54+32=86) di iOS / 0 di Android, paddingBottom bottomTabHeight+xxl.
   - alwaysBounceVertical; onScroll (iOS) setPulling; onScrollEndDrag reset; scrollEventThrottle 16.
   - ListEmptyComponent (jika !isLoading): emptyContainer (icon clipboard-check 44 dalam circle successSubtle, title "Semua tugas selesai", teks "Tidak ada penjemputan yang masih menunggu.").
   - RefreshControl: refreshing, onRefresh (fetchTasks+fetchStats+checkStatus), colors emerald, tintColor transparent.
   - onEndReached: loadMore jika !isLoading && page<totalPages (threshold 0.5).
   - ListFooterComponent: ActivityIndicator jika isLoading && page>1.
   - showsVerticalScrollIndicator false; maxToRenderPerBatch 10; windowSize 5.

### 9.2 TaskItem (komponen kartu)
- AppCard elevated, border warm, padding md, marginBottom md.
- taskHeading: row, align start. taskIdentity (flex 1, paddingRight sm): ownerName (heading3 deepGreen) + ownerAddress (bodySmall secondary, marginTop 3, lineHeight 19, formatCanAddress).
- StatusBadge kanan: status pending/warning/success; label: "Nonaktif" (DIKEMBALIKAN), "Masa jeda" (nonActiveLifecycle), "Belum" (ACTIVE), "Terlewat" (UNCOLLECTED), "Selesai".
- metaRow (row, gap sm, marginTop md): qrChip (flex 1, min 48, bg page, radius sm) berisi icon qrcode + qrCode (caption primary) + icon content-copy → onPress onCopy(qr_code). periodChip (icon calendar + periodText caption muted).
- lastCollection (kondisional): cardMuted bg, radius md, padding sm, marginTop sm: "Penjemputan terakhir" + amount + icon history.
- uncollectedBadge (kondisional, !active && UNCOLLECTED): warningSoft bg, radius sm, icon alert-circle + "Terlewat".

### 9.3 State & Data
- Stores: useTasksStore (tasks, fetchTasks, loadMore, isLoading, error, page, totalPages, fetchStats, reorderTasks), useSyncStore (pendingCount, permanentFailedCount, pendingCorrectionsCount, failedCorrectionsCount, pendingActionsCount, failedActionsCount, checkStatus, triggerSync), usePeriodStore (refresh).
- searchQuery state; filteredTasks = tasks.filter(matchesTaskQuery).
- issuesVisible, syncStatusVisible state.
- pulling, refreshingByPull; refreshing = refreshingByPull || (isLoading && page===1).
- useFocusEffect: refreshPeriod → fetchTasks, fetchStats(display), checkStatus (cancelled guard).

### 9.4 Interaksi
- Search: TaskSearchBar (searchQuery, onChangeText, onClear).
- Copy kode QR: Clipboard.setString(qr_code) + ToastAndroid "Kode QR disalin" (Android). PWA: navigator.clipboard + notice.
- Long-press kartu → Alert menu reorder: "Naikkan"/"Turunkan"/"Batal" (drag-reorder diganti menu karena inkompatibilitas reanimated).
- Tekan kartu → navigate TaskDetail dengan task.
- Pull-to-refresh: fetchTasks + fetchStats + checkStatus.
- Infinite scroll: onEndReached loadMore jika page<totalPages.
- Sync icon → SyncStatusModal (waiting/review counts) → SyncIssuesSheet.
- Error banner → fetchTasks retry.

### 9.5 Perilaku Penting
- Daftar tidak di-unmount saat pindah tab → data basi; diatasi useFocusEffect refetch.
- Satu daftar tugas: Aktif + Masa jeda adalah penjemputan sama.
- matchesTaskQuery mencari owner_name/dukuh_name/qr_code.
- Status badge membedakan lifecycle non-aktif (DIKEMBALIKAN/NON_AKTIF) → "Masa jeda"/"Nonaktif".
- maxToRenderPerBatch 10, windowSize 5 (performa).

### 9.6 Mapping ke PWA (`apps/pwa`)
PWA Tugas sudah punya: daftar tugas, search, badge status, qr_code, salin, reorder (↑↓), empty state, sync status, error banner, infinite scroll (belum). Yang bisa diselaraskan:
- TaskItem card layout (owner name + address, status badge, qr chip copyable, period chip, last collection, uncollected badge).
- Header gradient + sync icon + badge count.
- TaskSearchBar.
- Empty state (icon circle + title + subtitle).
- Long-press reorder → PWA pakai mode "Atur urutan" dengan tombol ↑↓ (berbeda UX; mobile pakai long-press Alert).
- Pull-to-refresh → PWA pakai tombol "Sinkronkan".
- Infinite scroll → PWA belum (daftar tugas single page).
- Status badge label mapping sama.

### 9.7 Gap PWA vs Mobile
- PWA tidak menampilkan header gradient + sync icon badge di halaman Tugas (PWA Tugas pakai section title sederhana).
- PWA tidak menampilkan last collection / uncollected badge per kartu.
- PWA tidak menampilkan period chip per kartu.
- PWA reorder UX berbeda (mobile long-press Alert vs PWA mode tombol).
- PWA tidak ada infinite scroll / pagination.
- PWA task item adalah button penuh; mobile adalah card dengan qr chip copyable terpisah (PWA sudah menambahkan tombol Salin terpisah).

---

## 10. ScanScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/ScanScreen.tsx`, `screens/scan/*` (ScanOverlay, ScanManualModal, ScanPermissionView, ScanResultCard, KalengInfoCard).

### 10.1 Layout & State
- Kamera hanya saat layar fokus (isFocused); unmount-remount ulang sesi kamera.
- State: scannedData (Task|null), isScanning, isLoading, isManualInput, manualCode, cameraPermission ('checking'|'granted'|'denied'|'blocked'), isPickingImage, scanStatus, processingRef, imagePickerRef, skipSheetTask, skipSheetMode, skipping, visiting.
- Permission check Android (PermissionsAndroid.request CAMERA).

### 10.2 Alur (states)
1. **Scanning** (isScanning=true):
   - Jika permission !== 'granted' → ScanPermissionView (onRequestPermission, onBack).
   - Jika granted → View container: Camera (absoluteFill, back, scanBarcode aktif jika !isLoading && !isManualInput && !isPickingImage, onReadCode → processQRCode(code,'CAMERA'), showFrame false) + ScanOverlay (status, loading, picking, insets, onClose, onManualInputPress, onPickImagePress) + ScanManualModal (visible manual, code, onChange, onCancel, onSubmit).
2. **Loading** (isLoading=true): AppHeader stack "Memproses" + spinner + "Memproses data...".
3. **Result** (scannedData): AppHeader stack "Detail Kaleng" (back→handleReset) + ScanResultCard (task, onSkip, onContinue, onReturned, onVisitSkip, visiting) + SkipReasonSheet.

### 10.3 processQRCode(qrCode, source)
- Guard processingRef/imagePickerRef/isScanning.
- Validate non-empty.
- setIsLoading, setScanStatus sesuai source.
- resolveTaskByQRCode(qrCode) via tasks store.
- Success: vibrate 70, setIsScanning(false), setScannedData(task).
- Fail: vibrate error pattern, Alert "QR Tidak Dapat Diproses" dengan pesan (SERVER_MESSAGE_CODES pakai teks server; lainnya map QR_ERROR_MESSAGES).
- Catch: Alert "Error" + "Gagal memproses QR code".
- finally: reset processingRef, isLoading, scanStatus.

### 10.4 Error codes (QR_ERROR_MESSAGES)
QR_INVALID, CAN_NOT_FOUND, CAN_RETURNED, QR_NOT_ASSIGNED, QR_ALREADY_SUBMITTED, QR_WRONG_PERIOD, QR_PERIOD_CLOSED, NETWORK_ERROR.

### 10.5 ScanResultCard
- successIcon (72×72 circle successSubtle, icon check 48).
- "QR Code Terdeteksi!" (heading2 deepGreen, center).
- KalengInfoCard (task).
- Branching:
  - Jika task.kind === 'VISIT' atau condition === NON_AKTIF: tombol "Kaleng Isi" (cash-multiple), "Kaleng Kosong" (outline, bottle-soda), "Kaleng Dikembalikan" (outline, package-down), "Tidak Dikunjungi" (outline, map-marker-off). disabled visiting untuk beberapa.
  - Else: "Tidak Dijemput" (outline) + "Lanjutkan" (arrow-right).
- onContinue(task, initialOutcome?) → navigate Collection dengan task & initialOutcome.

### 10.6 Aksi tambahan
- handleSkip: buka SkipReasonSheet mode 'skip'.
- handleVisitSkip: buka SkipReasonSheet mode 'visit'.
- handleSkipConfirm: jika visit mode → submitVisitOutcome(task, 'TIDAK_DIKUNJUNGI', reason, notes); jika skip mode → skipAssignment, Alert hasil (queued/proposal/success), navigate Tasks.
- handleReturned: Alert konfirmasi → submitVisitOutcome(task, 'DIKEMBALIKAN').
- submitVisitOutcome: offline-first (NetInfo), actionQueue.enqueueVisit, acknowledgeVisit jika ACK cocok, moveToFailedPermanent jika kode permanen, Alert sesuai.
- handleManualSubmit: processQRCode(manualCode, 'MANUAL').
- handlePickQRImage: pickAndDecodeQRCode → processQRCode(code, 'IMAGE').
- BackHandler: manual input → tutup modal; !isScanning → reset kamera; else default.

### 10.7 Tab press handling
- navigation.addListener('tabPress'): jika !isScanning || scannedData → preventDefault + handleReset (agar tekan tab Scan mengembalikan kamera).

### 10.8 Perilaku Penting
- Kamera detach saat tab tidak fokus (isFocused guard) untuk menghindari sesi mati.
- Vibration feedback: 70ms sukses, [0,100,50,100] gagal.
- Permission states: checking/granted/denied/blocked; blocked → ScanPermissionView dengan tombol buka settings (implisit).
- Semua aksi scan (skip/visit/returned) offline-first via actionQueue, dengan ACK/perm-fail handling.

### 10.9 Mapping ke PWA (`apps/pwa`)
PWA Scan sudah punya: kamera via getUserMedia, pemindaian QR via jsQR, input kode manual, dan pilih gambar QR (input file). Yang bisa diselaraskan:
- ScanResultCard layout & action buttons (Isi/Kosong/Dikembalikan/Tidak Dikunjungi).
- KalengInfoCard (detail kaleng).
- Error codes & pesan (PWA partially).
- SkipReasonSheet.
- Offline-first visit/skip (PWA mengantre di IndexedDB: store collections/visits/skips; ada sync recovery).
- Permission handling (web camera permission berbeda).

### 10.10 Gap PWA vs Mobile
- PWA Scan tidak menampilkan permission view terpisah (web permission via browser prompt).
- PWA tidak punya vibration feedback.
- PWA tidak punya pick image dari gallery (kini tersedia lewat input file).
- PWA scan result action set berbeda (PWA CollectionScreen handle collection; mobile punya visit/skip/returned).
- PWA tidak punya tab-press handling (web tidak ada tab native).

---

## 11. HistoryScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/HistoryScreen.tsx`, `screens/history/HistoryItem.tsx`, `CollectionHistoryDetailScreen`, `HistoryCorrectionModal`.

### 11.1 Layout
- Header gradient (heroStart→deepGreen→heroEnd), borderBottomRadius hero.
  - "Riwayat Tugas" (heading1 23px white) + subtitle "Data tugas yang sudah tersimpan".
  - ActivityIndicator (refreshing/pulling) di kanan atas.
  - headerSummary (card bg, radius lg, padding sm, min height fieldHeight): icon history + summaryValue (aktivitas period) + summaryLabel "Aktivitas {periodLabel}".
- Error banner (error && !isLoading): error bg (merah solid) + teks + "Coba lagi".
- visitsError banner (historyTab==='kunjungan' && visitsError): error bg + "Coba lagi" → fetchVisits.
- listWrap (flex 1, relative):
  - GestureDetector (tabSwipeGesture) → swipe kiri/kanan pindah filter.
  - filters (3 tab: Dijemput/Gagal/Tindakan) dengan count; di Android sticky header index 0, di iOS absolute overlay top.
  - Branching berdasarkan historyTab:
    - 'terjemput': FlatList collectionsThisMonth → HistoryItem (onPress setSelectedCollection, onViewFailureDetail).
    - 'tidak': FlatList uncollected → uncollectedCard (owner, qr, alasan, tombol "Jemput Sekarang" → handleReopen).
    - 'kunjungan': FlatList visitsThisPeriod → renderVisitItem (owner, outcome badge, description, visited date, "Koreksi ke Berisi" jika KOSONG + assignment_id).
  - Empty states masing-masing.
  - RefreshControl per tab.
  - onEndReached (terjemput): loadMore jika page<totalPages.
- failedCorrectionBanner (absolute bottom) jika failedCorrectionsCount>0 && !showFailedCorrections.
- Modals: HistoryCorrectionModal (correction & visitCorrection), HistoryFailureModal, HistoryCorrectionFailureModal.

### 11.2 Filter (3 tab)
- Dijemput: collectionsThisMonth (period filter), count = collectionCountThisPeriod.
- Gagal (Tidak Dijemput): uncollected, count = uncollectedCount (server total).
- Tindakan (Kunjungan): visitsThisPeriod, count = visitCountThisPeriod (atau '!' jika error, '…' jika loading).

### 11.3 State & Data
- Stores: useCollectionsStore (collections, fetchCollections, loadMore, isLoading, error, page, totalPages), useTasksStore, useSyncStore, usePeriodStore, useAuthStore.
- visits: VisitDisplayItem[] (server + local queued/failed/acknowledged).
- visitsLoadedForDisplayPeriod, visitCacheFetchedAt, visitCacheComplete.
- uncollected, uncollectedCount, uncollectedLoading.
- correction, reason, visitCorrection, visitCorrectionNominal, visitCorrectionReason, isSubmitting.
- failureItem, selectedCollection, showFailedCorrections, failedCorrectionItems.
- historyTab ('terjemput'|'tidak'|'kunjungan').
- pulling, refreshingCollectionsByPull; refreshing per tab.
- reopeningId, uncollectedCount.
- visitRequestSequence (race guard), visitsLoading, visitsError.

### 11.4 Interaksi
- Tab swipe: useTabSwipeSwitch (geser kiri/kanan pindah filter, tidak melingkar).
- Tab tap: setHistoryTab.
- Pull-to-refresh per tab.
- Tekan item koleksi → setSelectedCollection → CollectionHistoryDetailScreen (onBack, onCorrect).
- Tekan "Jemput Sekarang" (uncollected) → handleReopen (Alert konfirmasi → reopenTask → fetchUncollected).
- Koreksi nominal (synced): openCorrection → HistoryCorrectionModal → submitCorrection (resubmitCollection, adjustCompletedNominal).
- Koreksi nominal (pending): requestPendingCorrection → Alert.
- Koreksi visit (KOSONG historis): setVisitCorrection → submitVisitCorrection (submitVisitCorrection, refresh).
- Lihat detail gagal: openFailureDetail → HistoryFailureModal → handleRetryFailure.
- Failed corrections banner → openFailedCorrections → HistoryCorrectionFailureModal → dismissFailedCorrection.
- Leaving tab Riwayat: setSelectedCollection(null) (useFocusEffect cleanup).

### 11.5 Perilaku Penting
- Offline: restoreCachedVisits dari visitHistoryCache; composeUncollectedOffline untuk daftar tidak dijemput.
- Race guard: visitRequestSequence + isLatestRequest (user id check).
- Cache riwayat kunjungan: fetchedAt, complete (items.length >= total).
- pendingVisitItems: lokal yang belum ada di server (offline_id match).
- visitsThisPeriod = visits + pendingVisitItems (jika loaded) else localVisitItems.
- periodActivityCount = collectionCount + uncollectedCount + visitCount (atau null).
- failedCorrectionsCount banner absolute bottom.
- Swipe tab tidak melingkar dari ujung ke ujung.

### 11.6 Mapping ke PWA (`apps/pwa`)
PWA Riwayat sudah punya: daftar collection, filter tabs (terjemput/tidak/kunjungan), sync recovery, correction. Yang bisa diselaraskan:
- 3 tab filter dengan count (Dijemput/Gagal/Tindakan).
- Visit item card (outcome badge, description, visited date, koreksi).
- Uncollected card (owner, qr, alasan, tombol reopen).
- Header summary (aktivitas period).
- Error banner + retry.
- Failed corrections banner.
- Swipe gesture pindah tab (PWA belum).
- Offline cache riwayat kunjungan (PWA belum, ada sync recovery).
- Infinite scroll/loadMore (PWA belum untuk history).
- Collection detail screen + correction modal.

### 11.7 Gap PWA vs Mobile
- PWA tidak menampilkan header gradient + summary card (PWA Riwayat pakai section title).
- PWA tidak punya swipe gesture pindah tab.
- PWA tidak punya offline cache riwayat kunjungan (hanya sync recovery).
- PWA tidak menampilkan visit outcome badge / koreksi visit.
- PWA tidak menampilkan failed corrections banner.
- PWA tidak menampilkan uncollected card dengan reopen.
- PWA history item lebih sederhana.

---

## 12. ProfileScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/ProfileScreen.tsx`.

### 12.1 Layout
- ScrollView (contentContainer paddingBottom bottomTabHeight+xxl), showsVerticalScrollIndicator false.
- Header gradient (heroStart→deepGreen→heroEnd), borderBottomRadius hero, paddingTop insets.top+lg, paddingBottom xl, alignItems center, shadow soft.
  - "Profil Petugas" (heading1 23px white, alignSelf start, marginBottom lg).
  - Avatar 92×92 pill, bg avatar, border 2px white, margin bottom md: inisial 34px weight 800.
  - userName (heading2 white), userRole (bodySmall white 0.78).
  - periodWrap (alignSelf stretch, alignItems flex-start, marginTop md): PeriodChip info={periodInfo} onDark.
- Section "Informasi akun" (sectionTitle first): AppCard elevated (marginHorizontal screenPadding, padding 0, border warm):
  - InfoRow: icon account-outline + "Nama lengkap" + value (full_name).
  - InfoRow: phone-outline + "Nomor handphone" + phone.
  - InfoRow: map-marker-outline + "Nama ranting" + branch_name.
  - InfoRow (last): badge-account-outline + "Peran akun" + role.
- (Batch 7) ADMIN_RANTING: Section "Berita Acara" hanya AppCard tautan "Berita Acara ranting — Lihat daftar, baca, dan unduh PDF di tab Rekap." → navigation.navigate('Rekap').
- (Kondisional canManageBa = ADMIN_KECAMATAN) Section "Berita Acara": AppCard:
  - loading (baRows empty) → ActivityIndicator.
  - baError → teks merah.
  - empty → "Belum ada setoran ranting pada periode berjalan."
  - baRows.map: baBranch (branch_name || formatPeriod period), baHead (period • total_amount + StatusBadge "Sudah/Belum diterbitkan"), ba_number (jika ada), jika belum final → warn "Belum sah — masih menunggu kedua tanda tangan"; jika final → tombol "Generate PDF" + (jika pdf_url) "Unduh PDF".
- (Kondisional biometricAvailable) Section "Keamanan Biometrik": AppCard: row fingerprint + label/status + Switch.
- (Kondisional isPetugas) Section "Kata Sandi": AppCard: TouchableOpacity lock-reset → label "Ubah/Buat kata sandi" + status + chevron → buka PasswordSheet.
- securityNotice (mutedSand bg, radius lg, padding md): icon shield-check + teks "Akun ini digunakan untuk mencatat penjemputan. Jangan berikan akses kepada orang lain."
- "Danger Area" toggle (chevron + teks) → advancedVisible.
  - Jika advancedVisible:
    - completePeriodWrapper: TouchableOpacity flag-checkered "Selesai Periode (N belum)" / "Selesai Periode" (disabled jika !activeCount) → handleCompletePeriod. (bg errorSoft, border error 60%).
    - logoutWrapper: AppButton dangerOutline "Keluar dari Akun" → handleLogout.
- versionRow: icon info + "Lazisnu Collector • Versi {APP_VERSION}" + "Periksa Pembaruan" (tekan → handleCheckUpdates).
- PasswordSheet (kondisional isPetugas && phone).

### 12.2 State & Data
- useAuthStore: user, logout, biometricEnabled, enableBiometric, disableBiometric.
- usePeriodStore: context, refresh.
- useTasksStore: activeCount, completePeriod, fetchStats.
- useUpdateStore: checkManually.
- State: biometryType, biometricAvailable, advancedVisible, periodInfo, passwordSet, passwordSheetVisible, baRows, baLoading, baError, baBusyId.
- canManageBa = isManager(normalizeRole(user.role)).
- isPetugas = role === 'PETUGAS'.
- displayKey dari context display_period.

### 12.3 Interaksi
- useFocusEffect: refreshPeriod → getPeriodInfo (c1Service) → setPeriodInfo; fetchStats(display).
- useEffect biometric: isBiometricAvailable → setBiometricAvailable; getBiometryType.
- handleToggleBiometric: enable/disable biometric, Alert jika gagal.
- handleLogout: Alert konfirmasi → logout.
- handleCheckUpdates: checkManually → Alert "Versi Terbaru" / gagal.
- handleCompletePeriod: Alert konfirmasi → completePeriod(displayYear, displayMonth) → Alert hasil (skipped/expiredClosed) → refreshPeriod + fetchStats.
- loadBa: c1Service.getBranchSubmissions(displayYear, displayMonth) → setBaRows (hanya manager).
- handleGenerateBa: c1Service.generateBranchBaPdf(row.id) → reload baRows → Alert.
- handleDownloadBa: c1Service.getBranchBaPdf(row.id) → Linking.openURL(download_url).
- loadPasswordStatus: authService.getPasswordStatus → setPasswordSet.
- handlePasswordSaved: tutup sheet, setPasswordSet(true), Alert.
- advancedVisible toggle → tampil "Danger Area" (complete period + logout).

### 12.4 Perilaku Penting
- BA hanya untuk manager (ADMIN_RANTING/ADMIN_KECAMATAN); bendahara tidak punya endpoint daftar sendiri.
- BA final = status FINAL/FINAL_NOL; baru bisa generate PDF.
- pdf_url terisi setelah server menyimpan berkas → penanda "proses selesai".
- Biometrik hanya jika available (device support).
- Kata sandi mandiri hanya untuk petugas (via PasswordSheet OTP).
- "Danger Area" menyembunyikan aksi sensitif (selesai periode, logout) agar tidak tertekan tidak sengaja.
- PeriodChip menampilkan toleransi/sisa hari (onDark).
- Version row: tekan untuk cek pembaruan.

### 12.5 Mapping ke PWA (`apps/pwa`)
PWA Profil sudah punya: nama/peran/ranting, kata sandi (OTP), sesi aktif, selesai periode (baru dipindah). Yang bisa diselaraskan:
- Header gradient + avatar besar + greeting + period chip (PWA Profil saat ini sederhana panel).
- Informasi akun (InfoRow dengan icon).
- Biometrik toggle (PWA belum).
- Berita Acara list + generate/unduh PDF (PWA belum, ada di mockup gateway).
- Danger Area (selesai periode + logout) (PWA selesai periode sudah ada; logout di header).
- Version row + cek pembaruan (PWA belum).
- Security notice.

### 12.6 Gap PWA vs Mobile
- PWA Profil tidak menampilkan header gradient/avatar/period chip.
- PWA tidak menampilkan BA (Berita Acara) management.
- PWA tidak menampilkan biometrik toggle.
- PWA tidak menampilkan info akun lengkap (phone, branch) dalam satu card.
- PWA tidak punya "Danger Area" / version row / cek pembaruan.
- PWA logout ada di header, bukan di profil.

---

## 13. SetoranScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/SetoranScreen.tsx`, `components/BaPreviewSheet`, `BaHistorySheet`, `SignSheet`.

### 13.1 Layout
- SafeAreaView edges bottom, bg page.
- AppHeader stack "Setoran Saya" (onBack → navigation.goBack()).
- ScrollView (contentContainer padding lg, gap md) + RefreshControl (refreshing isLoading, onRefresh load).
- PeriodChip info={periodInfo}.
- Error card (jika error): AppCard + teks merah.
- Jika !isLoading && submission:
  1. AppPressable "Baca draf berita acara" → AppCard:
     - rowBetween: period (heading3 700) + StatusBadge (statusTone: FINAL→success, PPK_SIGNED→pending, else offline; label=status).
     - total (display) amount.
     - meta: "{collection_count} kaleng • Bisyaroh {bisyaroh} • Bersih {net}".
     - actionRow: icon file-document-outline + "Baca draf berita acara" + chevron-right.
  2. AppPressable "Tanda tangan" (disabled !canSign) → AppCard:
     - "Tanda tangan" (cardTitle).
     - meta: "PPK: sudah/belum • Bendahara: sudah/belum".
     - Jika canSign (PETUGAS & status DRAFT): actionRow icon file-sign + "Tanda tangani di HP ini" + chevron.
     - Jika tidak: hint "Penandatanganan dilakukan bersama bendahara (2 HP)."
  3. Jika signing: SignSheet (title "Tanda tangan PPK", submitLabel "Tanda Tangani", submitting signBusy, serverError signError, onSubmit submitSign, onClose).
  4. AppPressable "Riwayat Berita Acara" → AppCard:
     - rowBetween: "Riwayat Berita Acara" + chevron.
     - meta: loading "Memuat daftar berita acara…" / error "Riwayat berita acara belum dapat dimuat" / "{N} berita acara sudah ditandatangani lengkap".
     - actionRow: icon file-document-outline + "Pilih periode untuk mengunduh".
- Jika isLoading && !submission: ActivityIndicator large.
- BaHistorySheet (visible historyVisible): history, loading, error, busyId, downloadError, onDownload, onRetry, onClose.
- BaPreviewSheet (visible previewVisible): ba, loading, error, onClose.

### 13.2 State & Data
- role = normalizeRole(user.role).
- displayYear/displayMonth dari context display_period; refreshPeriod.
- submission (PpkSubmissionDto), periodInfo (PeriodInfoDto), signedBaHistory (SignedPpkBaHistoryDto[]).
- isLoading, error.
- signing, signBusy, signError.
- baDraft (BaTextDto), baLoading, baError.
- previewVisible, historyVisible, historyLoading, historyError, downloadingSubmissionId, downloadError.

### 13.3 Interaksi
- useEffect: refreshPeriod() on mount; load() (getMySubmission + getPeriodInfo + loadSignedBaHistory + getBeritaAcara) on displayYear/Month change.
- canSign = role === 'PETUGAS' && submission.status === 'DRAFT'.
- submitSign(signaturePngBase64): c1Service.signSubmission (signature_png, consent true, expected_version) → setSigning(false) → load().
- handleDownloadBa(submissionId): c1Service.getPdf → Linking.openURL(download_url) (tanpa canOpenURL, alasan Android 11+).
- loadSignedBaHistory: c1Service.getSignedBaHistory → setSignedBaHistory.
- load: getMySubmission + getPeriodInfo + loadSignedBaHistory + getBeritaAcara (baLoading/baError).
- RefreshControl → load.

### 13.4 Perilaku Penting
- BA PDF: tautan diambil tepat sebelum dibuka (umur 600 detik), tidak disimpan.
- TTD interaktif PPK: DRAFT → PPK_SIGNED via kanvas + PNG murni (kontrak T5).
- Penandatanganan dilakukan bersama bendahara (2 HP): PPK tanda tangan dulu, bendahara countersign.
- Status badge: label = status; nada FINAL → success, PPK_SIGNED → pending, lainnya → offline.
- Periode tampilan berbasis aksi (display_period), bukan jam dinding — BA bulan lalu yang belum tuntas tetap tampil.
- Isi BA dimuat di awal (baDraft) supaya kartu bisa dibuka kapan saja tanpa jaringan; gagal muat hanya mempengaruhi pratinjau.
- Riwayat BA lintas periode + unduhan per submission.

### 13.5 Mapping ke PWA (`apps/pwa`)
PWA Setoran sudah ada (office app): SetoranPage, BA generation/download (mockup gateway), tanda tangan. Yang bisa diselaraskan:
- Layout Setoran Saya: PeriodChip, kartu submission (period, total, meta, status badge), tombol baca draf, tanda tangan, riwayat BA.
- BaPreviewSheet / BaHistorySheet (mobile) → PWA mockup gateway punya dialog penautan; PWA office punya BA generate/unduh.
- SignSheet (tanda tangan kanvas) → PWA belum (PWA hanya generate/unduh BA).
- RefreshControl → PWA belum (PWA pakai tombol sync).

### 13.6 Gap PWA vs Mobile
- PWA tidak menampilkan Setoran Saya screen dengan submission card + tanda tangan interaktif (PWA office punya SetoranPage tapi berbeda).
- PWA tidak menampilkan PeriodChip di Setoran.
- PWA tidak punya SignSheet (tanda tangan di HP).
- PWA tidak punya BaPreviewSheet (baca draf BA) / BaHistorySheet (riwayat BA + unduh).
- PWA tidak menampilkan status PPK/Bendahara tanda tangan di kartu.
- PWA Setoran tidak punya pull-to-refresh.

---

## 14. PersetujuanScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/PersetujuanScreen.tsx`.

### 14.1 Layout
- View container (bg page).
- AppHeader title "Persetujuan Tugas" variant main.
- ScrollView (body padding lg, paddingBottom bottomTabHeight+xxl, gap md) + RefreshControl (refreshing isLoading, onRefresh load).
- Error card (jika error): AppCard + teks merah.
- Summary card (jika summary):
  - period (heading3 700): formatPeriod(displayKey) || summary.period.
  - meta: "Draft: {pending} menunggu • {escalated} eskalasi • {approved} disetujui".
  - meta: "PPK FINAL: {final_count}/{total_count} • Tugas aktif: {tugas_active}".
  - reminder (jika reminder.level !== 'none'): teks warning bold (reminderFor: pending count PPK yang belum final).
- drafts.map → AppCard:
  - rowBetween: branch_name + StatusBadge (APPROVED→success, ESCALATED→warning, else pending; label event_kind).
  - meta: "{item_count} kaleng • {formatPeriod period}".
  - Jika status !== 'APPROVED': AppButton "Setujui"/"Menyetujui…" (disabled+loading saat approving).
- ActivityIndicator jika isLoading && !summary.

### 14.2 State & Data
- summary (StafSummaryDto), drafts (PeriodDraftDto[]), isLoading, approvingId, error.
- displayYear/displayMonth dari context display_period; refreshPeriod.
- displayKey.
- load: getStafSummary + getDrafts (Promise.all); setSummary, setDrafts.
- approve(id): c1Service.approveDraft → load.
- reminder: reminderFor (period_status, days_to_due/days_to_lock, in_tolerance, pending count = total-final).

### 14.3 Interaksi
- useEffect: refreshPeriod + load on mount/load change.
- RefreshControl → load.
- Approve button → approve(d.id) → load ulang.
- reminder teks dari reminderFor (urgent/info/none).

### 14.4 Perilaku Penting
- Staf Pengumpulan hanya menyetujui (setuju), tidak bisa FINAL/kunci/ubah nominal — server menegakkan.
- Draft status: PENDING/ESCALATED/APPROVED.
- reminderFor: urgent jika H-3 penjemputan atau masa toleransi; info H-7; none jika LOCKED tanpa tunggakan.

### 14.5 Mapping ke PWA (`apps/pwa`)
PWA Persetujuan sudah ada (ApprovalPage di office app). Yang bisa diselaraskan:
- Summary card (draft counts, PPK final, tugas aktif, reminder).
- Draft list dengan StatusBadge + tombol Setujui.
- Period display (display_period, bukan jam dinding).
- RefreshControl.

### 14.6 Gap PWA vs Mobile
- PWA Persetujuan lebih sederhana (mockup gateway); perlu selaraskan summary + draft list.
- PWA tidak menampilkan reminder (countdown deadline).

---

## 15. KeuanganScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/KeuanganScreen.tsx`.

### 15.1 Layout
- View container (bg page).
- AppHeader title "Staf Keuangan" variant main.
- ScrollView (body padding lg, paddingBottom bottomTabHeight+xxl, gap md) + RefreshControl (refreshing isLoading, onRefresh load).
- Section header "Berita Acara" + caption "Rekap Berita Acara PPK".
- Rekap card (jika !isLoading && !error): rowBetween (icon file-document-multiple + "Rekap" + period) + rekapStats (Draft menunggu count + Total nilai).
- Error card (jika error).
- Empty card (jika !isLoading && items.length===0 && !error): "Tidak ada antrean tanda tangan periode {period}."
- items.map → DraftBaCard (AppPressable, avatar inisial, branch, status badge, total, footer "Baca lalu tandatangani" atau force box "Masih ada tugas ACTIVE — teruskan ke Admin Ranting").
- BaPreviewSheet (jika previewItem): visible, ba, loading, error, onSign (jika siap → startSigningFromPreview).
- SignSheet (jika signing): title "Tanda tangani BA PPK {officer}", submitLabel, submitting, serverError, baText, baNumber, baLoading, onSubmit, onClose.
- ActivityIndicator (jika isLoading && items.length===0).
- AppPressable "Riwayat Berita Acara" → AppCard (icon history + "Pilih periode untuk mengunduh").
- KeuanganHistorySheet (visible historyVisible): period, items, loading, error, downloadingId, downloadError, onDownload, onRetry, onClose.
- Section header "Laporan" + caption "Rekap dan laporan keuangan ranting".
- AppCard placeholder "Kartu Laporan" (isi belum ditentukan).

### 15.2 State & Data
- displayYear/displayMonth dari context display_period; refreshPeriod.
- items (KeuanganInboxItemDto[]), period, isLoading, error.
- signing (item|null), signBusy, signError.
- previewItem, previewBa, previewLoading, previewError.
- totalPending = sum item.total.
- baText, baNumber, baLoading.
- historyVisible, historyPeriod, historyItems, historyLoading, historyError, downloadingId, downloadError.

### 15.3 Interaksi
- useEffect: refreshPeriod on mount; load on displayYear/Month change.
- load: getKeuanganInbox(displayYear, displayMonth) → setItems, setPeriod.
- openSign(item): set signing, fetch getBeritaAcara → setBaText/baNumber; error → signError.
- openPreview(item): set previewItem, fetch getBeritaAcara → setPreviewBa.
- startSigningFromPreview: signing=previewItem, baText=previewBa.statements, baNumber=previewBa.ba_number, previewItem=null.
- submitSign: countersignSubmission (signature_png, consent, expected_version) → setSigning(null) → load.
- openHistory: set historyPeriod (displayYear/Month fallback currentJakartaPeriod), setHistoryVisible(true).
- useEffect historyVisible: getKeuanganHistory(year,month) → setHistoryItems.
- downloadBa(submissionId): getPdf → Linking.openURL(download_url).
- RefreshControl → load.

### 15.4 Perilaku Penting
- Langkah baca dulu: kartu hanya membuka pratinjau dokumen; menandatangani dilakukan dari dalam pratinjau.
- DraftBaCard: seluruh kartu bisa ditekan untuk membuka lembar TTD (kecuali needs_force → tetap menunggu Admin Ranting, non-pressable).
- needs_force: "Masih ada tugas ACTIVE — teruskan ke Admin Ranting (force)."
- BA text dimuat saat openSign/openPreview; signing dari preview memakai ba yang sudah termuat (tanpa fetch ulang).
- Periode tampilan berbasis aksi (display_period), bukan jam dinding.
- Rekap card menampilkan draft menunggu count + total nilai.
- Kartu Laporan: placeholder (isi belum ditentukan).

### 15.5 Mapping ke PWA (`apps/pwa`)
PWA Keuangan (office app) sudah punya SetoranPage. Yang bisa diselaraskan:
- Antrean tanda tangan BA (DraftBaCard) dengan avatar, branch, amount, status.
- Pratinjau BA (BaPreviewSheet) + TTD dari pratinjau.
- SignSheet (tanda tangan kanvas) dengan baText/baNumber.
- Riwayat BA (KeuanganHistorySheet) + unduh per periode.
- Rekap card (draft count + total nilai).
- Period display.

### 15.6 Gap PWA vs Mobile
- PWA Keuangan lebih sederhana (mockup); perlu selaraskan DraftBaCard + preview + sign.
- PWA tidak punya BaPreviewSheet / SignSheet / KeuanganHistorySheet.
- PWA tidak menampilkan rekap card (draft count + total nilai).
- PWA tidak menampilkan placeholder Laporan.

---

## 16. RekapScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/RekapScreen.tsx`. Bagian ADMIN_RANTING diperbarui 25 Des 2026 (Batch 10) mengikuti mobile Batch 6–7.

### 16.1 Layout
- View container (bg page).
- AppHeader title "Rekap" variant main.
- ScrollView (body padding lg, paddingBottom bottomTabHeight+xxl, gap md) + RefreshControl (refreshing isLoading, onRefresh load).
- Error card (jika error): AppCard + teks merah.
- Jika role ADMIN_KECAMATAN && recap:
  - Card "Perolehan Ranting • {period}": total (display) + meta "Share MWC {share_mwc} • Lapor {reported_count} • NOL {final_nol_count} • Belum {belum_lapor_count}".
  - Card "Perolehan Program MWC": total (display) + meta "Bruto penuh (tanpa share 30%)".
  - recap.rows.map → AppCard: rowBetween (branch_name + StatusBadge: FINAL→success, FINAL_NOL→pending, else error; label BELUM_LAPOR/"BELUM LAPOR" else status) + meta "{total} • {flags.join(', ')}" (jika flags).
- Jika role ADMIN_RANTING (Batch 6–7):
  - Card "Ringkasan Ranting • {scope.branch_name}" (jika dash): total = summary.collection_nominal + meta "Petugas {total_officers} • Kaleng aktif {active_cans} • Tugas {task_closed}/{task_total}" (GET /admin/branch/dashboard).
  - Kartu galat dashError / arError / actionError (AppCard teks merah); "Belum ada setoran PPK periode …" bila daftar kosong.
  - arItems.map → AppCard: rowBetween (officer_name || "Petugas" + branch_name; StatusBadge FINAL→success, PPK_SIGNED→pending, lainnya→offline; label = status) + total + forceBox (jika needs_force; kalimat menyesuaikan status lewat `forceNotice` — Draf: "Masih ada tugas ACTIVE. Setoran belum ditandatangani PPK."; PPK_SIGNED: "Masih ada tugas ACTIVE. Baca BA dulu, lalu Admin Ranting dapat memfinalkan dengan alasan."; Final: "Setoran sudah Final, tetapi masih ada tugas ACTIVE pada periode ini.") + arActions: "Baca BA" (selalu), "Unduh PDF" (FINAL), "Force finalize" (PPK_SIGNED && needs_force), "Buka kembali" (FINAL).
  - BranchBaSection: judul "Berita Acara" + daftar BA ranting, status "Sudah/Belum diterbitkan", tombol "Generate PDF" + "Unduh PDF" (jika pdf_url).
- ActivityIndicator (jika isLoading dan bukan ADMIN_RANTING).
- BaPreviewSheet (jika previewItem): baca BA PPK tanpa tombol tanda tangan.
- Modal alasan (jika reasonMode): judul "Force finalize setoran" / "Buka kembali setoran FINAL", subjudul petugas • ranting • total, petunjuk, TextInput multiline (maxLength 255), "Batal" + tombol kirim (nonaktif sampai alasan minimal 5 / 10 karakter). Bukan Alert.prompt.

### 16.2 State & Data
- role dari useAuthStore.
- recap (MwcRecapDto), isLoading, error.
- ADMIN_RANTING: arItems (RantingSetoranItemDto[]), arLoading, arError, actionError, downloadingId; dash (BranchDashboardDto), dashLoading, dashError; previewItem/previewBa/previewLoading/previewError; reasonMode ('force'|'reopen'), reasonTarget, reasonText, reasonBusy, reasonError.
- displayYear/displayMonth dari context display_period; refreshPeriod.
- displayKey.
- load: ADMIN_RANTING → loadRanting (GET /mobile/ranting/setoran) dan loadDashboard (GET /admin/branch/dashboard, parameter `months`) sekaligus; ADMIN_KECAMATAN → getLaporanMwc(displayYear, displayMonth) → setRecap; lainnya → isLoading false.

### 16.3 Interaksi
- useEffect: refreshPeriod + load on mount/load change.
- RefreshControl → load.
- "Baca BA" → openPreview → getBeritaAcara(submission_id) → BaPreviewSheet.
- "Unduh PDF" → getPdf → Linking.openURL(download_url).
- "Force finalize" → openReason('force') → submitReason → forceFinalizePpk({force_reason, expected_version: item.version}); "Buka kembali" → openReason('reopen') → reopenPpk({reason, expected_version: item.version}); berhasil → loadRanting.
- Pesan galat server (getErrorMessage) tampil di lembar alasan.

### 16.4 Perilaku Penting
- ADMIN_KECAMATAN: 2 kartu rekap MWC (FINAL saja) + daftar ranting.
- ADMIN_RANTING: ringkasan ranting + daftar setoran PPK semua status; setoran macet (PPK_SIGNED + needs_force) difinalkan dengan alasan, setoran FINAL bisa dibuka kembali dengan alasan. Bukan lagi arahan ke web dashboard/HP bendahara MWC.
- Status badge: FINAL (success), FINAL_NOL (pending), BELUM_LAPOR (error, label "BELUM LAPOR").
- flags ditampilkan di meta row.

### 16.5 Mapping ke PWA (`apps/pwa`)
PWA Rekap sudah ada (AdminRecapPage di office app). Yang bisa diselaraskan:
- 2 kartu rekap (Perolehan Ranting, Perolehan Program MWC).
- Daftar ranting dengan status badge + flags.
- Period display.
- RefreshControl.
- ADMIN_RANTING (Batch 10): kartu Ringkasan Ranting (`rantingApi.branchDashboard`, parameter `months`), daftar Setoran PPK (`rantingApi.rantingSetoran`) dengan Baca BA (BaPreviewSheet), Unduh PDF, Force finalize, dan Buka kembali lewat lembar alasan (min 5/10 karakter; pesan server apa adanya; saat versi berubah lembar ditutup dan daftar dimuat ulang), lalu Berita Acara Ranting (BranchReports + BaDocument). Profil AR hanya tautan ke tab Rekap. Proxy membuka rute ini khusus ADMIN_RANTING; "Periode berikutnya" berhenti di bulan berjalan karena ringkasan menolak periode masa depan.
- Jaring pengaman layar (F6-14): kesalahan render di dalam layar tidak lagi memunculkan layar kosong. PWA `PageBoundary` mengganti `<main class="app-content">` pada OfficeApp dan FieldApp dengan `key` per halaman (navigasi tetap terlihat; tombol "Muat ulang"). Mobile `ScreenBoundary` membungkus tiap layar lewat `withScreenBoundary` (AppNavigator) dan akar aplikasi (App.tsx); tombol "Coba lagi" merender ulang isi layar. Keduanya berjudul "Halaman ini gagal dimuat".

### 16.6 Gap PWA vs Mobile
- PWA Rekap mungkin berbeda layout; perlu selaraskan 2 kartu + daftar ranting.
- PWA tidak menampilkan flags di meta row.

---

## 17. CollectionScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/CollectionScreen.tsx`.

### 17.1 Layout
- KeyboardAvoidingView (padding iOS) + AppHeader stack "Input Penjemputan" (onBack → goBack).
- ScrollView (contentContainer formContent, keyboardShouldPersistTaps handled).
- Section "Detail penerimaan": AppCard formCard:
  - Label "Nominal infaq" + row: "Rp" prefix + AppTextInput (placeholder 0, formatInputCurrency, keyboardType numeric) + helperText.
- Section "Detail Kaleng": AppCard detailCard:
  - detailRow: icon qrcode + "Kode QR" + qr_code.
  - divider; icon account + "Nama Pemilik" + owner_name.
  - divider; icon phone + "Nomor HP" + owner_whatsapp || '-'.
  - divider; icon map-marker + "Alamat" + formatCanAddress.
  - divider (kondisional last_collection): icon history + "Penjemputan Terakhir" + formatCurrency.
- submitContainer (sticky bottom, bg card, border top warm): tombol "Kosong" (outline) + "Simpan Penjemputan" (check-circle, disabled jika nominal==='').
- Modal konfirmasi (showConditionConfirmation): backdrop fade, card:
  - title: "Konfirmasi Kaleng Kosong" / "Konfirmasi Penjemputan".
  - teks kondisional (Kosong: periksa kondisi fisik; BERISI: kondisi terakhir tercatat atau asumsi awal).
  - SegmentedControl kondisi (AKTIF/RUSAK/HILANG) dengan warna per opsi.
  - tombol "Batal" + "Konfirmasi & Simpan".
- Success view (showSuccess): header "Hasil Kosong Tersimpan"/"Penjemputan Tersimpan", successIcon (88×88 circle emerald, check putih), title, subtitle, summaryCard (Kode QR, Pemilik, Hasil Kosong/nominal), tombol "Kembali ke Beranda".

### 17.2 State & Data
- route.params.task, route.params.initialOutcome ('KOSONG' → kosong mode).
- useCollectionStore: submitCollection, isSubmitting, reset, error.
- State: nominal, condition (AKTIF/RUSAK/HILANG, default AKTIF atau trusted physical_condition), showConditionConfirmation, pendingNominal, pendingOutcome ('BERISI'/'KOSONG'), confirmationSubmitted (ref), showSuccess, submittedOutcome.
- isVisitCollection = condition NON_AKTIF || kind VISIT || is_visit_task.
- lastConditionIsTrusted = physical_condition_source 'OBSERVED' && physical_condition !== undefined.

### 17.3 Interaksi
- handleSubmit: validasi nominal (>0, ≤MAX), openConditionConfirmation('BERISI', nominal).
- handleKosong: openConditionConfirmation('KOSONG', 0).
- doSubmit(outcome, nominal): reset store; jika visit-task sintetis "visit-<can_id>", ensureAssignment (online) atau antri (offline); submitCollection; jika sukses → setShowSuccess(true) + Alert jika !synced; jika gagal → Alert.
- Modal konfirmasi: SegmentedControl pilih kondisi; "Konfirmasi & Simpan" → doSubmit.
- Success: "Kembali ke Beranda" → navigate Main/Dashboard.

### 17.4 Perilaku Penting
- KOSONG: nominal 0, result_outcome 'KOSONG', tidak menambah pemasukan.
- BERISI: nominal >0, result_outcome 'BERISI', visit_outcome 'ISI' jika visit collection.
- Kondisi fisik: AKTIF (baik), RUSAK, HILANG; default dari physical_condition jika trusted (OBSERVED), else AKTIF.
- Offline: antri assignment_id (sync.ts melengkapi saat online); jika server menolak tegas → Alert, tidak antri.
- Confirmation guard: confirmationSubmitted ref mencegah double submit.
- MAX_OFFICER_CORRECTION_NOMINAL = 10.000.000.

### 17.5 Mapping ke PWA (`apps/pwa`)
PWA Collection sudah ada (CollectionForm di field-tasks). Yang bisa diselaraskan:
- Form nominal + kondisi fisik (SegmentedControl).
- Detail kaleng (qr, owner, hp, alamat, last collection).
- Konfirmasi kondisi sebelum simpan.
- Success view (ringkasan + kembali beranda).
- Tombol Kosong + Simpan.

### 17.6 Gap PWA vs Mobile
- PWA CollectionForm lebih sederhana (modal konfirmasi kondisi sudah ada).
- PWA tidak menampilkan success view terpisah ( langsung kembali ke daftar).
- PWA tidak menampilkan detail alamat/phone (PWA CollectionScreen minimal).

---

## 18. TaskDetailScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/TaskDetailScreen.tsx`.

### 18.1 Layout
- AppHeader stack "Detail Tugas" (onBack → goBack).
- ScrollView (paddingHorizontal md, paddingTop sm).
- KalengInfoCard (task, showPeriod).
- proposalBox (kondisional proposal): status usulan (PENDING/APPROVED/REJECTED) + to_condition + action_label.
- proposalBox (kondisional isVisitTask): "Kaleng Masa Jeda" + teks.
- Actions:
  - Jika isVisitTask: "Kaleng Isi" (primary) → handleFilled (navigate Collection, atau Alert jika sudah dijemput periode ini); "Kosong" (outline) + "Dikembalikan" (outline) side-by-side; "Tidak Dikunjungi" (outline) → setSkipSheetMode('visit').
  - Else: "Tidak Dijemput" (outline) → handleSkip (setSkipSheetMode 'skip'); "Lanjutkan" (arrow-right) → navigate Collection.
- SkipReasonSheet (visible skipSheetMode !== null, qrCode, loading, onDismiss, onConfirm).

### 18.2 State & Data
- task dari route.params; displayPeriod dari context.
- skipSheetMode ('skip'|'visit'|null), skipping, visiting.
- serverDetails (key, owner_whatsapp, period) — fetch on-demand jika task.owner_whatsapp/period kosong (tasksService.getTaskByQR).
- proposal (ProposalStatusResponse['proposal']) — fetch getProposalStatus (kecuali visit-task sintetis).
- isVisitTask = condition NON_AKTIF || kind VISIT || is_visit_task.
- isVisitTaskWithoutAssignment = isVisitTask && task.id startsWith 'visit-'.
- detailTask = task + serverDetails fallback + displayPeriod fallback.

### 18.3 Interaksi
- handleSkip: setSkipSheetMode('skip').
- handleFilled: jika visitAlreadyCollectedThisPeriod → Alert "Sudah Dijemput Periode Ini"; else navigate Collection.
- confirmReturned: Alert konfirmasi → submitVisitOutcome('DIKEMBALIKAN').
- handleVisitUnvisitedConfirm: submitVisitOutcome('TIDAK_DIKUNJUNGI', reason, notes).
- handleSkipConfirm: skipAssignment → fetchTasks('ACTIVE') → Alert proposal/OK → goBack.
- submitVisitOutcome: offline-first (actionQueue.enqueueVisit, NetInfo, acknowledgeVisit, moveToFailedPermanent, Alert).

### 18.4 Perilaku Penting
- Detail Penjemputan = variasi "Detail Kaleng" hasil scan TANPA ikon centang & "QR Code Terdeteksi!" (eksklusif alur kamera), ditambah baris Periode + aksi.
- KalengInfoCard showPeriod menampilkan periode.
- proposal status banner (PENDING/APPROVED/REJECTED).
- isVisitTask: kaleng masa jeda → 4 tombol (Isi/Kosong/Dikembalikan/Tidak Dikunjungi).
- non-visit: 2 tombol (Tidak Dijemput/Lanjutkan).
- visitAlreadyCollectedThisPeriod guard untuk "Isi" (mencegah double jemput).
- serverDetails fallback untuk task offline yang belum punya owner_whatsapp/period.

### 18.5 Mapping ke PWA (`apps/pwa`)
PWA TaskDetail tidak ada (PWA Tugas langsung ke Collection). Yang bisa diselaraskan:
- KalengInfoCard (detail kaleng + periode).
- Action buttons (Isi/Kosong/Dikembalikan/Tidak Dikunjungi / Tidak Dijemput/Lanjutkan).
- Proposal status banner.
- SkipReasonSheet.
- Offline-first submitVisitOutcome.

### 18.6 Gap PWA vs Mobile
- PWA tidak punya TaskDetail screen terpisah (PWA langsung scan → collection).
- PWA tidak menampilkan proposal status.
- PWA tidak menampilkan KalengInfoCard detail (PWA lebih minimal).

---

## 19. LoginScreen & OTPScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/LoginScreen.tsx`, `OTPScreen.tsx`.

### 19.1 LoginScreen Layout
- View container (bg page) + StatusBar light-content.
- KeyboardAvoidingView (padding iOS) + ScrollView (scrollContent flexGrow, paddingBottom xl).
- Hero gradient (heroStart→deepGreen→heroEnd), borderBottomRadius hero, paddingTop insets.top+xl, paddingBottom 52, alignItems center:
  - logo (240×128, contain).
  - taglineLine1 "Lembaga Amil Zakat" + taglineLine2 "Infak dan Sedekah Nahdlatul Ulama".
- AppCard elevated (marginHorizontal screenPadding, marginTop -28, padding lg):
  - (Kondisional showRecoveryPanel: biometricEnabled && sessionRecoveryAvailable) recoveryPanel (successSubtle bg, radius lg, padding md, center):
    - fingerprint icon 26 + "Sesi Anda berakhir" + "Lanjutkan tanpa mengetik kata sandi menggunakan sidik jari." + AppButton "Gunakan Sidik Jari" (outline, loading) + "Masuk dengan akun" (dismiss).
  - "Masuk ke akun" (heading2 center).
  - SegmentedControl: "Kata Sandi" / "OTP WhatsApp".
  - phoneFieldRef View + AppTextInput "Nomor handphone" (phone-pad, autoComplete tel, icon phone-outline, onFocus reveal, onBlur blur).
  - (Jika method password) passwordFieldRef View + AppTextInput "Kata sandi" (secureTextEntry, icon eye/eye-off, onIconPress toggle).
  - Error banner (errorSoft) jika error.
  - AppButton "Masuk"/"Kirim Kode OTP" (login/whatsapp icon, loading, fullWidth).
  - (Jika biometricEnabled) divider "atau" + AppButton "Masuk dengan Sidik Jari" (outline, fingerprint, loading, fullWidth).
- footerText "Hubungi admin ranting jika akun Anda belum terdaftar."
- versionText "Versi {APP_VERSION}".

### 19.2 LoginScreen State & Interaksi
- useAuthStore: login, requestOTP, loginWithBiometric, isLoading, error, clearError, biometricEnabled, sessionRecoveryAvailable, dismissSessionRecovery.
- State: phone, password, showPassword, method ('password'|'otp').
- autoBiometricAttempted ref: auto-prompt biometrik sekali saat recovery panel tampil.
- validatePhone, handlePasswordLogin, handleOTPRequest (→ navigate OTP), handleBiometricLogin.
- useLoginKeyboard: viewportRef, scrollRef, bottomInset, reveal, blur, onViewportLayout, onScrollLayout (keyboard lift).
- showRecoveryPanel = sessionRecoveryAvailable && biometricEnabled.

### 19.3 OTPScreen Layout
- AppHeader stack "Verifikasi OTP" (onBack → goBack).
- KeyboardAvoidingView + ScrollView (content center, padding xl).
- messageIcon (76×76 circle successSubtle, whatsapp icon 38).
- "Masukkan kode OTP" (heading1) + subtitle + phone (bold).
- otpFieldRef View + AppCard elevated (width 100%, padding lg, marginTop lg):
  - otpRow: 6 TextInput (flex 1, maxWidth 48, height 56, border warm, fontSize 23, weight 700; filled: border emerald + bg successSubtle).
  - errorBanner (jika error).
  - timerRow: icon clock + "Kode berlaku M:SS" / "Kode telah kedaluwarsa".
  - AppButton "Verifikasi" (shield-check, loading, disabled jika code length !==6).
  - (Jika countdown===0) AppButton "Kirim Ulang OTP" (outline, loading).
- helpText "Jangan berikan kode OTP kepada siapa pun."

### 19.4 OTPScreen State & Interaksi
- useAuthStore: verifyOTP, requestOTP, isLoading, error, clearError.
- State: digits (6 array), countdown (300s).
- useEffect countdown: setTimeout decrement per detik.
- verifyCode: jika code length 6 → verifyOTP(phone, code); gagal → Alert, reset digits, focus input 0.
- useEffect digits: jika join length 6 → verifyCode.
- updateDigit: paste handling (index 0, length ≥6 → split 6, focus last), single digit, auto-focus next.
- onKeyPress Backspace: jika digit kosong & index>0 → focus prev.
- resendOTP: jika countdown===0 && !isLoading → requestOTP, reset digits, countdown 300, focus 0, Alert "OTP Dikirim".
- useFieldReveal: scrollRef, reveal (otpFieldRef).

### 19.5 Perilaku Penting
- Login: biometrik auto-prompt sekali saat recovery panel tampil.
- Keyboard lift: useLoginKeyboard / useFieldReveal (scroll ke field saat focus).
- OTP: auto-verify saat 6 digit terisi; paste support; backspace focus prev.
- Countdown 5 menit; resend setelah kedaluwarsa.
- Error banner + Alert untuk kegagalan.

### 19.6 Mapping ke PWA (`apps/pwa`)
PWA Auth sudah punya: Login (password/OTP), OTP verify. Yang bisa diselaraskan:
- Login layout (hero gradient + card overlap, recovery panel biometrik).
- SegmentedControl password/OTP.
- Error banner.
- OTP 6-digit input dengan auto-verify + paste + backspace focus.
- Countdown timer + resend.
- Keyboard lift.

### 19.7 Gap PWA vs Mobile
- PWA Login lebih sederhana (tidak ada hero gradient overlap, biometrik, recovery panel).
- PWA tidak punya useLoginKeyboard / field reveal (web keyboard berbeda).
- PWA OTP handling berbeda (web input).
- PWA tidak menampilkan version text.

---

## 20. RangeStatsScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/RangeStatsScreen.tsx`.

### 20.1 Layout
- View container (bg page).
- AppHeader stack "Statistik Rentang" (onBack → goBack).
- SafeAreaView edges bottom.
- ScrollView (padding screenPadding, paddingBottom xl, gap md):
  - presetRow: tombol preset (Hari ini, 7 hari, Bulan ini, Bulan lalu) pill border accent, radius pill, bg card.
  - calendarCard: bg card, radius panel, border accent, padding lg, shadow medium → RangeCalendar (startDate, endDate, onChange, maxSpanDays 366).
  - rangeCard: bg card, radius panel, border accent, padding cardPadding, shadow medium:
    - rangeRow: icon calendar-range + rangeText (heading3 deepGreen, flex 1) "DD Mon YYYY — DD Mon YYYY".
    - Jika !rangeComplete: hintText "Pilih tanggal mulai, lalu tanggal akhir."
    - Jika rangeComplete && isLoading: stateBox (icon loading + "Memuat statistik…").
    - Jika rangeComplete && !isLoading && error: stateBox (icon alert + error + "Ketuk untuk mencoba lagi") → fetchStats.
    - Jika rangeComplete && !isLoading && !error && stats:
      - statGrid (flex row wrap, rowGap lg): 4 StatBlock (width 50%, icon + value + label):
        - "Dijemput (rentang)" (package-variant-closed).
        - "Kaleng Kosong (rentang)" (water-off).
        - "Tugas Selesai (rentang)" (check-circle-outline).
        - "Tidak Dijemput (rentang)" (close-circle-outline).
      - totalInfakText: "{nominal} Total Infak (rentang)" (bodySmall bold deepGreen, center).
      - monthsText (kondisional months_covered): "Mencakup periode tugas: {periods}" (caption secondary, center).

### 20.2 State & Data
- startDate, endDate (Date|null), stats (RangeStatsResponse|null), isLoading, error.
- Default rentang: PRESET_BULAN_INI (awal bulan → hari ini) via useEffect mount.
- fetchStats(start,end): tasksService.getRangeStats(toISODate(start), toISODate(end)) → setStats.
- useEffect: jika startDate && endDate → fetchStats.
- handleCalendarChange: setStartDate/setEndDate.
- applyPreset: build dates → setStartDate/setEndDate.
- rangeComplete = !!startDate && !!endDate.
- Metrics fallback: collectedInRange = collected_in_range ?? collected ?? 0; emptyInRange = empty_in_range ?? 0; nominalInRange = nominal_in_range ?? total_nominal ?? 0; completedInRange = task_completed_in_range ?? task_completed ?? 0; uncollectedInRange = task_uncollected_in_range ?? task_uncollected ?? 0; closedInRange = task_closed_in_range ?? completed+uncollected.

### 20.3 Interaksi
- Preset chips → applyPreset → set dates → auto fetch.
- RangeCalendar onChange → set dates → auto fetch.
- Retry (error) → fetchStats(startDate, endDate).

### 20.4 Perilaku Penting
- Rentang bebas (max 366 hari).
- Statistik akumulasi: penjemputan + infak + progres tugas dari seluruh periode yang tersentuh.
- "Tugas Selesai" = dijemput + tidak dijemput (sinkron).
- "Mencakup periode tugas" berasal dari periode assignment kejadian, bukan bulan kalender rentang.
- Preset default: Bulan ini.
- Format tanggal label: "DD Mon YYYY" (bulan Indonesia singkat).

### 20.5 Mapping ke PWA (`apps/pwa`)
PWA Dashboard sudah punya "Statistik berdasarkan tanggal" (RangePage). Yang bisa diselaraskan:
- Preset chips (Hari ini, 7 hari, Bulan ini, Bulan lalu).
- RangeCalendar (pilih rentang).
- StatBlock grid (dijemput/kosong/selesai/tidak dijemput).
- Total infak rentang.
- Months covered.
- Error + retry.

### 20.6 Gap PWA vs Mobile
- PWA RangeStats kini setara: preset chips, RangeCalendar kustom, grid StatBlock, dan months_covered (checklist F3-19, F3-20).

---

## 21. CollectionHistoryDetailScreen (Deep Extraction)

Sumber: `apps/mobile/src/screens/history/CollectionHistoryDetailScreen.tsx`.

### 21.1 Layout
- View container (bg page).
- AppHeader stack "Detail Penjemputan" (onBack).
- ScrollView (contentContainer padding md, gap md, paddingBottom bottomTabHeight + max(insets.bottom, md) + lg):
  - KalengInfoCard (task, showPeriod) — detail kaleng + periode.
  - AppCard elevated (border warm, padding md):
    - "Hasil Penjemputan" (sectionTitle, heading3 deepGreen).
    - amountRow (row, space-between, gap sm): amountDetails (flex 1) "Nominal diterima" (caption secondary) + amount (heading2 emerald) + tombol "Koreksi" (pill outline, icon pencil, min height 44) → onCorrect(item).
    - divider (warm).
    - detailRow: "Waktu penjemputan" (caption secondary) + formatCollectedAt (collected_at → formatDate || 'Waktu tidak tersedia').

### 21.2 State & Data
- Props: item (Collection), onBack, onCorrect.
- task: memoized Task dari item (id=assignment_id, can_id, qr_code, owner_name, owner_whatsapp, owner_address, dukuh_name, rt, rw, status COMPLETED, assigned_at=collected_at, period).
- BackHandler: hardwareBackPress → onBack (return true).

### 21.3 Interaksi
- onBack → setSelectedCollection(null) (di HistoryScreen).
- onCorrect(item) → openCorrection (HistoryCorrectionModal).
- BackHandler Android → onBack.

### 21.4 Perilaku Penting
- KalengInfoCard reused (showPeriod) untuk detail kaleng.
- formatCollectedAt fallback 'Waktu tidak tersedia' jika collected_at invalid.
- amountRow testID 'collection-amount-row' (untuk test).
- correction button pill outline emerald.

### 21.5 Mapping ke PWA (`apps/pwa`)
PWA tidak punya CollectionHistoryDetailScreen terpisah (PWA History lebih sederhana). Yang bisa diselaraskan:
- Detail penjemputan (KalengInfoCard + nominal + waktu + koreksi).
- Koreksi nominal (HistoryCorrectionModal).
- BackHandler (web: back button).

### 21.6 Gap PWA vs Mobile
- PWA tidak menampilkan detail penjemputan terpisah.
- PWA tidak menampilkan KalengInfoCard di history.
- PWA correction flow berbeda (langsung dari list, bukan detail).

---

## 22. Sub-Screen & Komponen (Deep Extraction)

### 22.1 TaskItem (`screens/tasks/TaskItem.tsx`)
- Props: item (Task), onCopy, onPress?, onLongPressDrag?.
- AppCard elevated, border warm, padding md, marginBottom md.
- taskHeading: row align start. taskIdentity (flex 1, paddingRight sm): ownerName (heading3 deepGreen) + ownerAddress (bodySmall secondary, marginTop 3, lineHeight 19, formatCanAddress).
- StatusBadge kanan: status pending/warning/success; label: "Nonaktif" (DIKEMBALIKAN), "Masa jeda" (nonActiveLifecycle), "Belum" (ACTIVE), "Terlewat" (UNCOLLECTED), "Selesai".
- metaRow (row, gap sm, marginTop md): qrChip (flex 1, min 48, bg page, radius sm) berisi icon qrcode + qrCode (caption primary) + icon content-copy → onPress onCopy(qr_code). periodChip (icon calendar + periodText caption muted).
- lastCollection (kondisional): cardMuted bg, radius md, padding sm, marginTop sm: "Penjemputan terakhir" + amount + icon history.
- uncollectedBadge (kondisional, !active && UNCOLLECTED): warningSoft bg, radius sm, icon alert-circle + "Terlewat".
- Jika onPress: dibungkus TouchableOpacity (activeOpacity 0.85, delayLongPress 220, onLongPress onLongPressDrag, onPress → onPress(item)); else card saja.

### 22.2 TaskSearchBar (`screens/tasks/TaskSearchBar.tsx`)
- Props: searchQuery, onChangeText, onClear.
- searchContainer: paddingVertical xs-2, paddingHorizontal md, marginTop md, minHeight fieldHeight, radius lg, bg mutedSand, row, gap fieldIconGap.
- Icon magnify (fieldIconSize, deepGreen) + TextInput (flex 1, body, deepGreen, paddingVertical 4, height 40, autoCapitalize none, autoCorrect false) + (jika searchQuery.length>0) TouchableOpacity close-circle (20, deepGreen) → onClear.
- Placeholder "Cari nama, alamat, atau RT/RW...".

### 22.3 KalengInfoCard (`screens/scan/KalengInfoCard.tsx`)
- Props: task (Task), showPeriod (default false).
- AppCard elevated, border warm, padding md.
- Rows (icon + label + value): identifier "Kode QR" → qr_code; account "Nama Pemilik" → owner_name; phone "Nomor HP" → owner_whatsapp || 'Belum tersedia'; map-marker "Alamat" → formatCanAddress.
- divider antar rows.
- showPeriod: divider + calendar-month-outline "Periode" → formatPeriod(period) || 'Belum tersedia'.
- last_collection (kondisional): divider + history icon + "Penjemputan Terakhir" + formatCurrency(nominal).
- Dipakai di: ScanResultCard, TaskDetailScreen, CollectionHistoryDetailScreen (satu sumber informasi).

### 22.4 ScanResultCard (`screens/scan/ScanResultCard.tsx`)
- Props: task, onSkip, onContinue(task, initialOutcome?), onReturned, onVisitSkip, visiting.
- resultContainer: flex 1, paddingHorizontal md, paddingTop lg.
- successIcon (72×72 circle successSubtle, icon check 48 success).
- "QR Code Terdeteksi!" (heading2 deepGreen, center, marginBottom lg).
- KalengInfoCard (task).
- Branching:
  - Jika task.kind === 'VISIT' atau condition === NON_AKTIF: actionButtons (marginTop lg, gap md):
    - "Kaleng Isi" (cash-multiple) → onContinue(task).
    - "Kaleng Kosong" (outline, bottle-soda-outline) → onContinue(task, 'KOSONG'), disabled visiting.
    - "Kaleng Dikembalikan" (outline, package-down) → onReturned(task), disabled visiting.
    - "Tidak Dikunjungi" (outline, map-marker-off-outline) → onVisitSkip(task), disabled visiting.
  - Else: "Tidak Dijemput" (outline) → onSkip(task); "Lanjutkan" (arrow-right) → onContinue(task).

### 22.5 ScanOverlay (`screens/scan/ScanOverlay.tsx`)
- Props: scanStatus, isLoading, isPickingImage, topInset, bottomInset, onClose, onManualInputPress, onPickImagePress.
- overlay: absolute fill, bg dark (rgba 0.6).
- transparentHeader (row, space-between, padding md, bg darkSubtle): back button (44×44 circle darkSoft, close icon) + "Scan QR Code" (18px 600 white) + placeholder (40).
- scannerContainer (flex 1, center, paddingHorizontal xl, paddingBottom bottomInset+lg):
  - scannerFrame (264×264, relative): 4 corner brackets (40×40, border 4 mutedSand, radius 8) + ActivityIndicator (jika isLoading).
  - instructionText (heading3 white center, marginTop lg) = scanStatus.
  - instructionHelper (bodySmall white 0.78 center, marginTop xs, marginBottom sm): "Posisikan seluruh kode QR kaleng di dalam bingkai".
  - manualButton (row, bg lightSubtle, width 220, center, padding md, radius pill, border lightBorder, marginTop sm): icon keyboard-outline + "Tempel Kode".
  - imageButton (row, bg emeraldStrong, width 220, center, padding md, radius pill, border lightBorder, marginTop sm): icon/image-search-outline atau ActivityIndicator + "Pilih Gambar QR".

### 22.6 ScanManualModal (`screens/scan/ScanManualModal.tsx`)
- Props: visible, manualCode, onChangeCode, onCancel, onSubmit.
- Jika !visible → null.
- modalOverlay: absolute fill, bg darkStrong (0.7), center, zIndex 1000.
- AppCard elevated (width 90%, padding lg): "Tempel Kode Kaleng" (heading3, center, marginBottom lg) + AppTextInput (placeholder "Contoh: LAZ-PNG-25-00004-952", value, onChangeCode, autoCapitalize none, autoCorrect false, autoFocus) + row buttons: "Batal" (outline) + "Proses".

### 22.7 ScanPermissionView (`screens/scan/ScanPermissionView.tsx`)
- Props: permission ('checking'|'denied'|'blocked'), onRequestPermission, onBack.
- Jika 'checking': container (bg page) + center ActivityIndicator large emerald + "Memeriksa izin kamera...".
- Else: AppHeader stack "Scan QR Code" (onBack) + container center: icon camera-off 64 muted + "Izin Kamera Diperlukan" (heading2) + deskripsi (blocked: "Izin kamera telah ditolak permanen. Buka Pengaturan untuk mengaktifkan." / else "Izinkan akses kamera untuk memindai QR code kaleng infaq.") + AppButton (width 80%, marginTop lg): "Buka Pengaturan" (icon cog → Linking.openSettings) jika blocked, else "Izinkan Kamera" (icon camera → onRequestPermission).

### 22.8 HistoryItem (`screens/history/HistoryItem.tsx`)
- Props: item (Collection), index, onPress, onViewFailureDetail?.
- TouchableOpacity (activeOpacity 0.85, onPress → onPress(item)), accessibilityLabel "Buka detail penjemputan {owner}".
- AppCard elevated (padding md, marginBottom sm, border warm):
  - cardTopRow (row, space-between): dateRow (icon calendar 16 + dateText caption secondary: formatDate(collected_at)) + qrRow (icon qrcode 16 + qrText caption muted: can.qr_code || '-').
  - identityRow (row, align center, marginTop sm): identityContent (flex 1, paddingRight sm): ownerName (heading3 deepGreen) + ownerRtRw (bodySmall secondary: formatRtRw rt/rw || 'RT/RW belum tersedia') + ownerDukuh (bodySmall secondary: dukuh_name || owner_address || 'Nama dukuh belum tersedia').
  - conditionStatusStack (align end, gap xs):
    - Jika isKosong (result_outcome 'KOSONG' atau nominal 0): chip outcomeChip "Kosong" (warningSoft bg, warning text).
    - Jika condition (RUSAK/HILANG): chip conditionChip dengan warna per kondisi (RUSAK warningSoft/warning, HILANG errorSoft/error) + label.
    - syncStatusIcon (22, accessibilityRole image, accessibilityLabel statusIcon.label, testID 'sync-status-icon'): icon cloud-upload (PENDING), alert-circle (FAILED), update (pending_correction), pencil (submit_sequence>1), check-circle (tersimpan).
  - Jika sync_status FAILED && onViewFailureDetail: failureButton (min height 48, row, center, gap xs, paddingHorizontal sm) icon alert-circle + "Detail Gagal" → onViewFailureDetail(item).

### 22.9 HistoryCorrectionModal (`screens/history/HistoryCorrectionModal.tsx`)
- Props: correction (HistoryCorrectionData|null), reason, isSubmitting, onNominalChange, onReasonChange, onClose, onSubmit.
- Modal transparent fade, onRequestClose onClose.
- KeyboardAvoidingView (padding iOS, paddingBottom keyboardHeight jika >0 via useAndroidKeyboardLift).
- AppCard elevated (padding lg):
  - modalHeading (row, space-between, marginBottom md): title "Koreksi Penjemputan" + subtitle (isPending: "Nominal akan diperbarui sebelum dikirim ke server." else "Perubahan akan tercatat dalam audit.") + close button (48×48, icon close).
  - AppTextInput "Nominal baru" (numeric, value nominal, onChange, placeholder).
  - Jika !isPending: AppTextInput "Alasan koreksi" (multiline, 3 lines, value reason, onChange, placeholder, helperText "Minimal 5 karakter").
  - modalActions (row, gap sm, marginTop sm): "Batal" (outline, disabled isSubmitting) + "Simpan Koreksi" (loading isSubmitting).

### 22.10 HistoryCorrectionFailureModal (`screens/history/HistoryCorrectionFailureModal.tsx`)
- Props: visible, items (QueuedCorrection[]), onClose, onDismiss.
- Modal transparent fade, onRequestClose onClose.
- modalOverlay (flex 1, center, dark 0.6, padding md).
- AppCard (padding lg, maxHeight 80%):
  - modalHeading (row, space-between, marginBottom md): headingContent (flex 1, paddingRight sm): "Koreksi Ditolak Server" (heading3 error) + subtitle "Koreksi ulang dari data terbaru bila masih diperlukan" + close button (48×48, icon close 24).
  - FlatList (marginBottom sm): itemCard (border warm, radius md, padding sm, marginBottom sm):
    - itemNominal (bodySmall bold): "{formatCurrency(nominal_lama)} → {formatCurrency(nominal_baru)}".
    - itemMeta (caption muted): formatDate(created_at).
    - itemReason (caption secondary): "“{alasan_resubmit}”".
    - itemError (caption error): error_message || 'Koreksi ditolak server.'.
    - dismissButton (row, gap 4, alignSelf end, paddingVertical xs, marginTop xs): icon delete-outline + "Hapus Catatan" (label error) → onDismiss(correction_id).
  - modalActions (marginTop xs): "Tutup" (outline, fullWidth).

### 22.11 HistoryFailureModal (`screens/history/HistoryFailureModal.tsx`)
- Props: failureItem (Collection|null), isSubmitting, onClose, onRetry.
- Modal transparent fade, onRequestClose onClose.
- modalOverlay (flex 1, center, dark 0.6, padding md).
- AppCard (padding lg):
  - modalHeading (row, space-between, marginBottom md): "Detail Gagal Kirim" (heading3 deepGreen) + "Transaksi tertunda di perangkat" (caption secondary) + close button (48×48, icon close 24).
  - bodyContent (marginBottom md):
    - inputLabel (caption secondary, marginTop sm, marginBottom 2, uppercase) + textValue (bodySmall bold primary, marginBottom sm):
      - "Kaleng Infaq": "{owner_name} ({qr_code})".
      - "Nominal": formatCurrency(nominal).
      - "Waktu Penjemputan": formatDate(collected_at).
      - "Jumlah Percobaan": "{retry_attempts || 0} kali".
      - "Pesan Masalah": error_message || 'Koneksi internet bermasalah. Sistem akan mencoba mengirim kembali secara otomatis.' (merah).
  - modalActions (row, gap sm, marginTop sm): "Tutup" (outline) + "Kirim Ulang" (loading isSubmitting) → onRetry(failureItem.id).

### 22.12 Perilaku Penting (komponen ini)
- KalengInfoCard: satu sumber info kaleng, dipakai di 3 tempat (ScanResult, TaskDetail, CollectionHistoryDetail) agar konsisten.
- TaskItem: long-press delay 220ms untuk reorder; status badge membedakan lifecycle non-aktif.
- TaskSearchBar: pencarian by nama/alamat/RT/RW; tombol clear muncul jika ada query.
- ScanOverlay: frame 264×264 dengan 4 corner brackets; status text dinamis; tombol manual & pick image.
- ScanManualModal: modal overlay darkStrong, input autoFocus, paste support (via AppTextInput).
- ScanPermissionView: 3 state (checking/denied/blocked); blocked → open settings.
- HistoryItem: condition chip (Kosong/Rusak/Hilang) + sync status icon + "Detail Gagal" jika FAILED.
- HistoryCorrectionModal: keyboard lift (useAndroidKeyboardLift); alasan hanya untuk synced item.
- HistoryCorrectionFailureModal: daftar koreksi ditolak server, bisa hapus catatan.
- HistoryFailureModal: detail gagal kirim + retry.

### 22.13 Mapping ke PWA (`apps/pwa`)
- KalengInfoCard → PWA Collection detail / Task detail bisa diselaraskan.
- TaskItem → PWA task list sudah punya versi sendiri (button penuh + Salin).
- TaskSearchBar → PWA search input (simpler).
- ScanOverlay/ManualModal/PermissionView → PWA Scan (web camera) berbeda; permission via browser.
- HistoryItem → PWA history item lebih sederhana.
- HistoryCorrectionModal/FailureModal → PWA SyncRecovery (berbeda UX).

### 22.14 Gap PWA vs Mobile
- PWA tidak menampilkan KalengInfoCard detail (PWA lebih minimal).
- PWA tidak punya ScanOverlay (frame + corner brackets) / ScanPermissionView (PWA pakai browser prompt).
- PWA tidak punya HistoryCorrectionModal / HistoryFailureModal terpisah (PWA pakai SyncRecovery).
- PWA history item tidak menampilkan condition chip / sync status icon detail.

---

## 23. Navigasi & Layout (Deep Extraction)

### 23.1 FloatingTabBar (`components/FloatingTabBar.tsx`)
- Custom bottom tab bar (pil putih mengambang + FAB Scan emerald terangkat di tengah).
- Props: BottomTabBarProps (state, descriptors, navigation).
- wrapper: absolute bottom (left/right 0, bottom 0, zIndex 20, bg transparent), paddingBottom max(insets.bottom, Spacing.md).
- bar: row, space-around, marginHorizontal md, height 68, borderRadius panel+2 (26), bg card, border warm, shadow strong.
- item (tab biasa): width 62, center, gap 3. Icon 24 (MaterialCommunityIcons) warna emerald (focused) / muted (inactive). Label caption 11px 600, muted → emerald saat focused.
- TAB_ICONS map: Dashboard home-variant/home-variant-outline, Tasks clipboard-text-clock/...-outline, History history/history, Profile account-circle/account-circle-outline, Persetujuan clipboard-check/...-outline, Laporan file-document/...-outline, Rekap chart-box/...-outline.
- Scan FAB: width 62, height 100%, paddingBottom 10. fab: absolute top -26, 56×56, borderRadius 18, gradient emerald→heroEnd (start 0.2,0 → 0.8,1), border 3px page, shadow medium. Icon line-scan 26 white. Label di bawah.
- Tab press: navigation.emit tabPress; jika !focused && !defaultPrevented → navigate(route.name). Long press → emit tabLongPress.
- Safe area bottom handled via insets.

### 23.2 AppHeader (`components/ui/AppHeader.tsx`)
- Props: variant ('auth'|'main'|'stack'), title?, onBack?, rightAction?.
- **auth**: container column, height auto, paddingVertical xl, center. Image logo 140×75 (contain) + title (heading1, marginTop md, center).
- **main**: safeContainer (bg card, border bottom warm) paddingTop insets.top. headerRow (height buttonHeight 56, row, space-between, paddingHorizontal md): mainLeft (flex 1, row, align center): logo 64×24 (mark, rasio 512x191) + title (heading2, marginLeft sm, flexShrink 1). rightAction (min 44×44, center, align end). Jika isStalePeriod (usePeriodStore): staleBar (row, gap xs, bg warningSoft, padding md horizontal, paddingVertical 4) icon timer-sand 13 warning + "Periode dari penyimpanan — menyinkronkan…" (11px 600 warning).
- **stack**: container (row, align center, height buttonHeight, paddingHorizontal md, bg page) + paddingTop insets.top → height buttonHeight+insets.top. back button (min 44×44, icon arrow-left 24, marginRight md, hitSlop 10). stackTitle (heading3, flex 1). rightAction (min 44×44).
- Variant main/stack: safeContainer bg card + border bottom warm.

### 23.3 AppNavigator (`navigation/AppNavigator.tsx`)
- Stack: NativeStackNavigator (RootStackParamList), Tab: BottomTabNavigator (MainTabParamList).
- Screens: Login, OTP (AuthStack); Main (MainTabs), Collection, TaskDetail, RangeStats, Setoran (MainStack).
- MainTabs: role-based tabs (tabsForRole) + FloatingTabBar.
- TAB_COMPONENTS: Dashboard, Tasks, Scan, History, Profile, Persetujuan, Laporan, Rekap.
- Splash: logo 180×96 + ActivityIndicator gold (saat isInitializing).
- Auth: jika !isAuthenticated → AuthStack else MainStack.
- Effects: cek pembaruan on launch (jika authenticated), auto-sync saat foreground (AppState change), register push token + attach push navigation (buka Setoran) setelah login.
- NavigationContainer ref (navigationRef) + UpdateModal (melayang di atas semua layar).

### 23.4 Mapping ke PWA
- FloatingTabBar → PWA bottom-nav: bisa diadaptasi (pil putih + FAB scan). PWA bottom-nav saat ini flat; bisa ditingkatkan.
- AppHeader → PWA header: PWA header lebih sederhana (logo + account link + logout). Bisa diselaraskan (stale period bar, logo mark).
- AppNavigator → PWA routing: PWA pakai hash-based routing (navigation.ts), berbeda dari native stack/tab. Struktur screen sama (Dashboard/Tasks/Scan/History/Profile/Persetujuan/Laporan/Rekap/Collection/TaskDetail/RangeStats/Setoran).

### 23.5 Gap PWA vs Mobile
- PWA tidak punya FloatingTabBar (pil + FAB scan) — PWA bottom-nav flat.
- PWA tidak menampilkan stale period bar di header.
- PWA tidak punya splash screen (langsung login/main).
- PWA routing hash-based vs native stack/tab (perilaku back berbeda).
- PWA tidak menampilkan UpdateModal (PWA punya UpdateNotice, berbeda).

---

## 24. Modal & Sheet (Deep Extraction)

### 24.1 SyncStatusModal (`components/SyncStatusModal.tsx`)
- Props: visible, onClose, waiting, review, onRetry, onDetail.
- Modal transparent fade, onRequestClose onClose.
- backdrop (flex 1, center, dark 0.6, padding screenPadding).
- card (bg card, radius lg, padding lg, gap md, border warm):
  - titleRow: iconBadge (56×56 circle, pending warningSoft / error errorSoft) icon cloud-sync-outline (pending) / cloud-alert (review) 26 + titleContent: "Status Sinkronisasi" (heading2 deepGreen) + "Data tetap aman di perangkat" (caption secondary).
  - tiles (row, gap sm): tile pending (flex 1, center, radius md, border, paddingVertical md, paddingHorizontal xs) count warning + "Menunggu dikirim"; tile review count error + "Perlu diperiksa".
  - caption (bodySmall secondary, lineHeight 19): reviewFirst → "Catatan yang perlu diperiksa tidak dikirim ulang secara otomatis." else "Terkirim otomatis saat internet tersedia, atau ketuk Coba Kirim Lagi."
  - actions (row, gap sm): "Nanti" (outline) + (canRetry? "Coba Kirim Lagi" (cloud-upload) : "Lihat Detail").
  - Jika canRetry: detailLink (center, min height 40) "Lihat detail masalah yang perlu diperiksa" → onDetail + onClose.
- canRetry = waiting > 0; reviewFirst = review > 0.

### 24.2 SyncIssuesSheet (`components/SyncIssuesSheet.tsx`)
- Props: visible, onClose.
- Modal transparent slide, onRequestClose onClose.
- overlay (flex 1, justify end, dark 0.6).
- sheet (maxHeight 86%, bg page, borderTopRadius lg, padding md, paddingBottom lg): grabber (42×4, center, warm) + heading (title "Detail Sinkronisasi" + subtitle "{pending} menunggu · {failed} gagal — data tetap aman di perangkat") + close button (48×48, close 24) + FlatList (marginTop md, initialNumToRender 12, maxToRenderPerBatch 12, windowSize 7) rows:
  - sectionTitle (pending "Menunggu Kirim (N)" warning / failed "Gagal — Perlu Tindakan (N)" error).
  - card (bg card, border warm, radius md, padding sm, marginBottom sm): cardTop (row, gap sm): identity (flex 1, minWidth 0) title (body bold primary) + meta (caption muted, marginTop 2) + badge (pill, flexShrink 0: "Menunggu"/"Gagal"). cardBody (caption, marginTop sm, lineHeight 18). cardActions (row, gap md): AppPressable (min height 44, gap 6): icon refresh/trash-can 16 + label (Kirim Sekarang / Buang / Kirim Ulang / Buang Catatan).
  - moreNote: "…dan N lainnya — lakukan 'Kirim Semua Sekarang'".
- Empty: "Tidak ada masalah sinkronisasi."
- Footer (jika pending>0): "Kirim Semua Sekarang" (cloud-upload, fullWidth).
- Issues: pending (offlineQueue.getQueue, correctionQueue.getQueue, actionQueue.getQueue) + failed (offlineQueue.getFailedPermanent, correctionQueue.getFailedPermanent, actionQueue.getFailedPermanent). MAX_RENDERED 50 per jenis.
- refreshKey membangun ulang daftar setelah aksi.

### 24.3 SkipReasonSheet (`components/ui/SkipReasonSheet.tsx`)
- Props: visible, qrCode, loading?, onDismiss, onConfirm(reasonCode, notes).
- Modal transparent slide, animationType slide, onRequestClose handleDismiss, accessibilityViewIsModal.
- KeyboardAvoidingView (padding iOS, paddingBottom keyboardHeight).
- sheet (bg page, borderTopRadius panel, padding lg horizontal, paddingTop sm, paddingBottom lg, maxHeight 88%): handle (40×4, center, warm, marginBottom md) + header (center, gap 6): icon clipboard-list-outline 28 emerald + title "Tandai Tidak Dijemput" (heading3) + subtitle "Kaleng {qrCode} untuk periode berjalan" (bodySmall, qrCode bold primary).
- "Kenapa tidak terjemput?" (label, marginTop lg, marginBottom sm).
- ScrollView (flexGrow 0, keyboardShouldPersistTaps handled): OptionList (SKIP_REASON_OPTIONS: OWNER_ABSENT, OWNER_REFUSED, ACCESS_DIFFICULT, OTHER) + "Catatan (opsional)" label + AppTextInput (multiline, 2 lines, maxLength 255, onFocus reveal).
- actions (row, gap md, marginTop lg): "Batal" (outline, disabled loading) + "Simpan" (check icon, disabled !reasonCode || loading, loading).
- Jika !reasonCode: hint "Pilih salah satu alasan untuk menyimpan." (caption muted, center).
- handleDismiss: reset reasonCode/notes → onDismiss.
- handleConfirm: jika reasonCode → onConfirm(reasonCode, notes.trim()).
- SKIP_REASON_OPTIONS: 4 alasan baku; tidak mengubah kondisi kaleng.

### 24.4 PasswordSheet (`components/PasswordSheet.tsx`)
- Props: visible, phone, passwordSet, onDismiss, onSaved.
- Modal transparent slide, onRequestClose handleDismiss, accessibilityViewIsModal.
- KeyboardAvoidingView (padding iOS, paddingBottom keyboardHeight).
- sheet (bg page, borderTopRadius panel, padding lg horizontal, paddingTop sm, paddingBottom lg, maxHeight 88%): handle (40×4) + header (center, gap 6): icon lock-reset 28 emerald + title "Ubah/Buat Kata Sandi" (heading3) + subtitle.
- ScrollView (flexGrow 0):
  - stepLabel "1. Kode OTP via WhatsApp ke {maskPhone(phone)}" (mask: slice 0,3 + **** + slice -3).
  - AppButton "Kirim Kode OTP"/"Kirim Ulang Kode" (primary/outline, icon message-text-lock-outline, loading sending, disabled submitting).
  - sentNote (caption success) jika otpSent.
  - stepLabel "2. Masukkan kode OTP" + AppTextInput (numeric, maxLength 6, editable otpSent, onFocus reveal).
  - stepLabel "3. Kata sandi baru" + AppTextInput (secureTextEntry toggle, editable otpSent, icon eye/eye-off).
  - stepLabel "4. Ulangi kata sandi" + AppTextInput (secureTextEntry, editable otpSent).
  - mismatch warning jika confirmPassword.length>0 && !== password.
  - hint: "Sandi ini alternatif masuk selain OTP. Perangkat lain akan diminta masuk ulang setelah sandi diubah."
  - error (caption error, center) jika error.
- actions (row, gap md, marginTop lg): "Batal" (outline, disabled submitting) + "Simpan" (check, loading submitting, disabled !canSave).
- canSave = otp 6 digit + password non-empty + confirmPassword===password + !submitting.
- Flow: requestOTP → setOtpSent → input otp + password + confirm → setPassword(phone, otp, password) → onSaved.

### 24.5 BaPreviewSheet (`components/BaPreviewSheet.tsx`)
- Props: visible, onClose, ba (BaTextDto|null), loading, error, onSign?.
- Modal transparent slide, statusBarTranslucent, onRequestClose onClose.
- backdrop (flex 1, bg rgba(0,0,0,0.45), justify end).
- sheet (maxHeight 92%, bg page, borderTopRadius 24, padding lg, gap md): title "Draf Berita Acara" (heading3) + ScrollView (flexShrink 1, gap sm, paddingBottom md):
  - loading: ActivityIndicator + "Memuat isi berita acara…" (caption muted).
  - error: teks merah.
  - ba: docTitle (heading3 700) + meta (caption muted: form_code • Nomor • Periode) + warningBox (warningSoft, radius sm, padding sm) jika draft_warning + table (row label/value) + statements (body primary).
- actions (row, gap sm): "Tanda tangani" (file-sign, hanya jika onSign) + "Tutup" (outline).
- Baca-saja; TTD tetap via SignSheet.

### 24.6 BaHistorySheet (`components/BaHistorySheet.tsx`)
- Props: visible, history (SignedPpkBaHistoryDto[]), loading, error, busyId, downloadError, onDownload, onRetry, onClose.
- Modal transparent slide, statusBarTranslucent, onRequestClose onClose.
- backdrop (flex 1, bg rgba(0,0,0,0.45), justify end).
- sheet (maxHeight 80%, bg page, borderTopRadius 24, padding lg, gap md, paddingBottom max(insets.bottom, md)):
  - heading: "Riwayat Berita Acara" (heading3) + subtitle "Unduh berita acara yang sudah ditandatangani lengkap." (caption muted).
  - downloadError (body error) jika ada.
  - ScrollView (flexShrink 1):
    - loading: ActivityIndicator + "Memuat riwayat berita acara…".
    - !loading && error: teks merah.
    - !loading && !error && history.length===0: "Belum ada berita acara yang ditandatangani lengkap."
    - !loading && !error: history.map → item (gap xs): ba_number "Nomor {ba_number}" (caption muted) + AppButton "Unduh BA {period}" (download icon, outline, fullWidth, disabled busyId!==null, loading busyId===id) → onDownload(item.id).
  - error && !loading: "Coba muat ulang" (outline) → onRetry.
  - "Tutup" (secondary, disabled busyId!==null) → onClose.

### 24.7 SignSheet (`components/SignSheet.tsx`)
- Props: title, submitLabel, submitting, serverError, onSubmit(signaturePngBase64), onClose, baText?, baNumber?, baLoading?, children?.
- Modal transparan, animationType slide, statusBarTranslucent, onRequestClose onClose.
- backdrop (flex 1, bg rgba(0,0,0,0.45), justify flex-end).
- sheet (maxHeight 92%, bg page, borderTopRadius 24, padding lg, paddingBottom max(insets.bottom, md)):
  - ScrollView (flexShrink 1, gap md, paddingBottom md): title (heading3) + (baLoading: "Memuat isi berita acara…") + (baText && length>0: baText view (gap xs): baNumber "Nomor: {baNumber}" (caption bold) + baText.map line (body primary)) + children.
  - signArea (gap md, paddingTop md, borderTop hairline warm):
    - SignaturePad (onChange → signature.current = base64, setHasContent).
    - consent AppPressable (checkbox, accessibilityState checked): box 22×22 (border warm, radius 6) + checkmark ✓ emerald + "Saya menyetujui berita acara ini" (body, flex 1).
    - localError / serverError (body error).
    - actions (row, gap sm): "Batal" + submitLabel (disabled submitting || !hasContent || !consent, loading submitting).
- submit: validasi signature non-empty, ≤50KB (base64ByteLength), consent true → onSubmit(b64); else setLocalError.
- SIGNATURE_MAX_BYTES = 50KB.

### 24.8 UpdateModal (`components/UpdateModal.tsx`)
- Modal transparent fade, onRequestClose (forceUpdate ? noop : dismiss).
- backdrop (flex 1, bg rgba(10,25,20,0.65), center, padding lg).
- card (bg card, radius lg, padding lg, shadow strong):
  - title: "Pembaruan Wajib" / "Pembaruan Tersedia" (heading2).
  - subtitle: "Versi {releaseInfo.version} — saat ini {APP_VERSION}" (body muted).
  - abiHint (caption muted): "Unduhan khusus perangkat Anda (varian {abiLabel}) — lebih kecil & cepat." (jika abiLabel && !== 'universal').
  - changelog (marginBottom md): changelogLines.map "• {line}" (body primary).
  - downloading: progressTrack (height 8, radius 4, bg warm) + progressFill (emerald, width progress%) + "Mengunduh… N%" + "Biarkan aplikasi terbuka hingga selesai."
  - ready: "Siap dipasang — ketuk 'Pasang Sekarang', lalu konfirmasi di layar Android." (body emerald).
  - error: downloadError (body error).
  - actions (row, gap sm): jika !forceUpdate: "Nanti" (outline); downloadState idle → "Unduh Pembaruan"; error → "Coba Lagi"; ready → "Pasang Sekarang".
- useEffect AppState 'change' → handleAppActive (tutup modal setelah pemasangan).
- useUpdateStore: releaseInfo, modalVisible, forceUpdate, downloadState, downloadProgress, downloadError, dismiss, startDownload, install, handleAppActive, abiLabel.

### 24.9 Perilaku Penting (modal/sheet)
- SyncStatusModal: triase awal (waiting/review counts) sebelum buka detail.
- SyncIssuesSheet: bottom sheet (max 86%), triase item pending/failed, aksi Kirim Sekarang/Buang, batas 50 item per jenis.
- SkipReasonSheet: 4 alasan baku + catatan opsional; keyboard lift; reset state saat dismiss.
- PasswordSheet: 4 langkah (kirim OTP → input OTP → sandi → konfirmasi) dengan validasi match; keyboard lift per field.
- BaPreviewSheet: baca-saja BA (title, meta, warning, table, statements); TTD terpisah via SignSheet.
- BaHistorySheet: daftar BA final per periode + unduh (tautan 600 detik); retry jika error.
- SignSheet: isi BA + kanvas + consent checkbox + gerbang ganda (non-empty, ≤50KB, consent) sebelum kirim; children slot untuk field tambahan.
- UpdateModal: update-in-app (cek versi, unduh progress, pasang), force update tidak bisa dismiss.

### 24.10 Mapping ke PWA (`apps/pwa`)
PWA sudah punya: SyncRecovery (berbeda), notice/alert. Yang bisa diselaraskan:
- SyncStatusModal → PWA sync-bar bisa ditingkatkan dengan modal triase.
- SyncIssuesSheet → PWA SyncRecovery (berbeda UX; bisa diadaptasi).
- SkipReasonSheet → PWA skip flow (PWA punya skip reason di field-tasks).
- PasswordSheet → PWA AccountProfile password (OTP-based, mirip).
- BaPreviewSheet/BaHistorySheet/SignSheet → PWA BA (mockup gateway + office app).
- UpdateModal → PWA UpdateNotice (berbeda; PWA pakai service worker).

### 24.11 Gap PWA vs Mobile
- PWA tidak menampilkan SyncStatusModal/SyncIssuesSheet terpisah (PWA pakai SyncRecovery).
- PWA tidak punya SkipReasonSheet (PWA skip reason inline).
- PWA PasswordSheet lebih sederhana (PWA AccountProfile password).
- PWA tidak punya BaPreviewSheet/BaHistorySheet/SignSheet (PWA BA via mockup gateway).
- PWA UpdateNotice berbeda dari UpdateModal (PWA service worker).

---

## 25. Form/Control (Deep Extraction)

### 25.1 AppButton (`components/ui/AppButton.tsx`)
- Props: label, onPress, variant? ('primary'|'secondary'|'outline'|'danger'|'dangerOutline', default primary), icon?, loading?, disabled?, fullWidth?, accessibilityLabel?.
- TouchableOpacity, height buttonHeight, radius lg, paddingVertical? paddingHorizontal lg, center.
- Variant styles: primary bg emerald (solid text white); secondary bg deepGreen (solid white); outline transparent, border 2 deepGreen (text deepGreen); danger bg error (solid white); dangerOutline bg errorSoft, border 2 error (text error).
- disabled: bg/border border.default, text muted.
- content: row center, gap sm. icon (MaterialCommunityIcons 20, marginRight sm) + label (Typography.button, flexShrink 1, center, adjustsFontSizeToFit minScale 0.8). loading → ActivityIndicator (iconColor).
- fullWidth: width 100%.
- accessibilityRole button, accessibilityLabel (default label), accessibilityState disabled.

### 25.2 AppPressable (`components/ui/AppPressable.tsx`)
- Props: extends PressableProps + pressedOpacity? (default 0.8), style?.
- Pressable dengan feedback opacity: pressed && !disabled → opacity pressedOpacity.
- Konvensi repo: komponen BARU memakai ini; TouchableOpacity lama tidak dipaksa migrasi.

### 25.3 AppTextInput (`components/ui/AppTextInput.tsx`)
- Props: TextInputProps + label?, error?, helperText?, icon?, onIconPress?, iconAccessibilityLabel?, style?.
- container (marginBottom md): label (label, marginBottom xs) + inputContainer (row, align center, height inputHeight, border 1 default, radius lg, bg card, paddingLeft md):
  - input (flex 1, body, primary, height 100%, paddingRight sm).
  - multiline: height auto, minHeight 112, align start; input minHeight 110, paddingTop/Bottom md, textAlignVertical top.
  - focused: border focus (emerald).
  - error: border error.
  - disabled: bg page, border default.
  - icon: jika onIconPress → Pressable (button, hitSlop 8, icon 24) + accessibilityLabel; else decorative View (importantForAccessibility no-hide-descendants) dengan icon 24.
- helperText/error (caption, marginTop xs): error merah.
- onFocus/onBlur internal setIsFocused + forward ke props.

### 25.4 AppCard (`components/ui/AppCard.tsx`)
- Props: children, variant? ('default'|'elevated'|'dark'|'glass', default default), style?.
- View: container (radius card 20, padding lg) + variant style + shadow:
  - default: bg card + shadow soft.
  - elevated: bg card + shadow medium.
  - dark: bg dark + shadow medium.
  - glass: bg glass + shadow strong.

### 25.5 SegmentedControl (`components/ui/SegmentedControl.tsx`)
- Generic T extends string. Props: options (label, value, activeColor?, activeBackgroundColor?), value, onChange, style?.
- container: row, bg border.default, radius pill, padding xs.
- segment: flex 1, paddingVertical sm, center, radius pill. Selected: bg card + shadow (offset 0,1, opacity 0.1, radius 2, elevation 2). activeBackgroundColor override.
- label: Typography.button, muted; selected: primary; activeColor override.
- accessibilityRole tab, accessibilityState selected.

### 25.6 OptionList (`components/ui/OptionList.tsx`)
- Generic T extends string. Props: options (label, value, hint?), value (T|null), onChange, style?.
- container: gap sm.
- item: row, align center, minHeight minimumTouchTarget (44), paddingVertical sm, paddingHorizontal md, radius md, border 1.5 warm, bg card. Selected: border emerald + bg successSubtle.
- radioOuter (20×20 circle, border 2 warm, center) + radioInner (10×10 circle emerald) jika selected; radioOuterSelected border emerald.
- textContent (flex 1, marginLeft md): label (body, primary; selected bold) + hint (caption muted, marginTop 2, numberOfLines 2).

### 25.7 RangeCalendar (`components/ui/RangeCalendar.tsx`)
- Props: startDate, endDate (Date|null), onChange(start,end), maxSpanDays (default 366).
- State: viewYear, viewMonth (default today).
- Navigasi bulan: goPrev/goNext (chevron-left/right, size 22 emerald; next disabled jika viewYear/month >= today).
- header: row space-between: navButton (padding xs) + monthLabel (heading3 deepGreen) + navButton.
- weekRow: 7 kolom (Min..Sab) caption muted 600.
- grid: row wrap. cells = blanks (firstWeekday null) + days (1..daysInMonth).
- handleDayPress:
  - future → ignore.
  - jika !startDate || endDate → onChange(tapped, null) (mulai seleksi baru).
  - jika tapped < startDate → onChange(tapped, null).
  - jika span > maxSpanDays → onChange(tapped, null).
  - else onChange(startDate, tapped).
- renderDay: future → dayTextDisabled (border.summary); start/end → dayEndpoint (bg emerald) + dayTextEndpoint (white bold); in-range → dayInRange (bg successSubtle, borderRadius 0) + dayTextInRange (success); else dayText (body primary).
- dayCell: width 100/7%, height 40, center, radius pill.

### 25.8 Perilaku Penting (form/control)
- AppButton: adjustsFontSizeToFit (minScale 0.8) agar label panjang tidak overflow.
- AppTextInput: focus border emerald, error border merah, icon bisa Pressable (toggle) atau decorative.
- AppCard: 4 variant (default/elevated/dark/glass) dengan shadow berbeda.
- SegmentedControl: pill container (border.default) dengan segment selected (card bg + shadow).
- OptionList: radio style dengan hint opsional; min touch target 44.
- RangeCalendar: tap pertama mulai, tap kedua akhir (>= mulai), tap ketiga ulang; future disabled; max span 366 hari.

### 25.9 Mapping ke PWA (`apps/pwa`)
PWA sudah punya elemen serupa: button (CSS .btn), input, card. Yang bisa diselaraskan:
- AppButton variant (primary/secondary/outline/danger) → CSS button variants.
- AppPressable → React web button dengan hover/active.
- AppTextInput (label, error, helper, icon) → PWA input styling.
- AppCard (variant + shadow) → PWA .card/.panel.
- SegmentedControl → PWA .mode-switch / .filters.
- OptionList → PWA skip reason list (radio).
- RangeCalendar → PWA sudah punya RangeCalendar kustom di halaman Statistik Rentang.

### 25.10 Gap PWA vs Mobile
- PWA tidak punya AppButton dengan variant danger/dangerOutline (PWA pakai .btn/.secondary).
- PWA tidak punya AppTextInput dengan icon toggle (PWA input minimal).
- PWA tidak punya AppCard variant (PWA .card/.panel sederhana).
- PWA tidak punya SegmentedControl (PWA pakai .mode-switch).
- PWA tidak punya OptionList (PWA skip reason inline).
- PWA sudah punya RangeCalendar custom (checklist F3-19, F6-06).

---

## 26. Komponen Domain UI (Deep Extraction)

### 26.1 PeriodChip (`components/PeriodChip.tsx`)
- Props: info (PeriodInfoLike|null), compact? (default false), onDark? (default false).
- Jika info null → render null (bukan 0 hari).
- row (flex row, align center, gap sm, flexWrap wrap): jika toleranceChip(info) non-null → StatusBadge (warn→'warning', lock→'offline', label chip.label); jika !compact → Text countdown (caption 600 muted; onDark → white 0.92) = countdownText(info).
- toleranceChip: null jika OPEN jauh / LOCKED (kecuali LOCKED → {label:'Dikunci', tone:'lock'}); warn jika in_tolerance → {label:'Toleransi {period}', tone:'warn'}.
- countdownText: LOCKED → "Periode {period} dikunci"; in_tolerance atau days_to_due≤0 → "Perpanjangan penjemputan: sisa {days_to_lock} hari"; else "Sisa {days_to_due} hari penjemputan".
- Dipakai di ProfileScreen (onDark) dan SetoranScreen.

### 26.2 StatusBadge (`components/ui/StatusBadge.tsx`)
- Props: status (success|pending|offline|syncing|corrected|warning|error), label.
- View pill (paddingHorizontal sm, paddingVertical xs, radius pill, alignSelf flex-start) bg per status + Text (caption 700) color per status.
- Mapping warna: success (successSoft/success), pending (warningSoft/warning), offline (progressTrack/muted), syncing (successSoft/info), corrected (warningSoft/warning), warning (warningSoft/warning), error (errorSoft/error).

### 26.3 SignaturePad (`components/SignaturePad.tsx`)
- Props: onChange(base64, hasContent).
- SignatureScreen (react-native-signature-canvas) di dalam View (radius card, border dashed warm, bg sunken, overflow hidden, height proporsional: min 180, max 320, 30% windowHeight).
- webStyle: hilangkan shadow/border/footer, bg transparent.
- Konfigurasi: penColor #1a1a1a, minWidth 1.5, maxWidth 3.5, dotSize 2.0, backgroundColor transparent, autoClear false, imageType png.
- Callbacks: onOK → strip prefix data-URI → onChange(base64, base64.length>0); onEmpty/onClear → onChange('', false); onEnd → readSignature().
- Tombol "Hapus" (AppPressable, caption 700) → clearSignature.
- WebView offline-first (HTML/JS dibundel lokal di APK).

### 26.4 SyncBanner (`components/ui/SyncBanner.tsx`)
- Props: status (synced|offline|syncing|failed), text?, subtext?, count?, onPress?, style?.
- statusConfig: synced (cloud-check-outline, deepGreen, mutedSand, "Semua data tersinkronisasi"), offline (cloud-sync-outline, deepGreen, mutedSand, "Data tersimpan di perangkat"), syncing (sync, info, successSoft, "Menyinkronkan data..."), failed (alert-circle-outline, error, errorSoft, "Data belum tersinkronisasi").
- displayText: text || (count>0 && status!=='synced' ? "{count} data belum tersinkronisasi" : defaultText).
- content: View row (minHeight 48, paddingVertical sm, paddingHorizontal md, radius lg, gap sm): icon 24 + content (flex 1: text body 14 700 + subtext caption 0.8 opacity) + chevron-right (jika onPress).
- Jika onPress: dibungkus TouchableOpacity (activeOpacity 0.8); else View.

### 26.5 KeuanganHistorySheet (`components/KeuanganHistorySheet.tsx`)
- Props: visible, period (PeriodValue), onPeriodChange, items, loading, error, downloadingId, downloadError, onDownload, onRetry, onClose.
- Modal transparent slide, statusBarTranslucent, onRequestClose onClose.
- backdrop (flex 1, bg rgba(0,0,0,0.45), justify end).
- sheet (maxHeight 80%, bg page, borderTopRadius 24, padding lg, gap md, paddingBottom max(insets.bottom, md)):
  - heading: "Riwayat Berita Acara" (heading3) + subtitle "Unduh BA final ranting yang sudah Anda tandatangani." (caption muted).
  - periodRow (row, space-between, paddingVertical xs, border top/bottom warm): chevron-left (AppPressable 48×48, emerald) → shiftPeriod -1; periodLabel (heading3 deepGreen) "{formatPeriod(period)}"; chevron-right (disabled jika periodIdx >= currentIdx).
  - downloadError (body error) jika ada.
  - ScrollView (flexShrink 1): loading → ActivityIndicator + "Memuat riwayat berita acara…"; error → teks merah; empty → "Belum ada BA final periode {period}. BA yang sudah Anda tandatangani akan muncul di sini."; else items.map → AppButton "Unduh BA {period} - {officer_name}" (download icon, outline, fullWidth, disabled downloadingId!==null, loading downloadingId===id) → onDownload(item.id).
  - error && !loading: "Coba muat ulang" (outline) → onRetry.
  - "Tutup" (secondary, disabled downloadingId!==null) → onClose.
- currentJakartaPeriod(): Asia/Jakarta (UTC+7) tanpa DST.
- shiftPeriod: periodIndex (year*12 + month-1) ± delta.

### 26.6 Perilaku Penting (komponen ini)
- PeriodChip: null jika info null (offline/belum muat); toleransi → chip kuning; dikunci → chip abu; countdown teks.
- StatusBadge: 7 status dengan warna konsisten (success/pending/offline/syncing/corrected/warning/error).
- SignaturePad: WebView offline-first (HTML/JS dibundel), tinggi proporsional 30% (180-320), PNG murni ≤50KB, kurva Bézier kubik.
- SyncBanner: 4 status (synced/offline/syncing/failed) dengan icon/color/text default; clickable jika onPress.
- KeuanganHistorySheet: navigasi periode ‹ › (batas current period), unduh per item, retry jika error.

### 26.7 Mapping ke PWA (`apps/pwa`)
- PeriodChip → PWA period info (PWA belum punya chip toleransi; bisa ditambah).
- StatusBadge → PWA badge (PWA punya .badge dengan variant good/warn/soft).
- SignaturePad → PWA tidak punya (web canvas bisa digunakan, tapi PWA BA via mockup gateway).
- SyncBanner → PWA sync-bar (PWA punya .sync-bar; bisa diselaraskan).
- KeuanganHistorySheet → PWA BA history (mockup gateway).

### 26.8 Gap PWA vs Mobile
- PWA tidak menampilkan PeriodChip (toleransi/countdown).
- PWA StatusBadge lebih sederhana (3 variant vs 7).
- PWA tidak punya SignaturePad (web canvas berbeda).
- PWA SyncBanner (sync-bar) lebih sederhana.
- PWA tidak punya KeuanganHistorySheet (PWA BA via mockup gateway).

---

## 27. Workflow Implementasi & Checklist

Bagian ini adalah daftar kerja resmi untuk menyelaraskan PWA (`apps/pwa`) dengan blueprint mobile di atas, sekaligus dipantau oleh auditor `scripts/audit-mobile-pwa.mjs`.

### 27.1 Cara Kerja (alur sederhana)

1. **Ambil item paling atas** pada fase yang sedang dikerjakan (`[ ]`).
2. **Kerjakan di `apps/pwa`** mengikuti bagian blueprint yang dirujuk pada fase tersebut.
3. **Jalankan auditor bukti otomatis**:
   ```bash
   node scripts/audit-mobile-pwa.mjs --phase F0
   ```
   Auditor memeriksa file/kode PWA untuk bukti tiap item. Hasil bukti otomatis: `lengkap`, `sebagian`, atau `tidak-ada`.
4. **Agen menilai hasilnya (semi-otomatis)**. Agen membuka laporan audit, mencocokkan bukti otomatis dengan kolom "Kriteria selesai", lalu menulis penilaian di `docs/audit/mobile-pwa-audit-verdicts.json`:
   - `lulus` — bukti lengkap dan sesuai kriteria/alur mobile.
   - `perlu-perbaikan` — sudah ada sebagian, tapi ada yang kurang/salah.
   - `belum` — belum dikerjakan atau belum sesuai.
   - `belum-ditinjau` — bawaan untuk item yang belum dinilai agen.
   - `ditunda` — disetujui pemilik untuk ditunda; item ditandai `[~]` di tabel dan tidak memblokir gerbang fase.
5. **Centang item di tabel** (`[ ]` → `[x]`) **hanya jika** bukti otomatis `lengkap` DAN verdict agen `lulus`. Auditor akan memberi peringatan bila centang dokumen tidak sinkron dengan bukti/verdict. Gunakan `[~]` hanya untuk item yang ditunda dengan keputusan tercatat.
6. **Gerbang fase**: jalankan
   ```bash
   node scripts/audit-mobile-pwa.mjs --strict --phase F0
   ```
   Exit code `1` bila masih ada item fase itu yang belum selesai penuh (centang + bukti lengkap + verdict lulus). Cocok untuk CI.

Perintah auditor lain:

| Perintah | Fungsi |
|---|---|
| `node scripts/audit-mobile-pwa.mjs` | Audit semua item, cetak ringkasan + tabel status + bukti item yang belum lulus |
| `node scripts/audit-mobile-pwa.mjs --phase F1` | Fokus satu fase (`--id F1-01` untuk satu item) |
| `node scripts/audit-mobile-pwa.mjs --write` | Tulis laporan lengkap ke `docs/audit/mobile-pwa-audit-terbaru.md` |
| `node scripts/audit-mobile-pwa.mjs --json` | Keluaran JSON untuk diproses mesin |
| `node scripts/audit-mobile-pwa.mjs --init-verdicts` | Buat/perbarui kerangka verdict agen (verdict lama dipertahankan) |
| `node scripts/audit-mobile-pwa.mjs --strict` | Gagal (exit 1) bila ada item terpilih yang belum selesai penuh |
| `pnpm audit:mobile-pwa` | Alias dari skrip di atas |

Format `docs/audit/mobile-pwa-audit-verdicts.json`:

```json
{
  "F0-01": {
    "verdict": "lulus",
    "catatan": "Token warna sudah dipakai konsisten di styles.css",
    "ditinjau": "2026-12-18",
    "oleh": "agen"
  }
}
```

### 27.2 Fase Implementasi

| Fase | Tujuan | Rujukan blueprint |
|---|---|---|
| **F0 — Fondasi** | Token desain (warna, spacing, radius, tipografi, shadow) dan header aplikasi | §1, §23.2 |
| **F1 — Navigasi & perilaku lintas layar** | FloatingTabBar + FAB Scan, tab per peran, auto-sync foreground, push→Setoran, update notice | §2, §5, §23 |
| **F2 — Autentikasi** | Login bergaya hero + segmented, OTP 6 kotak + countdown, versi aplikasi | §19 |
| **F3 — Layar petugas** | Dashboard, Tugas, TaskDetail, Collection, Scan, RangeStats | §8, §9, §10, §17, §18, §20 |
| **F4 — Riwayat** | Riwayat 3 tab + swipe, kartu item, detail penjemputan, koreksi, kegagalan, offline | §11, §21, §22.8–22.11 |
| **F5 — Layar peran lain** | Profil, Setoran, Persetujuan, Keuangan, Rekap | §12, §13, §14, §15, §16 |
| **F6 — Komponen & modal reusable** | AppButton, AppTextInput, AppCard, SegmentedControl, OptionList, RangeCalendar, PeriodChip, StatusBadge, SyncStatusModal/IssuesSheet, SyncBanner, SkipReasonSheet, PasswordSheet, SignaturePad | §22, §24, §25, §26 |

### 27.3 Checklist F0 — Fondasi

| ID | Checklist | Kriteria selesai (bukti) | Status |
|---|---|---|---|
| F0-01 | Token warna mobile di CSS variables | `:root` di `styles.css` memuat variabel warna brand/surface/text/border/status; memuat hex brand `#2C473E` dan page `#F4F1EA` | [x] |
| F0-02 | Token spacing | Variabel skala spacing xs=4, sm=8, md=16, lg=24, xl=32, xxl=48 (minimal `--space-xs` s/d `--space-xxl`) | [x] |
| F0-03 | Token radius | Variabel radius sm=8, md=12, lg=16, card=20, panel=24, hero=32, pill=999 (minimal `--radius-sm` dan `--radius-pill`) | [x] |
| F0-04 | Token tipografi | Skala display/heading/body/label/caption/button dengan fontWeight & letterSpacing button 0.5 | [x] |
| F0-05 | Token shadow & ukuran komponen | Variabel shadow soft/medium/strong + ukuran tinggi tombol/field/tab/touch target | [x] |
| F0-06 | Header stack/auth + bar periode basi | Header stack/auth konsisten (AppHeader utama dihapus 2026-12-19 karena tombolnya sudah digantikan hero/Profil sehingga layar petugas langsung dimulai dari hero hijau); bar peringatan "Periode dari penyimpanan — menyinkronkan…" tampil saat periode dari cache | [x] |

### 27.4 Checklist F1 — Navigasi & Perilaku Lintas Layar

| ID | Checklist | Kriteria selesai (bukti) | Status |
|---|---|---|---|
| F1-01 | FloatingTabBar pil mengambang + FAB Scan emerald | Bottom nav bergaya pil putih mengambang; tombol Scan di tengah menjadi FAB emerald terangkat dengan label; safe-area bawah tertangani | [x] |
| F1-02 | Tab per peran & label mengikuti blueprint | Rute per peran PETUGAS/STAF_PENGUMPULAN/STAF_KEUANGAN/ADMIN; label tab Setujui, Laporan, Rekap; ikon tab terpusat di peta ikon (padanan Material) | [x] |
| F1-03 | Auto-sync saat aplikasi kembali foreground | Listener `visibilitychange` (dan event `online`) memicu sinkronisasi saat app terlihat kembali — sudah ada di PWA, pastikan tetap berjalan | [x] |
| F1-04 | Push notification membuka layar terkait | Web Push Batch 12: backend menyimpan langganan browser per akun (`web_push_subscriptions`, migrasi `0038`, endpoint `/v1/mobile/web-push/config` + `/subscriptions`, VAPID opsional via env), mengirim ke FCM Android + semua langganan browser, dan memangkas langganan mati 404/410. Service worker menangani `push`/`notificationclick`; kartu "Notifikasi Perangkat" di Profil (semua 5 peran) mendeteksi Safari iOS tab vs Layar Utama, mengaktifkan/mematikan, melepas saat logout; klik notifikasi diarahkan sesuai jenis + penjaga peran + `recipient_user_id` | [x] |
| F1-05 | Update notice melayang di atas semua layar | Notice pembaruan PWA tampil global di atas layar, punya penjaga tulisan tertunda (`hasPendingWrites`) — sudah ada, pertahankan saat redesign | [x] |

### 27.5 Checklist F2 — Autentikasi (Login & OTP)

| ID | Checklist | Kriteria selesai (bukti) | Status |
|---|---|---|---|
| F2-01 | Login latar polos + logo berwarna + tagline | Area atas login memakai logo berwarna (logo.svg) di atas latar polos dengan teks hitam dan tagline "Lembaga Amil Zakat / Infak dan Sedekah Nahdlatul Ulama"; hero hijau dan kartu tumpuk dihapus 2026-12-19 | [x] |
| F2-02 | SegmentedControl masuk + toggle sandi + banner error | Pilihan Kata Sandi/OTP berbentuk segmented pill; input sandi punya tombol lihat/sembunyikan; error tampil sebagai banner | [x] |
| F2-03 | OTP 6 kotak + auto-verify + paste + backspace + countdown 5 menit | Enam kotak input OTP, auto verifikasi saat 6 digit, dukungan paste, backspace memindah fokus, countdown 300 detik, tombol kirim ulang setelah kedaluwarsa | [x] |
| F2-04 | Teks versi aplikasi di login | Halaman login menampilkan versi aplikasi | [x] |

### 27.6 Checklist F3 — Layar Petugas

| ID | Checklist | Kriteria selesai (bukti) | Status |
|---|---|---|---|
| F3-01 | Beranda hero gradient + sapaan + avatar | Header Beranda bergradien hero berisi sapaan "Assalamu'alaikum, {nama}", tanggal Indonesia, avatar/inisial, dan tombol ikon sinkronisasi | [x] |
| F3-02 | Banner periode menunggu tanda tangan | Banner peringatan di Beranda saat ada BA menunggu TTD periode tampilan; menekan banner membuka Setoran | [x] |
| F3-03 | Kartu utama ringkasan + meta sinkron | Kartu utama dengan segmented Hari Ini/Minggu Ini, nilai total besar, chip jumlah penjemputan, dan baris meta status sinkron | [x] |
| F3-04 | Kartu bulanan gradient + ring progress SVG | Kartu bulanan bergradien berisi label bulan, nominal, subteks aktif/selesai, dan ring progress SVG (74×74) persen tugas | [x] |
| F3-05 | Banner error dengan coba lagi + pull-to-refresh | Error ringkasan menampilkan aksi coba lagi; daftar Beranda bisa ditarik untuk refresh | [x] |
| F3-06 | Dua baris rekap (Setoran & TTD, Rekap lengkap) | Dua baris kartu dengan ikon + judul + subjudul menuju Setoran dan RangeStats | [x] |
| F3-07 | Header Tugas bergradien + badge sinkron + search bar | Header gradient dengan judul/subjudul, ikon sinkronisasi berbadge jumlah masalah, dan search bar bergaya mobile | [x] |
| F3-08 | Kartu TaskItem lengkap | Kartu tugas memuat nama pemilik, alamat, status badge, chip QR bisa disalin, chip periode, info penjemputan terakhir, dan badge Terlewat | [x] |
| F3-09 | Empty state terstruktur + infinite scroll | Empty state berikon lingkaran dengan judul "Semua tugas selesai" dan subteks; daftar memuat halaman berikutnya saat mendekati bawah | [x] |
| F3-10 | Komponen KalengInfoCard reusable | Satu komponen/struktur kartu info kaleng (QR, pemilik, HP, alamat, periode, penjemputan terakhir) dipakai ulang di TaskDetail, hasil Scan, dan detail riwayat | [x] |
| F3-11 | TaskDetail: aksi per jenis tugas + status usulan | Detail tugas menampilkan status usulan; tugas kunjungan punya 4 aksi (Kaleng Isi, Kosong, Dikembalikan, Tidak Dikunjungi); tugas biasa punya Tidak Dijemput dan Lanjutkan; alasan tidak dijemput lewat sheet | [x] |
| F3-12 | ScanOverlay: bingkai sudut + header + tombol manual/gambar | Layar scan memakai overlay gelap, bingkai dengan 4 sudut, teks status dinamis, tombol Tempel Kode dan Pilih Gambar QR | [x] |
| F3-13 | ScanResultCard: hasil QR dan aksi bercabang | Setelah QR terdeteksi tampil kartu "QR Code Terdeteksi!" + KalengInfoCard; aksi bercabang sesuai kunjungan/non-kunjungan | [x] |
| F3-14 | Pesan error kode QR | Kode QR_INVALID, CAN_NOT_FOUND, CAN_RETURNED, QR_NOT_ASSIGNED, QR_ALREADY_SUBMITTED, QR_WRONG_PERIOD, QR_PERIOD_CLOSED, NETWORK_ERROR dipetakan ke pesan Indonesia yang jelas | [x] |
| F3-15 | Izin kamera terstruktur + getaran umpan balik | Status izin kamera (memeriksa/izin ditolak/diblokir) punya tampilan & tombol aksi; umpan balik getaran saat scan sukses/gagal (jika perangkat mendukung) | [x] |
| F3-16 | Form penjemputan menampilkan detail kaleng lengkap | Form input penjemputan menampilkan QR, pemilik, nomor HP, alamat, dan penjemputan terakhir — bukan hanya di panel info online | [x] |
| F3-17 | Modal konfirmasi kondisi fisik (segmented) | Sebelum simpan, modal konfirmasi menampilkan pilihan kondisi fisik berbentuk segmented (Aktif/Baik, Rusak, Hilang) dan tombol Batal/Konfirmasi | [x] |
| F3-18 | Tampilan sukses terpisah | Setelah simpan tampil layar/panel sukses berisi ringkasan (QR, pemilik, hasil/nominal) dan tombol Kembali ke Beranda | [x] |
| F3-19 | RangeStats: preset chips + kalender rentang kustom | Empat preset (Hari ini, 7 hari, Bulan ini, Bulan lalu) dan kalender rentang kustom (tanggal masa depan nonaktif, maksimal 366 hari) | [x] |
| F3-20 | RangeStats: grid 4 StatBlock + total infak + periode tercakup | Empat blok statistik berikon (dijemput, kosong, selesai, tidak dijemput), total infak rentang, dan daftar periode tugas yang tercakup | [x] |

### 27.7 Checklist F4 — Riwayat

| ID | Checklist | Kriteria selesai (bukti) | Status |
|---|---|---|---|
| F4-01 | Header Riwayat bergradien + kartu ringkasan aktivitas | Header gradient "Riwayat Tugas" + subjudul dan kartu ringkasan jumlah aktivitas periode tampilan | [x] |
| F4-02 | Tiga tab filter dengan jumlah (Dijemput/Gagal/Tindakan) | Tab Dijemput, Gagal (Tidak Dijemput), Tindakan (Kunjungan) dengan count dan empty state masing-masing | [x] |
| F4-03 | Swipe kiri/kanan pindah tab filter | Gestur geser horizontal berpindah tab tanpa melingkar dari ujung ke ujung | [x] |
| F4-04 | Kartu HistoryItem lengkap | Item riwayat memuat tanggal, QR, pemilik, RT/RW, dukuh/alamat, chip kondisi (Kosong/Rusak/Hilang), ikon status sinkron, dan tombol Detail Gagal bila gagal | [x] |
| F4-05 | Kartu Tidak Dijemput + tombol Jemput Sekarang | Daftar tidak dijemput menampilkan pemilik, QR, alasan, dan tombol "Jemput Sekarang" untuk membuka kembali tugas | [x] |
| F4-06 | Item kunjungan: badge hasil + Koreksi ke Berisi | Item kunjungan menampilkan badge hasil (outcome), deskripsi, tanggal kunjungan, dan tombol "Koreksi ke Berisi" untuk kunjungan KOSONG | [x] |
| F4-07 | Layar Detail Penjemputan terpisah | Detail penjemputan memakai KalengInfoCard + nominal diterima + waktu penjemputan + tombol Koreksi | [x] |
| F4-08 | Modal koreksi nominal + alasan minimal 5 karakter | Koreksi nominal menampilkan modal/form dengan nominal baru dan alasan (minimal 5 karakter) sebelum kirim | [x] |
| F4-09 | Modal kegagalan kirim & koreksi ditolak | Detail gagal kirim punya aksi Kirim Ulang; daftar koreksi ditolak server bisa dibuka dan dihapus catatannya | [x] |
| F4-10 | Cache offline kunjungan + muat bertahap | Riwayat kunjungan offline digabung dengan antrean lokal dan daftar memuat data berikutnya secara bertahap | [x] |

### 27.8 Checklist F5 — Layar Peran Lain

| ID | Checklist | Kriteria selesai (bukti) | Status |
|---|---|---|---|
| F5-01 | Profil: header gradient + avatar + PeriodChip | Header profil bergradien dengan avatar/inisial besar, nama, peran, dan PeriodChip toleransi/sisa hari | [x] |
| F5-02 | Profil: kartu Informasi akun berikon | Kartu informasi akun berisi nama lengkap, nomor handphone, nama ranting, dan peran dengan ikon per baris | [x] |
| F5-03 | Profil: Berita Acara untuk ADMIN_KECAMATAN/Staf Keuangan; tautan untuk ADMIN_RANTING | Bagian Berita Acara di Profil untuk ADMIN_KECAMATAN dan STAF_KEUANGAN: daftar BA periode berjalan, status final, tombol Generate PDF dan Unduh PDF. ADMIN_RANTING hanya melihat tautan ke tab Rekap (mengikuti mobile Batch 7) | [x] |
| F5-04 | Profil: keamanan biometrik (WebAuthn/passkey) | Bagian biometrik memakai WebAuthn/passkey (atau keputusan tertulis bahwa fitur ini tidak berlaku di web) | [x] |
| F5-05 | Profil: security notice, Danger Area, versi & cek pembaruan | Security notice, area lipat berisi Selesai Periode + Keluar Akun, serta baris versi dengan Cek Pembaruan | [x] |
| F5-06 | Setoran: PeriodChip + kartu submission berstatus | Layar Setoran Saya menampilkan PeriodChip, kartu submission (periode, total, jumlah kaleng, status badge PPK/Bendahara) | [x] |
| F5-07 | Setoran: baca draf BA lewat sheet | Draf Berita Acara dibuka dalam lembar preview (judul, nomor, periode, tabel, pernyataan) tanpa meninggalkan Setoran | [x] |
| F5-08 | Setoran: tanda tangan berisi BA + kanvas + persetujuan + ≤50KB | Form tanda tangan menampilkan isi BA, kanvas, checkbox persetujuan, batas PNG 50 KB, dan tombol kirim nonaktif sampai lengkap | [x] |
| F5-09 | Setoran: riwayat BA + unduh per periode | Daftar BA final lintas periode dengan tombol unduh/preview PDF per item | [x] |
| F5-10 | Persetujuan: kartu ringkasan + pengingat tenggat | Ringkasan draf (menunggu/eskalasi/disetujui), PPK final, tugas aktif, serta teks tenggat/toleransi periode | [x] |
| F5-11 | Persetujuan: daftar draf + status badge + Setujui | Kartu draf berisi ranting, status badge (PENDING/ESCALATED/APPROVED), jumlah kaleng, periode, dan tombol Setujui | [x] |
| F5-12 | Keuangan: rute/tab Laporan + kartu rekap | Peran STAF_KEUANGAN punya halaman Laporan dengan kartu rekap (draft menunggu + total nilai) | [x] |
| F5-13 | Keuangan: pratinjau + countersign + riwayat per periode | Antrean BA membuka pratinjau, menandatangani sebagai bendahara, dan riwayat BA dapat ditelusuri per periode | [x] |
| F5-14 | Rekap: dua kartu MWC + daftar ranting + flags | ADMIN_KECAMATAN melihat Perolehan Ranting, Perolehan Program MWC, daftar ranting dengan status badge dan flags | [x] |
| F5-15 | Rekap: ADMIN_RANTING — ringkasan, setoran PPK, force/buka kembali, BA ranting | ADMIN_RANTING melihat kartu Ringkasan Ranting, daftar setoran PPK dengan Baca BA dan Unduh PDF, tombol Force finalize (PPK_SIGNED + needs_force) dan Buka kembali (FINAL) lewat lembar alasan (min 5/10 karakter, pesan server apa adanya), serta Berita Acara Ranting; tanpa arahan ke web dashboard | [x] |

### 27.9 Checklist F6 — Komponen & Modal Reusable

| ID | Checklist | Kriteria selesai (bukti) | Status |
|---|---|---|---|
| F6-01 | AppButton: primary/secondary/outline/danger/dangerOutline | Gaya tombol memiliki varian primary, secondary, outline, danger, dangerOutline, dan state disabled/loading | [x] |
| F6-02 | AppTextInput: label/error/helper/ikon | Input reusable mendukung label, pesan error, helper text, ikon (termasuk tombol toggle sandi) | [x] |
| F6-03 | AppCard: varian default/elevated/dark/glass | Kartu memiliki varian dan bayangan bertingkat (default, elevated, dark, glass) | [x] |
| F6-04 | SegmentedControl pil | Kontrol segmen berbentuk pil dengan segmen aktif berbayangan, dipakai di Dashboard/Login/Konfirmasi | [x] |
| F6-05 | OptionList radio target sentuh ≥44px | Daftar opsi radio dengan hint opsional dan tinggi minimal 44px (mis. alasan tidak dijemput/kondisi) | [x] |
| F6-06 | RangeCalendar kustom | Kalender rentang kustom: navigasi bulan, tanggal masa depan nonaktif, rentang awal–akhir, maksimal 366 hari | [x] |
| F6-07 | PeriodChip toleransi & countdown | Chip periode menampilkan status toleransi/dikunci dan teks sisa hari penjemputan | [x] |
| F6-08 | StatusBadge 7 nada | Badge status mendukung success, pending, offline, syncing, corrected, warning, error | [x] |
| F6-09 | SyncStatusModal + SyncIssuesSheet | Modal triase (menunggu/perlu diperiksa) dan bottom sheet daftar masalah sinkronisasi dengan aksi kirim/buang | [x] |
| F6-10 | SyncBanner 4 status | Banner sinkronisasi untuk status synced/offline/syncing/failed dengan ikon, teks, subteks, dan aksi klik | [x] |
| F6-11 | SkipReasonSheet 4 alasan + catatan | Sheet alasan tidak dijemput berisi 4 opsi baku (pemilik tidak di tempat, menolak, akses sulit, lain-lain) + catatan maksimal 255 karakter | [x] |
| F6-12 | PasswordSheet 4 langkah OTP | Sheet ubah/buat kata sandi: kirim OTP → masukkan OTP → sandi baru → ulangi sandi, dengan validasi kecocokan | [x] |
| F6-13 | SignaturePad reusable 50KB + consent | Komponen tanda tangan kanvas reusable dengan batas PNG 50KB dan checkbox persetujuan | [x] |
| F6-14 | Jaring pengaman layar (ScreenBoundary/PageBoundary) | Kesalahan render di dalam layar tidak mematikan aplikasi. Mobile: tiap layar dibungkus ScreenBoundary (tab bar/header tetap terlihat) plus satu di akar aplikasi; panel "Halaman ini gagal dimuat" + tombol "Coba lagi". PWA: PageBoundary mengganti isi halaman dengan panel yang sama + tombol "Muat ulang"; navigasi tetap terlihat | [x] |

### 27.10 Konfigurasi Cek Otomatis Auditor

Blok di bawah dibaca oleh `scripts/audit-mobile-pwa.mjs`. Jangan ubah formatnya; tambahkan item baru di tabel dan di blok ini dengan ID yang sama. Setiap item dapat berupa array cek statis (`file` path relatif atau pola `*`, `match` regex case-insensitive) atau objek `{ "statis": [...], "runtime": ["nama-alur"], "gerbang_manusia": true, "catatan_gerbang": "..." }`. Bukti `statis` dicocokkan dari pola teks; bukti `runtime` dibaca dari laporan JSON Playwright di `apps/pwa/test-results/playwright-report.json` berdasarkan tag `[nama-alur]` pada judul tes. Item bertanda `gerbang_manusia` wajib punya verdict `oleh: "manusia"` karena hanya dapat dibuktikan di perangkat nyata (push, Layar Utama, mode standalone, pilot).

<!-- MOBILE-PWA-CHECKLIST-CONFIG
{
  "F0-01": [
    { "file": "apps/pwa/src/styles.css", "match": "#2c473e" },
    { "file": "apps/pwa/src/styles.css", "match": "#f4f1ea" }
  ],
  "F0-02": [
    { "file": "apps/pwa/src/styles.css", "match": "--space-xs" },
    { "file": "apps/pwa/src/styles.css", "match": "--space-xxl" }
  ],
  "F0-03": [
    { "file": "apps/pwa/src/styles.css", "match": "--radius-sm" },
    { "file": "apps/pwa/src/styles.css", "match": "--radius-pill" }
  ],
  "F0-04": [
    { "file": "apps/pwa/src/styles.css", "match": "--text-display|--type-display" },
    { "file": "apps/pwa/src/styles.css", "match": "--text-button|--type-button" }
  ],
  "F0-05": [
    { "file": "apps/pwa/src/styles.css", "match": "--shadow-soft|--shadow-medium|--shadow-strong" },
    { "file": "apps/pwa/src/styles.css", "match": "--button-height|--field-height|--touch-target|--tab-height" }
  ],
  "F0-06": [
    { "file": "apps/pwa/src/app-header.tsx", "match": "export function StalePeriodBar" },
    { "file": "apps/pwa/src/app-header.tsx", "match": "export function StackHeader" },
    { "file": "apps/pwa/src/app-header.tsx", "match": "export function AuthHeader" },
    { "file": "apps/pwa/src/app-header.tsx", "match": "Periode dari penyimpanan|stale-period-bar" },
    { "file": "apps/pwa/src/main.tsx", "match": "stalePeriod" }
  ],
  "F1-01": [
    { "file": "apps/pwa/src/styles.css", "match": "scan-fab|tab-fab|floating-tab" },
    { "file": "apps/pwa/src/main.tsx", "match": "scan-fab|tab-fab|floating-tab" }
  ],
  "F1-02": [
    { "file": "apps/pwa/src/navigation.ts", "match": "STAF_PENGUMPULAN" },
    { "file": "apps/pwa/src/navigation.ts", "match": "laporan" },
    { "file": "apps/pwa/src/main.tsx", "match": "TAB_ICONS|iconPaths|ICONS" }
  ],
  "F1-03": {
    "statis": [
      { "file": "apps/pwa/src/main.tsx", "match": "visibilitychange" },
      { "file": "apps/pwa/src/main.tsx", "match": "addEventListener\\('online'" }
    ],
    "runtime": ["antrean-offline-online"]
  },
  "F1-04": {
    "gerbang_manusia": true,
    "catatan_gerbang": "Push nyata, Layar Utama, mode standalone, dan pilot hanya dapat dibuktikan di iPhone fisik.",
    "statis": [
      { "file": "apps/pwa/src/service-worker.js", "match": "addEventListener\\('push'" },
      { "file": "apps/pwa/src/service-worker.js", "match": "addEventListener\\('notificationclick'" },
      { "file": "apps/pwa/src/push.ts", "match": "applicationServerKey|pushManager" },
      { "file": "apps/pwa/src/account-profile.tsx", "match": "Notifikasi Perangkat" },
      { "file": "apps/pwa/src/main.tsx", "match": "releasePushSubscription|NOTIFICATION_OPEN" },
      { "file": "apps/backend/src/routes/mobile/roles.ts", "match": "web-push/subscriptions" }
    ],
    "runtime": []
  },
  "F1-05": [
    { "file": "apps/pwa/src/main.tsx", "match": "UpdateNotice" },
    { "file": "apps/pwa/src/pwa-controls.tsx", "match": "hasPendingWrites" }
  ],
  "F2-01": {
    "statis": [
      { "file": "apps/pwa/src/auth.tsx", "match": "Lembaga Amil Zakat|Infak dan Sedekah" },
      { "file": "apps/pwa/src/styles.css", "match": "login-hero" }
    ],
    "runtime": ["login-sukses"]
  },
  "F2-02": {
    "statis": [
      { "file": "apps/pwa/src/auth.tsx", "match": "mode-switch" },
      { "file": "apps/pwa/src/auth.tsx", "match": "showPassword|eye-off|toggle.*sandi" },
      { "file": "apps/pwa/src/auth.tsx", "match": "role=\"alert\"" }
    ],
    "runtime": ["login-sukses", "login-gagal"]
  },
  "F2-03": [
    { "file": "apps/pwa/src/auth.tsx", "match": "otp-cell|otp-box|otp-row|digits.map" },
    { "file": "apps/pwa/src/auth.tsx", "match": "onPaste" },
    { "file": "apps/pwa/src/auth.tsx", "match": "countdown" }
  ],
  "F2-04": {
    "statis": [
      { "file": "apps/pwa/src/auth.tsx", "match": "Versi|APP_VERSION" }
    ],
    "runtime": ["login-sukses"]
  },
  "F3-01": {
    "statis": [
      { "file": "apps/pwa/src/dashboard.tsx", "match": "Assalamu|assalamu" },
      { "file": "apps/pwa/src/styles.css", "match": "dashboard-hero|hero-gradient" }
    ],
    "runtime": ["login-sukses"]
  },
  "F3-02": [
    { "file": "apps/pwa/src/dashboard.tsx", "match": "PeriodReminders" },
    { "file": "apps/pwa/src/styles.css", "match": "period-banner" },
    { "file": "apps/pwa/src/field-information.tsx", "match": "menunggu tanda tangan" }
  ],
  "F3-03": [
    { "file": "apps/pwa/src/dashboard.tsx", "match": "dashboard-total" },
    { "file": "apps/pwa/src/styles.css", "match": "dashboard-total" },
    { "file": "apps/pwa/src/dashboard.tsx", "match": "penjemputan terkonfirmasi" }
  ],
  "F3-04": [
    { "file": "apps/pwa/src/dashboard.tsx", "match": "RingProgress|strokeDasharray|stroke-dasharray" },
    { "file": "apps/pwa/src/styles.css", "match": "ring-progress|ring-track" }
  ],
  "F3-05": [
    { "file": "apps/pwa/src/dashboard.tsx", "match": "Coba lagi" },
    { "file": "apps/pwa/src/dashboard.tsx", "match": "PullRefresh|pull-refresh|touchstart|pointerdown" }
  ],
  "F3-06": [
    { "file": "apps/pwa/src/dashboard.tsx", "match": "dashboard-links" },
    { "file": "apps/pwa/src/styles.css", "match": "rekap-row|dashboard-row|dashboard-link-card" }
  ],
  "F3-07": {
    "statis": [
      { "file": "apps/pwa/src/main.tsx", "match": "task-list-controls" },
      { "file": "apps/pwa/src/styles.css", "match": "tasks-hero|task-header-gradient" },
      { "file": "apps/pwa/src/main.tsx", "match": "totalSync|sync-badge|syncBadge" }
    ],
    "runtime": ["daftar-tugas"]
  },
  "F3-08": {
    "statis": [
      { "file": "apps/pwa/src/main.tsx", "match": "task-item" },
      { "file": "apps/pwa/src/main.tsx", "match": "Penjemputan terakhir|last_collection|lastCollection" },
      { "file": "apps/pwa/src/main.tsx", "match": "period-chip|periodChip" },
      { "file": "apps/pwa/src/main.tsx", "match": "Terlewat|uncollectedBadge" }
    ],
    "runtime": ["daftar-tugas"]
  },
  "F3-09": [
    { "file": "apps/pwa/src/main.tsx", "match": "Semua tugas selesai" },
    { "file": "apps/pwa/src/main.tsx", "match": "IntersectionObserver|onEndReached|Muat tugas" },
    { "file": "apps/pwa/src/main.tsx", "match": "className=\"empty\"" }
  ],
  "F3-10": [
    { "file": "apps/pwa/src/*.tsx", "match": "export function KalengInfoCard" },
    { "file": "apps/pwa/src/field-information.tsx", "match": "Penjemputan terakhir" }
  ],
  "F3-11": {
    "statis": [
      { "file": "apps/pwa/src/field-tasks.tsx", "match": "TaskInformation" },
      { "file": "apps/pwa/src/field-tasks.tsx", "match": "Kunjungan kaleng" },
      { "file": "apps/pwa/src/field-tasks.tsx", "match": "SkipReasonSheet|bottom-sheet" },
      { "file": "apps/pwa/src/field-tasks.tsx", "match": "Tidak Dikunjungi" }
    ],
    "runtime": ["detail-tugas"]
  },
  "F3-12": [
    { "file": "apps/pwa/src/scanner.tsx", "match": "camera-frame" },
    { "file": "apps/pwa/src/scanner.tsx", "match": "corner|bracket" },
    { "file": "apps/pwa/src/scanner.tsx", "match": "type=\"file\"" },
    { "file": "apps/pwa/src/styles.css", "match": "scan-overlay|corner-bracket" }
  ],
  "F3-13": [
    { "file": "apps/pwa/src/*.tsx", "match": "QR Code Terdeteksi|ScanResultCard" },
    { "file": "apps/pwa/src/main.tsx", "match": "openTask" }
  ],
  "F3-14": [
    { "file": "apps/pwa/src/*.tsx", "match": "QR_ALREADY_SUBMITTED|QR_WRONG_PERIOD|QR_INVALID|CAN_RETURNED" },
    { "file": "apps/pwa/src/*.tsx", "match": "QR_NOT_ASSIGNED|QR_PERIOD_CLOSED" }
  ],
  "F3-15": [
    { "file": "apps/pwa/src/scanner.tsx", "match": "getUserMedia" },
    { "file": "apps/pwa/src/scanner.tsx", "match": "NotAllowedError|Izin Kamera|permission" },
    { "file": "apps/pwa/src/*.tsx", "match": "navigator.vibrate" }
  ],
  "F3-16": [
    { "file": "apps/pwa/src/kaleng-info-card.tsx", "match": "Nomor HP" },
    { "file": "apps/pwa/src/main.tsx", "match": "KalengInfoCard" },
    { "file": "apps/pwa/src/field-information.tsx", "match": "Penjemputan terakhir" }
  ],
  "F3-17": [
    { "file": "apps/pwa/src/main.tsx", "match": "confirmEmpty" },
    { "file": "apps/pwa/src/main.tsx", "match": "condition-segment|role=\"radiogroup\"|SegmentedControl" },
    { "file": "apps/pwa/src/styles.css", "match": "condition-segment" }
  ],
  "F3-18": [
    { "file": "apps/pwa/src/main.tsx", "match": "Penjemputan Tersimpan|Hasil Kosong Tersimpan|success-view" },
    { "file": "apps/pwa/src/styles.css", "match": "success-view|success-icon" }
  ],
  "F3-19": [
    { "file": "apps/pwa/src/dashboard.tsx", "match": "rangePresets" },
    { "file": "apps/pwa/src/dashboard.tsx", "match": "RangeCalendar" },
    { "file": "apps/pwa/src/range-calendar.tsx", "match": "calendar-grid" }
  ],
  "F3-20": [
    { "file": "apps/pwa/src/dashboard.tsx", "match": "collected_in_range" },
    { "file": "apps/pwa/src/dashboard.tsx", "match": "nominal_in_range" },
    { "file": "apps/pwa/src/dashboard.tsx", "match": "months_covered" },
    { "file": "apps/pwa/src/styles.css", "match": "stat-grid|stat-block" }
  ],
  "F4-01": [
    { "file": "apps/pwa/src/history.tsx", "match": "Riwayat Tugas" },
    { "file": "apps/pwa/src/history.tsx", "match": "Aktivitas" },
    { "file": "apps/pwa/src/styles.css", "match": "history-hero" }
  ],
  "F4-02": [
    { "file": "apps/pwa/src/history.tsx", "match": "role=\"tab\"" },
    { "file": "apps/pwa/src/history.tsx", "match": "history-switch" },
    { "file": "apps/pwa/src/styles.css", "match": "history-tab" }
  ],
  "F4-03": [
    { "file": "apps/pwa/src/history.tsx", "match": "touchstart|onTouchStart|swipe" }
  ],
  "F4-04": [
    { "file": "apps/pwa/src/history.tsx", "match": "dukuh|formatRtRw" },
    { "file": "apps/pwa/src/history.tsx", "match": "Kosong" },
    { "file": "apps/pwa/src/history.tsx", "match": "Detail Gagal" }
  ],
  "F4-05": [
    { "file": "apps/pwa/src/history.tsx", "match": "reopenable" },
    { "file": "apps/pwa/src/history.tsx", "match": "Jemput Sekarang" }
  ],
  "F4-06": [
    { "file": "apps/pwa/src/history.tsx", "match": "visitOutcomes" },
    { "file": "apps/pwa/src/history.tsx", "match": "Koreksi ke Berisi" }
  ],
  "F4-07": [
    { "file": "apps/pwa/src/*.tsx", "match": "CollectionHistoryDetail|Detail Penjemputan" },
    { "file": "apps/pwa/src/*.tsx", "match": "KalengInfoCard" },
    { "file": "apps/pwa/src/history.tsx", "match": "HistoryCorrectionModal" }
  ],
  "F4-08": [
    { "file": "apps/pwa/src/history.tsx", "match": "note.length < 5|minLength=\\{5\\}" },
    { "file": "apps/pwa/src/history.tsx", "match": "HistoryCorrectionModal|role=\"dialog\"" }
  ],
  "F4-09": [
    { "file": "apps/pwa/src/sync-recovery.tsx", "match": "Coba kirim ulang" },
    { "file": "apps/pwa/src/*.tsx", "match": "Detail Gagal|HistoryFailureModal" },
    { "file": "apps/pwa/src/*.tsx", "match": "Koreksi Ditolak|Hapus Catatan" }
  ],
  "F4-10": [
    { "file": "apps/pwa/src/history.tsx", "match": "mergeFieldHistory" },
    { "file": "apps/pwa/src/storage.ts", "match": "visits\\(" },
    { "file": "apps/pwa/src/history.tsx", "match": "IntersectionObserver|onEndReached" },
    { "file": "apps/pwa/src/history.tsx", "match": "Muat penjemputan lainnya" }
  ],
  "F5-01": [
    { "file": "apps/pwa/src/account-profile.tsx", "match": "Profil" },
    { "file": "apps/pwa/src/account-profile.tsx", "match": "profile-hero|avatar|PeriodChip" },
    { "file": "apps/pwa/src/styles.css", "match": "profile-hero" }
  ],
  "F5-02": [
    { "file": "apps/pwa/src/account-profile.tsx", "match": "full_name" },
    { "file": "apps/pwa/src/account-profile.tsx", "match": "Nomor handphone|user.phone|user.whatsapp" },
    { "file": "apps/pwa/src/account-profile.tsx", "match": "branch_name" }
  ],
  "F5-03": [
    { "file": "apps/pwa/src/account-profile.tsx", "match": "Berita Acara|getBranchSubmissions" },
    { "file": "apps/pwa/src/account-profile.tsx", "match": "tab Rekap" },
    { "file": "apps/pwa/src/office-api.ts", "match": "generateBranchBa|branch.*BaPdf|branch-ba" },
    { "file": "apps/pwa/src/account-api.ts", "match": "getBranchSubmissions|branchSubmissions" }
  ],
  "F5-04": [
    { "file": "apps/pwa/src/*.tsx", "match": "navigator.credentials|webauthn|passkey|biometrik" }
  ],
  "F5-05": [
    { "file": "apps/pwa/src/account-profile.tsx", "match": "Jangan berikan akses|security-notice" },
    { "file": "apps/pwa/src/account-profile.tsx", "match": "Danger Area|advancedVisible" },
    { "file": "apps/pwa/src/account-profile.tsx", "match": "Selesai Periode" },
    { "file": "apps/pwa/src/*.tsx", "match": "Periksa Pembaruan|APP_VERSION" }
  ],
  "F5-06": [
    { "file": "apps/pwa/src/setoran.tsx", "match": "PeriodChip" },
    { "file": "apps/pwa/src/setoran.tsx", "match": "submissionApi.mine" },
    { "file": "apps/pwa/src/setoran.tsx", "match": "PeriodControls" }
  ],
  "F5-07": [
    { "file": "apps/pwa/src/setoran.tsx", "match": "BaDocument" },
    { "file": "apps/pwa/src/*.tsx", "match": "BaPreviewSheet|Draf Berita Acara" }
  ],
  "F5-08": [
    { "file": "apps/pwa/src/signature.tsx", "match": "maxPngBytes" },
    { "file": "apps/pwa/src/signature.tsx", "match": "consent" },
    { "file": "apps/pwa/src/setoran.tsx", "match": "SignatureForm" }
  ],
  "F5-09": [
    { "file": "apps/pwa/src/setoran.tsx", "match": "Riwayat Berita Acara" },
    { "file": "apps/pwa/src/setoran.tsx", "match": "signedHistory" },
    { "file": "apps/pwa/src/setoran.tsx", "match": "preparePdf" },
    { "file": "apps/pwa/src/setoran.tsx", "match": "historyPeriod|shiftPeriod" }
  ],
  "F5-10": [
    { "file": "apps/pwa/src/approvals.tsx", "match": "summary.drafts" },
    { "file": "apps/pwa/src/approvals.tsx", "match": "days_to_lock|days_to_due" }
  ],
  "F5-11": [
    { "file": "apps/pwa/src/approvals.tsx", "match": "Setujui draf" },
    { "file": "apps/pwa/src/approvals.tsx", "match": "draftStatus" }
  ],
  "F5-12": [
    { "file": "apps/pwa/src/navigation.ts", "match": "laporan" },
    { "file": "apps/pwa/src/setoran.tsx", "match": "submissionApi.finance" }
  ],
  "F5-13": [
    { "file": "apps/pwa/src/setoran.tsx", "match": "countersign" },
    { "file": "apps/pwa/src/setoran.tsx", "match": "KeuanganHistorySheet|historyPeriod" }
  ],
  "F5-14": [
    { "file": "apps/pwa/src/admin-recap.tsx", "match": "Perolehan ranting" },
    { "file": "apps/pwa/src/admin-recap.tsx", "match": "Perolehan Program MWC" },
    { "file": "apps/pwa/src/admin-recap.tsx", "match": "flags" }
  ],
  "F5-15": [
    { "file": "apps/pwa/src/admin-recap.tsx", "match": "Ringkasan Ranting" },
    { "file": "apps/pwa/src/admin-recap.tsx", "match": "Force finalize" },
    { "file": "apps/pwa/src/admin-recap.tsx", "match": "Buka kembali" },
    { "file": "apps/pwa/src/admin-recap.tsx", "match": "BranchReports" },
    { "file": "apps/pwa/src/ranting-api.ts", "match": "force-finalize|reopen" },
    { "file": "apps/pwa/server.mjs", "match": "ranting/setoran" },
    { "file": "apps/pwa/server.mjs", "match": "branch/dashboard" }
  ],
  "F6-01": [
    { "file": "apps/pwa/src/styles.css", "match": "danger-outline|dangerOutline" },
    { "file": "apps/pwa/src/styles.css", "match": "secondary" }
  ],
  "F6-02": [
    { "file": "apps/pwa/src/styles.css", "match": "field-error|input-error" },
    { "file": "apps/pwa/src/auth.tsx", "match": "showPassword|otp-cell" }
  ],
  "F6-03": [
    { "file": "apps/pwa/src/styles.css", "match": "panel" },
    { "file": "apps/pwa/src/styles.css", "match": "card-elevated|card-glass|panel-elevated" }
  ],
  "F6-04": [
    { "file": "apps/pwa/src/styles.css", "match": "mode-switch" },
    { "file": "apps/pwa/src/styles.css", "match": "segmented" }
  ],
  "F6-05": [
    { "file": "apps/pwa/src/*.tsx", "match": "OptionList|role=\"radiogroup\"" }
  ],
  "F6-06": [
    { "file": "apps/pwa/src/*.tsx", "match": "RangeCalendar|calendar-grid" }
  ],
  "F6-07": [
    { "file": "apps/pwa/src/*.tsx", "match": "PeriodChip|toleranceChip|countdownText" }
  ],
  "F6-08": [
    { "file": "apps/pwa/src/*.tsx", "match": "StatusBadge|status-badge" },
    { "file": "apps/pwa/src/styles.css", "match": "badge-warning|status-badge" },
    { "file": "apps/pwa/src/styles.css", "match": "status" }
  ],
  "F6-09": [
    { "file": "apps/pwa/src/sync-recovery.tsx", "match": "SyncRecovery" },
    { "file": "apps/pwa/src/*.tsx", "match": "SyncStatusModal|SyncIssuesSheet" }
  ],
  "F6-10": {
    "statis": [
      { "file": "apps/pwa/src/main.tsx", "match": "SyncBanner" },
      { "file": "apps/pwa/src/*.tsx", "match": "SyncBanner|sync-banner" }
    ],
    "runtime": ["antrean-offline-online"]
  },
  "F6-11": [
    { "file": "apps/pwa/src/field-tasks.tsx", "match": "SkipReasonSheet" },
    { "file": "apps/pwa/src/*.tsx", "match": "SkipReasonSheet" }
  ],
  "F6-12": [
    { "file": "apps/pwa/src/account-profile.tsx", "match": "PasswordSheet" },
    { "file": "apps/pwa/src/password-sheet.tsx", "match": "password-otp" },
    { "file": "apps/pwa/src/*.tsx", "match": "PasswordSheet" }
  ],
  "F6-13": [
    { "file": "apps/pwa/src/signature.tsx", "match": "SignatureForm" },
    { "file": "apps/pwa/src/signature.tsx", "match": "signature-pad" },
    { "file": "apps/pwa/src/signature.tsx", "match": "maxPngBytes" }
  ],
  "F6-14": {
    "statis": [
      { "file": "apps/mobile/src/components/ScreenBoundary.tsx", "match": "Halaman ini gagal dimuat" },
      { "file": "apps/mobile/src/components/ScreenBoundary.tsx", "match": "Coba lagi" },
      { "file": "apps/mobile/src/navigation/AppNavigator.tsx", "match": "withScreenBoundary" },
      { "file": "apps/mobile/App.tsx", "match": "ScreenBoundary" },
      { "file": "apps/pwa/src/page-boundary.tsx", "match": "Halaman ini gagal dimuat" },
      { "file": "apps/pwa/src/page-boundary.tsx", "match": "Muat ulang" },
      { "file": "apps/pwa/src/main.tsx", "match": "PageBoundary" }
    ],
    "runtime": ["error-render"]
  }
}
MOBILE-PWA-CHECKLIST-CONFIG -->

### 27.11 Alur Git & Push

Berlaku untuk seluruh pengerjaan checklist ini, agar konsisten di sesi/jendela lain:

1. **Commit per fase secara logis**, jangan `git add .`:
   - Commit 1 — dokumen, auditor, verdict, dan laporan audit: `docs/mobile-blueprint.md`, `scripts/audit-mobile-pwa.mjs`, `docs/audit/mobile-pwa-audit-verdicts.json`, `docs/audit/mobile-pwa-audit-terbaru.md`, `package.json`.
   - Commit 2 — perubahan kode PWA untuk fase yang sedang dikerjakan (mis. `apps/pwa/src/*`).
   - Commit 3 — perubahan lokal WIP lain yang sudah ada sebelumnya (mis. `mockups/dashboard/style.css`, perubahan PWA profil/Selesai Periode/Salin) dan dipisahkan dengan `git add -p` bila bercampur di file yang sama.
   - Jangan ikutkan `.agents/skills/*`, `.agents/jr-skills.md`, dan `skills-lock.json` kecuali diminta terpisah.
2. **Perbarui bukti sebelum commit**: centang checklist `[x]`, isi verdict agen, jalankan `node scripts/audit-mobile-pwa.mjs --write`, dan pastikan gerbang fase lulus:
   ```bash
   pnpm --filter @lazisnu/pwa typecheck
   pnpm --filter @lazisnu/pwa test
   pnpm --filter @lazisnu/pwa build
   node scripts/audit-mobile-pwa.mjs --strict --phase <FASE>
   git diff --check
   ```
3. **Push langsung ke `staging`** (tanpa branch fitur/PR kecuali diminta), setelah fase hijau:
   ```bash
   git fetch origin
   git pull --rebase origin staging
   git push origin staging
   ```
   Jangan pernah force push. Jika ada konflik saat rebase, selesaikan dan ulangi pemeriksaan fase sebelum push.
