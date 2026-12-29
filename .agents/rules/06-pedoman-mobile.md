---
trigger: manual
---

# Rule: Pedoman Mobile App
# Scope: Mobile agent — semua task yang menyentuh apps/mobile/

---

## Platform Target

```
Platform  : APK Android (apps/mobile); petugas iPhone memakai PWA apps/pwa
Framework : React Native + TypeScript
Min SDK   : Android 8.0 (API 26)
Testing   : Emulator Pixel 6, API 34

iOS native: tidak dikembangkan. Target iPhone ditangani PWA (apps/pwa), bukan kode iOS di apps/mobile.

APK rilis: tepat 2 varian per-ABI — arm64-v8a dan armeabi-v7a —
sesuai .github/workflows/release.yml. Tidak ada varian universal/x86.
```

---

## Daftar Layar & Navigasi

Sumber kebenaran: `apps/mobile/src/navigation/AppNavigator.tsx` dan `apps/mobile/src/roles/roleMap.ts`.

### AuthStack (sebelum login)
```
SplashScreen       → cek token → redirect ke MainStack atau LoginScreen
LoginScreen        → form nomor HP
OTPScreen          → verifikasi OTP
```

### MainStack (setelah login — tab bawah per peran)
```
PETUGAS                          → Dashboard, Tasks, Scan, History, Profile
STAF_PENGUMPULAN                 → Persetujuan, Profile
STAF_KEUANGAN                    → Laporan (KeuanganScreen), Profile
ADMIN_RANTING / ADMIN_KECAMATAN  → Rekap, Profile
```

Stack di luar tab: Collection, TaskDetail, RangeStats, Setoran. Submit penjemputan tidak memakai screen sukses terpisah (pakai Alert).

---

## Kebijakan Offline-First & Alur Sinkronisasi (Wajib Dipatuhi)

Offline-first berlaku untuk pencatatan dan antrean submit: data yang sudah
tercatat tidak boleh hilang hanya karena tidak ada sinyal. Itu BUKAN berarti
semua operasi bisa offline — resolusi/validasi QR ke server membutuhkan
koneksi; saat offline, scan hanya bisa memakai kaleng yang sudah tersimpan
di cache perangkat (lihat bagian QR Scanner).

```typescript
// 1. DATA INVARIANT FINANSIAL:
// Dilarang keras menghapus queued collection tanpa konfirmasi sukses dari server (ACK).
// Tidak boleh ada fungsi clearQueue() atau tombol "Hapus Data Lokal".
// Saat logout, data pending/failed tidak boleh dihapus (simpan berdasarkan officerId).

// 2. Pemisahan payload batch transaksi dengan metadata lokal:
interface BatchCollectionRequestItem {
  offline_id: string;
  assignment_id: string;
  can_id: string;
  nominal: number;
  collected_at: string;
  latitude?: number;
  longitude?: number;
  device_info?: DeviceInfo;
}

// Gunakan mapper allowlist untuk membuang metadata lokal sebelum dikirim ke API:
function toBatchPayload(item: QueuedCollection): BatchCollectionRequestItem {
  return {
    offline_id: item.offline_id,
    assignment_id: item.assignment_id,
    can_id: item.can_id,
    nominal: item.nominal,
    collected_at: item.collected_at,
    latitude: item.latitude,
    longitude: item.longitude,
  };
}

// 3. Logika Retrying dan Rekonsiliasi Refresh:
// - Coba kirim ulang 1x per event perubahan konektivitas.
// - Gunakan exponential backoff dan simpan `next_retry_at`.
// - HTTP 5xx/network error harus tetap di active queue (tidak dibuang).
// - Validation error (HTTP 400) masuk karantina/needs-review untuk diulas, bukan dihapus.
// - Saat reload/refresh, data server digabungkan dengan queue lokal (active & quarantine) 
//   berdasarkan offline_id agar data transaksi lokal tetap tampil dan tidak hilang/double-count.
```

---

## QR Scanner

```typescript
// Gunakan react-native-camera-kit
// Scan area: fullscreen dengan overlay kotak di tengah
// Setelah QR terbaca → SEGERA disable scanner (cegah double scan)
// Tampilkan loading indicator saat validasi ke server

// Resolusi QR: saat online, validasi/resolusi dilakukan ke server
// (tasksService.getTaskByQR). Saat offline, hanya kaleng yang sudah ada di
// cache perangkat yang bisa dibuka; QR yang belum ter-cache harus menunggu
// koneksi — jangan menjanjikan validasi QR offline penuh.
// Sumber kebenaran perilaku dan pesan error: apps/mobile/src/stores/useTasksStore.ts
// (resolveTaskByQRCode) dan apps/mobile/src/screens/ScanScreen.tsx.
// Contoh peta pesan error tidak disalin ke sini agar tidak basi.
```

---

## Input Nominal

```typescript
// WAJIB: Gunakan keyboard angka, bukan keyboard default
<TextInput
  keyboardType="number-pad"
  placeholder="0"
  value={formatRupiah(nominal)}  // tampilkan dengan format Rp
  onChangeText={(text) => setNominal(parseRupiahInput(text))}
/>

// Format rupiah:
function formatRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency', currency: 'IDR', minimumFractionDigits: 0
  }).format(value)
}

// PENTING: Simpan sebagai integer (BIGINT), bukan float
// 50000 bukan 50000.00
// Nominal 0 bukan input petugas: kaleng kosong memakai result_outcome
// 'KOSONG' tanpa nominal (server menetapkan 0 internal); 'BERISI' wajib
// nominal > 0 dan resubmit/koreksi wajib nominal >= 1.
```

---

## Push Notification (FCM)

```typescript
// Jenis notifikasi yang dikirim server:
// 1. ASSIGNMENT_NEW      → "Assignment bulan baru tersedia" (tiap tanggal 1)
// 2. SYNC_FAILED         → "Beberapa data gagal sync, buka app untuk review"
// 3. ANNOUNCEMENT        → Pengumuman dari admin

// Setup: google-services.json harus ada di apps/mobile/android/app/
// Handle notifikasi saat app di foreground DAN background
```

---

## UI/UX Guidelines Mobile

```
Prinsip utama: Petugas pakai HP outdoor, mungkin pakai sarung tangan.
→ Tombol utama minimal tinggi 56px
→ Font minimal 16sp untuk teks penting
→ Hindari aksi yang membutuhkan presisi tinggi (tap area kecil)
→ Feedback visual dan haptic setiap aksi penting (scan berhasil, submit berhasil)
→ Loading state harus selalu ada untuk aksi yang butuh waktu

Warna status task:
  pending  → abu-abu atau putih
  selesai  → hijau
  error/gagal → merah

Indikator offline: banner kuning/oranye di bagian atas layar
Indikator sync   : badge angka pada icon di header
```

---

## Keamanan Mobile

```
Penyimpanan token (sesuai kode aktual):
- Access token dan refresh token sesi aktif: MMKV terenkripsi
  (apps/mobile/src/services/api.ts).
- Kunci enkripsi MMKV: Android Keystore / iOS Keychain via
  react-native-keychain (apps/mobile/src/services/secureKey.ts).
- Salinan refresh token untuk biometrik/pemulihan sesi: Keystore/Keychain
  (apps/mobile/src/services/biometric.ts).
- Antrean offline/cache: MMKV terenkripsi terpisah
  (apps/mobile/src/services/offline/mmkv.ts).
- Jangan gunakan AsyncStorage untuk data sensitif.
- Google Play Integrity belum terimplementasi; jangan menambahkan secret
  atau panggilan Play Integrity berdasarkan aturan lama.

Jangan log data sensitif:
- Jangan console.log token, nominal, atau data pribadi petugas/pemilik kaleng
```

---

*Lazisnu Infaq Collection System — rules/06-pedoman-mobile.md*