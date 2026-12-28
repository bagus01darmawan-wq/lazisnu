# Riset: WhatsApp gateway untuk spec kirim gambar

> Catatan riset read-only untuk bahan spec. Tidak ada kode yang diubah.
>
> - **Tanggal:** 28 Des 2026 (snapshot branch `chore/harness-fase6-2026-12-27`)
> - **Snapshot commit:** `0fbf8c8` (27 Des 2026)
> - **Verifikasi ulang:** `git diff 0fbf8c8..HEAD -- apps/whatsapp-gateway apps/backend docs/whatsapp-gateway docs/WORKFLOW-GATEWAY-WHATSAPP.md` — fakta masih berlaku selama file rujukan tidak berubah.

Basis: `C:\Users\user\Documents\lazisnu` at HEAD `0fbf8c8`. Nothing was modified. Env variables are listed by name only.

## Headline findings

1. **No image or media path exists at any layer.** Four independent text-only gates block it today:
   - The job endpoint has a 4096-byte body limit and requires exactly the keys `expires_at,kind,phone,request_id,text` (`C:\Users\user\Documents\lazisnu\apps\whatsapp-gateway\src\app.ts:48`, `:66`).
   - `kind` must be `'otp'` or `'text'` (`...\apps\whatsapp-gateway\src\message-queue.ts:657`).
   - `validTextRequest` requires exactly `phone,text`, text ≤ 512 UTF-8 bytes, phone matching `^[1-9]\d{7,14}$` (`...\apps\whatsapp-gateway\src\send-text.ts:25-29`).
   - The Baileys socket is typed `sendMessage(jid, content: { text: string }, ...)` (`...\apps\whatsapp-gateway\src\baileys-transport.ts:36`, call at `:291`).
   - The queue store is one AES-256-GCM JSON file capped at 32 MiB and rewritten on every mutation, so it is not a media store (`...\apps\whatsapp-gateway\src\session-store.ts:20`, `:254-277`, `:428-430`).
2. **There is no "beneficiary" or "handover document" recipient or trigger today.** The only WhatsApp recipient is the can owner (donatur), plus officers for OTP. Berita Acara (BA) events notify staff by push only.
3. **"Never duplicate" conflicts with the agreed retry policy.** The gateway retries on `unknown`, which the owner accepted may duplicate (`...\docs\WORKFLOW-GATEWAY-WHATSAPP.md:52-55`). Idempotency exists at enqueue (request id + payload hash), not at delivery.
4. **Several branches are hard-coded to `'text'` or `'collection_receipt'`; a new kind would silently bypass them.**
   - Opt-out enforcement: `message-queue.ts:573` and `:490`.
   - Archive parser rejects `kind !== 'text'`: `session-store.ts:221`.
   - Pruning removes non-text jobs immediately: `message-queue.ts:277`.
   - Monitor sync and retention filter `message_template = 'collection_receipt'`: `...\apps\backend\src\services\waMonitorSync.ts:39` and `...\apps\backend\src\services\whatsappRetention.ts:27`.
   - `notifications.message_content` is NOT NULL: `...\apps\backend\src\database\schema.ts:479`.

---

## 1. Backend to gateway handoff

**Stages**

1. BullMQ/Redis queue `whatsapp-notifications`:
   - Options: `attempts: 10`, `backoff: { type: 'exponential', delay: 3000 }`, `removeOnComplete: true`, `removeOnFail: false` (`...\apps\backend\src\services\queues.ts:5-16`).
   - `addWhatsAppJob(data)` adds job name `'send-notification'` with `jobId: 'collection-${collectionId}'` when `collectionId` is present (`:38-40`).
2. Postgres `notifications` row, which is the idempotency record (`...\apps\backend\src\database\schema.ts:473-503`):
   - `gateway_request_id uuid` unique, `gateway_branch_id`, `gateway_payload_hash varchar(64)`.
   - `gateway_delivery_status varchar(32)`, `gateway_terminal_status varchar(16)`.
   - `gateway_had_unknown`, `gateway_late_submitted` (boolean), `gateway_attempts jsonb`.
   - `gateway_checked_at`, `gateway_poll_attempted_at`.
   - `status varchar(20)` default `'PENDING'`, `message_template`, `message_content text NOT NULL`, `recipient_phone varchar(20) NOT NULL`.
   - Added by migrations `0025_whatsapp_gateway_receipts.sql:1-6` and `0028_gw11_delivery_context.sql:1-7` in `...\apps\backend\src\database\migrations\`.
3. Gateway queue file `.gateway-queue` inside `WA_SESSION_DIR`:
   - Caps: 10,000 jobs, 10,000 archives, 32 MiB (`session-store.ts:18-20`).
   - There is no retry-counter column. Attempts are an array, plus `activeSession`, `activeCount` and `visited`.

**Job shape**

```ts
// apps/whatsapp-gateway/src/queue-types.ts:2-13
type QueueAttempt = { id: string; session: string; started: number;
  result: 'running' | 'submitted' | 'unknown' | 'not_started'; finished?: number;
  late?: 'submitted' | 'unknown'; lateAt?: number;
  messageId?: string; receipt?: DeliveryReceipt; receiptAt?: number };
type QueueJob = { id: string; branch: string; phone: string; text: string;
  kind: 'otp' | 'text' | 'service'; created: number; expires: number;
  status: 'queued' | 'sending' | 'waiting_retry' | 'waiting_event' | 'waiting_directory' | 'blocked' | 'submitted' | 'unknown' | 'expired' | 'cancelled';
  direct?: boolean; redacted?: boolean; replyPurpose?: ReplyPurpose;
  nextAt: number; activeSession: string | null; activeCount: number; visited: string[];
  eventSignature: string; eventSeen: boolean; attempts: QueueAttempt[] };
```

**Idempotency key**

- `gatewayRequestId(jobId)` is a UUIDv4 derived from `sha256("collection-notification:" + jobId)` (`...\apps\backend\src\services\whatsapp.ts:74-79`).
- `payloadHash = sha256(JSON.stringify([branchId, payload]))` (`:99`).
- Insert uses `onConflictDoNothing({ target: gatewayRequestId })` (`:100`). A hash mismatch on an existing id throws `'Gateway request identity conflicts with existing notification'` (`:102`).

**Payload shapes**

```ts
// whatsapp.ts:98  (expiresAt = (isResubmit ? correctedAt : collectedAt) + 86_400_000, :95)
{ request_id: requestId, phone: normalizePhoneTo62(data.phone), text: buildCollectionMessage(...), kind: 'text', expires_at: expiresAt }
// gatewayDeliveryStatus.ts:231-237 (OTP bypasses BullMQ)
{ request_id: input.requestId, phone: input.phone, text: input.text, kind: 'otp', expires_at: input.expiresAt }
// Direct endpoint: exactly { phone, text }  (send-text.ts:25-29, app.ts:99-104)
```

**Enqueue functions**

- `sendWhatsAppNotification(phone, ownerName, nominal, officerName, options)` (`whatsapp.ts:122-157`):
  - Calls `addWhatsAppJob`, then `prepareGatewayNotification(job.id, persisted.timestamp, persisted.data)` when the gateway is configured.
  - It uses the persisted job timestamp so the payload is stable across retries (`:89-90`, `:143-154`).
- `submitGatewayOtpJob` and `cancelGatewayBranchJob` (`...\apps\backend\src\services\gatewayDeliveryStatus.ts:217-246`, `:255-270`).
- `reconcileMissingWhatsappNotifications` (`...\apps\backend\src\services\whatsappReconciliation.ts:103-184`).

**Worker**

- It POSTs to `/v1/branches/${branchId}/jobs` with a 10 s timeout and requires HTTP 202; any other status throws and BullMQ retries (`...\apps\backend\src\workers\whatsapp.worker.ts:35-42`).
- Results:
  - `{ status: 'QUEUED', request_id }` (`:44`)
  - `{ status: 'EXPIRED', request_id }` (`:34`)
  - `{ status: 'SKIPPED', reason: 'staff_push_only' }` for legacy `'send-text'` jobs (`:17-20`)

**How the gateway receives jobs**

- HTTP only, no polling: `POST /v1/branches/:id/jobs` (`app.ts:65-72`). The gateway ticks its queue every 1000 ms and right after submit (`message-queue.ts:654`, `:668`).
- Gateway idempotency on submit (`message-queue.ts:656-669`):
  - Same id and same content returns the existing job (202).
  - Same id with different content, or an id already in archives, gives 409 `request_conflict`.
- Error codes: 400 `invalid_request`, 404 `branch_not_found`, 503 `unavailable` (`app.ts:67-71`).
- The 202 body is `visible(job)` (`message-queue.ts:121-134`):

```ts
{ id, kind, status, created, expires, recipient_masked: '••••' + last4,
  receipt: null | 'server' | 'rejected' | 'delivered' | 'read', receipt_tracking: boolean,
  next_at, event_seen, unknown, attempts: [{ id, started, finished?, result, late?, late_at?, receipt?, receipt_at? }] }
```

**Auth**

| Link | Mechanism | Ref |
|---|---|---|
| Backend to gateway | Bearer `WA_GATEWAY_QUEUE_TOKEN`; 43-char token regex; sha256 + `timingSafeEqual` | `app.ts:14-15`, `:52-61`; `whatsapp.worker.ts:38` |
| Queue token scope | Only routes flagged `queueTokenAccess`; others get 403 | `app.ts:21`, `:58-59` |
| Gateway listener | Loopback only, `127.0.0.1` | `...\apps\whatsapp-gateway\src\index.ts:93` |
| Gateway to backend directory | Bearer `WA_GATEWAY_DIRECTORY_TOKEN`; peer must be loopback; gateway accepts only `http://127.0.0.1:<port>/` | `...\apps\backend\src\routes\whatsappGatewayDirectory.ts:37`, `:103-111`; `...\apps\whatsapp-gateway\src\branch-directory.ts:43-44` |

- `WA_GATEWAY_QUEUE_URL` and `WA_GATEWAY_QUEUE_TOKEN` must be set together (`...\apps\backend\src\config\env.ts:83-91`).
- In staging and production the worker fails closed if the gateway is not configured (`whatsapp.worker.ts:51-53`).

---

## 2. Status model end to end

**Three vocabularies**

| Layer | Values | Ref |
|---|---|---|
| Gateway job | `queued`, `sending`, `waiting_retry`, `waiting_event`, `waiting_directory`, `blocked`, `submitted`, `unknown`, `expired`, `cancelled` (terminal = last four) | `queue-types.ts:6`; `message-queue.ts:17` |
| Gateway receipt | `server`, `rejected`, `delivered`, `read`, ranked in that order | `...\apps\whatsapp-gateway\src\delivery-receipts.ts:4` |
| Backend `gateway_delivery_status` | `waiting`, `sending`, `submitted`, `server`, `delivered`, `read`, `rejected`, `unknown`, `expired`, `cancelled`, `blocked` | `gatewayDeliveryStatus.ts:3` |
| Backend `notifications.status` | `PENDING`, `SENT`, `FAILED` | `...\apps\backend\src\services\waMonitorSnapshot.ts:66-67` |

**Gateway transitions** (`message-queue.ts`)

| From | To | Condition | Line |
|---|---|---|---|
| submit | `queued` or `cancelled` | `cancelled` if recipient has stopped | 663-665 |
| `queued` | `sending` | attempt created atomically | 565-578 |
| `sending` | `submitted` | transport returned `submitted` | 601 |
| `sending` | `queued` (+2 s) | `busy` or `unavailable` | 602 |
| `sending` | `waiting_retry` (+60 s, or immediate) | `unknown`; immediate if sender has 3 attempts or is disconnected | 610 |
| `sending` | `waiting_retry` (immediate) | `unknown` on OTP, sender marked exhausted | 606-609 |
| any | `waiting_event` (+5 min) | no eligible sender | 511-514 |
| any | `waiting_directory` (+5 s) | directory lookup failed | 546-547 |
| any | `blocked` | process threw | 637 |
| any | `expired` | `now >= expires` | 520, 626 |
| any non-terminal | `cancelled` | cancel endpoint, or SETUJU stop on `kind:'text'` | 490-491, 700 |
| `sending` at restart | `waiting_retry`; running attempt becomes `unknown` | restart recovery | 646 |
| non-rejected receipt | `submitted` | receipt arrives | `delivery-receipts.ts:48-52` |
| late `submitted` | `submitted` | late callback | 430 |

**Retry policy**

- Per sender: 3 attempts per cycle (`activeCount >= 3`, `message-queue.ts:557`; reset at `:539`).
- Senders: primary then backup, slots never swapped (`...\apps\whatsapp-gateway\src\sender-selection.ts:2-9`).
- Send timeout is 30 s and yields `unknown`, with a late callback (`...\apps\whatsapp-gateway\src\connection-manager.ts:48`, `:420-429`).
- There is no global attempt cap. Jobs retry until `expires_at` (24 h for collection messages), then become `expired`.
- The direct endpoint makes one attempt per sender with no queue retry (`send-text.ts:31-36`, `:109-116`). It returns 200 `submitted`, 202 `unknown`, 409 for busy or unavailable cases, and 503 otherwise.

**Receipt write-back**

- There is no webhook. The gateway writes receipts into its own encrypted queue file through `manager.onReceipt` and `applyDeliveryReceipt` (`message-queue.ts:200-221`).
- Sources:
  - Baileys `messages.update`/`upsert` status 2, 3, 4 map to `server`, `delivered`, `read` (`baileys-transport.ts:143-161`; `delivery-receipts.ts:6-9`). Status 5 (played) is deliberately not mapped.
  - Raw `ack` nodes of class `message` map to `server` or `rejected` (`baileys-transport.ts:201-216`).
  - `message-receipt.update` and `CB:receipt` are diagnostic only (`:185-197`, `:240-249`).
- The backend pulls status from `GET /v1/branches/:id/jobs` (`gatewayDeliveryStatus.ts:150-168`) and persists it under a row lock with monotonic merges (`waMonitorSnapshot.ts:22-87`; `gatewayDeliveryStatus.ts:58-101`).
- Pull triggers:
  - Reading `/wa/logs` (`...\apps\backend\src\routes\admin\wa.ts:194-265`).
  - Cron `POST /scheduler/rekonsiliasi-whatsapp` every 5 min, which calls `syncMonitorHistory` (`...\apps\backend\src\routes\scheduler.ts:453-469`).
  - Gateway-to-backend archive handoff before pruning: `POST /v1/internal/whatsapp-gateway/history-sync` (`message-queue.ts:340-411`; `whatsappGatewayDirectory.ts:138-185`).

**Backend mapping and `delivery` object**

- `deliveryStatus()` precedence: read > delivered > server > rejected (only when `submitted`/`unknown`) > submitted > sending > expired > cancelled > unknown > blocked > waiting (`gatewayDeliveryStatus.ts:30-43`).
- `/wa/logs` `delivery` shape (`wa.ts:229-238` stale, `:254-263` fresh):

```ts
{ status, stale, checkedAt, terminalStatus: 'expired' | 'cancelled' | null,
  hadUnknown, lateSubmitted, attempts: [{ started, finished, result, late, lateAt, receipt, receiptAt }],
  persistenceFailed }          // plus recipientStopped: boolean | null
```

**Dead-letter and unknown**

- The gateway has no dead-letter state. Terminal `unknown` and `blocked` are the nearest equivalents.
- Backend dead-letter is the BullMQ failed set. On the final attempt, `handleJobFailure` sets `unknown` unless stronger evidence exists (`whatsapp.worker.ts:91-97`).
- Admins can list and clean failed jobs scoped to district (`wa.ts:334-396`). Manual retry is disabled with `410 WA_MANUAL_RETRY_DISABLED` (`wa.ts:371-372`).
- Unknown is represented as:
  - Gateway job status `unknown`, or an `unknown` attempt without a confirmed receipt (`session-store.ts:388-394`).
  - Backend `gateway_delivery_status='unknown'`, `gateway_had_unknown=true`, and `attempts[].late`.
  - `stale: true` when the gateway is unreachable.
  - Report values `NO_RECORD` and `HISTORY_UNAVAILABLE`, which are not proof of non-delivery (`...\apps\backend\src\utils\whatsappRetention.ts:14-21`).
  - Missing reasons `zero_amount`, `invalid_phone`, `expired`, `no_record` (`...\apps\backend\src\services\waMonitorMissing.ts:17-24`).

---

## 3. Baileys transport

**Send functions**

- `manager.sendText(id, phone, message, onLate?, messageId?)` returns `'submitted' | 'unknown' | 'unavailable' | 'busy'` (`connection-manager.ts:413-431`).
- `transport.sendText(phone, text, messageId?)` returns boolean (`baileys-transport.ts:287-293`).
- The message id is pre-generated per attempt with `generateMessageID()` (`message-queue.ts:2`, `:564`). It is new on each attempt, so it does not dedupe across attempts.

**Media**

- No image or media code exists. A grep of gateway `src` for `image|media|upload|thumbnail|mimetype|jpeg|png` hits only the pairing QR SVG (`...\apps\whatsapp-gateway\src\dashboard.ts:307`, `qr-svg.ts`).
- There is no upload logic or media repo. Socket options are `getMessage: async () => undefined`, `enableRecentMessageCache: false`, with no cache manager (`baileys-transport.ts:85-87`).
- Baileys is pinned to `7.0.0-rc14` (`...\apps\whatsapp-gateway\package.json:17`).
- A source patch is applied at `prebuild` and `prestart`, and a hash inventory is verified in `npm test` (`package.json:8-10`; `...\apps\whatsapp-gateway\scripts\patch-baileys-offline-sync.mjs`; `verify-baileys-inventory.mjs`).

**Session and auth**

- One encrypted file per session, AES-256-GCM with AAD `lazisnu-wa-session:v1:<id>` (`session-store.ts:315-323`).
- Auth adapter `createBaileysAuth` (`...\apps\whatsapp-gateway\src\baileys-auth.ts:10-72`).
- Branch mappings and audit live in `.gateway-keycheck` (`session-store.ts:78`, `:155-177`). An flock ownership lease covers the directory (`:56-69`).
- Pairing modes are `resume`, `pair-code`, `pair-qrcode`, `pair-resume` (`baileys-transport.ts:57`).
- Reconnect is automatic only for disconnect codes 408, 428, 503, 515, with backoff `min(3000·2^tries, 30000)` (`connection-manager.ts:166-185`).
- A fatal dependency error fences every connection (`...\apps\whatsapp-gateway\src\dependency-guard.ts`; `index.ts:56-62`).
- The transport is labelled experimental and "not production ready" (`baileys-transport.ts:45-47`; `...\apps\whatsapp-gateway\README.md:79-85`).

**Env variable names**

- Gateway (`index.ts:15-30`): `WA_SESSION_DIR`, `WA_SESSION_KEY`, `WA_GATEWAY_TOKEN`, `WA_GATEWAY_QUEUE_TOKEN`, `WA_GATEWAY_PORT`, `WA_GATEWAY_EXPERIMENTAL_SOCKET`, `WA_GATEWAY_AUTO_RECOVER`, `WA_GATEWAY_DIRECTORY_URL`, `WA_GATEWAY_DIRECTORY_TOKEN`, `WA_GATEWAY_MONITOR_ENV`, `WA_DASHBOARD_PORT`, `WA_DASHBOARD_DIR`, `WA_DASHBOARD_KEY`.
- Backend (`env.ts:38-41`, `:55-58`, `:64-68`, `:77`): `WA_PROVIDER`, `WA_BUSINESS_API_URL`, `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`, `WA_GATEWAY_QUEUE_URL`, `WA_GATEWAY_QUEUE_TOKEN`, `WA_GATEWAY_DIRECTORY_TOKEN`, `WA_MONITOR_RETENTION_ENABLED`, `WHATSAPP_WORKER_ENABLED`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`.

**Limits**

- One in-flight send per session, otherwise `busy` (`connection-manager.ts:416`).
- One job at a time per branch (`message-queue.ts:627-637`).
- Queue tick 1 s; OTP jobs prioritised (`message-queue.ts:623`).
- Text ≤ 512 bytes; HTTP body ≤ 4096 bytes.
- Backend worker: limiter 2 per 1000 ms, concurrency 1 (`whatsapp.worker.ts:67-71`).

**Health and ops endpoints** (`app.ts`)

- `GET /health/live`: no auth, returns `{ status: 'live' }` (`:51`, `:63`). The Docker healthcheck uses it (`...\docker-compose.gateway-staging.yml:54-58`).
- `GET /v1/status`: queue token, returns `{ status: 'available', whatsapp: 'not_implemented' | 'fenced' | 'experimental' }` (`:64`).
- `GET /v1/ops/queue-summary`: admin token, returns `{ live_jobs, archived_jobs, pending_jobs, running_attempts, unconfirmed_jobs, pending_archive_handoffs }` (`:106-109`; `session-store.ts:396-403`).
- `GET /v1/ops/metrics`: Prometheus text (`:110-120`).

---

## 4. Existing notification triggers

**What sends WhatsApp today**

| Event | Recipient | Trigger site |
|---|---|---|
| Collection saved, nominal > 0 | Can owner | `...\apps\backend\src\routes\mobile\collections.ts:322-347` (online); `...\apps\backend\src\services\mobileSyncService.ts:434-450` (offline batch); reconciler `whatsappReconciliation.ts:168-175` |
| Correction/resubmit (cancels old job first) | Can owner | `collections.ts:699-740` |
| Login OTP | Officer | `...\apps\backend\src\routes\auth.ts:358-373` |

- Correction to Rp0 sends nothing by owner decision (`collections.ts:700-701`).
- Mobile API response field `whatsapp_status` is `'SKIPPED' | 'ENQUEUED' | 'FAILED'` (`collections.ts:322`, `:342`, `:345`).

**What does not send WhatsApp**

- BA sign and finalise only call push notifiers: `notifyPpkFinal` (`...\apps\backend\src\services\cosign.ts:411`), `notifySelisih` (`:605`), `notifyBaSiapBranch` (`:740`).
- `dispatchNotif` always returns `wa_queued: 0` (`...\apps\backend\src\services\notifications.ts:205-215`).
- BA status flow: `signPpkSubmission` DRAFT to `PPK_SIGNED` (`cosign.ts:176`, `:221`); `countersignPpkSubmission` to `FINAL` (`:264`, `:359`); `countersignBranchSubmission` to `FINAL` or `FINAL_NOL` (`:620`, `:692`).

**Recipient and domain gap**

- Phone comes from `collections.recipient_phone_snapshot`, falling back to `cans.owner_whatsapp` (`collections.ts:326-327`; `schema.ts:215`, `:345-346`; written at `...\apps\backend\src\services\collectionSubmission.ts:588`, `:832`).
- `cans.owner_phone` was dropped (migration `0030_gw19_drop_owner_phone.sql:16`).
- There is no mustahik/beneficiary table in the schema.
- BA documents are PDFs, generated lazily on download and stored privately in R2 (`...\apps\backend\src\services\baPdfService.ts:539-561`, `:572`, `:621`; `cosign.ts:976`).
- Signatures are PNGs ≤ 50 KB in R2, embedded with `doc.embedPng` (`cosign.ts:61`, `:71-83`, `:92-94`, `:113-116`; `baPdfService.ts:251`, `:362`).
- The backend has no rasteriser dependency (no sharp, canvas or pdfjs in `...\apps\backend\package.json`). The only PNG encoder is the mobile app's pure-JS `...\apps\mobile\src\signature\signaturePng.ts:1-24`.

**Templates**

- `buildCollectionMessage` (`whatsapp.ts:35-72`), stored as `message_template: 'collection_receipt'`.
- Mandatory opt-out footer `'Untuk berhenti menerima pesan dari ranting ini, balas BERHENTI.'` (`:68-69`).
- `buildOtpMessage` (`whatsapp.ts:419-421`).

**Consent and opt-out (GW-09)**

- Opt-out only. No owner opt-in field exists.
- Stop state is per phone plus branch, held in the queue file (`message-queue.ts:445-506`).
- Flow: `BERHENTI` then `SETUJU` stops; `AKTIFKAN` reactivates.
- Enforced at submit (`:663-665`), atomically at attempt creation (`:570-575`), and on the direct path (`send-text.ts:48-52`, `:100-103`).
- `'otp'` and `'service'` kinds are exempt.
- The backend reads stop state via `fetchGatewayRecipientStops` (`gatewayDeliveryStatus.ts:171-206`), surfaced as `recipientStopped` (`wa.ts:193-226`).
- Only known recipients may issue commands: `isRecipientEligible` (`whatsappGatewayDirectory.ts:41-66`).

**Phone helpers**

- `normalizePhoneTo62` and `getPhoneLookupVariants` (`...\apps\backend\src\utils\phone.ts:8-17`, `:25-42`).
- `isValidReconcilerPhone` is `^[1-9]\d{7,14}$` on the normalised number (`whatsappReconciliation.ts:72-75`).
- Gateway: `normalizePhoneDigits` and `normalizeRecipientPhone` (`message-queue.ts:62-72`). The stopped endpoint requires `^62\d{5,13}$` (`app.ts:84`).

**PII masking**

- Gateway:
  - `recipient_masked` shows only the last 4 digits; job lists omit text and phone (`message-queue.ts:127`).
  - Diagnostics print metadata only, with an HMAC trace token (`...\apps\whatsapp-gateway\src\receipt-trace.ts:5-14`; `baileys-transport.ts:151-152`).
  - Baileys logger is silent and Fastify logging is off (`baileys-transport.ts:69-74`; `app.ts:48`).
- Backend:
  - Pino redact paths cover token, password and OTP, not phone (`...\apps\backend\src\config\logger.ts:13-26`).
  - OTP paths mask the phone (`whatsapp.ts:441`; `auth.ts:386`).
  - The worker logs only job id and message (`whatsapp.worker.ts:18`, `:76`, `:80`).
  - Exceptions: `sendTemplateMessage` logs the full phone and variables (`whatsapp.ts:306`); the direct provider logs the provider response (`:255`).
  - `recipient_phone` and `message_content` are stored in plaintext and returned by `/wa/logs`, with search over them (`schema.ts:476`, `:479`; `wa.ts:164-166`, `:211-224`).
- Docs rule: never store numbers, message content, QR, OTP, tokens or session data in workflow, results, commits or chat (`WORKFLOW-GATEWAY-WHATSAPP.md:224-227`).

---

## 5. Docs

**`C:\Users\user\Documents\lazisnu\docs\WORKFLOW-GATEWAY-WHATSAPP.md`**

- Binding rules at `:25-60`. Item 4 (`:52-55`): `unknown` is reported honestly, agreed retries may duplicate, and the policy must not be changed silently.
- Staff are push-only (`:44-45`). Slots are fixed (`:46-47`).
- The work register GW-01 to GW-19 is at `:164-184`.
- New needs must reuse an ID or be linked, then added to the coverage map (`:186-200`). The template for a new item is at `:145-158`.

**`...\apps\whatsapp-gateway\README.md`**

- Integration flow (`:7-14`).
- Semantics: `202` means accepted, not delivered; only `server`, `delivered`, `read` are receipts (`:18`).
- Retention: text 60 days after `expires_at`, OTP 5 s (`:20-23`).
- Retry and the direct endpoint (`:25-32`).
- Stop protocol (`:34-40`).
- Token contract (`:56-72`).

**`...\docs\PETA-PR-INTEGRASI-GATEWAY.md`**

- Cross-part contracts 1-7 (`:73-81`). Contract 4: "ID request dan payload harus stabil saat retry; ID sama dengan payload berbeda ditolak."
- Dependent file list (`:85-109`).
- "Jangan menyamakan CI hijau dengan bukti E2E WhatsApp" (`:245-247`).

**`...\docs\whatsapp-gateway\AUDIT-TAHAP-1-LOKAL.md`**

- Flow and contract map (`:25-51`). Body is "tepat `{request_id,phone,text,kind,expires_at}`" (`:48`).
- Status mapping note (`:53`).

**`...\docs\HASIL-VERIFIKASI-GW-11-2026-12-09.md`**

- Status clarity: `submitted` means the transport returned a message id; `server`, `delivered`, `read` are separate evidence (`:149-154`).
- Owner confirmed automatic sending and retry; no manual resend (`:190-202`).
- Archive handoff design: metadata without text or phone; ack bound to snapshot version (`:251-261`, `:347-355`).
- Closed for staging scope; production promotion pending (`:365-387`).

**`...\docs\HASIL-VERIFIKASI-GW-13-2026-12-10.md`**

- End-to-end proof on staging for the text flow: `submitted` with receipt `delivered` (`:29-46`).
- Compose healthcheck and `prepare: false` fix for the Supavisor pooler (`:129-141`).

**`...\docs\HASIL-VERIFIKASI-GW-12-2026-12-09.md`**

- Covers pairing, accounts and dashboard only. The sole "image" mention is the QR SVG (`:30-34`), unrelated to media messages.

**Media statements and planned items**

- No doc states that media is supported, absent or planned. A keyword sweep for media, gambar, image, foto, lampiran, attachment, PNG and PDF across `docs\whatsapp-gateway\*` and the top-level gateway docs hits only Docker images, the QR SVG, and branch code `PNG-01`.
- The absence is implicit in the code contracts. The only stated limit is "teks 512 byte (batas teks saat ini)" (`...\docs\whatsapp-gateway\RENCANA-UJI-KAPASITAS-GW-15.md:64`).
- No GW-xx item covers a new message type.
- The PRD (FR-01 to FR-09) and gateway plans live in a private vault not in the repo, so they could not be checked (`WORKFLOW-GATEWAY-WHATSAPP.md:68-72`).

**Verification status of open items**

| ID | Status | Ref |
|---|---|---|
| GW-14 | Partially verified; token rotation, rollback and backup/restore need separate approval | `WORKFLOW-GATEWAY-WHATSAPP.md:179` |
| GW-15 | Live capacity not measured | `:180` |
| GW-16 | Collector activation deferred | `:181` |
| GW-12 | Real QR scan deferred | `:177` |
| GW-13 | Visual check outstanding | `...\docs\HASIL-VERIFIKASI-GW-13-2026-12-10.md:169-173` |

- No-resend guarantees under outage and rollback are unproven (`...\docs\whatsapp-gateway\RENCANA-IMPLEMENTASI-TAHAP-5-GANGGUAN-ROLLBACK.md:74-84`, `:105-115`).
- Binding owner decisions are summarised in `...\docs\implementation\SESSION-2026-12-09-GW01-GW10.md:40-59`.

---

## 6. Tests around the pipeline

**Gateway** (`C:\Users\user\Documents\lazisnu\apps\whatsapp-gateway\test\*.test.mjs`)

- Runner: `npm test` builds, verifies the Baileys inventory, then runs `node --test --test-concurrency=1 test/*.test.mjs` (`...\apps\whatsapp-gateway\package.json:10`). CI runs `npm test` (`...\ .github\workflows\whatsapp-gateway-image.yml:44-46`).
- Fakes:
  - Fake socket injected through `createBaileysTransportFactory(guard, makeSocket)` (`transport.test.mjs:20-30`, `:118-146`).
  - Fake transport via `createConnectionManager(store, factory)` (`gateway.test.mjs:52-83`; `send-text.test.mjs:100-114`).
  - Fake manager `{ onReceipt, onReceiptObservation, status, sendText }` (`queue-retention.test.mjs:100-105`; `queue-stop.test.mjs:42-56`).
  - In-memory store (`queue-retention.test.mjs:79-98`) or the real encrypted store in a temp dir (`:17-24`).
  - Dummy queue and directory injected into `createApp` (`queue-api.test.mjs:19-32`), exercised with `app.inject` and a spawned loopback server (`gateway.test.mjs:29-49`, `:161-208`).
- Contract tests:
  - Jobs endpoint 401/400/404/202 and the 403 scoped-versus-admin matrix (`queue-api.test.mjs:48-97`).
  - 513-byte text gives 400, and responses never echo phone or text (`send-text.test.mjs:32-38`).
  - `sendMessage` call shape `{ jid, body: { text } }` (`transport.test.mjs:25-26`).
  - Receipts (`delivery-receipts.test.mjs:13-80`).
  - BERHENTI flows and OTP failover (`queue-stop.test.mjs:78-186`).
  - Retention and handoff (`queue-retention.test.mjs:157-477`).
- No test covers media.

**Backend** (Jest, `...\apps\backend\jest.config.js:17`)

- Unit tests, in `...\apps\backend\src\services\__tests__\`:
  - `whatsappGateway.test.ts` (request id, payload stability, hash conflict, deadlines, BERHENTI footer; mocks `config/database`, `config/env`, `config/logger` and `queues` at `:11-49`).
  - `whatsapp-worker.test.ts`, `whatsapp.test.ts`, `whatsappDirectProvider.test.ts`, `whatsappWorkerDirectGate.test.ts`.
  - `gatewayDeliveryStatus.test.ts` (status mapping, cancel, fetch limits, recipient stops).
  - `whatsappReconciliation.test.ts`, `whatsappSnapshot.test.ts`, `waMonitorMissing.test.ts`.
- Integration tests (PostgreSQL 16 in CI):
  - `whatsappReconciliation.integration.test.ts`, `whatsappRetention.integration.test.ts`, `whatsappSnapshot.integration.test.ts`.
  - `...\apps\backend\src\routes\__tests__\wa-missing.integration.test.ts`, `wa-scoped-cleanup.integration.test.ts`, `wa-snapshot-concurrency.integration.test.ts`, `whatsapp-gateway-directory.test.ts`, `wa-monitor-context.test.ts`, `wa-manual-retry.test.ts`, `scheduler-whatsapp-retention.test.ts`.
- One caveat: `...\apps\backend\src\middleware\__tests__\whatsapp-queue.test.ts:82-137` only asserts hard-coded constants. Its "DLQ cleanup cron" test (`:116-130`) cites `workers/scheduler.worker.ts`, which does not exist; `workers\` contains only `whatsapp.worker.ts`.
