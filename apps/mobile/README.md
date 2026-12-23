# LAZISNU Collector Mobile App (`lazisnu-collector-app`)

Aplikasi Android (React Native) untuk **LAZISNU Collector**. Satu APK melayani seluruh peran dengan tampilan adaptif: petugas lapangan (PPK) mencatat penjemputan/kunjungan secara online maupun offline, staf pengumpulan menyetujui draft penugasan, staf keuangan menangani setoran dan Berita Acara (BA), serta admin memantau rekap wilayah.

> Versi saat ini: **`1.2.0`** (`versionCode: 28`). Lihat [`CHANGELOG.md`](CHANGELOG.md) untuk riwayat perubahan.

## Daftar isi

- [Arsitektur dan alur bootstrap](#arsitektur-dan-alur-bootstrap)
- [Tech stack](#tech-stack)
- [Struktur direktori](#struktur-direktori)
- [Satu APK, multi-peran dan navigasi](#satu-apk-multi-peran-dan-navigasi)
- [Penyimpanan terenkripsi, autentikasi, dan biometrik](#penyimpanan-terenkripsi-autentikasi-dan-biometrik)
- [Arsitektur offline dan sinkronisasi](#arsitektur-offline-dan-sinkronisasi)
- [Fitur native dan integrasi](#fitur-native-dan-integrasi)
- [Konfigurasi Android, flavor, dan environment](#konfigurasi-android-flavor-dan-environment)
- [Menjalankan secara lokal](#menjalankan-secara-lokal)
- [Skrip dan pengujian](#skrip-dan-pengujian)
- [Build APK, CI, dan rilis](#build-apk-ci-dan-rilis)
- [Dokumentasi terkait](#dokumentasi-terkait)

## Arsitektur dan alur bootstrap

Urutan startup dari [`index.js`](index.js) → [`App.tsx`](App.tsx) → [`AppNavigator.tsx`](src/navigation/AppNavigator.tsx):

1. [`index.js`](index.js) memuat polyfill `react-native-get-random-values` **sebelum** modul lain (agar `crypto.getRandomValues` tersedia di Hermes untuk UUID/`offline_id`/kunci enkripsi) lalu memanggil `initCrashlytics()`.
2. [`App.tsx`](App.tsx) menjalankan [`initEncryptedStorage()`](src/services/secureStorage.ts) untuk mengambil/membuat kunci enkripsi di Android Keystore dan membuka dua brankas MMKV (`@lazisnu/auth-token` dan `@lazisnu/offline-queue`).
3. Jika status fallback adalah `wiped`, sesi dipaksa logout; jika `ephemeral_default`, pengguna diberi peringatan bahwa antrean offline telah dibersihkan.
4. `useAuthStore.getState().initializeAuth()` dijalankan **sebelum** migrasi dan hidrasi antrean/cache (`offlineQueue.runMigration()`, `useDashboardStore`, `useTasksStore`, `useCollectionsStore`), karena kunci MMKV antrean diberi suffix `user.id`.
5. `syncService.startNetworkListener()` diaktifkan untuk memantau perubahan koneksi melalui NetInfo.
6. Setelah autentikasi aktif di [`AppNavigator.tsx`](src/navigation/AppNavigator.tsx), aplikasi menjalankan pengecekan pembaruan (`checkOnLaunch()`), auto-sync saat aplikasi kembali ke _foreground_ (`AppState`), serta pendaftaran token push FCM beserta navigasi ketukan notifikasi ke layar `Setoran`.

```mermaid
flowchart LR
    Boot["index.js · crypto polyfill & Crashlytics"] --> Storage["secureStorage.ts · Keystore & MMKV v4"]
    Storage --> Auth["useAuthStore.initializeAuth()"]
    Auth --> Hydrate["Migrasi antrean & hidrasi cache"]
    Hydrate --> Nav["AppNavigator (1 APK multi-peran)"]
    Nav --> API["services/api.ts · REST /v1"]
    Nav --> Offline["offline/ (collection, action, correction queues)"]
    Offline -->|"NetInfo / foreground / submit"| Sync["offline/sync.ts"]
    Sync --> API
    API --> Backend["Backend Fastify"]
```

## Tech stack

| Bagian                 | Teknologi                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Core                   | React Native `0.88.0` (Hermes), React `19.3.0`, TypeScript `6.0.3` (`strict`, `noUncheckedIndexedAccess`)                                              |
| Navigasi & animasi     | React Navigation 7 (`native-stack`, `bottom-tabs`), Gesture Handler 3, Reanimated 4 + `react-native-worklets`, Safe Area Context, SVG, Linear Gradient |
| State management       | Zustand 4 (`8` store di [`src/stores/`](src/stores/))                                                                                                  |
| Penyimpanan & keamanan | `react-native-mmkv` v4 (Nitro Modules), `react-native-keychain` v10 (Android Keystore), `react-native-get-random-values`                               |
| Jaringan               | `fetch` wrapper kustom ([`api.ts`](src/services/api.ts)), `@react-native-community/netinfo`                                                            |
| Kamera, QR & TTD       | `react-native-camera-kit`, modul native Kotlin + Google ML Kit (`barcode-scanning:17.0.2`), `react-native-signature-canvas` + `react-native-webview`   |
| Firebase & update      | `@react-native-firebase/{app,crashlytics,messaging}`, `react-native-device-info`, `react-native-blob-util`                                             |
| Paket bersama          | `@lazisnu/shared-types` (`../../packages/shared-types`)                                                                                                |
| Pengujian & kualitas   | Jest 29 (`@react-native/jest-preset`), React Test Renderer, ESLint 8, Prettier 3                                                                       |

## Struktur direktori

```text
apps/mobile/
├── android/
│   ├── build.gradle              # Versi SDK (compileSdk 37, targetSdk 36, minSdk 24), Kotlin 2.2.0, NDK 27
│   └── app/
│       ├── build.gradle          # Flavors staging/production, R8/shrinkResources, -PabiFilter, -Pmetro, -PdisableFirebase
│       ├── google-services.json  # Client Firebase untuk production & staging
│       └── src/main/java/com/lazisnucollectorapp/
│           ├── MainActivity.kt
│           ├── MainApplication.kt
│           └── qr/               # Modul native Kotlin QrImageScanner (Google ML Kit)
├── index.js                      # Polyfill crypto + init Crashlytics + registerComponent
├── App.tsx                       # Inisialisasi MMKV terenkripsi, auth, hidrasi cache, listener NetInfo
├── babel.config.js               # transform-inline-environment-variables (API_URL) + react-native-worklets/plugin
├── metro.config.js               # Konfigurasi monorepo + pin instance React milik mobile
├── jest.config.js                # Preset @react-native/jest-preset, coverage threshold global
├── scripts/                      # start-staging.mjs, generate/preview/verify-icon.mjs
├── __mocks__/                    # Mock manual native modules (keychain, mmkv, get-random-values, dll.)
├── __tests__/                    # Unit & integration tests (total 50 file test bersama src/)
└── src/
    ├── assets/branding/          # Logo & watermark LAZISNU
    ├── components/               # Komponen bersama (FloatingTabBar, SignSheet, BaPreviewSheet, UpdateModal, dll.) + ui/
    ├── config/                   # appConfig.ts (APP_VERSION), crashlytics.ts
    ├── hooks/                    # Keyboard lift, field reveal, swipe tab switch
    ├── navigation/               # AppNavigator.tsx, navigationRef.ts, types.ts
    ├── roles/                    # roleMap.ts (susunan tab, judul, countdown, pengingat deadline per peran)
    ├── screens/                  # Layar fitur (+ sub-folder history/, scan/, tasks/)
    ├── services/
    │   ├── api.ts                # HTTP client, interceptor refresh single-flight, 6 service object
    │   ├── authSessionPolicy.ts  # Kebijakan logout bisnis vs keep saat error teknis
    │   ├── biometric.ts          # Login biometrik pola GERBANG + GUDANG
    │   ├── secureKey.ts          # Manajemen kunci MMKV 96-bit di Keystore
    │   ├── secureStorage.ts      # Orkestrator pembukaan dua brankas MMKV terenkripsi
    │   ├── qrImageScanner.ts     # Bridge JS ke native QrImageScannerModule
    │   ├── offline/              # mmkv, queue, actionQueue, corrections, sync, cache, taskOrderCache, tasks, uncollected
    │   ├── push/                 # Registrasi token FCM & deep-link notifikasi
    │   └── updates/              # versionCheck, abi, apkDownload, storage (in-app update Tingkat 1)
    ├── signature/                # Utilitas PNG tanda tangan
    ├── stores/                   # 8 Zustand store (Auth, Dashboard, Tasks, Collection, Sync, Officer, Update, Period)
    ├── theme/                    # Palet warna, tipografi, spacing, radius, shadow, ukuran komponen
    └── utils/                    # device, error, format, taskSearch
```

## Satu APK, multi-peran dan navigasi

Pemetaan tampilan per peran dikendalikan oleh fungsi murni di [`src/roles/roleMap.ts`](src/roles/roleMap.ts) (otorisasi tetap ditegakkan oleh server):

| Peran                               | Tab bawah (`MainTabs`)                                   | Keterangan                                                 |
| ----------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------- |
| `PETUGAS` (PPK)                     | `Dashboard`, `Tasks`, `Scan` (FAB), `History`, `Profile` | Alur lengkap penjemputan, scan QR, kunjungan, dan riwayat. |
| `STAF_PENGUMPULAN`                  | `Persetujuan`, `Profile`                                 | Persetujuan draft penugasan dan pemantauan.                |
| `STAF_KEUANGAN`                     | `Laporan`, `Profile`                                     | Kotak masuk setoran, co-sign/TTD, dan unduh BA.            |
| `ADMIN_RANTING` / `ADMIN_KECAMATAN` | `Rekap`, `Profile`                                       | Tampilan rekap wilayah (read-only di mobile).              |
| Peran tidak dikenal                 | `Profile`                                                | Fallback aman.                                             |

Layar pada stack autentikasi (`AuthStack`): `Login`, `OTP`.
Layar pada stack utama (`MainStack`): `Main` (tabs), `Collection`, `TaskDetail`, `RangeStats`, dan `Setoran`.

## Penyimpanan terenkripsi, autentikasi, dan biometrik

- **Brankas MMKV v4 terenkripsi** ([`secureStorage.ts`](src/services/secureStorage.ts), [`secureKey.ts`](src/services/secureKey.ts)):
  - Menggunakan dua instance MMKV: `@lazisnu/auth-token` dan `@lazisnu/offline-queue`.
  - Kunci acak kriptografis **12 byte (96-bit)** yang di-encode base64 menjadi tepat **16 karakter** (mematuhi batas panjang konstruktor `encryptionKey` MMKV di Android), disimpan di Android Keystore di bawah service `com.lazisnu.mmkv.encryption-key`.
  - Saat kunci baru dibuat (`source === 'generated'`), file MMKV versi lama tanpa enkripsi dimigrasi lewat `instance.recrypt(encryptionKey)`.
- **API client & sesi permanen sliding** ([`api.ts`](src/services/api.ts), [`authSessionPolicy.ts`](src/services/authSessionPolicy.ts)):
  - Timeout default **15 detik** (`DEFAULT_API_TIMEOUT_MS = 15_000`) menggunakan `AbortController`.
  - Pembaharuan token memakai mekanisme _single-flight_ (`isRefreshing`) agar banyak request paralel yang kena `401` tidak memicu refresh ganda.
  - **Tidak pernah logout karena gangguan teknis** (jaringan putus, timeout, error server sementara). Pembersihan sesi lokal hanya dipicu penolakan bisnis eksplisit: `REFRESH_REVOKED`, `ACCOUNT_DISABLED`, atau `OFFICER_DISABLED`.
  - Menyediakan 6 kelompok service: `authService`, `dashboardService`, `tasksService`, `collectionService`, `networkService`, dan `c1Service`.
- **Biometrik pola GERBANG + GUDANG** ([`biometric.ts`](src/services/biometric.ts)):
  - Service A (`com.lazisnu.biometric.refresh-token`, `BIOMETRY_ANY`) = **gerbang**: hanya memicu `BiometricPrompt` saat pengguna menekan tombol login biometrik atau saat mengaktifkan/mematikan fitur di Profil.
  - Service B (`com.lazisnu.biometric.refresh-token.silent`, `AFTER_FIRST_UNLOCK`) = **gudang**: selalu diperbarui diam-diam dengan refresh token terbaru setiap kali rotasi terjadi tanpa memunculkan prompt liar di latar belakang (menghindari perilaku jalur _encrypt_ pada `react-native-keychain` v10 Android).

## Arsitektur offline dan sinkronisasi

Seluruh antrean offline tersimpan di MMKV `@lazisnu/offline-queue` dengan isolasi per akun (`_${user.id}`):

| Antrean                               | File                                                    | Isi & cara kirim                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Penjemputan (`collection_queue`)      | [`queue.ts`](src/services/offline/queue.ts)             | Pencatatan penjemputan / kunjungan `ISI` (skema v6, `offline_id` acak kriptografis). Dikirim secara _batch_ ke backend.                                                               |
| Aksi non-penjemputan (`action_queue`) | [`actionQueue.ts`](src/services/offline/actionQueue.ts) | Aksi `SKIP` (**Tidak Dijemput**) dan `VISIT` (kunjungan `NON_AKTIF`). Direplay satu per satu ke endpoint masing-masing (`POST /assignments/:id/skip` dan `POST /cans/:canId/visits`). |
| Koreksi (`correction_queue`)          | [`corrections.ts`](src/services/offline/corrections.ts) | Niat koreksi nominal/riwayat yang sudah tersinkron (`target_kind`: `'collection'` atau `'visit'`), membawa `correction_id` stabil agar aman dikirim ulang.                            |

Mekanisme di [`sync.ts`](src/services/offline/sync.ts):

- Lock tingkat modul `syncInProgress` mencegah dua proses `autoSync()` berjalan bersamaan.
- Batas percobaan ulang persisten **`MAX_RETRIES = 3`** (_poison-pill quarantine_). Item yang melampaui batas atau mendapat kode penolakan bisnis permanen (mis. `NOT_LATEST`, `CONFLICT`, `VALIDATION_ERROR`, `ASSIGNMENT_INVALID`, `CORRECTION_WINDOW_EXPIRED`) dipindahkan ke antrean gagal permanen agar ditindaklanjuti pengguna lewat modal/sheet `SyncIssuesSheet`.
- Pemicu sinkronisasi: listener NetInfo saat online kembali, transisi `AppState` ke _foreground_, serta setelah pencatatan baru.

## Fitur native dan integrasi

- **Scan QR kamera & galeri**: kamera real-time memakai `react-native-camera-kit`, sementara pemilihan gambar QR dari galeri menggunakan modul native Kotlin kustom [`QrImageScannerModule.kt`](android/app/src/main/java/com/lazisnucollectorapp/qr/QrImageScannerModule.kt) berbasis **Google ML Kit Barcode Scanning** (`17.0.2`), diakses lewat [`qrImageScanner.ts`](src/services/qrImageScanner.ts).
- **Tanda tangan digital**: komponen [`SignaturePad.tsx`](src/components/SignaturePad.tsx) dengan `react-native-signature-canvas` dan `react-native-webview` untuk alur co-sign setoran PPK/Keuangan.
- **Push notification (FCM) & Crashlytics**: keduanya ([`pushNotifications.ts`](src/services/push/pushNotifications.ts), [`crashlytics.ts`](src/config/crashlytics.ts)) hanya memuat modul Firebase secara _lazy_ bila app `[DEFAULT]` tersedia, sehingga aman pada build tanpa konfigurasi Firebase. Di Android 13+ (API 33+), izin runtime `POST_NOTIFICATIONS` diminta eksplisit. Pengiriman Crashlytics dimatikan saat `__DEV__`.
- **In-app update Tingkat 1** ([`src/services/updates/`](src/services/updates/)):
  - Memanggil endpoint publik `GET /v1/mobile/version` dengan `fetch` mentah (timeout 5 detik, tanpa interceptor auth).
  - Memilih URL APK sesuai ABI perangkat (`arm64-v8a` atau `armeabi-v7a`, fallback ke `apk_url`) lewat [`abi.ts`](src/services/updates/abi.ts). Sejak v1.2.0 rilis hanya membangun 2 APK per-ABI (tanpa universal).
  - Mendukung _force update_ (`minimum_version_code`) tanpa tombol "Nanti". Sejak v1.2.0, tombol "Nanti" hanya menunda untuk sesi berjalan (_in-memory_).
  - Unduhan APK memakai `react-native-blob-util` dengan izin `REQUEST_INSTALL_PACKAGES`.

Permission Android di [`AndroidManifest.xml`](android/app/src/main/AndroidManifest.xml): `INTERNET`, `CAMERA`, `VIBRATE`, `POST_NOTIFICATIONS`, dan `REQUEST_INSTALL_PACKAGES`.

## Konfigurasi Android, flavor, dan environment

Detail Gradle ([`android/build.gradle`](android/build.gradle) & [`android/app/build.gradle`](android/app/build.gradle)):

- `compileSdkVersion = 37`, `targetSdkVersion = 36`, `minSdkVersion = 24`, `buildToolsVersion = "37.0.0"`, `ndkVersion = "27.1.12297006"`, `kotlinVersion = "2.2.0"`.
- **Product flavors (`env`)**:
  - `production`: `applicationId` `com.lazisnucollectorapp`.
  - `staging`: `applicationIdSuffix ".staging"`, `versionNameSuffix "-staging"`, nama aplikasi `Lazisnu (Staging)` — dapat dipasang berdampingan dengan versi produksi di satu HP.
- **Target `API_URL`**: disuntikkan saat bundling lewat `babel-plugin-transform-inline-environment-variables` ([`babel.config.js`](babel.config.js)). Jika tidak diset, [`api.ts`](src/services/api.ts) memakai fallback **`https://api.lazisnu.site`** (bukan `10.0.2.2`, agar build HP fisik tidak salah mengira offline).
- **Flag Gradle penting**:
  - `-PabiFilter=arm64-v8a` atau `-PabiFilter=armeabi-v7a` (default keduanya: `armeabi-v7a,arm64-v8a`). Blok `splits { abi }` sengaja dihapus agar 1 build menghasilkan tepat 1 APK.
  - `-Pmetro=true`: memasukkan `stagingDebug` & `productionDebug` ke `debuggableVariants` untuk dev lokal dengan Metro/Fast Refresh. Tanpa flag ini, JS dibundel ke dalam APK agar artefak CI bisa langsung dipasang tanpa Metro.
  - `-PdisableFirebase=true`: jalur darurat untuk menonaktifkan plugin `google-services` & `crashlytics`.
- **Catatan monorepo & versi**:
  - [`metro.config.js`](metro.config.js) memaksa resolusi `react` dan subpath-nya ke salinan milik `apps/mobile` (React 19.3.0) agar tidak bentrok dengan React hoisted milik `apps/web`.
  - `APP_VERSION` di [`src/config/appConfig.ts`](src/config/appConfig.ts) harus selalu sama dengan string literal `versionName` di `android/app/build.gradle` (dijaga tes `__tests__/config/appVersionSync.test.ts`). **Jangan membuat file `appConfig.json`** di folder `src/config/`, karena Metro release memprioritaskan `.json` di atas `.ts`.

## Menjalankan secara lokal

Dari root monorepo (gunakan Node.js 24 seperti CI, `pnpm 10.33.2`, JDK 17, dan Android SDK):

```sh
pnpm install --frozen-lockfile
pnpm build:shared
```

Jalankan Metro dan aplikasi Android di dua terminal terpisah:

```sh
# Terminal 1 — Metro menuju API produksi (default fallback)
pnpm start:mobile

# Atau Terminal 1 — Metro menuju API staging (https://staging-api.lazisnu.site)
pnpm start:mobile:staging

# Terminal 2 — Build & jalankan di emulator/perangkat Android
pnpm android:mobile
```

Untuk menjalankan flavor `staging` terhubung ke Metro (pastikan flag Gradle `-Pmetro=true` aktif bila ingin menggunakan Fast Refresh dari Metro, bukan JS bundle di APK):

```sh
API_URL=https://staging-api.lazisnu.site \
  pnpm --filter lazisnu-collector-app android --mode stagingDebug --appId com.lazisnucollectorapp.staging
```

Untuk backend lokal dari emulator AVD, set `API_URL=http://10.0.2.2:3001` saat menjalankan Metro.

## Skrip dan pengujian

Semua skrip dijalankan dari root dengan `pnpm --filter lazisnu-collector-app <skrip>` (atau dari folder `apps/mobile`):

| Skrip                                            | Fungsi                                                                                                                  |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `start`                                          | Menjalankan Metro bundler dengan `--reset-cache`.                                                                       |
| `start:staging`                                  | Menjalankan [`scripts/start-staging.mjs`](scripts/start-staging.mjs) dengan `API_URL=https://staging-api.lazisnu.site`. |
| `android` / `ios`                                | Menjalankan `react-native run-android` / `run-ios`.                                                                     |
| `build:debug` / `build:android`                  | Perakitan APK mode debug / release.                                                                                     |
| `test` / `test:watch`                            | Menjalankan Jest (50 file test di `__tests__/` dan `src/`).                                                             |
| `test:coverage`                                  | Menjalankan Jest dengan coverage report (`statements ≥ 50%`, `branches ≥ 35%`, `functions ≥ 45%`, `lines ≥ 50%`).       |
| `lint`                                           | ESLint (`eslint .`).                                                                                                    |
| `format` / `format:check`                        | Prettier (`--write` / `--check`).                                                                                       |
| `typecheck`                                      | Pengecekan tipe TypeScript (`tsc --noEmit`).                                                                            |
| `generate:icon` / `preview:icon` / `verify:icon` | Utilitas pembuatan, pratinjau, dan verifikasi ikon aplikasi.                                                            |

## Build APK, CI, dan rilis

- **ProGuard / R8**: aktif di build `release` (`minifyEnabled true`, `shrinkResources true`) memakai `proguard-android-optimize.txt` + [`proguard-rules.pro`](android/app/proguard-rules.pro).
- **CI ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml))**:
  - `verify`: menjalankan `lint`, `format:check`, dan `typecheck`.
  - `test-mobile`: menjalankan `test:coverage`.
  - Build APK otomatis saat kode mobile berubah: `./gradlew assembleProductionDebug --no-daemon` dan `./gradlew assembleStagingDebug --no-daemon "-PabiFilter=arm64-v8a"`.
- **Rilis produksi ([`.github/workflows/release.yml`](../../.github/workflows/release.yml))**:
  - Dipicu oleh push tag `v*` (dibuat dengan [`scripts/release-bump.mjs`](../../scripts/release-bump.mjs) `--publish`) atau `workflow_dispatch` (mendukung `dry_run`).
  - Memvalidasi kecocokan tag dengan `versionName` di `android/app/build.gradle`.
  - Membangun matriks 2 APK bertanda tangan produksi secara paralel (`arm64-v8a` dan `armeabi-v7a`), memvalidasi artefak (tepat 1 APK, ABI eksak, ukuran), mengunggah keduanya ke Cloudflare R2, memverifikasi URL publik, lalu men-dispatch `ci.yml` secara _fail-closed_.

## Dokumentasi terkait

- [README monorepo](../../README.md)
- [README backend](../backend/README.md)
- [Kontrak API](../../docs/API_DOCUMENTATION.md)
- [Changelog mobile](CHANGELOG.md)
- [Riwayat rilis GitHub](https://github.com/bagus01darmawan-wq/lazisnu/releases)
