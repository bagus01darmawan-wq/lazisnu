import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type { openDashboardAccounts, PublicAccount } from './dashboard-accounts.js';
import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';
import type { BranchDirectory } from './branch-directory.js';
import { dashboardHtml, dashboardCss, dashboardJs } from './dashboard-ui.js';
import { sendBranchText, sendHttpStatus, validTextRequest } from './send-text.js';
import type { createMessageQueue } from './message-queue.js';
import { qrPayloadToSvg } from './qr-svg.js';

type Accounts = Awaited<ReturnType<typeof openDashboardAccounts>>;
type Store = Awaited<ReturnType<typeof openSessionStore>>;
type Manager = ReturnType<typeof createConnectionManager>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const local = (address?: string) => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
const exact = (body: unknown, fields: string) => !!body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).sort().join(',') === fields;
const passwordValid = (value: unknown): value is string => typeof value === 'string' && value.length >= 12 && Buffer.byteLength(value) <= 128;
type Session = { accountId: string; version: number; csrf: string; expires: number };

// Local-only browser API, deliberately separate from the administrative token API.
// This is not an HTTPS or production session implementation.
export function createDashboard(accounts: Accounts, store: Store, directory: BranchDirectory | undefined, manager: Manager | undefined, port: number, queue?: ReturnType<typeof createMessageQueue>) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid dashboard port');
  const app = Fastify({ logger: false, bodyLimit: 4096 });
  const expectedHost = `127.0.0.1:${port}`; const expectedOrigin = `http://${expectedHost}`;
  const authRateLimit = { max: 20, timeWindow: '1 minute' };
  app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => ({ statusCode: context.statusCode, error: 'rate_limited' }),
  });
  const attempts: number[] = [];
  const pairWorkers = new Map<string, NodeJS.Timeout>();
  const activePairWorkers = new Map<string, Promise<void>>();
  const pairErrors = new Map<string, string>();
  let closing = false;
  let authenticating = 0;
  function reserveAttempt() {
    const now = Date.now(); while (attempts.length && attempts[0] <= now - 60_000) attempts.shift();
    if (attempts.length >= 20 || authenticating >= 2) return false;
    attempts.push(now); authenticating += 1; return true;
  }
  const ttlSeconds = 365 * 24 * 60 * 60;
  function cookie(request: { headers: { cookie?: string } }) {
    const parts = (request.headers.cookie ?? '').split(';').map((part) => part.trim()).filter((part) => part.startsWith('wa_dashboard='));
    if (parts.length !== 1) return undefined;
    const token = parts[0].slice('wa_dashboard='.length);
    return TOKEN.test(token) ? token : undefined;
  }
  async function actor(request: { headers: { cookie?: string } }): Promise<{ account: PublicAccount; session: Session } | undefined> {
    const token = cookie(request); if (!token) return undefined;
    return accounts.getBrowserSession(digest(token));
  }
  function csrfValid(provided: unknown, expected: string) {
    if (typeof provided !== 'string' || !TOKEN.test(provided)) return false;
    return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
  }
  async function requireActor(request: { headers: { cookie?: string; 'x-csrf-token'?: string | string[] }; method: string }, reply: { code: (status: number) => { send: (data: unknown) => unknown } }, admin = false, allowChange = false) {
    const current = await actor(request);
    if (!current) { reply.code(401).send({ error: 'session_expired' }); return undefined; }
    if (request.method !== 'GET' && !csrfValid(request.headers['x-csrf-token'], current.session.csrf)) { reply.code(403).send({ error: 'forbidden' }); return undefined; }
    if ((!allowChange && current.account.mustChange) || (admin && current.account.role !== 'admin')) { reply.code(403).send({ error: 'forbidden' }); return undefined; }
    return current.account;
  }
  async function completePair(account: PublicAccount, id: string, sessionId: string, pair: { actor: string; branch: string; slot: 'primary' | 'backup' }) {
    if (!manager || manager.status(sessionId) !== 'connected') { const error = new Error('Not linked') as NodeJS.ErrnoException; error.code = 'PAIR_NOT_READY'; throw error; }
    if (!directory || !await directory.find(id)) { const error = new Error('Directory unavailable') as NodeJS.ErrnoException; error.code = 'DIRECTORY_UNAVAILABLE'; throw error; }
    await accounts.runAuthorized(account, id, async () => {
      const currentPair = await store.getDashboardPair(sessionId);
      if (!currentPair || currentPair.branch !== pair.branch || currentPair.actor !== pair.actor || currentPair.slot !== pair.slot) {
        // Penyimpanan otomatis/manual lain dapat mendahului dan membersihkan
        // pair sesudah handler membaca pair. Bila sesi ini sudah terpetakan ke
        // slot yang sama, penyelesaian sudah berhasil — bukan tidak ditemukan.
        const existing = await store.getBranchMappingVersion(id);
        if (existing.mapping[pair.slot] === sessionId) return;
        const error = new Error('Pairing unavailable') as NodeJS.ErrnoException; error.code = 'PAIR_NOT_FOUND'; throw error;
      }
      const linked = await store.getLinkStatus(sessionId);
      if (!linked.registered || !linked.structurally_linked || linked.retired || manager.status(sessionId) !== 'connected') { const error = new Error('Not linked') as NodeJS.ErrnoException; error.code = 'PAIR_NOT_READY'; throw error; }
      const state = await store.getBranchMappingVersion(id);
      if (state.mapping[pair.slot]) { const error = new Error('Mapping changed') as NodeJS.ErrnoException; error.code = 'MAPPING_STALE'; throw error; }
      await store.setBranchMapping(id, { ...state.mapping, [pair.slot]: sessionId }, { expectedRevision: state.revision, actor: account.id });
      await store.clearDashboardPair(sessionId);
    });
  }
  function watchPair(sessionId: string) {
    if (!manager || closing || pairWorkers.has(sessionId) || activePairWorkers.has(sessionId) || pairErrors.has(sessionId)) return;
    const started = Date.now();
    const tick = async () => {
      pairWorkers.delete(sessionId);
      if (closing) return;
      try {
        const pair = await store.getDashboardPair(sessionId);
        if (!pair) return;
        const status = manager.status(sessionId);
        if (status === 'connected') {
          const account = await accounts.get(pair.actor);
          if (!account || !account.active || account.mustChange || (account.role === 'branch' && account.branchId !== pair.branch)) { pairErrors.set(sessionId, 'forbidden'); return; }
          try { await completePair(account, pair.branch, sessionId, pair); pairErrors.delete(sessionId); return; }
          catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (code === 'PAIR_NOT_FOUND') return;
            if (code?.startsWith('MAPPING_')) { pairErrors.set(sessionId, code === 'MAPPING_AUDIT_FULL' ? 'audit_unavailable' : 'mapping_conflict'); return; }
            if (code === 'ACTOR_REVOKED') { pairErrors.set(sessionId, 'forbidden'); return; }
          }
        } else if (status === 'failed' && !manager.reconnectPending?.(sessionId)) { pairErrors.set(sessionId, 'connection_unavailable'); return; }
        if (Date.now() - started >= 5 * 60_000) { pairErrors.set(sessionId, 'pair_timeout'); return; }
      } catch { pairErrors.set(sessionId, 'unavailable'); return; }
      if (!closing) { const timer = setTimeout(() => { void run(); }, 1500); timer.unref(); pairWorkers.set(sessionId, timer); }
    };
    const run = () => { const task = tick().finally(() => { activePairWorkers.delete(sessionId); }); activePairWorkers.set(sessionId, task); return task; };
    const timer = setTimeout(() => { void run(); }, 1500); timer.unref(); pairWorkers.set(sessionId, timer);
  }
  app.addHook('onRequest', async (request, reply) => {
    // same-origin still suppresses cross-origin referrers, while avoiding
    // browsers sending Origin: null for same-origin POST under no-referrer.
    reply.header('cache-control', 'no-store').header('x-content-type-options', 'nosniff').header('referrer-policy', 'same-origin')
      .header('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
      .header('x-frame-options', 'DENY');
    if (!local(request.raw.socket.remoteAddress) || request.headers.host !== expectedHost) return reply.code(404).send({ error: 'not_found' });
    if (request.method !== 'GET' && request.headers.origin !== expectedOrigin) return reply.code(403).send({ error: 'forbidden' });
  });
  app.addHook('onReady', async () => {
    if (!directory || !manager) return;
    void (async () => {
      try { for (const branch of await directory.list()) for (const pair of await store.listDashboardPairs(branch.id)) watchPair(pair.session_id); }
      catch { /* A later dashboard request can resume monitoring. */ }
    })();
  });
  app.get('/', async (_request, reply) => reply.type('text/html; charset=utf-8').send(dashboardHtml));
  app.get('/dashboard.css', async (_request, reply) => reply.type('text/css; charset=utf-8').send(dashboardCss));
  app.get('/dashboard.js', async (_request, reply) => reply.type('application/javascript; charset=utf-8').send(dashboardJs));
  app.register(async (auth) => {
    auth.post('/api/login', { config: { rateLimit: authRateLimit } }, async (request, reply) => {
      if (!exact(request.body, 'password,username')) return reply.code(400).send({ error: 'invalid_request' });
      const { username, password } = request.body as { username: unknown; password: unknown };
      if (typeof username !== 'string' || !USERNAME.test(username) || typeof password !== 'string' || Buffer.byteLength(password) > 128) return reply.code(401).send({ error: 'unauthorized' });
      if (!reserveAttempt()) return reply.code(429).send({ error: 'rate_limited' });
      let account: PublicAccount | undefined;
      try { account = await accounts.authenticate(username, password); } finally { authenticating -= 1; }
      if (!account) return reply.code(401).send({ error: 'unauthorized' });
      const previous = cookie(request);
      const token = randomBytes(32).toString('base64url');
      try { await accounts.createBrowserSession(account, digest(token), randomBytes(32).toString('base64url'), Date.now() + ttlSeconds * 1000, previous ? digest(previous) : undefined); }
      catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'unauthorized' });
        if (code === 'SESSION_LIMIT') return reply.code(503).send({ error: 'unavailable' });
        throw error;
      }
      return reply.header('set-cookie', `wa_dashboard=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttlSeconds}`).send({ ok: true });
    });
    auth.post('/api/password', { config: { rateLimit: authRateLimit } }, async (request, reply) => {
      const account = await requireActor(request, reply, false, true); if (!account) return;
      if (!exact(request.body, 'current,next')) return reply.code(400).send({ error: 'invalid_request' });
      const { current, next } = request.body as { current: unknown; next: unknown };
      if (typeof current !== 'string' || Buffer.byteLength(current) > 128 || !passwordValid(next) || current === next) return reply.code(400).send({ error: 'invalid_request' });
      if (!reserveAttempt()) return reply.code(429).send({ error: 'rate_limited' });
      let verified: PublicAccount | undefined;
      try { verified = await accounts.authenticate(account.username, current); } finally { authenticating -= 1; }
      if (!verified || verified.id !== account.id || verified.version !== account.version) return reply.code(401).send({ error: 'unauthorized' });
      await accounts.changePassword(account.id, account.version, next, false);
      const token = cookie(request); if (token) await accounts.removeBrowserSession(digest(token));
      return reply.header('set-cookie', 'wa_dashboard=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0').send({ ok: true });
    });
  });
  app.get('/api/me', async (request, reply) => {
    const current = await actor(request); if (!current) return reply.code(401).send({ error: 'session_expired' });
    return { username: current.account.username, role: current.account.role, branchId: current.account.branchId, mustChange: current.account.mustChange, csrf: current.session.csrf };
  });
  app.post('/api/logout', async (request, reply) => {
    const account = await requireActor(request, reply, false, true); if (!account) return;
    const token = cookie(request); if (token) await accounts.removeBrowserSession(digest(token));
    // Audit failure must not undo revocation.
    try { await accounts.recordAccess(account, 'logout'); } catch { /* Logout still revokes the session. */ }
    return reply.header('set-cookie', 'wa_dashboard=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0').send({ ok: true });
  });
  app.get('/api/branches', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
    let branches;
    try { branches = await directory.list(); }
    catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
    await accounts.recordView(account, 'directory_view', account.id);
    return { branches: account.role === 'admin' ? branches : branches.filter((branch) => branch.id === account.branchId) };
  });
  app.get<{ Params: { id: string } }>('/api/branches/:id', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const id = request.params.id;
    if (!UUID.test(id)) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
    try { if (!await directory.find(id)) return reply.code(404).send({ error: 'branch_not_found' }); }
    catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
    const { mapping, revision } = await store.getBranchMappingVersion(id);
    async function slot(sessionId: string | null) {
      if (!sessionId) return null;
      const recovery = await store.getRecovery(sessionId); const status = manager?.status(sessionId) ?? 'not_monitored';
      const credentials = await store.loadCredentials(sessionId);
      const number = /^([1-9]\d{7,14})(?::\d+)?@s\.whatsapp\.net$/.exec(credentials.me?.id ?? '')?.[1];
      const connectionCode = status === 'failed' ? manager?.pairingDisconnectCode?.(sessionId) : undefined;
      return { status: recovery.retired ? 'retired' : status,
        masked_number: number ? `••••${number.slice(-4)}` : null, ...(connectionCode === undefined ? {} : { connection_code: connectionCode }) };
    }
    const owned = await store.listOwnedSessions(id);
    const result = { revision, primary: await slot(mapping.primary), backup: await slot(mapping.backup),
      owned: await Promise.all(owned.map(async (sessionId) => ({ session_id: sessionId, ...await slot(sessionId) }))) };
    await accounts.recordView(account, 'branch_view', id);
    return result;
  });
  app.post<{ Params: { id: string } }>('/api/branches/:id/jobs', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return; const id = request.params.id;
    if (!UUID.test(id) || !exact(request.body, 'expires_at,kind,phone,request_id,text')) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    if (!queue || !directory) return reply.code(503).send({ error: 'unavailable' });
    try {
      if (!await directory.find(id)) return reply.code(404).send({ error: 'branch_not_found' });
      const job = await accounts.runAuthorized(account, id, () => queue.submit(id, request.body as Parameters<typeof queue.submit>[1]));
      return reply.code(202).send(job);
    } catch (error) { const code = (error as NodeJS.ErrnoException).code; if (code === 'INVALID_REQUEST') return reply.code(400).send({ error: 'invalid_request' }); if (code === 'REQUEST_CONFLICT') return reply.code(409).send({ error: 'request_conflict' }); if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' }); return reply.code(503).send({ error: 'unavailable' }); }
  });
  app.get<{ Params: { id: string } }>('/api/branches/:id/jobs', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return; const id = request.params.id;
    if (!UUID.test(id)) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    if (!queue) return reply.code(503).send({ error: 'unavailable' });
    const { mapping, revision } = await store.getBranchMappingVersion(id);
    async function slot(sessionId: string | null) {
      if (!sessionId) return null;
      const credentials = await store.loadCredentials(sessionId); const recovery = await store.getRecovery(sessionId);
      const number = /^([1-9]\d{7,14})(?::\d+)?@s\.whatsapp\.net$/.exec(credentials.me?.id ?? '')?.[1];
      const status = recovery.retired ? 'retired' : manager?.status(sessionId) ?? 'not_monitored';
      const connectionCode = status === 'failed' ? manager?.pairingDisconnectCode?.(sessionId) : undefined;
      return { status, masked_number: number ? `••••${number.slice(-4)}` : null, ...(connectionCode === undefined ? {} : { connection_code: connectionCode }) };
    }
    return { jobs: await queue.list(id), revision, primary: await slot(mapping.primary), backup: await slot(mapping.backup) };
  });
  app.post<{ Params: { id: string; jobId: string } }>('/api/branches/:id/jobs/:jobId/cancel', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return; const { id, jobId } = request.params;
    if (!UUID.test(id) || !USER_ID.test(jobId) || !exact(request.body, '')) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    if (!queue) return reply.code(503).send({ error: 'unavailable' });
    try { return await accounts.runAuthorized(account, id, () => queue.cancel(id, jobId)); }
    catch (error) { const code = (error as NodeJS.ErrnoException).code; if (code === 'NOT_FOUND') return reply.code(404).send({ error: 'not_found' }); if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' }); throw error; }
  });
  app.post<{ Params: { id: string } }>('/api/branches/:id/messages', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const id = request.params.id;
    if (!validTextRequest(id, request.body)) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    try {
      const result = await sendBranchText(store, manager, directory, id, request.body, (start) => accounts.runAuthorized(account, id, async () => ({ pending: start() })), account.id, (work) => accounts.runAuthorized(account, id, work), queue);
      const status = sendHttpStatus(result.result);
      return reply.code(status).send(status < 300 ? result : { error: result.result, ...('used_backup' in result && result.used_backup ? { used_backup: true } : {}), ...('request_id' in result && result.request_id ? { request_id: result.request_id } : {}) });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' });
      throw error;
    }
  });
  app.post<{ Params: { id: string } }>('/api/branches/:id/pair', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const id = request.params.id;
    const qrMode = exact(request.body, 'method,revision,slot') && (request.body as { method?: unknown }).method === 'qrcode';
    if (!UUID.test(id) || (!qrMode && !exact(request.body, 'phone,revision,slot'))) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    const { phone, revision, slot } = request.body as { phone?: unknown; revision: unknown; slot: unknown };
    if ((!qrMode && (typeof phone !== 'string' || !/^[1-9]\d{7,14}$/.test(phone))) || !Number.isSafeInteger(revision) || (revision as number) < 0 || (slot !== 'primary' && slot !== 'backup')) return reply.code(400).send({ error: 'invalid_request' });
    if (!manager || manager.isFenced()) return reply.code(503).send({ error: 'connections_disabled' });
    if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
    try { if (!await directory.find(id)) return reply.code(404).send({ error: 'branch_not_found' }); }
    catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
    let sessionId: string;
    try {
      sessionId = await accounts.runAuthorized(account, id, async () => {
        return store.createDashboardPair(id, slot, account.id, revision as number);
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'MAPPING_STALE') return reply.code(409).send({ error: 'mapping_stale' });
      if (code === 'PAIR_IN_PROGRESS') return reply.code(409).send({ error: 'pair_in_progress' });
      if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' });
      throw error;
    }
    try {
      if (qrMode) {
        manager.startPairQr(sessionId);
        watchPair(sessionId);
        const current = await actor(request);
        if (!current || current.account.id !== account.id || current.account.version !== account.version) return reply.code(401).send({ error: 'session_expired' });
        return reply.code(202).send({ session_id: sessionId, method: 'qrcode' });
      }
      const code = await manager.startPairCode(sessionId, phone as string);
      watchPair(sessionId);
      const current = await actor(request);
      if (!current || current.account.id !== account.id || current.account.version !== account.version) return reply.code(401).send({ error: 'session_expired' });
      return { session_id: sessionId, code };
    } catch {
      return reply.code(503).send({ error: 'pairing_unavailable', session_id: sessionId, stage: manager.pairingDiagnostic(sessionId) ?? 'unknown', disconnect_code: manager.pairingDisconnectCode(sessionId) });
    }
  });
  app.get<{ Params: { id: string; sessionId: string } }>('/api/branches/:id/pair/:sessionId/qrcode', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const { id, sessionId } = request.params;
    if (!UUID.test(id) || !USER_ID.test(sessionId)) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    const pair = await store.getDashboardPair(sessionId);
    if (!pair || pair.branch !== id || (account.role !== 'admin' && pair.actor !== account.id)) return reply.code(404).send({ error: 'session_not_found' });
    const qr = manager?.pairingQr(sessionId);
    if (!qr) return reply.code(409).send({ error: 'pair_not_ready' });
    return reply.type('image/svg+xml').send(qrPayloadToSvg(qr));
  });
  app.get<{ Params: { id: string } }>('/api/branches/:id/pair', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const id = request.params.id;
    if (!UUID.test(id)) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    const pairs = await store.listDashboardPairs(id);
    return { pairings: await Promise.all(pairs.filter((pair) => account.role === 'admin' || pair.actor === account.id).map(async (pair) => {
      watchPair(pair.session_id);
      const recovery = await store.getRecovery(pair.session_id); const link = await store.getLinkStatus(pair.session_id);
      const status = manager?.status(pair.session_id) ?? 'disconnected';
      return { session_id: pair.session_id, slot: pair.slot, status: recovery.retired ? 'retired' : recovery.dirty && !link.structurally_linked && status === 'disconnected' ? 'inspection_required' : status, linked: link.registered && link.structurally_linked, ...(pairErrors.has(pair.session_id) ? { error: pairErrors.get(pair.session_id) } : {}) };
    })) };
  });
  app.post<{ Params: { id: string; sessionId: string } }>('/api/branches/:id/pair/:sessionId/finish', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const { id, sessionId } = request.params;
    if (!UUID.test(id) || !USER_ID.test(sessionId)) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    const pair = await store.getDashboardPair(sessionId);
    if (!pair) {
      // Penyimpanan otomatis dapat mendahului finish manual dan membersihkan
      // pair. Bila sesi sudah terpetakan pada ranting ini, finish berhasil.
      try {
        const state = await store.getBranchMappingVersion(id);
        if (state.mapping.primary === sessionId || state.mapping.backup === sessionId) return { ok: true };
      } catch { /* lanjut ke 404 di bawah */ }
      return reply.code(404).send({ error: 'session_not_found' });
    }
    if ((account.role !== 'admin' && pair.actor !== account.id) || pair.branch !== id) return reply.code(404).send({ error: 'session_not_found' });
    if (!manager || manager.status(sessionId) !== 'connected') return reply.code(409).send({ error: 'pair_not_ready' });
    if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
    try { if (!await directory.find(id)) return reply.code(404).send({ error: 'branch_not_found' }); }
    catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
    try {
      await completePair(account, id, sessionId, pair);
      pairErrors.delete(sessionId); return { ok: true };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'PAIR_NOT_READY') return reply.code(409).send({ error: 'pair_not_ready' });
      if (code === 'DIRECTORY_UNAVAILABLE') return reply.code(503).send({ error: 'directory_unavailable' });
      if (code === 'MAPPING_STALE') return reply.code(409).send({ error: 'mapping_stale' });
      if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' });
      if (code === 'PAIR_NOT_FOUND') return reply.code(404).send({ error: 'session_not_found' });
      if (code?.startsWith('MAPPING_')) return reply.code(409).send({ error: 'mapping_conflict' });
      throw error;
    }
  });
  app.post<{ Params: { id: string; sessionId: string } }>('/api/branches/:id/pair/:sessionId/resume', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const { id, sessionId } = request.params;
    if (!UUID.test(id) || !USER_ID.test(sessionId)) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    if (!manager || manager.isFenced()) return reply.code(503).send({ error: 'connections_disabled' });
    try {
      await accounts.runAuthorized(account, id, async () => {
        const pair = await store.getDashboardPair(sessionId);
        if (!pair || pair.branch !== id || (account.role !== 'admin' && pair.actor !== account.id)) { const error = new Error('Pair unavailable') as NodeJS.ErrnoException; error.code = 'PAIR_NOT_FOUND'; throw error; }
        const recovery = await store.getRecovery(sessionId); const link = await store.getLinkStatus(sessionId);
        if (recovery.retired) { const error = new Error('Session retired') as NodeJS.ErrnoException; error.code = 'INSPECTION_REQUIRED'; throw error; }
        const status = manager.status(sessionId);
        if (!link.registered || !link.structurally_linked || (status !== 'disconnected' && status !== 'failed')) { const error = new Error('Not ready') as NodeJS.ErrnoException; error.code = 'PAIR_NOT_READY'; throw error; }
        if (status === 'failed') await manager.reconnect(sessionId); else await manager.start(sessionId, { resumeLinked: true });
      });
      pairErrors.delete(sessionId); watchPair(sessionId);
      return reply.code(202).send({ ok: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' });
      if (code === 'PAIR_NOT_FOUND') return reply.code(404).send({ error: 'session_not_found' });
      if (code === 'INSPECTION_REQUIRED') return reply.code(409).send({ error: 'inspection_required' });
      if (code === 'PAIR_NOT_READY') return reply.code(409).send({ error: 'pair_not_ready' });
      return reply.code(503).send({ error: 'connection_unavailable' });
    }
  });
  app.post<{ Params: { id: string; slot: string } }>('/api/branches/:id/slots/:slot/connect', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const { id, slot } = request.params;
    if (!UUID.test(id) || (slot !== 'primary' && slot !== 'backup') || !exact(request.body, 'revision')) return reply.code(400).send({ error: 'invalid_request' });
    const { revision } = request.body as { revision: unknown };
    if (!Number.isSafeInteger(revision) || (revision as number) < 0) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    if (!manager || manager.isFenced()) return reply.code(503).send({ error: 'connections_disabled' });
    if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
    try { if (!await directory.find(id)) return reply.code(404).send({ error: 'branch_not_found' }); }
    catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
    try {
      await accounts.runAuthorized(account, id, async () => {
        const state = await store.getBranchMappingVersion(id);
        if (state.revision !== revision) { const error = new Error('Mapping changed') as NodeJS.ErrnoException; error.code = 'MAPPING_STALE'; throw error; }
        const sessionId = state.mapping[slot];
        if (!sessionId) { const error = new Error('No number') as NodeJS.ErrnoException; error.code = 'PAIR_NOT_FOUND'; throw error; }
        const recovery = await store.getRecovery(sessionId); const link = await store.getLinkStatus(sessionId);
        const status = manager.status(sessionId);
        if (recovery.retired || !link.registered || !link.structurally_linked || (status !== 'disconnected' && status !== 'failed')) { const error = new Error('Not available') as NodeJS.ErrnoException; error.code = 'PAIR_NOT_READY'; throw error; }
        if (status === 'failed') await manager.reconnect(sessionId); else await manager.start(sessionId, { resumeLinked: true });
      });
      return reply.code(202).send({ ok: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' });
      if (code === 'PAIR_NOT_FOUND') return reply.code(404).send({ error: 'session_not_found' });
      if (code === 'PAIR_NOT_READY') return reply.code(409).send({ error: 'pair_not_ready' });
      if (code === 'MAPPING_STALE') return reply.code(409).send({ error: 'mapping_stale' });
      return reply.code(503).send({ error: 'connection_unavailable' });
    }
  });
  app.post<{ Params: { id: string; slot: string } }>('/api/branches/:id/slots/:slot/disconnect', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const { id, slot } = request.params;
    if (!UUID.test(id) || (slot !== 'primary' && slot !== 'backup') || !exact(request.body, 'revision')) return reply.code(400).send({ error: 'invalid_request' });
    const { revision } = request.body as { revision: unknown };
    if (!Number.isSafeInteger(revision) || (revision as number) < 0) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    if (!manager) return reply.code(503).send({ error: 'connections_disabled' });
    try {
      await accounts.runAuthorized(account, id, async () => {
        const sessionId = await store.pauseMappedSession(id, slot, revision as number);
        await manager.stop(sessionId);
      });
      return { ok: true };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' });
      if (code === 'SESSION_NOT_FOUND') return reply.code(404).send({ error: 'session_not_found' });
      if (code === 'MAPPING_STALE') return reply.code(409).send({ error: 'mapping_stale' });
      return reply.code(503).send({ error: 'connection_unavailable' });
    }
  });
  app.post<{ Params: { id: string; sessionId: string } }>('/api/branches/:id/pair/:sessionId/cancel', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const { id, sessionId } = request.params;
    if (!UUID.test(id) || !USER_ID.test(sessionId)) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    const pair = await store.getDashboardPair(sessionId);
    if (!pair || (account.role !== 'admin' && pair.actor !== account.id) || pair.branch !== id) return reply.code(404).send({ error: 'session_not_found' });
    try { await accounts.runAuthorized(account, id, async () => { await store.clearDashboardPair(sessionId); pairErrors.delete(sessionId); }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' }); throw error; }
    return { ok: true };
  });
  app.post<{ Params: { id: string } }>('/api/branches/:id/mapping', async (request, reply) => {
    const account = await requireActor(request, reply); if (!account) return;
    const id = request.params.id;
    if (!UUID.test(id) || (!exact(request.body, 'action,revision') && !exact(request.body, 'action,revision,session_id'))) return reply.code(400).send({ error: 'invalid_request' });
    if (account.role === 'branch' && account.branchId !== id) return reply.code(403).send({ error: 'forbidden' });
    const { action, revision, session_id: sessionId } = request.body as { action: unknown; revision: unknown; session_id?: unknown };
    const assign = action === 'assign_primary' || action === 'assign_backup';
    if (!['swap', 'remove_primary', 'remove_backup', 'clear', 'assign_primary', 'assign_backup'].includes(action as string) ||
        !Number.isSafeInteger(revision) || (revision as number) < 0 ||
        (assign ? typeof sessionId !== 'string' || !USER_ID.test(sessionId) : sessionId !== undefined)) return reply.code(400).send({ error: 'invalid_request' });
    if (action === 'swap' || assign) {
      if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
      try { if (!await directory.find(id)) return reply.code(404).send({ error: 'branch_not_found' }); }
      catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
    }
    try {
      await accounts.runAuthorized(account, id, async () => {
        const { mapping } = await store.getBranchMappingVersion(id);
        if (assign && !(await store.listOwnedSessions(id)).includes(sessionId as string)) {
          const error = new Error('Session unavailable') as NodeJS.ErrnoException; error.code = 'SESSION_NOT_OWNED'; throw error;
        }
        const next = action === 'swap' ? { primary: mapping.backup, backup: mapping.primary }
          : action === 'remove_primary' ? { ...mapping, primary: null }
          : action === 'remove_backup' ? { ...mapping, backup: null }
          : action === 'assign_primary' ? { ...mapping, primary: sessionId as string }
          : action === 'assign_backup' ? { ...mapping, backup: sessionId as string } : { primary: null, backup: null };
        await store.setBranchMapping(id, next, { expectedRevision: revision as number, actor: account.id });
      });
      return { ok: true };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'MAPPING_STALE') return reply.code(409).send({ error: 'mapping_stale' });
      if (code === 'MAPPING_SESSION_RETIRED' || code === 'MAPPING_CONFLICT' || code === 'MAPPING_OWNERSHIP' || code === 'INVALID_MAPPING' || code === 'MAPPING_SESSION_NOT_LINKED') return reply.code(409).send({ error: 'mapping_conflict' });
      if (code === 'SESSION_NOT_OWNED') return reply.code(404).send({ error: 'session_not_found' });
      if (code === 'MAPPING_AUDIT_FULL') return reply.code(503).send({ error: 'audit_unavailable' });
      if (code === 'ACTOR_REVOKED') return reply.code(401).send({ error: 'session_expired' });
      throw error;
    }
  });
  app.get('/api/audit', async (request, reply) => {
    const account = await requireActor(request, reply, true); if (!account) return;
    await accounts.recordView(account, 'audit_view', account.id);
    const accountEvents = await accounts.listAudit(account);
    const mappingEvents = await accounts.runAuthorized(account, '', () => store.listMappingAudit());
    return { accounts: accountEvents, mappings: mappingEvents };
  });
  app.get('/api/accounts', async (request, reply) => {
    const account = await requireActor(request, reply, true); if (!account) return;
    await accounts.recordView(account, 'accounts_view', account.id);
    const all = await accounts.list();
    return { accounts: all.map(({ id, username, role, branchId, active, mustChange }) => ({ id, username, role, branchId, active, mustChange })) };
  });
  app.post('/api/accounts', async (request, reply) => {
    const account = await requireActor(request, reply, true); if (!account) return;
    if (!exact(request.body, 'branchId,password,role,username')) return reply.code(400).send({ error: 'invalid_request' });
    const { username, password, role, branchId } = request.body as { username: unknown; password: unknown; role: unknown; branchId: unknown };
    if (typeof username !== 'string' || !USERNAME.test(username) || !passwordValid(password) || !['admin', 'branch'].includes(role as string) ||
        (role === 'admin' ? branchId !== null : typeof branchId !== 'string' || !UUID.test(branchId))) return reply.code(400).send({ error: 'invalid_request' });
    if (role === 'branch') {
      if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
      try { if (!await directory.find(branchId as string)) return reply.code(404).send({ error: 'branch_not_found' }); }
      catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
    }
    try { const created = await accounts.create(account, { username, password, role: role as 'admin' | 'branch', branchId: branchId as string | null }); return reply.code(201).send({ id: created.id }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ACCOUNT_CONFLICT') return reply.code(409).send({ error: 'account_conflict' }); throw error; }
  });
  app.put<{ Params: { id: string } }>('/api/accounts/:id/active', async (request, reply) => {
    const account = await requireActor(request, reply, true); if (!account) return;
    if (!USER_ID.test(request.params.id) || !exact(request.body, 'active') || typeof (request.body as { active?: unknown }).active !== 'boolean') return reply.code(400).send({ error: 'invalid_request' });
    const active = (request.body as { active: boolean }).active;
    if (!active && request.params.id === account.id) return reply.code(409).send({ error: 'last_admin' });
    try { await accounts.setActive(account, request.params.id, active); return { ok: true }; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'LAST_ADMIN') return reply.code(409).send({ error: 'last_admin' });
      if (code === 'ACCOUNT_NOT_FOUND') return reply.code(404).send({ error: 'account_not_found' });
      throw error;
    }
  });
  app.put<{ Params: { id: string } }>('/api/accounts/:id/password', async (request, reply) => {
    const account = await requireActor(request, reply, true); if (!account) return;
    if (!USER_ID.test(request.params.id) || !exact(request.body, 'password') || !passwordValid((request.body as { password?: unknown }).password)) return reply.code(400).send({ error: 'invalid_request' });
    try { await accounts.resetPassword(account, request.params.id, (request.body as { password: string }).password); return { ok: true }; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ACCOUNT_NOT_FOUND') return reply.code(404).send({ error: 'account_not_found' }); throw error; }
  });
  app.setErrorHandler((error, _request, reply) => {
    if ((error as { statusCode?: unknown }).statusCode === 429) { void reply.code(429).send({ error: 'rate_limited' }); return; }
    void reply.code(500).send({ error: 'unavailable' });
  });
  app.addHook('onClose', async () => { closing = true; for (const timer of pairWorkers.values()) clearTimeout(timer); pairWorkers.clear(); await Promise.allSettled([...activePairWorkers.values()]); await accounts.close(); });
  return app;
}
