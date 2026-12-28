import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';
import { acquireOwnershipLease } from './ownership-lease.js';
import type { ArchivedJobHistory, QueueJob, RecipientStopState } from './queue-types.js';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const BRANCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Assignment = { primary: string | null; backup: string | null };
type Mappings = Record<string, Assignment>;
type MappingAudit = { time: number; actor: string; branch: string; before: Assignment; after: Assignment };
type MappingState = { mappings: Mappings; ownership: Record<string, string>; revision: number; audit: MappingAudit[] };
const MAX_AUDIT = 2000;
const MAX_BYTES = 8 * 1024 * 1024;
// GW-07/GW-11: plafon antrean dan arsip terpisah dari plafon file sesi di atas.
export const QUEUE_MAX_JOBS = 10_000;
export const QUEUE_MAX_ARCHIVES = 10_000;
export const QUEUE_MAX_BYTES = 32 * 1024 * 1024;
const QUEUE_MAX_STOP_ENTRIES = 10_000;
const QUEUE_CAPACITY_WARNING_BYTES = Math.floor(QUEUE_MAX_BYTES * 0.7);
const SETTLED_QUEUE_STATES = new Set(['submitted', 'unknown', 'expired', 'cancelled']);
const PENDING_QUEUE_STATES = new Set(['queued', 'sending', 'waiting_retry', 'waiting_event', 'waiting_directory', 'blocked']);
const KNOWN_ATTEMPT_RESULTS = new Set(['running', 'submitted', 'unknown', 'not_started']);
const CONFIRMED_RECEIPTS = new Set(['server', 'delivered', 'read']);
type Recovery = { enabled: boolean; dirty: boolean; retired?: boolean; paused?: boolean };
type DashboardPair = { actor: string; branch: string; slot: 'primary' | 'backup' };
type Session = { credentials: ReturnType<typeof initAuthCreds>; keys: Record<string, Record<string, unknown>>; recovery?: Recovery; dashboardPair?: DashboardPair };

function recoveryOf(session: Session): Recovery {
  if (session.recovery === undefined) return { enabled: false, dirty: false };
  if (!session.recovery || typeof session.recovery.enabled !== 'boolean' || typeof session.recovery.dirty !== 'boolean' ||
      (session.recovery.retired !== undefined && typeof session.recovery.retired !== 'boolean') ||
      (session.recovery.paused !== undefined && typeof session.recovery.paused !== 'boolean') ||
      (session.recovery.retired === true && (session.recovery.enabled || !session.recovery.dirty))) throw new Error('Invalid recovery state');
  return session.recovery;
}
function linked(session: Session) {
  return !!(session.credentials.registered && session.credentials.me?.id && session.credentials.account);
}

function accountNumber(session: Session): string | undefined {
  if (!linked(session)) return undefined;
  return /^([1-9]\d{7,14})(?::\d+)?@s\.whatsapp\.net$/.exec(session.credentials.me!.id)?.[1];
}
function mappingError(code: string): Error {
  const error = new Error('Invalid branch mapping') as NodeJS.ErrnoException;
  error.code = code;
  return error;
}
function validPart(value: string) {
  return value.length > 0 && value.length <= 512 && !['__proto__', 'prototype', 'constructor'].includes(value);
}

// One process must own the directory through a kernel-backed lease. All writers
// must cooperate and share a filesystem with working flock semantics.
export async function openSessionStore(directory: string, encryptionKey: Buffer) {
  if (!path.isAbsolute(directory) || encryptionKey.length !== 32) throw new Error('Invalid storage configuration');
  const root = path.resolve(directory);
  const stat = await lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 ||
      (typeof process.getuid === 'function' && stat.uid !== process.getuid()) || await realpath(root) !== root) {
    throw new Error('Session directory must be a private, owned, real directory');
  }
  const key = Buffer.from(encryptionKey);
  let lease: Awaited<ReturnType<typeof acquireOwnershipLease>>;
  try { lease = await acquireOwnershipLease(root); }
  catch (error) { key.fill(0); throw error; }
  async function syncDirectory() {
    const dir = await open(root, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);
    try {
      const current = await dir.stat();
      if (current.dev !== stat.dev || current.ino !== stat.ino || !current.isDirectory()) throw new Error('Session directory changed');
      await dir.sync();
    } finally { await dir.close(); }
  }
  const checkPath = path.join(root, '.gateway-keycheck');
  function parseMappings(plaintext: string): MappingState {
    if (plaintext === 'gateway-key-check-v1') return { mappings: Object.create(null) as Mappings, ownership: Object.create(null) as Record<string, string>, revision: 0, audit: [] };
    const doc: unknown = JSON.parse(plaintext);
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('Invalid key check');
    const marker = (doc as { marker?: unknown }).marker;
    const v2 = marker === 'gateway-key-check-v2' && Object.keys(doc).sort().join(',') === 'mappings,marker';
    const v3 = marker === 'gateway-key-check-v3' && Object.keys(doc).sort().join(',') === 'audit,mappings,marker,revision';
    const v4 = marker === 'gateway-key-check-v4' && Object.keys(doc).sort().join(',') === 'audit,mappings,marker,ownership,revision';
    if (!v2 && !v3 && !v4) throw new Error('Invalid key check');
    const input = (doc as { mappings?: unknown }).mappings;
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 1000) throw new Error('Invalid mappings');
    const mappings: Mappings = Object.create(null);
    const seen = new Set<string>();
    for (const [branch, raw] of Object.entries(input)) {
      if (!BRANCH_ID.test(branch) || !raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join(',') !== 'backup,primary') throw new Error('Invalid mappings');
      const value = raw as Assignment;
      if ((value.primary !== null && (typeof value.primary !== 'string' || !ID.test(value.primary))) ||
          (value.backup !== null && (typeof value.backup !== 'string' || !ID.test(value.backup))) ||
          (value.primary === null && value.backup === null)) throw new Error('Invalid mappings');
      for (const id of [value.primary, value.backup]) {
        if (id !== null) { if (seen.has(id)) throw new Error('Duplicate mapping'); seen.add(id); }
      }
      mappings[branch] = { primary: value.primary, backup: value.backup };
    }
    const ownership: Record<string, string> = Object.create(null);
    if (v4) {
      const inputOwnership = (doc as { ownership?: unknown }).ownership;
      if (!inputOwnership || typeof inputOwnership !== 'object' || Array.isArray(inputOwnership) || Object.keys(inputOwnership).length > 2000) throw new Error('Invalid session ownership');
      for (const [id, branch] of Object.entries(inputOwnership)) {
        if (!ID.test(id) || typeof branch !== 'string' || !BRANCH_ID.test(branch)) throw new Error('Invalid session ownership');
        ownership[id] = branch;
      }
    }
    for (const [branch, value] of Object.entries(mappings)) {
      for (const id of [value.primary, value.backup]) {
        if (id === null) continue;
        if (ownership[id] && ownership[id] !== branch) throw new Error('Invalid session ownership');
        if (v4 && !ownership[id]) throw new Error('Missing session ownership');
        ownership[id] = branch;
      }
    }
    const revision = (v3 || v4) ? (doc as { revision?: unknown }).revision : 0;
    const audit = (v3 || v4) ? (doc as { audit?: unknown }).audit : [];
    if (!Number.isSafeInteger(revision) || (revision as number) < 0 || !Array.isArray(audit) || audit.length > MAX_AUDIT) throw new Error('Invalid mapping audit');
    for (const event of audit) {
      if (!event || typeof event !== 'object' || Object.keys(event).sort().join(',') !== 'actor,after,before,branch,time' ||
          !Number.isSafeInteger(event.time) || event.time < 0 || (event.actor !== 'service' && (typeof event.actor !== 'string' || !ID.test(event.actor))) ||
          typeof event.branch !== 'string' || !BRANCH_ID.test(event.branch)) throw new Error('Invalid mapping audit');
      for (const value of [event.before, event.after]) {
        if (!value || typeof value !== 'object' || Object.keys(value).sort().join(',') !== 'backup,primary' ||
            (value.primary !== null && (typeof value.primary !== 'string' || !ID.test(value.primary))) ||
            (value.backup !== null && (typeof value.backup !== 'string' || !ID.test(value.backup)))) throw new Error('Invalid mapping audit');
      }
    }
    return { mappings, ownership, revision: revision as number, audit: audit as MappingAudit[] };
  }
  async function readMappingState(): Promise<MappingState> {
    const handle = await open(checkPath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > 1024 * 1024 || (info.mode & 0o077) !== 0) throw new Error('Invalid key check');
      const check: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!check || typeof check !== 'object') throw new Error('Invalid key check');
      const e = check as Record<string, unknown>;
      if (e.v !== 1 || typeof e.iv !== 'string' || typeof e.tag !== 'string' || typeof e.data !== 'string') throw new Error('Invalid key check');
      const iv = Buffer.from(e.iv, 'base64');
      const tag = Buffer.from(e.tag, 'base64');
      if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid key check');
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(Buffer.from('lazisnu-wa-keycheck:v1'));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(Buffer.from(e.data, 'base64')), decipher.final()]);
      try { return parseMappings(plaintext.toString('utf8')); } finally { plaintext.fill(0); }
    } finally { await handle.close(); }
  }
  async function readMappings(): Promise<Mappings> { return (await readMappingState()).mappings; }
  async function saveMappings(state: MappingState) {
    const plaintext = Buffer.from(JSON.stringify({ marker: 'gateway-key-check-v4', ...state }));
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from('lazisnu-wa-keycheck:v1'));
    let encrypted: Buffer;
    try { encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]); } finally { plaintext.fill(0); }
    const data = JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') });
    if (Buffer.byteLength(data) > 1024 * 1024) throw new Error('Mappings exceed storage limit');
    const temp = path.join(root, `.write-${randomUUID()}`);
    const handle = await open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(data);
      await handle.sync();
      await handle.close();
      await rename(temp, checkPath);
      await syncDirectory();
    } catch (error) {
      await handle.close().catch(() => {});
      await unlink(temp).catch(() => {});
      throw error;
    }
  }
  const queuePath = path.join(root, '.gateway-queue');
  let queueCapacityWarningSent = false;
  async function readQueue(): Promise<QueueJob[]> {
    return (await readQueueFile()).jobs;
  }
  function parseStops(raw: unknown): RecipientStopState {
    if (raw === undefined) return {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid queue');
    const stops: RecipientStopState = {};
    let entries = 0;
    for (const [branch, byPhone] of Object.entries(raw as Record<string, unknown>)) {
      if (!BRANCH_ID.test(branch) || !byPhone || typeof byPhone !== 'object' || Array.isArray(byPhone)) throw new Error('Invalid queue');
      const records: RecipientStopState[string] = {};
      for (const [phone, record] of Object.entries(byPhone as Record<string, unknown>)) {
        entries += 1;
        if (entries > QUEUE_MAX_STOP_ENTRIES || !/^\d{7,15}$/.test(phone) || !record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Invalid queue');
        const rec = record as Record<string, unknown>;
        const keys = Object.keys(rec).sort().join(',');
        const allowed = keys === 'pending,stopped' || keys === 'lastCommand,pending,stopped';
        if (!allowed || typeof rec.stopped !== 'boolean' || typeof rec.pending !== 'boolean'
          || (rec.lastCommand !== undefined && (typeof rec.lastCommand !== 'string' || rec.lastCommand.length === 0 || rec.lastCommand.length > 200))) throw new Error('Invalid queue');
        records[phone] = { stopped: rec.stopped, pending: rec.pending, ...(typeof rec.lastCommand === 'string' ? { lastCommand: rec.lastCommand } : {}) };
      }
      if (Object.keys(records).length) stops[branch] = records;
    }
    return stops;
  }
  function parseArchives(raw: unknown): ArchivedJobHistory[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > QUEUE_MAX_ARCHIVES) throw new Error('Invalid queue');
    const seen = new Set<string>();
    const archives: ArchivedJobHistory[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid queue');
      const rec = item as Record<string, unknown>;
      if ('text' in rec || 'phone' in rec) throw new Error('Invalid queue');
      const requiredKeys = ['archivedAt', 'attempts', 'branch', 'created', 'expires', 'id', 'kind', 'status', 'version'];
      const optionalKeys = ['acknowledgedVersion', 'retainUntil'];
      if (requiredKeys.some((key) => !(key in rec))
        || Object.keys(rec).some((key) => !requiredKeys.includes(key) && !optionalKeys.includes(key))) throw new Error('Invalid queue');
      if (typeof rec.id !== 'string' || !ID.test(rec.id) || seen.has(rec.id)) throw new Error('Invalid queue');
      seen.add(rec.id);
      if (typeof rec.branch !== 'string' || !BRANCH_ID.test(rec.branch)) throw new Error('Invalid queue');
      if (rec.kind !== 'text' || typeof rec.status !== 'string' || !['submitted', 'unknown', 'expired', 'cancelled'].includes(rec.status)) throw new Error('Invalid queue');
      if (!Number.isSafeInteger(rec.created) || (rec.created as number) < 0 ||
          !Number.isSafeInteger(rec.expires) || (rec.expires as number) < 0 ||
          !Number.isSafeInteger(rec.archivedAt) || (rec.archivedAt as number) < 0 ||
          !Number.isSafeInteger(rec.version) || (rec.version as number) < 1 ||
          (rec.acknowledgedVersion !== undefined && (!Number.isSafeInteger(rec.acknowledgedVersion)
            || (rec.acknowledgedVersion as number) < 1 || (rec.acknowledgedVersion as number) > (rec.version as number))) ||
          (rec.retainUntil !== undefined && (!Number.isSafeInteger(rec.retainUntil) || (rec.retainUntil as number) < 0)) ||
          !Array.isArray(rec.attempts)) throw new Error('Invalid queue');
      archives.push(rec as unknown as ArchivedJobHistory);
    }
    return archives;
  }
  async function readQueueFile(): Promise<{ jobs: QueueJob[]; stops: RecipientStopState; archives: ArchivedJobHistory[]; fileBytes: number }> {
    let handle;
    try { handle = await open(queuePath, constants.O_RDONLY | constants.O_NOFOLLOW); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { jobs: [], stops: {}, archives: [], fileBytes: 0 }; throw error; }
    try {
      const info = await handle.stat(); if (!info.isFile() || info.size > QUEUE_MAX_BYTES || (info.mode & 0o077) !== 0) throw new Error('Invalid queue store');
      const envelope = JSON.parse(await handle.readFile('utf8')) as { v: unknown; iv: string; tag: string; data: string };
      if (envelope.v !== 1 || typeof envelope.iv !== 'string' || typeof envelope.tag !== 'string' || typeof envelope.data !== 'string') throw new Error('Invalid queue store');
      const iv = Buffer.from(envelope.iv, 'base64'); const tag = Buffer.from(envelope.tag, 'base64');
      if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid queue store');
      const decipher = createDecipheriv('aes-256-gcm', key, iv); decipher.setAAD(Buffer.from('lazisnu-wa-queue:v1')); decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]);
      try {
        const data = JSON.parse(plaintext.toString('utf8')) as { jobs?: unknown; stops?: unknown; archives?: unknown };
        if (!Array.isArray(data.jobs) || data.jobs.length > QUEUE_MAX_JOBS) throw new Error('Invalid queue');
        return { jobs: data.jobs as QueueJob[], stops: parseStops(data.stops), archives: parseArchives(data.archives), fileBytes: info.size };
      }
      finally { plaintext.fill(0); }
    } finally { await handle.close(); }
  }
  async function saveQueue(jobs: QueueJob[], stops: RecipientStopState, archives: ArchivedJobHistory[] = []) {
    if (jobs.length > QUEUE_MAX_JOBS || archives.length > QUEUE_MAX_ARCHIVES) throw new Error('Queue full');
    let stopEntries = 0;
    for (const byPhone of Object.values(stops)) stopEntries += Object.keys(byPhone).length;
    if (stopEntries > QUEUE_MAX_STOP_ENTRIES) throw new Error('Queue full');
    const payload = archives.length > 0 ? { jobs, stops, archives } : { jobs, stops };
    const plaintext = Buffer.from(JSON.stringify(payload)); const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from('lazisnu-wa-queue:v1')); let encrypted: Buffer;
    try { encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]); } finally { plaintext.fill(0); }
    const data = JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') });
    const dataBytes = Buffer.byteLength(data);
    if (dataBytes > QUEUE_MAX_BYTES) throw new Error('Queue full');
    if (dataBytes >= QUEUE_CAPACITY_WARNING_BYTES) {
      if (!queueCapacityWarningSent) {
        queueCapacityWarningSent = true;
        try { process.stderr.write(`Peringatan kapasitas file antrean gateway: bytes=${dataBytes} ambang=${QUEUE_CAPACITY_WARNING_BYTES} plafon=${QUEUE_MAX_BYTES}.\n`); } catch { /* diagnostik saja */ }
      }
    } else {
      queueCapacityWarningSent = false;
    }
    const temp = path.join(root, `.write-${randomUUID()}`); const handle = await open(temp, 'wx', 0o600);
    try { await handle.writeFile(data); await handle.sync(); await handle.close(); await rename(temp, queuePath); await syncDirectory(); }
    catch (error) { await handle.close().catch(() => {}); await unlink(temp).catch(() => {}); throw error; }
  }
  // The authenticated key check also contains mappings, atomically rewritten.
  // Existing v1 checks are read as empty mappings and upgraded on first update.
  try {
    let hasKeyCheck = true;
    try {
      const handle = await open(checkPath, constants.O_RDONLY | constants.O_NOFOLLOW);
      await handle.close();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      hasKeyCheck = false;
    }
    if (!hasKeyCheck) {
      if ((await readdir(root)).some((name) => name.endsWith('.session'))) throw new Error('Missing key check');
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from('lazisnu-wa-keycheck:v1'));
      const encrypted = Buffer.concat([cipher.update('gateway-key-check-v1'), cipher.final()]);
      const check = JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') });
      const writer = await open(checkPath, 'wx', 0o600);
      try { await writer.writeFile(check); await writer.sync(); } finally { await writer.close(); }
      await syncDirectory();
    }
    await readMappingState();
  } catch (error) {
    key.fill(0);
    await lease.release();
    throw error;
  }
  let closed = false;
  let tail: Promise<unknown> = Promise.resolve();
  function serialize<T>(work: () => Promise<T>): Promise<T> {
    if (closed) return Promise.reject(new Error('Store is closed'));
    const result = tail.then(async () => { await lease.verify(); return work(); });
    tail = result.catch(() => {});
    return result;
  }
  function fileFor(id: string) {
    if (!ID.test(id)) throw new Error('Invalid session ID');
    return path.join(root, `${id}.session`);
  }
  function encrypt(id: string, session: Session) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(`lazisnu-wa-session:v1:${id}`));
    const plaintext = Buffer.from(JSON.stringify(session, BufferJSON.replacer));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    plaintext.fill(0);
    return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') });
  }
  async function read(id: string): Promise<Session> {
    const file = await open(fileFor(id), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_BYTES || (info.mode & 0o077) !== 0) throw new Error('Invalid encrypted session');
      const envelope: unknown = JSON.parse(await file.readFile('utf8'));
      if (!envelope || typeof envelope !== 'object') throw new Error('Invalid encrypted session');
      const e = envelope as Record<string, unknown>;
      if (e.v !== 1 || typeof e.iv !== 'string' || typeof e.tag !== 'string' || typeof e.data !== 'string') throw new Error('Invalid encrypted session');
      const iv = Buffer.from(e.iv, 'base64');
      const tag = Buffer.from(e.tag, 'base64');
      if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid encrypted session');
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(Buffer.from(`lazisnu-wa-session:v1:${id}`));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(Buffer.from(e.data, 'base64')), decipher.final()]);
      try {
        const session = JSON.parse(plaintext.toString('utf8'), BufferJSON.reviver) as Session;
        if (!session || typeof session.credentials !== 'object' || !session.credentials || typeof session.keys !== 'object' || !session.keys || Array.isArray(session.keys)) throw new Error('Invalid session data');
        if (session.dashboardPair !== undefined) {
          const pair = session.dashboardPair;
          if (!pair || typeof pair !== 'object' || Object.keys(pair).sort().join(',') !== 'actor,branch,slot' || !ID.test(pair.actor) || !BRANCH_ID.test(pair.branch) || (pair.slot !== 'primary' && pair.slot !== 'backup')) throw new Error('Invalid dashboard pairing');
        }
        return session;
      } finally { plaintext.fill(0); }
    } finally { await file.close(); }
  }
  async function save(id: string, session: Session, create: boolean) {
    const destination = fileFor(id);
    const data = encrypt(id, session);
    if (Buffer.byteLength(data) > MAX_BYTES) throw new Error('Session exceeds storage limit');
    if (create) {
      const handle = await open(destination, 'wx', 0o600);
      try { await handle.writeFile(data); await handle.sync(); }
      finally { await handle.close(); }
      await syncDirectory();
      return;
    }
    const temp = path.join(root, `.write-${randomUUID()}`);
    const handle = await open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(data);
      await handle.sync();
      await handle.close();
      await rename(temp, destination);
      await syncDirectory();
    } catch (error) {
      await handle.close().catch(() => {});
      await unlink(temp).catch(() => {});
      throw error;
    }
  }
  async function readQueueObservation() {
    const { jobs, archives, fileBytes } = await readQueueFile();
    let pendingJobs = 0;
    let runningAttempts = 0;
    let unconfirmedJobs = 0;
    let oldestPendingAt: number | null = null;
    for (const entry of [...jobs, ...archives]) {
      if (PENDING_QUEUE_STATES.has(entry.status)) {
        pendingJobs++;
        if (!Number.isSafeInteger(entry.created) || entry.created < 0) throw new Error('Invalid pending job timestamp');
        oldestPendingAt = Math.min(oldestPendingAt ?? entry.created, entry.created);
      } else if (!SETTLED_QUEUE_STATES.has(entry.status)) throw new Error('Invalid operational queue state');
      let unconfirmed = entry.status === 'unknown';
      for (const attempt of entry.attempts) {
        if (!KNOWN_ATTEMPT_RESULTS.has(attempt.result)) throw new Error('Invalid operational queue attempt');
        if (attempt.result === 'running') runningAttempts++;
        if (attempt.result === 'unknown' && !CONFIRMED_RECEIPTS.has(attempt.receipt ?? '')) unconfirmed = true;
      }
      if (unconfirmed) unconfirmedJobs++;
    }
    return { fileBytes, oldestPendingAt, summary: {
      live_jobs: jobs.length,
      archived_jobs: archives.length,
      pending_jobs: pendingJobs,
      running_attempts: runningAttempts,
      unconfirmed_jobs: unconfirmedJobs,
      pending_archive_handoffs: archives.filter((item) => item.acknowledgedVersion !== item.version).length,
    } };
  }
  return {
    getQueue(): Promise<QueueJob[]> { return serialize(async () => structuredClone(await readQueue())); },
    getArchives(): Promise<ArchivedJobHistory[]> { return serialize(async () => structuredClone((await readQueueFile()).archives)); },
    /** Global, read-only snapshot; unlike branch lists this includes orphaned jobs. */
    getQueueOperationsSummary() { return serialize(async () => (await readQueueObservation()).summary); },
    getQueueMonitoringSnapshot() { return serialize(readQueueObservation); },
    getStops(): Promise<RecipientStopState> { return serialize(async () => structuredClone((await readQueueFile()).stops)); },
    getRecipientStop(branchId: string, phone: string) {
      return serialize(async () => {
        const { stops } = await readQueueFile();
        const record = stops[branchId]?.[phone];
        return record ? { ...record } : undefined;
      });
    },
    findBranchBySession(id: string) {
      return serialize(async () => {
        const state = await readMappingState();
        for (const [branch, mapping] of Object.entries(state.mappings)) {
          if (mapping.primary === id || mapping.backup === id) return branch;
        }
        return undefined;
      });
    },
    mutateQueue<T>(work: (jobs: QueueJob[], stops: RecipientStopState, archives: ArchivedJobHistory[]) => T): Promise<T> {
      return serialize(async () => { const { jobs, stops, archives } = await readQueueFile(); const result = work(jobs, stops, archives); await saveQueue(jobs, stops, archives); return structuredClone(result); });
    },
    createDashboardPair(branch: string, slot: 'primary' | 'backup', actor: string, revision: number): Promise<string> {
      if (!BRANCH_ID.test(branch) || !ID.test(actor) || !['primary', 'backup'].includes(slot) || !Number.isSafeInteger(revision) || revision < 0) return Promise.reject(mappingError('INVALID_MAPPING'));
      return serialize(async () => {
        const state = await readMappingState();
        if (state.revision !== revision || state.mappings[branch]?.[slot]) throw mappingError('MAPPING_STALE');
        for (const name of await readdir(root)) {
          const match = /^([0-9a-f-]{36})\.session$/.exec(name);
          if (!match || !ID.test(match[1])) continue;
          const pair = (await read(match[1])).dashboardPair;
          if (pair && pair.branch === branch && pair.slot === slot && !state.ownership[match[1]]) throw mappingError('PAIR_IN_PROGRESS');
        }
        const id = randomUUID();
        await save(id, { credentials: initAuthCreds(), keys: {}, recovery: { enabled: false, dirty: false }, dashboardPair: { actor, branch, slot } }, true);
        return id;
      });
    },
    listDashboardPairs(branch: string): Promise<Array<{ session_id: string; actor: string; slot: 'primary' | 'backup' }>> {
      if (!BRANCH_ID.test(branch)) return Promise.reject(mappingError('INVALID_BRANCH'));
      return serialize(async () => {
        const state = await readMappingState();
        const result: Array<{ session_id: string; actor: string; slot: 'primary' | 'backup' }> = [];
        for (const name of await readdir(root)) {
          const match = /^([0-9a-f-]{36})\.session$/.exec(name);
          if (!match || !ID.test(match[1])) continue;
          const pair = (await read(match[1])).dashboardPair;
          if (pair && pair.branch === branch && !state.ownership[match[1]]) result.push({ session_id: match[1], actor: pair.actor, slot: pair.slot });
        }
        return result;
      });
    },
    getDashboardPair(id: string): Promise<DashboardPair | undefined> {
      return serialize(async () => { try { const session = await read(id); return session.dashboardPair ? { ...session.dashboardPair } : undefined; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; } });
    },
    clearDashboardPair(id: string): Promise<void> {
      return serialize(async () => { const session = await read(id); if (!session.dashboardPair) return; delete session.dashboardPair; await save(id, session, false); });
    },
    create(): Promise<string> {
      return serialize(async () => {
        const id = randomUUID();
        await save(id, { credentials: initAuthCreds(), keys: {}, recovery: { enabled: false, dirty: false } }, true);
        return id;
      });
    },
    exists(id: string): Promise<boolean> {
      return serialize(async () => {
        try { await read(id); return true; }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
      });
    },
    getRecovery(id: string) {
      return serialize(async () => ({ ...recoveryOf(await read(id)) }));
    },
    setRecovery(id: string, enabled: boolean, { pauseMapped = false } = {}) {
      return serialize(async () => {
        const session = await read(id);
        const current = recoveryOf(session);
        if (enabled && (!linked(session) || current.retired)) throw new Error('Session not eligible for recovery');
        session.recovery = { ...current, enabled, ...(pauseMapped ? { paused: true } : enabled && current.paused ? { paused: false } : {}) };
        await save(id, session, false);
      });
    },
    pauseMappedSession(branch: string, slot: 'primary' | 'backup', revision: number): Promise<string> {
      return serialize(async () => {
        const state = await readMappingState();
        if (state.revision !== revision) throw mappingError('MAPPING_STALE');
        const id = state.mappings[branch]?.[slot];
        if (!id) throw mappingError('SESSION_NOT_FOUND');
        const session = await read(id); const recovery = recoveryOf(session);
        session.recovery = { ...recovery, enabled: false, paused: true };
        await save(id, session, false); return id;
      });
    },
    markConnectionStarting(id: string, { automatic = false, resumeLinked = false, mapped, autoReconnect = false }: { automatic?: boolean; resumeLinked?: boolean; mapped?: { branch: string; slot: 'primary' | 'backup' }; autoReconnect?: boolean } = {}) {
      return serialize(async () => {
        const session = await read(id);
        const current = recoveryOf(session);
        if (mapped && (!BRANCH_ID.test(mapped.branch) || (await readMappingState()).mappings[mapped.branch]?.[mapped.slot] !== id || current.paused)) throw new Error('Session mapping changed or paused');
        if (autoReconnect && (current.paused || (!mapped && !session.dashboardPair))) throw new Error('Session is no longer available for reconnect');
        if (current.retired || (current.dirty && (!resumeLinked || !accountNumber(session)))) throw new Error('Session requires inspection');
        if (resumeLinked && !accountNumber(session)) throw new Error('Session is not linked');
        if (automatic && !current.enabled) {
          const error = new Error('Automatic recovery disabled') as NodeJS.ErrnoException;
          error.code = 'RECOVERY_DISABLED';
          throw error;
        }
        session.recovery = { ...current, dirty: true, ...(!automatic && !autoReconnect && resumeLinked && !mapped && current.paused ? { paused: false } : {}) };
        await save(id, session, false);
      });
    },
    markConnectionClean(id: string) {
      return serialize(async () => {
        const session = await read(id);
        const current = recoveryOf(session);
        if (current.retired) throw new Error('Session retired');
        session.recovery = { ...current, dirty: false };
        await save(id, session, false);
      });
    },
    retireSession(id: string) {
      return serialize(async () => {
        const session = await read(id);
        const current = recoveryOf(session);
        if (current.retired) return;
        if (!current.dirty) {
          const error = new Error('Session does not require inspection') as NodeJS.ErrnoException;
          error.code = 'SESSION_NOT_DIRTY';
          throw error;
        }
        // Permanently disable this session; preserve its encrypted credentials.
        // This never logs out, deletes, migrates, or creates another session.
        session.recovery = { enabled: false, dirty: true, retired: true };
        await save(id, session, false);
      });
    },
    listRecovery() {
      return serialize(async () => {
        const candidates: string[] = [];
        let blocked = 0;
        for (const entry of await readdir(root)) {
          if (!entry.endsWith('.session')) continue;
          const id = entry.slice(0, -'.session'.length);
          if (!ID.test(id)) throw new Error('Unexpected session filename');
          const session = await read(id);
          const recovery = recoveryOf(session);
          if (recovery.retired || !recovery.enabled) continue;
          if (!accountNumber(session)) blocked += 1;
          else candidates.push(id);
        }
        return { candidates: candidates.sort(), blocked };
      });
    },
    listMappedLinkedSessions({ includePaused = false } = {}): Promise<Array<{ id: string; branch: string; slot: 'primary' | 'backup' }>> {
      return serialize(async () => {
        const state = await readMappingState();
        const result: Array<{ id: string; branch: string; slot: 'primary' | 'backup' }> = [];
        for (const [branch, mapping] of Object.entries(state.mappings)) {
          for (const slot of ['primary', 'backup'] as const) {
            const id = mapping[slot]; if (!id) continue;
            const session = await read(id);
            const recovery = recoveryOf(session);
            if (accountNumber(session) && !recovery.retired && (includePaused || !recovery.paused)) result.push({ id, branch, slot });
          }
        }
        return result;
      });
    },
    getBranchMapping(branch: string): Promise<Assignment> {
      if (!BRANCH_ID.test(branch)) return Promise.reject(mappingError('INVALID_BRANCH'));
      return serialize(async () => {
        const mappings = await readMappings();
        return mappings[branch] ? { ...mappings[branch] } : { primary: null, backup: null };
      });
    },
    getBranchMappingVersion(branch: string): Promise<{ mapping: Assignment; revision: number }> {
      if (!BRANCH_ID.test(branch)) return Promise.reject(mappingError('INVALID_BRANCH'));
      return serialize(async () => {
        const state = await readMappingState();
        return { mapping: state.mappings[branch] ? { ...state.mappings[branch] } : { primary: null, backup: null }, revision: state.revision };
      });
    },
    listMappingAudit() { return serialize(async () => (await readMappingState()).audit.map((event) => ({ ...event, before: { ...event.before }, after: { ...event.after } }))); },
    listOwnedSessions(branch: string): Promise<string[]> {
      if (!BRANCH_ID.test(branch)) return Promise.reject(mappingError('INVALID_BRANCH'));
      return serialize(async () => Object.entries((await readMappingState()).ownership).filter(([, owner]) => owner === branch).map(([id]) => id).sort());
    },
    setBranchMapping(branch: string, assignment: Assignment, options: { expectedRevision?: number; actor?: string } = {}): Promise<Assignment> {
      if (!BRANCH_ID.test(branch)) return Promise.reject(mappingError('INVALID_BRANCH'));
      if (!assignment || (assignment.primary !== null && (typeof assignment.primary !== 'string' || !ID.test(assignment.primary))) ||
          (assignment.backup !== null && (typeof assignment.backup !== 'string' || !ID.test(assignment.backup))) ||
          (assignment.primary !== null && assignment.primary === assignment.backup)) return Promise.reject(mappingError('INVALID_MAPPING'));
      if (options.actor !== undefined && options.actor !== 'service' && !ID.test(options.actor)) return Promise.reject(mappingError('INVALID_ACTOR'));
      return serialize(async () => {
        const state = await readMappingState();
        if (options.expectedRevision !== undefined && options.expectedRevision !== state.revision) throw mappingError('MAPPING_STALE');
        const mappings = state.mappings;
        const before = mappings[branch] ? { ...mappings[branch] } : { primary: null, backup: null };
        if (before.primary === assignment.primary && before.backup === assignment.backup) return { ...assignment };
        if (state.audit.length >= MAX_AUDIT || state.revision >= Number.MAX_SAFE_INTEGER) throw mappingError('MAPPING_AUDIT_FULL');
        for (const id of [assignment.primary, assignment.backup]) {
          if (id === null) continue;
          if (state.ownership[id] && state.ownership[id] !== branch) throw mappingError('MAPPING_OWNERSHIP');
          state.ownership[id] = branch;
        }
        if (Object.keys(state.ownership).length > 2000) throw mappingError('MAPPING_LIMIT');
        if (assignment.primary === null && assignment.backup === null) delete mappings[branch];
        else mappings[branch] = { ...assignment };
        if (Object.keys(mappings).length > 1000) throw mappingError('MAPPING_LIMIT');
        const numberOwners = new Map<string, string>();
        for (const [id, owner] of Object.entries(state.ownership)) {
          let owned: Session;
          try { owned = await read(id); }
          catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw mappingError('MAPPING_SESSION_NOT_FOUND');
            throw error;
          }
          const number = accountNumber(owned);
          if (!number) throw mappingError('MAPPING_SESSION_NOT_LINKED');
          const previousOwner = numberOwners.get(number);
          if (previousOwner && previousOwner !== owner) throw mappingError('MAPPING_OWNERSHIP');
          numberOwners.set(number, owner);
        }
        // Validate the complete proposed state under the same store lock, so
        // concurrent changes cannot assign one session or number twice.
        const seenSessions = new Set<string>();
        const seenNumbers = new Set<string>();
        for (const [mappedBranch, value] of Object.entries(mappings)) {
          for (const id of [value.primary, value.backup]) {
            if (id === null) continue;
            if (seenSessions.has(id)) throw mappingError('MAPPING_CONFLICT');
            seenSessions.add(id);
            let session: Session;
            try { session = await read(id); }
            catch (error) {
              if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw mappingError('MAPPING_SESSION_NOT_FOUND');
              throw error;
            }
            const number = accountNumber(session);
            if (!number) throw mappingError('MAPPING_SESSION_NOT_LINKED');
            if (mappedBranch === branch && recoveryOf(session).retired) throw mappingError('MAPPING_SESSION_RETIRED');
            if (seenNumbers.has(number)) throw mappingError('MAPPING_CONFLICT');
            seenNumbers.add(number);
          }
        }
        state.revision += 1;
        state.audit.push({ time: Date.now(), actor: options.actor ?? 'service', branch, before, after: { ...assignment } });
        await saveMappings(state);
        return { ...assignment };
      });
    },
    loadCredentials(id: string) { return serialize(async () => (await read(id)).credentials); },
    getLinkStatus(id: string) {
      return serialize(async () => {
        const session = await read(id);
        return { registered: session.credentials.registered === true, structurally_linked: !!accountNumber(session), retired: recoveryOf(session).retired === true };
      });
    },
    saveCredentials(id: string, credentials: ReturnType<typeof initAuthCreds>) {
      return serialize(async () => {
        const session = await read(id);
        if (recoveryOf(session).retired) throw new Error('Session retired');
        const state = await readMappingState();
        const owned = Object.hasOwn(state.ownership, id);
        if (owned && (!accountNumber(session) || accountNumber(session) !== accountNumber({ ...session, credentials }))) {
          throw mappingError('MAPPED_IDENTITY_CHANGED');
        }
        session.credentials = credentials;
        await save(id, session, false);
      });
    },
    getKeys(id: string, type: string, ids: string[]) {
      return serialize(async () => {
        if (!validPart(type) || ids.some((item) => !validPart(item))) throw new Error('Invalid key identifier');
        const session = await read(id);
        const result: Record<string, unknown> = Object.create(null);
        const bucket = Object.hasOwn(session.keys, type) ? session.keys[type] : undefined;
        for (const key of ids) {
          let value = bucket && Object.hasOwn(bucket, key) ? bucket[key] : undefined;
          if (value != null && type === 'app-state-sync-key') value = proto.Message.AppStateSyncKeyData.fromObject(value as Parameters<typeof proto.Message.AppStateSyncKeyData.fromObject>[0]);
          if (value != null) result[key] = value;
        }
        return result;
      });
    },
    setKeys(id: string, updates: Record<string, Record<string, unknown | null>>) {
      return serialize(async () => {
        const session = await read(id);
        if (recoveryOf(session).retired) throw new Error('Session retired');
        for (const [type, values] of Object.entries(updates)) {
          if (!validPart(type) || !values || typeof values !== 'object') throw new Error('Invalid key update');
          if (!Object.hasOwn(session.keys, type)) session.keys[type] = Object.create(null);
          for (const [key, value] of Object.entries(values)) {
            if (!validPart(key)) throw new Error('Invalid key identifier');
            if (value == null) delete session.keys[type][key];
            else session.keys[type][key] = value;
          }
        }
        await save(id, session, false);
      });
    },
    async close() {
      if (closed) return;
      closed = true;
      await tail;
      key.fill(0);
      try { await lease.verify(); }
      finally { await lease.release(); }
    }
  };
}
