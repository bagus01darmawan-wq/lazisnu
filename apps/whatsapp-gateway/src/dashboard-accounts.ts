import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt as callbackScrypt, timingSafeEqual } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { acquireOwnershipLease } from './ownership-lease.js';

const scrypt = promisify(callbackScrypt);
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DUMMY_SALT = Buffer.alloc(16, 42);
type Role = 'admin' | 'branch';
type Account = { id: string; username: string; role: Role; branchId: string | null; active: boolean; mustChange: boolean; version: number; salt: string; hash: string };
export type PublicAccount = Omit<Account, 'salt' | 'hash'>;
type AccountAudit = { time: number; actor: string; target: string; action: 'bootstrap' | 'create' | 'password_change' | 'password_reset' | 'enable' | 'disable' | 'login' | 'logout' | 'directory_view' | 'branch_view' | 'accounts_view' | 'audit_view' };
type BrowserSession = { tokenHash: string; accountId: string; version: number; csrf: string; expires: number };
type Accounts = { v: 1; accounts: Account[]; audit?: AccountAudit[]; browserSessions?: BrowserSession[] };
const MAX_AUDIT = 2000;
const publicAccount = ({ salt: _salt, hash: _hash, ...item }: Account): PublicAccount => ({ ...item });
function validPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 12 && Buffer.byteLength(password) <= 128;
}
async function passwordHash(password: string, salt: Buffer) {
  return await scrypt(password, salt, 64) as Buffer;
}
function failure(code: string) { const error = new Error('Account operation failed') as NodeJS.ErrnoException; error.code = code; return error; }
function validateDoc(doc: unknown): Accounts {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || (doc as Accounts).v !== 1 || !Array.isArray((doc as Accounts).accounts) || (doc as Accounts).accounts.length < 1 || (doc as Accounts).accounts.length > 200) throw new Error('Invalid account store');
  const ids = new Set<string>(); const names = new Set<string>(); const branches = new Set<string>();
  for (const item of (doc as Accounts).accounts) {
    if (!item || typeof item !== 'object' || !USER_ID.test(item.id) || !USERNAME.test(item.username) || !['admin', 'branch'].includes(item.role) ||
        (item.role === 'admin' && item.branchId !== null) || (item.role === 'branch' && (typeof item.branchId !== 'string' || !UUID.test(item.branchId))) ||
        typeof item.active !== 'boolean' || typeof item.mustChange !== 'boolean' || !Number.isSafeInteger(item.version) || item.version < 1 ||
        typeof item.salt !== 'string' || Buffer.from(item.salt, 'base64').length !== 16 || typeof item.hash !== 'string' || Buffer.from(item.hash, 'base64').length !== 64 || ids.has(item.id) || names.has(item.username)) throw new Error('Invalid account store');
    if (item.branchId && branches.has(item.branchId)) throw new Error('Invalid account store');
    ids.add(item.id); names.add(item.username); if (item.branchId) branches.add(item.branchId);
  }
  if (!(doc as Accounts).accounts.some((item) => item.role === 'admin' && item.active)) throw new Error('No active administrator');
  const audit = (doc as Accounts).audit;
  if (audit !== undefined) {
    if (!Array.isArray(audit) || audit.length > MAX_AUDIT) throw new Error('Invalid account audit');
    for (const event of audit) {
      if (!event || typeof event !== 'object' || Object.keys(event).sort().join(',') !== 'action,actor,target,time' ||
          !Number.isSafeInteger(event.time) || event.time < 0 || (event.actor !== 'bootstrap' && !USER_ID.test(event.actor)) ||
          !UUID.test(event.target) || !['bootstrap', 'create', 'password_change', 'password_reset', 'enable', 'disable', 'login', 'logout', 'directory_view', 'branch_view', 'accounts_view', 'audit_view'].includes(event.action)) throw new Error('Invalid account audit');
    }
  }
  const sessions = (doc as Accounts).browserSessions;
  if (sessions !== undefined) {
    if (!Array.isArray(sessions) || sessions.length > 500) throw new Error('Invalid browser sessions');
    const tokens = new Set<string>();
    for (const session of sessions) {
      if (!session || typeof session !== 'object' || Object.keys(session).sort().join(',') !== 'accountId,csrf,expires,tokenHash,version' ||
          typeof session.tokenHash !== 'string' || !/^[0-9a-f]{64}$/.test(session.tokenHash) || tokens.has(session.tokenHash) ||
          typeof session.accountId !== 'string' || !USER_ID.test(session.accountId) || !Number.isSafeInteger(session.version) || session.version < 1 ||
          typeof session.csrf !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(session.csrf) || !Number.isSafeInteger(session.expires) || session.expires < 1) throw new Error('Invalid browser session');
      tokens.add(session.tokenHash);
    }
  }
  return doc as Accounts;
}

// Dedicated directory and lease, separate from WhatsApp session storage.
// Startup never creates/reinitializes an absent or unreadable account file.
export async function openDashboardAccounts(directory: string, encryptionKey: Buffer, bootstrap?: { username: string; password: string }) {
  if (!path.isAbsolute(directory) || encryptionKey.length !== 32) throw new Error('Invalid dashboard configuration');
  const root = path.resolve(directory); const stat = await lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 ||
      (typeof process.getuid === 'function' && stat.uid !== process.getuid()) || await realpath(root) !== root) throw new Error('Invalid dashboard directory');
  const key = Buffer.from(encryptionKey);
  let lease: Awaited<ReturnType<typeof acquireOwnershipLease>>;
  try { lease = await acquireOwnershipLease(root); } catch (error) { key.fill(0); throw error; }
  const file = path.join(root, '.dashboard-accounts');
  async function syncDirectory() {
    const handle = await open(root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try { const current = await handle.stat(); if (current.dev !== stat.dev || current.ino !== stat.ino) throw new Error('Directory changed'); await handle.sync(); }
    finally { await handle.close(); }
  }
  function encrypt(doc: Accounts) {
    const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key, iv); cipher.setAAD(Buffer.from('lazisnu-wa-dashboard-accounts:v1'));
    const plaintext = Buffer.from(JSON.stringify(doc)); let ciphertext: Buffer;
    try { ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]); } finally { plaintext.fill(0); }
    return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') });
  }
  async function read(): Promise<Accounts> {
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await handle.stat(); if (!info.isFile() || info.size > 1024 * 1024 || (info.mode & 0o077) !== 0) throw new Error('Invalid account store');
      const envelope: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!envelope || typeof envelope !== 'object') throw new Error('Invalid account store');
      const e = envelope as Record<string, unknown>;
      if (e.v !== 1 || typeof e.iv !== 'string' || typeof e.tag !== 'string' || typeof e.data !== 'string') throw new Error('Invalid account store');
      const iv = Buffer.from(e.iv, 'base64'); const tag = Buffer.from(e.tag, 'base64');
      if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid account store');
      const decipher = createDecipheriv('aes-256-gcm', key, iv); decipher.setAAD(Buffer.from('lazisnu-wa-dashboard-accounts:v1')); decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(Buffer.from(e.data, 'base64')), decipher.final()]);
      try { return validateDoc(JSON.parse(plaintext.toString('utf8'))); } finally { plaintext.fill(0); }
    } finally { await handle.close(); }
  }
  async function save(doc: Accounts, create = false) {
    validateDoc(doc); const data = encrypt(doc);
    if (Buffer.byteLength(data) > 1024 * 1024) throw new Error('Account store too large');
    const target = create ? file : path.join(root, `.write-${randomUUID()}`);
    const handle = await open(target, 'wx', 0o600);
    try { await handle.writeFile(data); await handle.sync(); await handle.close(); if (!create) await rename(target, file); await syncDirectory(); }
    catch (error) { await handle.close().catch(() => {}); if (!create) await unlink(target).catch(() => {}); throw error; }
  }
  try {
    if (bootstrap) {
      if (!USERNAME.test(bootstrap.username) || !validPassword(bootstrap.password)) throw new Error('Invalid bootstrap account');
      const salt = randomBytes(16); const hash = await passwordHash(bootstrap.password, salt);
      const id = randomUUID();
      await save({ v: 1, accounts: [{ id, username: bootstrap.username, role: 'admin', branchId: null, active: true, mustChange: true, version: 1, salt: salt.toString('base64'), hash: hash.toString('base64') }], audit: [{ time: Date.now(), actor: 'bootstrap', target: id, action: 'bootstrap' }] }, true);
      hash.fill(0);
    }
    await read();
  } catch (error) { key.fill(0); await lease.release(); throw error; }
  let closed = false; let tail: Promise<unknown> = Promise.resolve();
  function serial<T>(work: () => Promise<T>): Promise<T> {
    if (closed) return Promise.reject(new Error('Store closed'));
    const result = tail.then(async () => { await lease.verify(); return work(); });
    tail = result.catch(() => {}); return result;
  }
  function appendAudit(doc: Accounts, actor: string, target: string, action: AccountAudit['action']) {
    doc.audit ??= [];
    if (doc.audit.length >= MAX_AUDIT) throw failure('ACCOUNT_AUDIT_FULL');
    doc.audit.push({ time: Date.now(), actor, target, action });
  }
  function requireAdmin(doc: Accounts, actor: PublicAccount) {
    const current = doc.accounts.find((item) => item.id === actor.id);
    if (!current || !current.active || current.mustChange || current.role !== 'admin' || current.version !== actor.version) throw failure('ACTOR_REVOKED');
  }
  return {
    getBrowserSession(tokenHash: string): Promise<{ account: PublicAccount; session: BrowserSession } | undefined> {
      if (!/^[0-9a-f]{64}$/.test(tokenHash)) return Promise.resolve(undefined);
      return serial(async () => {
        const doc = await read(); const session = doc.browserSessions?.find((item) => item.tokenHash === tokenHash);
        if (!session || session.expires <= Date.now()) return undefined;
        const account = doc.accounts.find((item) => item.id === session.accountId);
        if (!account || !account.active || account.version !== session.version) return undefined;
        return { account: publicAccount(account), session: { ...session } };
      });
    },
    createBrowserSession(actor: PublicAccount, tokenHash: string, csrf: string, expires: number, previousHash?: string): Promise<void> {
      if (!/^[0-9a-f]{64}$/.test(tokenHash) || !/^[A-Za-z0-9_-]{43}$/.test(csrf) || !Number.isSafeInteger(expires) || expires <= Date.now() || (previousHash !== undefined && !/^[0-9a-f]{64}$/.test(previousHash))) return Promise.reject(failure('INVALID_SESSION'));
      return serial(async () => {
        const doc = await read(); const current = doc.accounts.find((item) => item.id === actor.id);
        if (!current || !current.active || current.version !== actor.version) throw failure('ACTOR_REVOKED');
        doc.browserSessions = (doc.browserSessions ?? []).filter((item) => item.expires > Date.now() && item.tokenHash !== previousHash && doc.accounts.some((account) => account.id === item.accountId && account.active && account.version === item.version));
        if (doc.browserSessions.length >= 500) throw failure('SESSION_LIMIT');
        doc.browserSessions.push({ tokenHash, accountId: current.id, version: current.version, csrf, expires });
        appendAudit(doc, current.id, current.id, 'login'); await save(doc);
      });
    },
    removeBrowserSession(tokenHash: string): Promise<void> {
      if (!/^[0-9a-f]{64}$/.test(tokenHash)) return Promise.reject(failure('INVALID_SESSION'));
      return serial(async () => {
        const doc = await read(); const before = doc.browserSessions?.length ?? 0;
        doc.browserSessions = (doc.browserSessions ?? []).filter((item) => item.tokenHash !== tokenHash);
        if (doc.browserSessions.length !== before) await save(doc);
      });
    },
    async authenticate(username: string, password: string): Promise<PublicAccount | undefined> {
      if (typeof username !== 'string' || !USERNAME.test(username) || typeof password !== 'string' || Buffer.byteLength(password) > 128) return undefined;
      const account = await serial(async () => (await read()).accounts.find((item) => item.username === username));
      const salt = account ? Buffer.from(account.salt, 'base64') : DUMMY_SALT;
      const actual = await passwordHash(password, salt);
      const expected = account ? Buffer.from(account.hash, 'base64') : Buffer.alloc(64);
      const matched = timingSafeEqual(actual, expected); actual.fill(0); expected.fill(0);
      if (!matched || !account?.active) return undefined;
      return serial(async () => {
        const current = (await read()).accounts.find((item) => item.id === account.id);
        return current?.active && current.version === account.version ? publicAccount(current) : undefined;
      });
    },
    get(id: string): Promise<PublicAccount | undefined> { return serial(async () => { const account = (await read()).accounts.find((item) => item.id === id); return account ? publicAccount(account) : undefined; }); },
    list(): Promise<PublicAccount[]> { return serial(async () => (await read()).accounts.map(publicAccount)); },
    listAudit(actor: PublicAccount) { return serial(async () => { const doc = await read(); requireAdmin(doc, actor); return (doc.audit ?? []).map((event) => ({ ...event })); }); },
    runAuthorized<T>(actor: PublicAccount, branch: string, work: () => Promise<T>): Promise<T> {
      return serial(async () => {
        const current = (await read()).accounts.find((item) => item.id === actor.id);
        if (!current || !current.active || current.mustChange || current.version !== actor.version ||
            (current.role === 'branch' && current.branchId !== branch)) throw failure('ACTOR_REVOKED');
        return work();
      });
    },
    recordView(actor: PublicAccount, action: 'directory_view' | 'branch_view' | 'accounts_view' | 'audit_view', target: string) {
      if (!UUID.test(target)) return Promise.reject(failure('INVALID_ACCOUNT'));
      return serial(async () => {
        const doc = await read(); const current = doc.accounts.find((item) => item.id === actor.id);
        if (!current || !current.active || current.mustChange || current.version !== actor.version ||
            ((action === 'accounts_view' || action === 'audit_view') && current.role !== 'admin') ||
            (action === 'branch_view' && current.role === 'branch' && current.branchId !== target)) throw failure('ACTOR_REVOKED');
        appendAudit(doc, actor.id, target, action); await save(doc);
      });
    },
    recordAccess(actor: PublicAccount, action: 'login' | 'logout') {
      return serial(async () => {
        const doc = await read(); const current = doc.accounts.find((item) => item.id === actor.id);
        if (!current || !current.active || current.version !== actor.version) throw failure('ACTOR_REVOKED');
        appendAudit(doc, actor.id, actor.id, action); await save(doc);
      });
    },
    async create(actor: PublicAccount, input: { username: string; password: string; role: Role; branchId: string | null }): Promise<PublicAccount> {
      if (!USERNAME.test(input.username) || !validPassword(input.password) || !['admin', 'branch'].includes(input.role) ||
          (input.role === 'admin' ? input.branchId !== null : typeof input.branchId !== 'string' || !UUID.test(input.branchId))) throw failure('INVALID_ACCOUNT');
      const salt = randomBytes(16); const hash = await passwordHash(input.password, salt);
      try { return await serial(async () => {
        const doc = await read();
        requireAdmin(doc, actor);
        if (doc.accounts.length >= 200 || doc.accounts.some((item) => item.username === input.username || (input.branchId && item.branchId === input.branchId))) throw failure('ACCOUNT_CONFLICT');
        const account: Account = { id: randomUUID(), username: input.username, role: input.role, branchId: input.branchId, active: true, mustChange: true, version: 1, salt: salt.toString('base64'), hash: hash.toString('base64') };
        doc.accounts.push(account); appendAudit(doc, actor.id, account.id, 'create'); await save(doc); return publicAccount(account);
      }); } finally { hash.fill(0); }
    },
    async changePassword(id: string, expectedVersion: number, password: string, requireChange: boolean): Promise<void> {
      if (!validPassword(password)) throw failure('INVALID_PASSWORD');
      const salt = randomBytes(16); const hash = await passwordHash(password, salt);
      try { await serial(async () => {
        const doc = await read(); const account = doc.accounts.find((item) => item.id === id);
        if (!account || account.version !== expectedVersion) throw failure('ACCOUNT_CHANGED');
        account.salt = salt.toString('base64'); account.hash = hash.toString('base64'); account.mustChange = requireChange; account.version += 1; appendAudit(doc, id, id, 'password_change'); await save(doc);
      }); } finally { hash.fill(0); }
    },
    async resetPassword(actor: PublicAccount, id: string, password: string): Promise<void> {
      if (!validPassword(password)) throw failure('INVALID_PASSWORD');
      const salt = randomBytes(16); const hash = await passwordHash(password, salt);
      try { await serial(async () => {
        const doc = await read(); requireAdmin(doc, actor);
        const account = doc.accounts.find((item) => item.id === id);
        if (!account) throw failure('ACCOUNT_NOT_FOUND');
        account.salt = salt.toString('base64'); account.hash = hash.toString('base64'); account.mustChange = true; account.version += 1; appendAudit(doc, actor.id, id, 'password_reset'); await save(doc);
      }); } finally { hash.fill(0); }
    },
    setActive(actor: PublicAccount, id: string, active: boolean): Promise<void> {
      return serial(async () => {
        const doc = await read(); requireAdmin(doc, actor);
        const account = doc.accounts.find((item) => item.id === id);
        if (!account) throw failure('ACCOUNT_NOT_FOUND');
        if (!active && account.role === 'admin' && doc.accounts.filter((item) => item.role === 'admin' && item.active).length === 1) throw failure('LAST_ADMIN');
        if (account.active !== active) { account.active = active; account.version += 1; appendAudit(doc, actor.id, id, active ? 'enable' : 'disable'); await save(doc); }
      });
    },
    async close() { if (closed) return; closed = true; await tail; key.fill(0); try { await lease.verify(); } finally { await lease.release(); } },
  };
}
