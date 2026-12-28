# Riset: Peran aplikasi & building block Lazisnu monorepo untuk alur lapangan baru

> Catatan riset read-only untuk bahan spec. Tidak ada kode yang diubah.
>
> - **Tanggal:** 28 Des 2026 (snapshot branch `chore/harness-fase6-2026-12-27`)
> - **Snapshot commit:** `0fbf8c8` (27 Des 2026)
> - **Verifikasi ulang:** `git diff 0fbf8c8..HEAD -- apps packages docs .agents/rules` — fakta masih berlaku selama file rujukan tidak berubah.

Read-only research, nothing modified. All paths absolute; line numbers from the current working tree (branch `chore/harness-fase6-2026-12-27`).

## Findings that change the spec

1. **No photo capture or upload exists anywhere.** Mobile has no image-picker or camera-capture dependency, and the manifest has no media permission. The PWA proxy accepts JSON only. The backend has no multipart and no upload route. The only binary-to-R2 path is base64 `signature_png` in JSON (PNG magic, 50 KB cap).
2. **"2 signatures on one device" collides with a locked design decision.** BA co-sign is "2 HP": PPK signs on the PPK's phone, bendahara countersigns on theirs. `signer_id` is the session owner and the server rejects the same user twice. The reviewer doc explicitly flags two logins on one device as a suspicious audit trail.
3. **"sesi" already means auth login session** (about 400 occurrences, plus a `user_sessions` table and a "Sesi aktif / Cabut sesi" screen). There is no collection-session concept in any app.
4. **Web is admin-only.** `PETUGAS`, `STAF_PENGUMPULAN` and `STAF_KEUANGAN` get an empty menu and are redirected to an info page. Web `/dashboard/setoran` is a read-only BA report, and the web `SignaturePad` has zero importers.
5. **Every PWA endpoint must be registered twice**: hash route in `navigation.ts` and an allowlisted route with roles in `server.mjs`.
6. **No cash-book concept exists.** The nearest hook is a literal placeholder card "Kartu Laporan" in the mobile `KeuanganScreen`.
7. **The rule docs are partly stale** (role named `BENDAHARA`, "Next.js 14", "offline sync only CASH", EAS builds). Trust code over `.agents/rules/00-project-overview.md`.

---

## 1. APP ROLES

| Role | Host today | Flow |
|---|---|---|
| `PETUGAS` (PPK) | Mobile APK (Android) + PWA (iPhone) | Collection, scan, visits, history, **setoran + first signature** |
| `STAF_PENGUMPULAN` | Mobile + PWA | Approve period drafts (no web) |
| `STAF_KEUANGAN` | Mobile + PWA | **BA countersign**, BA history/download, draft read + approve |
| `ADMIN_RANTING` | Mobile + PWA + Web | Rekap, force-finalize/reopen PPK setoran, read-only BA on web |
| `ADMIN_KECAMATAN` | Mobile + PWA + Web | Rekap MWC, full web dashboard |

**Deciding quotes, mobile/PWA:**
- `C:/Users/user/Documents/lazisnu/docs/mobile-blueprint.md:11` — "PWA dibuat sebagai **calon pengganti APK bagi petugas penjemputan (`PETUGAS`/PPK) yang memakai iPhone**."
- `C:/Users/user/Documents/lazisnu/docs/mobile-blueprint.md:18` — "Status PWA adalah **pratinjau untuk pengembangan dan pengujian; belum siap menggantikan APK**."
- `C:/Users/user/Documents/lazisnu/docs/mobile-blueprint.md:559` — "Penandatanganan dilakukan bersama bendahara (2 HP): PPK tanda tangan dulu, bendahara countersign."
- `C:/Users/user/Documents/lazisnu/docs/mobile-blueprint.md:617` — "Staf Pengumpulan hanya menyetujui (setuju), tidak bisa FINAL/kunci/ubah nominal — server menegakkan."
- `C:/Users/user/Documents/lazisnu/docs/mobile-blueprint.md:549` — `canSign = role === 'PETUGAS' && submission.status === 'DRAFT'`.
- `C:/Users/user/Documents/lazisnu/.agents/rules/06-pedoman-mobile.md:13` — "Platform : APK Android (apps/mobile); petugas iPhone memakai PWA apps/pwa"; `:18` — "iOS native: tidak dikembangkan."
- `C:/Users/user/Documents/lazisnu/docs/mobile-standards.md:3` — mobile is "React Native + TypeScript, target Android".

**Deciding quotes, web:**
- `C:/Users/user/Documents/lazisnu/.agents/rules/07-pedoman-web.md:13` — "Pengguna : Admin Kecamatan, Admin Ranting, Bendahara"; `:17` — "Admin Ranting mengakses dashboard ini dari HP via browser."
- `C:/Users/user/Documents/lazisnu/apps/web/src/lib/menu-config.ts:16-19` — the two staff roles and petugas "tidak punya menu dashboard web (getMenuItems mengembalikan []) dan diarahkan ke /dashboard/aplikasi".
- `C:/Users/user/Documents/lazisnu/apps/web/src/app/dashboard/aplikasi/page.tsx:14,19,24` — per-role text pointing each staff role to "aplikasi Lazisnu di HP Android atau PWA Lazisnu"; `:81` — "Halaman Persetujuan web sudah dihapus."
- `C:/Users/user/Documents/lazisnu/apps/web/src/lib/c1.ts:152-154` — "**tidak ada tanda tangan di web** … Bendahara Ranting menandatangani BA ranting di aplikasi mobile".
- `C:/Users/user/Documents/lazisnu/apps/web/src/app/dashboard/setoran/page.tsx:28-33` — web BA page is "**halaman laporan, baca saja**".

**Tabs per role in code:** `C:/Users/user/Documents/lazisnu/apps/mobile/src/roles/roleMap.ts:61-75`.
- `PETUGAS`: Dashboard, Tasks, Scan, History, Profile.
- `STAF_PENGUMPULAN`: Persetujuan, Profile.
- `STAF_KEUANGAN`: Laporan, Profile.
- Admins: Rekap, Profile.
- The PWA mirrors this at `C:/Users/user/Documents/lazisnu/apps/pwa/src/navigation.ts:7-13`.

**Doc drift to avoid copying into the spec:**
- `C:/Users/user/Documents/lazisnu/.agents/rules/00-project-overview.md:101-106` lists a `BENDAHARA` web role. The real enum is five roles with `STAF_KEUANGAN` (`C:/Users/user/Documents/lazisnu/packages/shared-types/src/index.ts:8`).
- `C:/Users/user/Documents/lazisnu/.agents/rules/07-pedoman-web.md:59-64` lists bendahara pages `/laporan`, `/overview-ops`. None of those routes exist.
- `C:/Users/user/Documents/lazisnu/.agents/rules/00-project-overview.md:58` says "Next.js 14"; the installed version is 16.4.6.
- `C:/Users/user/Documents/lazisnu/.agents/rules/07-pedoman-web.md:119` says "offline sync only supports CASH". `payment_method` was dropped from the schema; collections are implicitly cash.

---

## 2. MOBILE APP (`apps/mobile`)

**Navigation.** `C:/Users/user/Documents/lazisnu/apps/mobile/src/navigation/AppNavigator.tsx`
- `:74-92` — tab components and stack screens, each wrapped by `withScreenBoundary`.
- `:94-113` — tabs rendered from `tabsForRole`.
- `:120-134` — MainStack: Main, Collection, TaskDetail, RangeStats, Setoran.
- `:137-147` — AuthStack: Login, OTP.
- `:166-179` — auto-sync when the app returns to foreground.
- `:183-195` — push notification opens Setoran.
- Param types: `C:/Users/user/Documents/lazisnu/apps/mobile/src/navigation/types.ts:6-27`.

**Screens.** `C:/Users/user/Documents/lazisnu/apps/mobile/src/screens/`: Login, OTP, Dashboard, Tasks, TaskDetail, Scan, Collection, History, Profile, RangeStats, Setoran, Persetujuan, Keuangan, Rekap. Sub-folders hold `history/`, `scan/`, `tasks/`.

**State.** Zustand `^4.5.2` only, one store per domain (`C:/Users/user/Documents/lazisnu/apps/mobile/src/stores/`).
- `useAuthStore.ts`, `useSyncStore.ts`, `useCollectionStore.ts` (also holds `useCollectionsStore`), `useTasksStore.ts`, `useDashboardStore.ts`, `usePeriodStore.ts`, `useUpdateStore.ts`, `useOfficerStore.ts`.
- Layering rule: Screen → store → service (`C:/Users/user/Documents/lazisnu/docs/mobile-standards.md:79-88`).

**API client.** `C:/Users/user/Documents/lazisnu/apps/mobile/src/services/api.ts`
- `:74` — base `${API_ORIGIN}/v1`. `:179-196` — 15 s timeout via `AbortController`.
- `:238-245`, `:377` — single-flight refresh queue. `:409-434` — never throws; returns `{success, error.code}`.
- `:1208-1393` — `c1Service`: sign/countersign `:1237-1254`, BA text and PDF `:1255-1263`, force-finalize and reopen `:1267-1287`, drafts approve `:1290-1313`, keuangan inbox/history `:1316-1331`.
- `:900-1175` — submission and BA DTOs are declared locally, not in shared-types.

**Auth/session storage.**
- Two encrypted MMKV instances: `@lazisnu/auth-token` (`api.ts:34-96`, keys `access_token`/`refresh_token`) and `@lazisnu/offline-queue` (`C:/Users/user/Documents/lazisnu/apps/mobile/src/services/offline/mmkv.ts:3`).
- Encryption key is 12 bytes (96-bit) in Android Keystore via `react-native-keychain` (`C:/Users/user/Documents/lazisnu/apps/mobile/src/services/secureKey.ts:21-38,109-112`).
- Init with wipe/ephemeral fallback: `C:/Users/user/Documents/lazisnu/apps/mobile/src/services/secureStorage.ts:23-78`.
- Offline session restore from `cached_user_profile`: `C:/Users/user/Documents/lazisnu/apps/mobile/src/stores/useAuthStore.ts:263-277`.
- Biometric refresh token in Keychain (`BIOMETRY_ANY`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`): `C:/Users/user/Documents/lazisnu/apps/mobile/src/services/biometric.ts:82-84`.
- "Never logout on technical failure" policy: `C:/Users/user/Documents/lazisnu/apps/mobile/src/services/authSessionPolicy.ts`.

**Offline storage tech.** `react-native-mmkv ^4.3.2` (Nitro `createMMKV`). No SQLite, WatermelonDB or AsyncStorage. Keys carry an `_{userId}` suffix; schema version 6 (`C:/Users/user/Documents/lazisnu/apps/mobile/src/services/offline/queue.ts:21-35`). Three parallel queues:
- `offlineQueue` — collections (`queue.ts`).
- `actionQueue` — skip/visit actions, replayed one by one (`C:/Users/user/Documents/lazisnu/apps/mobile/src/services/offline/actionQueue.ts:14-16`). This is the closest template for a new offline "request" action.
- `correctionQueue` — corrections on synced records (`C:/Users/user/Documents/lazisnu/apps/mobile/src/services/offline/corrections.ts:47-48`).

**Outbox / sync engine.**
- Submit enqueues first, then optimistic updates, then syncs if online: `C:/Users/user/Documents/lazisnu/apps/mobile/src/stores/useCollectionStore.ts:137-148,150-173,179-206`.
- `C:/Users/user/Documents/lazisnu/apps/mobile/src/services/offline/sync.ts`: module lock `:45`; `MAX_RETRIES = 3` `:50`; allowlist payload mapper `:8-33`; `autoSyncCollections` `:265-509`; permanent-failure code sets `:71-85,89-100`.
- Order is collections → corrections → actions (`:513-550`); NetInfo listener `:570-583`.
- Backoff is 2^(n-1) s (`queue.ts:367-370`).
- Server result `COMPLETED` or `ALREADY_SYNCED` dequeues; `can_retry:false` moves to failed-permanent (`sync.ts:406-459`).
- Lost-ACK recovery merges server rows with the local queue by `offline_id`/`assignment_id` (`useCollectionStore.ts:284-397`).

**How "pending sync" is shown.**
- Dashboard sync icon with red count badge: `C:/Users/user/Documents/lazisnu/apps/mobile/src/screens/DashboardScreen.tsx:208-229`.
- Per-row status icon: `C:/Users/user/Documents/lazisnu/apps/mobile/src/screens/history/HistoryItem.tsx:39-51` (Belum Terkirim / Gagal Terkirim / Koreksi Menunggu / Terkoreksi / Tersimpan), "Detail Gagal" `:122-129`.
- Post-submit alert when not synced: `C:/Users/user/Documents/lazisnu/apps/mobile/src/screens/CollectionScreen.tsx:150-151`.
- Components in `C:/Users/user/Documents/lazisnu/apps/mobile/src/components/`: `SyncBanner.tsx`, `SyncStatusModal.tsx`, `SyncIssuesSheet.tsx` (Kirim Sekarang `:74,121`; Kirim Ulang `:150`; Buang `:157`; Buang Catatan `:204,247`; Kirim Semua Sekarang `:426`).
- Counts: `C:/Users/user/Documents/lazisnu/apps/mobile/src/stores/useSyncStore.ts:11-20,47-61`.

**Idempotency keys.**
- `generateOfflineId()` = `local-<base36 time>-<16 hex>` from `crypto.getRandomValues` (`queue.ts:9-19`); enqueue dedupes on it (`:185-187`).
- `correction_id` doubles as `operation_id` (`corrections.ts:12-13`; `sync.ts:135,140`).
- Visits are acknowledged only when the server echoes the same `offline_id` (`sync.ts:219-228`).
- `freezeForSubmission` locks a payload version (`queue.ts:246-269`). Its `payload_id` uses `Math.random()` (`:252`); this is not the financial key, but it deviates from the crypto-only standard.

**Conflict UI.**
- `SyncIssuesSheet`, plus `HistoryFailureModal` and `HistoryCorrectionFailureModal`.
- A conflicting offline visit surfaces "Tindakan Perlu Diperiksa": `C:/Users/user/Documents/lazisnu/apps/mobile/src/screens/ScanScreen.tsx:212` and `TaskDetailScreen.tsx:150`.
- Signature sends `expected_version` (`SetoranScreen.tsx:152`, `KeuanganScreen.tsx:312`). A version conflict has no dedicated UI; the server message is shown as text in `SignSheet.tsx:131`.

**Signature capture.**
- `react-native-signature-canvas ^5.1.1` inside a WebView (`react-native-webview ^14.0.1`): `C:/Users/user/Documents/lazisnu/apps/mobile/src/components/SignaturePad.tsx:3,43-66`.
- Exports pure base64 PNG with transparent background; height is 30% of the window, clamped 180–320 (`:34`).
- Gates in `C:/Users/user/Documents/lazisnu/apps/mobile/src/components/SignSheet.tsx:68-84`: non-empty, at most 50 KB, consent ticked.
- Known WebView issues:
  - **Dual React.** The canvas lib declares no React peer, which caused "Invalid hook call"; Metro now forces `react` to the mobile copy (`C:/Users/user/Documents/lazisnu/apps/mobile/metro.config.js:22-40`, commit `2fa074a`).
  - **Jest.** WebView cannot run in Jest, so it is mocked (`C:/Users/user/Documents/lazisnu/apps/mobile/jest.setup.js`).
  - **`canOpenURL`.** Deliberately avoided on Android 11+ (`BranchBaSection.tsx:78`, `SetoranScreen.tsx:177`).
- A pure-JS PNG encoder is kept as a rollback only and has no production consumer: `C:/Users/user/Documents/lazisnu/apps/mobile/src/signature/signaturePng.ts`.

**Photo capture: none.**
- No image-picker or vision-camera dependency in `C:/Users/user/Documents/lazisnu/apps/mobile/package.json`.
- Only QR exists: `react-native-camera-kit ^18.0.1` for scanning, and a custom native `QrImageScanner` module that picks and decodes a QR image (`C:/Users/user/Documents/lazisnu/apps/mobile/src/services/qrImageScanner.ts:1-15`; `C:/Users/user/Documents/lazisnu/apps/mobile/android/app/src/main/java/com/lazisnucollectorapp/qr/QrImageScannerModule.kt`).
- Manifest permissions are INTERNET, CAMERA, VIBRATE, POST_NOTIFICATIONS, REQUEST_INSTALL_PACKAGES only (`C:/Users/user/Documents/lazisnu/apps/mobile/android/app/src/main/AndroidManifest.xml:3-10`).
- `react-native-blob-util 0.25.1` is installed but used only for APK download (`C:/Users/user/Documents/lazisnu/apps/mobile/src/services/updates/apkDownload.ts:1-45`). It is a candidate for upload, unused for that today.

**PDF on device: none.** Pattern is getPdf → 600 s signed URL → `Linking.openURL` (`SetoranScreen.tsx:177-180`, `KeuanganScreen.tsx:126`, `RekapScreen.tsx:173`, `BranchBaSection.tsx:78-81`). BA text preview is native `<Text>` (`BaPreviewSheet.tsx`).

**Testing and versions.**
- Jest `^29.7` + `@react-native/jest-preset 0.88` + `react-test-renderer 19.3`. Config at `C:/Users/user/Documents/lazisnu/apps/mobile/jest.config.js:8-33` (co-located and `__tests__/`; coverage thresholds 50/35/45/50). Manual mocks in `C:/Users/user/Documents/lazisnu/apps/mobile/__mocks__/`. No Detox or Maestro.
- CI runs lint, prettier and `test:coverage`: `C:/Users/user/Documents/lazisnu/.github/workflows/ci.yml:301-307,397-434`.
- RN 0.88.0, React 19.3.0, TypeScript `^6.0.3`, Reanimated 4.7.1, Keychain 10.
- Android: `versionCode 28`, `versionName "1.2.0"`, R8 on (`C:/Users/user/Documents/lazisnu/apps/mobile/android/app/build.gradle:83,134-135,183-184`).
- **EAS is gone** (removed 2026-09-02, `00-project-overview.md:95-97`). There is no `eas.json`; `app.json` is bare. Builds come from a GitHub Actions 3-APK ABI matrix to R2, with in-app updates (`UpdateModal.tsx`, `useUpdateStore.ts`). The EAS sections in `docs/mobile-standards.md` §5 are stale.

---

## 3. PWA (`apps/pwa`)

**Stack.** React 19.2.4 + `react-dom` + `jsqr` are the only runtime deps. Vite 7.3.8, TypeScript 5.9.3, build target `safari16.4` (`C:/Users/user/Documents/lazisnu/apps/pwa/vite.config.ts:9`). No router lib, no state lib, no zod, no shared-types dependency (it has its own `domain.ts`).

**Routing and screens.** Hash-based, in `C:/Users/user/Documents/lazisnu/apps/pwa/src/navigation.ts`: `fieldPages` `:4`, routes per role `:7-13`, `pageForRole` `:16-20` (a `STAF_KEUANGAN` request for `setoran` becomes `laporan`, `:18`).
- Shell: `FieldApp` for `PETUGAS`, `OfficeApp` for the rest (`C:/Users/user/Documents/lazisnu/apps/pwa/src/main.tsx:134-150,376,1143-1147`).
- Files in `C:/Users/user/Documents/lazisnu/apps/pwa/src/`: `dashboard`, `field-tasks`, `scanner`, `history`, `setoran`, `approvals`, `admin-recap`, `account-profile`, `password-sheet`, `range-calendar`, `kaleng-info-card`, `scan-result-card`, `skip-reason-sheet`, `period-chip`, `period-controls`, `sync-banner`, `sync-modals`, `sync-recovery`, `pwa-controls`, `push`, `page-boundary`.

**State.** Plain hooks. A per-account `account` id is threaded through; `withFieldLock` is a mutex (`C:/Users/user/Documents/lazisnu/apps/pwa/src/api.ts:200`); `beginWrite` tracks pending writes (`C:/Users/user/Documents/lazisnu/apps/pwa/src/storage.ts:53`).

**Offline.**
- Service worker `C:/Users/user/Documents/lazisnu/apps/pwa/src/service-worker.js`: cache-first shell and `/assets/` `:95-124`, navigation fallback `:100-107`, keeps previous shell `:14-22`, push and notificationclick `:45-93`. It is emitted as hashed `sw.js` by a Vite plugin (`vite.config.ts:12-27`).
- IndexedDB `lazisnu-pwa` v5 (`storage.ts:10`) with stores workspaces, collections, history, corrections, visits, dashboards, taskOrders, skips (`:13-36`), all keyed by account. Entry states are `queued | review | synced` (`C:/Users/user/Documents/lazisnu/apps/pwa/src/domain.ts:105`).
- `enqueue` blocks a duplicate with `ConstraintError('Tugas sudah dicatat.')` (`storage.ts:168-194`).
- Pending-sync UI: `SyncBanner` (`C:/Users/user/Documents/lazisnu/apps/pwa/src/sync-banner.tsx:40-49`), `SyncRecovery` (`sync-recovery.tsx:37-57`), `SyncStatusModal` and `SyncIssuesSheet` (`sync-modals.tsx:32,96,139-146,191`), status derived at `main.tsx:843-846`.

**Signature capture.** Hand-rolled Pointer-Event canvas in `C:/Users/user/Documents/lazisnu/apps/pwa/src/signature.tsx`: 576×220 `:5-6`, 50 KB cap `:7`, `toDataURL` PNG `:66`, consent `:92-95`. It is used by `BaDocument` (`C:/Users/user/Documents/lazisnu/apps/pwa/src/setoran.tsx:245`).

**BA approval / signature screens.**
- `C:/Users/user/Documents/lazisnu/apps/pwa/src/setoran.tsx`: `BaPreviewSheet` `:37`, `BaHistorySheet` `:82`, `BaDocument` `:147`, `SetoranPage` `:277`, PPK/Bendahara status `:483`, countersign target `:565-566`, PDF via `window.open` `:439`.
- `C:/Users/user/Documents/lazisnu/apps/pwa/src/approvals.tsx`: `DraftReview` `:15`, `ApprovalPage` `:187`, approve `:88-94,224-231`, "Setujui" `:307-311`.

**Role gating is three layers.**
1. Client routes (`navigation.ts:7-13`).
2. Proxy allowlists in `C:/Users/user/Documents/lazisnu/apps/pwa/server.mjs`: role arrays `:17-24`, endpoint→role maps `:27-99`, method/role/account checks `:412-423`.
3. `x-pwa-account` header binds the active account (`:418-420`). Tokens live in HttpOnly cookies scoped to `/api` (`:8-9,206-208`).

**Constraints for the new flow in the proxy** (`server.mjs`):
- Bodies must be JSON, else 415 `JSON_REQUIRED` (`:150-151`).
- Default body cap 64 KB; 70 KB only for sign routes (`:149,429`).
- Unlisted routes return 404 (`:412-414`).
- CSP is `default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:` (`:353-354`).

**Testing.**
- `node --test test/*.test.mjs` with `fake-indexeddb` (`C:/Users/user/Documents/lazisnu/apps/pwa/package.json:12,24`). It is **not** vitest.
- Playwright e2e on webkit and chromium (`C:/Users/user/Documents/lazisnu/apps/pwa/playwright.config.ts:20-23`). The `e2e/` folder and playwright config are untracked in git.
- CI job `test-pwa`: `C:/Users/user/Documents/lazisnu/.github/workflows/ci.yml:477-520`.

**What `scripts/audit-mobile-pwa.mjs` enforces** (`C:/Users/user/Documents/lazisnu/scripts/audit-mobile-pwa.mjs`):
- Parses the checklist tables in `docs/mobile-blueprint.md` (`:79-102`) and the `MOBILE-PWA-CHECKLIST-CONFIG` JSON block (`:104-137`); table and config IDs must match exactly (`:139-150`).
- Each check is a file glob plus a case-insensitive regex matched per line (`:238-270`). All checks found = `lengkap` (`:374`).
- An item is done only when the doc is `[x]` **and** the agent verdict in `docs/audit/mobile-pwa-audit-verdicts.json` is `lulus` **and** auto evidence is complete (`:307-349`).
- `--strict` exits 1 on any non-deferred incomplete item (`:572-576`).
- All 74 items F0–F6 are currently `[x]` (`mobile-blueprint.md:1617-1722`). Any PWA refactor must keep every regex matching; a new feature should add a table row and a config entry in the same format (`mobile-blueprint.md:1726`).

---

## 4. WEB (`apps/web`)

**Stack.** Next 16.4.6 App Router, React 19.2.4, Tailwind 4, zustand 5 (persist), `@tanstack/react-table` 8, react-hook-form + zod 4, axios, recharts 3, sonner, lucide-react, date-fns 4, jose (`C:/Users/user/Documents/lazisnu/apps/web/package.json`).
- Scripts `:6-13`: `lint` = `eslint .`, `test` = `vitest run`, `typecheck` = `tsc --noEmit`.
- ESLint flat config is next core-web-vitals + next/typescript (`C:/Users/user/Documents/lazisnu/apps/web/eslint.config.mjs:7-13`).
- Vitest + jsdom + Testing Library (`C:/Users/user/Documents/lazisnu/apps/web/vitest.config.ts`).

**App router.** `C:/Users/user/Documents/lazisnu/apps/web/src/app/`:
- `(auth)/login`; `api/auth/{login,logout,refresh}`; `api/health`.
- `dashboard/`: overview, cans, cans/[id], assignments, assignments/[id], users, users/[id], reports, resubmit, audit-log, wa-monitor, master, setoran, rekap-mwc, produktivitas, aplikasi, plus `layout.tsx`, `loading.tsx`, `error.tsx`.
- There is no `/persetujuan`; it was deleted in Batch 11 (`C:/Users/user/Documents/lazisnu/apps/web/src/middleware.ts:24-27,58-60`).
- Middleware lives at `src/middleware.ts`, not `apps/web/middleware.ts` as the rule doc says.

**BA / setoran / periode.**
- `C:/Users/user/Documents/lazisnu/apps/web/src/app/dashboard/setoran/page.tsx`: `PeriodPicker` `:268`, `Table` `:281`, BA modal with Generate then Unduh `:309-392`, PDF deleted on close `:144-155`.
- `C:/Users/user/Documents/lazisnu/apps/web/src/lib/c1.ts:142-208` — `c1Api` (camelCase mirror of the contract).
- `C:/Users/user/Documents/lazisnu/apps/web/src/hooks/useOperationalPeriod.ts` — seeds pickers from action-based `display_period`.
- `C:/Users/user/Documents/lazisnu/apps/web/src/components/ui/PeriodPicker.tsx`.
- `dashboard/rekap-mwc/page.tsx`; `dashboard/reports/`; `dashboard/produktivitas/` exists but is not in the menu.

**Role-based menu gating.**
- `C:/Users/user/Documents/lazisnu/apps/web/src/lib/menu-config.ts:28-105` — `MENU_ITEMS` with per-item roles; `getMenuItems`.
- `C:/Users/user/Documents/lazisnu/apps/web/src/lib/role-landing.ts:9-61` — mobile-app roles vs admin roles, landing and redirect logic.
- `C:/Users/user/Documents/lazisnu/apps/web/src/components/Sidebar.tsx:25,40`.
- `middleware.ts`: JWT verified with jose `:46-49`; guards for audit-log `:73-76`, users `:79-82`, master `:86-89`, wa-monitor `:93-96`, reports `:99-101`, resubmit `:104-107`, setoran `:113-116`.

**Report / export / print / PDF.**
- CSV export only: `C:/Users/user/Documents/lazisnu/apps/web/src/app/dashboard/reports/ExportButton.tsx:35-53` (fetch `/v1/laporan/export`, blob download).
- BA PDF is server-generated, downloaded by signed URL through an anchor (`c1.ts:174-186`); generate `:193-197`, delete `:204-207`.
- No client PDF library, no `window.print`, no print CSS.

**Tables and pagination.** `C:/Users/user/Documents/lazisnu/apps/web/src/components/ui/Table.tsx` wraps TanStack with sorting only. It sets `manualPagination: true` (`:34`) and renders no pager, so each page hand-builds a "Smart Pagination Control" (`audit-log/page.tsx:335`, `cans/[id]/page.tsx:1019`, `master/page.tsx:784`, `reports/ReportsClient.tsx:127`).

**Design system.** Custom, shadcn-style but not shadcn: `cn()` with clsx + tailwind-merge (`C:/Users/user/Documents/lazisnu/apps/web/src/lib/utils.ts:4-6`).
- `C:/Users/user/Documents/lazisnu/apps/web/src/components/ui/`: Badge, Button, Card, ConfirmToast, DropdownFilter, EmptyState, FilterPills, GlassDatePicker, GlassSelect, Input, Modal, PeriodPicker, Skeleton, Table.
- Button variants: primary, danger, secondary, outline, ghost, brand, brandOutline (`Button.tsx:5-12`).
- Tokens: `globals.css` defines only `--background` and `--foreground` (`C:/Users/user/Documents/lazisnu/apps/web/src/app/globals.css:11-14`). Theme vars (`--primary`, `--accent`, `--surface-ink`, `--glass`) come from `C:/Users/user/Documents/lazisnu/apps/web/src/styles/themes.css:26-102`.
- Most dashboard pages hardcode hex colours, which `globals.css:5-9` admits.
- API responses are converted snake_case → camelCase by interceptor (`C:/Users/user/Documents/lazisnu/apps/web/src/lib/api.ts:69-70`); mobile and PWA use snake_case directly.

---

## 5. SHARED BUILDING BLOCKS

**`packages/shared-types`.** One file, `C:/Users/user/Documents/lazisnu/packages/shared-types/src/index.ts` (1210 lines): 12 enums, 14 types, 6 consts, zero runtime deps.
- **No zod here.** Enums: `UserRole :8`, `BranchKind :19`, `PpkSubmissionStatus :25` (DRAFT/PPK_SIGNED/FINAL), `BranchSubmissionStatus :32`, `PeriodStatus :39`, `PeriodDraftStatus :47`, `AssignmentStatus :60`, `SyncStatus :77`, `CanCondition :88`, `CanLifecycleStatus :100`, `CanPhysicalCondition :107`.
- Types: `SkipReasonCode :155`, `CanVisitOutcome :170`, `CollectionResultOutcome :173`, `PeriodPendingReason :297`, `PeriodWaitingFor :304`.
- Consts: `MAX_OFFICER_CORRECTION_NOMINAL = 10_000_000` `:1203`, with message `:1209`.
- Must rebuild with `pnpm build:shared` after edits (`C:/Users/user/Documents/lazisnu/packages/shared-types/README.md`).
- **Zod lives in the backend** (`zod ^4.6.6`, `C:/Users/user/Documents/lazisnu/apps/backend/package.json:57`), e.g. batch schema `C:/Users/user/Documents/lazisnu/apps/backend/src/routes/mobile/schemas.ts:1,159-234`. Web has zod only for forms.
- **Three hand-maintained DTO mirrors** exist outside shared-types: mobile `api.ts:900-1175` (snake_case), web `lib/c1.ts:9-132` (camelCase), PWA `domain.ts`.

**PDF / template code is backend-only.**
- `C:/Users/user/Documents/lazisnu/apps/backend/src/services/beritaAcara.ts` — BA text builder; `formatRupiah :60-61`.
- `C:/Users/user/Documents/lazisnu/apps/backend/src/services/baPdfService.ts` — pdf-lib; `renderBaPdf :380`; official letterhead template `C:/Users/user/Documents/lazisnu/apps/backend/src/assets/templates/ba-template-mwc.pdf` loaded `:108,149-154`; signature PNGs embedded `:226-264`.
- Supporting: `baNumbering.ts`, `baTerbilang.ts`, `bastLogo.ts`, `qrPdfService.ts`.
- `C:/Users/user/Documents/lazisnu/apps/backend/src/services/cosign.ts`: `SIGNATURE_MAX_BYTES = 50*1024 :61`; PNG magic check `:65-90`; upload to private R2 + consent audit `:97-146`; `signPpkSubmission :176`; `countersignPpkSubmission :264`; **distinct-signer guard `:304-305` ("PPK dan Bendahara harus dua orang berbeda")**.
- `C:/Users/user/Documents/lazisnu/apps/backend/src/services/r2.ts`: `uploadToR2 :45`, `downloadFromR2 :78`, `getSignedDownloadUrl :103`, `deleteFromR2 :123`.
- Nothing PDF-related is reusable client-side.

**No upload endpoint.** No `@fastify/multipart`. `photo_url` is a plain URL string on officers (`C:/Users/user/Documents/lazisnu/apps/backend/src/database/schema.ts:174`; `C:/Users/user/Documents/lazisnu/apps/backend/src/routes/admin/schemas.ts:41`).

**Date / timezone.**
- `C:/Users/user/Documents/lazisnu/apps/backend/src/services/periodCalendar.ts`: `buildPeriodBoundaries :75-86` (assign 20th 00:00, due 27th 23:59:59.999, tolerance 9th next month); `periodKey :51`; `shiftPeriod :56`; `isPeriodLocked :125`; `REOPEN_WINDOW_HOURS = 48 :155`; `checkOperationalTimezone :173`.
- `C:/Users/user/Documents/lazisnu/apps/backend/src/utils/operationalTimeZone.ts:28` — `OPERATIONAL_TIMEZONE` defaults to `Asia/Jakarta`.
- `C:/Users/user/Documents/lazisnu/docs/implementation/C1-T12-CHECKLIST-VERIFIKASI-TZ-DEPLOY-2026-09-20.md`: three layers must agree (container TZ, Node, PostgreSQL session `SHOW timezone`), because columns are `timestamp without time zone` and boundaries use the local `Date` constructor. Only `buildPeriodBoundaries` may build period dates.
- Clients are inconsistent: PWA passes `timeZone: 'Asia/Jakarta'` explicitly (`C:/Users/user/Documents/lazisnu/apps/pwa/src/main.tsx:46`); mobile `formatDate` and web `PeriodPicker` use device-local time (`C:/Users/user/Documents/lazisnu/apps/mobile/src/utils/format.ts:33-55`; `PeriodPicker.tsx:33-35`).

**Currency: no shared util.**
- Mobile: `C:/Users/user/Documents/lazisnu/apps/mobile/src/utils/format.ts` — `formatCurrency :9-16`, `formatInputCurrency :22-28`, `formatPeriod :73-87`, `periodKeyOf :93-94`.
- PWA: `C:/Users/user/Documents/lazisnu/apps/pwa/src/domain.ts:317` (`rupiah`).
- Web: about 54 inline `toLocaleString('id-ID')` calls; `C:/Users/user/Documents/lazisnu/apps/web/src/components/overview/format.ts:37`.
- Backend: `beritaAcara.ts:60`.

**Phone.** `C:/Users/user/Documents/lazisnu/apps/backend/src/utils/phone.ts` — `normalizePhoneTo62 :8-16`, `getPhoneLookupVariants :24-40` (officers store `62xxx`, users store `08xx`). Validation regex `/^62\d{5,13}$/` at `C:/Users/user/Documents/lazisnu/apps/backend/src/routes/admin/wa.ts:198`. PWA proxy masks phone server-side (`server.mjs:335-338`). No web phone util.

---

## 6. EXISTING "SESI" CONCEPT

**Today "sesi" means an authentication login session, per device.** There is no collection session.

- Table `user_sessions` (jti, device_id, device_label, user_agent, ip, last_used_at, revoked_at): `C:/Users/user/Documents/lazisnu/apps/backend/src/database/schema.ts:866-877`.
- Service header "manajemen sesi login user": `C:/Users/user/Documents/lazisnu/apps/backend/src/services/sessionService.ts:1-10`.
- Endpoints `GET /auth/sessions` and `DELETE /auth/sessions/:id`: `C:/Users/user/Documents/lazisnu/apps/backend/src/routes/auth.ts:1004,1027`.
- "Sesi Permanen Sliding" design: `C:/Users/user/Documents/lazisnu/docs/implementation/RENCANA-SESI-PERMANEN-SLIDING-2026-08-26.md`.
- UI strings: "Sesi Anda berakhir" (`C:/Users/user/Documents/lazisnu/apps/mobile/src/screens/LoginScreen.tsx:144`); "Sesi aktif" and "Cabut sesi" (`C:/Users/user/Documents/lazisnu/apps/pwa/src/account-profile.tsx:142,165`).

**Secondary senses in the same word:** camera session (`ScanScreen.tsx:57-59`), PostgreSQL session (TZ doc), agent work-session logs (`docs/implementation/SESSION-*.md`), and "sesi PPK / sesi bendahara" meaning each signer's login.

**Sessions are created and ended as follows:** created at login and on refresh, one open row per device; listed in the PWA Profil and mobile; revoked singly or all-others; never ended by network loss.

**Nothing opens or closes a field session.** Searches for sesi penjemputan/pelaksanaan, shift, or `sesi_id` return nothing in code. The nearest existing concepts are:
- **Periode** — the assignment period (20th → 27th → 9th), with OPEN / TOLERANCE / LOCKED / DIBUKA_SEBAGIAN, action-based `display_period`, and the petugas "Selesai Periode" action.
- **Kunjungan (visit)** — a single visit event on a can.

**Risks for the spec.**
- **Naming collision.** "Sesi pelaksanaan" on the same Profil screen as "Sesi aktif" will read as an auth session. It needs a distinct name and its own table.
- **Two signatures on one device.** `C:/Users/user/Documents/lazisnu/docs/implementation/C1-RENCANA-SIKLUS-PERIODE-APPROVE-BERITA-ACARA-2026-09-19.md:402` locks co-sign to two phones with `signer_id` = session owner. `C:/Users/user/Documents/lazisnu/docs/tinjauan/tinjauan-rencana-c1-b1-2026-09-19.md:229` flags "login bergantian" on one device as a suspicious audit trail. The new flow needs either a new entity that records two distinct signers captured on one device, or it must reuse the two-phone pattern.
- **Approval by a different person.** There is no generic request/approval entity. Period drafts are the closest precedent (`DRAFT`/`APPROVED`, `event_kind` PENDING → ESCALATED after 24 h, `api.ts:1018-1032`), with the server enforcing "Staf only approves".
- **Offline submit with evidence.** `actionQueue` is the right template for the action, but photos cannot ride comfortably in the JSON MMKV queue, and the backend has no upload route.
