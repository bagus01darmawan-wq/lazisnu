import { createHash, timingSafeEqual } from 'node:crypto';
import Fastify from 'fastify';
import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';
import type { BranchDirectory } from './branch-directory.js';
import { sendBranchText, sendHttpStatus, validTextRequest } from './send-text.js';
import type { createMessageQueue } from './message-queue.js';
import { renderGatewayMetrics, type MonitoringEnvironment } from './monitoring.js';

type Store = Awaited<ReturnType<typeof openSessionStore>>;
type Manager = ReturnType<typeof createConnectionManager>;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const BRANCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const digest = (value: string) => createHash('sha256').update(value).digest();

// Unmarked routes are admin-only, including any new route by default.
declare module 'fastify' {
  interface FastifyContextConfig { queueTokenAccess?: boolean }
}
const queueRoute = { config: { queueTokenAccess: true } };

export function assertGatewayApiTokens(admin: string, queue?: string, directory?: string) {
  if (!TOKEN.test(admin) || (queue !== undefined && (!TOKEN.test(queue) || queue === admin || queue === directory))) {
    throw new Error('Invalid gateway API token configuration');
  }
}

// Service credentials only; neither token represents a dashboard user.
export function createApp(store: Store, token: string, manager?: Manager, directory?: BranchDirectory, queue?: ReturnType<typeof createMessageQueue>, queueToken?: string, monitoringEnvironment?: MonitoringEnvironment) {
  assertGatewayApiTokens(token, queueToken);
  const tokenHash = digest(token);
  const queueTokenHash = queueToken === undefined ? undefined : digest(queueToken);
  const sessionLocks = new Map<string, Promise<void>>();
  async function withSessionLock<T>(id: string, work: () => Promise<T>): Promise<T> {
    const previous = sessionLocks.get(id) ?? Promise.resolve();
    let release!: () => void;
    const turn = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => turn);
    sessionLocks.set(id, tail);
    await previous;
    try { return await work(); }
    finally {
      release();
      if (sessionLocks.get(id) === tail) sessionLocks.delete(id);
    }
  }
  const app = Fastify({ logger: false, bodyLimit: 4096 });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    if (request.url === '/health/live' && request.method === 'GET') return;
    const auth = request.headers.authorization;
    const candidate = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!TOKEN.test(candidate)) return reply.code(401).send({ error: 'unauthorized' });
    const candidateHash = digest(candidate);
    if (timingSafeEqual(tokenHash, candidateHash)) return;
    if (queueTokenHash && timingSafeEqual(queueTokenHash, candidateHash)) {
      if (request.routeOptions.config?.queueTokenAccess === true) return;
      return reply.code(403).send({ error: 'forbidden' });
    }
    return reply.code(401).send({ error: 'unauthorized' });
  });
  app.get('/health/live', async () => ({ status: 'live' }));
  app.get('/v1/status', queueRoute, async () => ({ status: 'available', whatsapp: !manager ? 'not_implemented' : manager.isFenced() ? 'fenced' : 'experimental' }));
  app.post<{ Params: { id: string } }>('/v1/branches/:id/jobs', queueRoute, async (request, reply) => {
    if (!BRANCH_ID.test(request.params.id) || !request.body || typeof request.body !== 'object' || Array.isArray(request.body) || Object.keys(request.body).sort().join(',') !== 'expires_at,kind,phone,request_id,text') return reply.code(400).send({ error: 'invalid_request' });
    if (!queue || !directory) return reply.code(503).send({ error: 'unavailable' });
    try {
      if (!await directory.find(request.params.id)) return reply.code(404).send({ error: 'branch_not_found' });
      const job = await queue.submit(request.params.id, request.body as Parameters<typeof queue.submit>[1]); return reply.code(202).send(job);
    } catch (error) { const code = (error as NodeJS.ErrnoException).code; if (code === 'INVALID_REQUEST') return reply.code(400).send({ error: 'invalid_request' }); if (code === 'REQUEST_CONFLICT') return reply.code(409).send({ error: 'request_conflict' }); return reply.code(503).send({ error: 'unavailable' }); }
  });
  app.get<{ Params: { id: string } }>('/v1/branches/:id/jobs', queueRoute, async (request, reply) => {
    if (!BRANCH_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_request' });
    if (!queue) return reply.code(503).send({ error: 'unavailable' }); return { jobs: await queue.list(request.params.id) };
  });
  // GW-11: pembacaan status berhenti untuk daftar nomor yang sudah diotorisasi
  // backend. Tidak mengubah status dan tidak mengembalikan nomor dalam respons.
  app.post<{ Params: { id: string } }>('/v1/branches/:id/recipients/stopped', queueRoute, async (request, reply) => {
    const body = request.body as { phones?: unknown } | null;
    if (!BRANCH_ID.test(request.params.id) || !body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).join(',') !== 'phones' || !Array.isArray(body.phones)
      || body.phones.length < 1 || body.phones.length > 100
      || body.phones.some((phone: unknown) => typeof phone !== 'string' || !/^62\d{5,13}$/.test(phone))) {
      return reply.code(400).send({ error: 'invalid_request' });
    }
    try {
      const stops = await store.getStops();
      return { stopped: body.phones.map((phone: string) => stops[request.params.id]?.[phone]?.stopped === true) };
    } catch {
      return reply.code(503).send({ error: 'unavailable' });
    }
  });
  app.post<{ Params: { id: string; jobId: string } }>('/v1/branches/:id/jobs/:jobId/cancel', queueRoute, async (request, reply) => {
    if (!BRANCH_ID.test(request.params.id) || !SESSION_ID.test(request.params.jobId) || request.body != null) return reply.code(400).send({ error: 'invalid_request' });
    if (!queue) return reply.code(503).send({ error: 'unavailable' });
    try { return await queue.cancel(request.params.id, request.params.jobId); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'NOT_FOUND') return reply.code(404).send({ error: 'not_found' }); throw error; }
  });
  app.post<{ Params: { id: string } }>('/v1/branches/:id/messages', async (request, reply) => {
    if (!validTextRequest(request.params.id, request.body)) return reply.code(400).send({ error: 'invalid_request' });
    const result = await sendBranchText(store, manager, directory, request.params.id, request.body, undefined, 'service', undefined, queue);
    const status = sendHttpStatus(result.result);
    return reply.code(status).send(status < 300 ? result : { error: result.result, ...('used_backup' in result && result.used_backup ? { used_backup: true } : {}), ...('request_id' in result && result.request_id ? { request_id: result.request_id } : {}) });
  });
  // Operator snapshot, not a maintenance lock. It never starts or pauses a job.
  app.get('/v1/ops/queue-summary', async (_request, reply) => {
    try { return await store.getQueueOperationsSummary(); }
    catch { return reply.code(503).send({ error: 'unavailable' }); }
  });
  if (monitoringEnvironment) {
    let inflight: Promise<string> | undefined;
    app.get('/v1/ops/metrics', async (_request, reply) => {
      try {
        inflight ??= renderGatewayMetrics(store, monitoringEnvironment, manager, () => queue?.isRunning() === true)
          .finally(() => { inflight = undefined; });
        const metrics = await inflight;
        return reply.type('text/plain; version=0.0.4; charset=utf-8').send(metrics);
      } catch { return reply.code(503).send({ error: 'unavailable' }); }
    });
  }
  app.get('/v1/branches', async (_request, reply) => {
    if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
    try { return { branches: await directory.list() }; }
    catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
  });
  app.get<{ Params: { id: string } }>('/v1/branches/:id/sessions', async (request, reply) => {
    if (!BRANCH_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_branch_id' });
    const { mapping, revision } = await store.getBranchMappingVersion(request.params.id);
    async function slot(id: string | null) {
      if (id === null) return null;
      const recovery = await store.getRecovery(id);
      const current = manager?.status(id) ?? 'disconnected';
      return { session_id: id, status: recovery.retired ? 'retired' : current };
    }
    return { branch_id: request.params.id, revision, primary: await slot(mapping.primary), backup: await slot(mapping.backup) };
  });
  app.put<{ Params: { id: string } }>('/v1/branches/:id/sessions', async (request, reply) => {
    if (!BRANCH_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_branch_id' });
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).sort().join(',') !== 'backup,primary,revision') return reply.code(400).send({ error: 'invalid_mapping' });
    const { primary, backup, revision } = body as { primary: unknown; backup: unknown; revision: unknown };
    if ((primary !== null && (typeof primary !== 'string' || !SESSION_ID.test(primary))) ||
        (backup !== null && (typeof backup !== 'string' || !SESSION_ID.test(backup))) ||
        (primary !== null && primary === backup) || !Number.isSafeInteger(revision) || (revision as number) < 0) return reply.code(400).send({ error: 'invalid_mapping' });
    // Removing mappings is safe even if the backend is unavailable or the
    // branch was deleted. All nonempty assignments require a fresh directory.
    if (primary !== null || backup !== null) {
      if (!directory) return reply.code(503).send({ error: 'directory_unavailable' });
      let branch;
      try { branch = await directory.find(request.params.id); }
      catch { return reply.code(503).send({ error: 'directory_unavailable' }); }
      if (!branch) return reply.code(404).send({ error: 'branch_not_found' });
    }
    try {
      const mapping = await store.setBranchMapping(request.params.id, { primary, backup }, { expectedRevision: revision as number, actor: 'service' });
      return { branch_id: request.params.id, ...mapping };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'MAPPING_SESSION_NOT_FOUND') return reply.code(404).send({ error: 'session_not_found' });
      if (code === 'MAPPING_CONFLICT' || code === 'MAPPING_OWNERSHIP') return reply.code(409).send({ error: 'mapping_conflict' });
      if (code === 'MAPPING_STALE') return reply.code(409).send({ error: 'mapping_stale' });
      if (code === 'MAPPING_AUDIT_FULL') return reply.code(503).send({ error: 'audit_unavailable' });
      if (code === 'MAPPING_SESSION_NOT_LINKED' || code === 'MAPPING_SESSION_RETIRED') return reply.code(409).send({ error: 'session_not_eligible' });
      if (code === 'MAPPING_LIMIT') return reply.code(409).send({ error: 'mapping_limit' });
      throw error;
    }
  });
  app.post('/v1/sessions', async (request, reply) => {
    if (request.body != null) return reply.code(400).send({ error: 'body_not_allowed' });
    const id = await store.create();
    return reply.code(201).send({ id, status: 'disconnected' });
  });
  app.get<{ Params: { id: string } }>('/v1/sessions/:id', async (request, reply) => {
    if (!SESSION_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_session_id' });
    if (!await store.exists(request.params.id)) return reply.code(404).send({ error: 'session_not_found' });
    const current = manager?.status(request.params.id) ?? 'disconnected';
    const recovery = await store.getRecovery(request.params.id);
    const link = await store.getLinkStatus(request.params.id);
    return { id: request.params.id, status: recovery.retired ? 'retired' : current === 'disconnected' && recovery.dirty && !link.structurally_linked ? 'inspection_required' : current };
  });
  app.get<{ Params: { id: string } }>('/v1/sessions/:id/recovery', async (request, reply) => {
    if (!SESSION_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_session_id' });
    if (!await store.exists(request.params.id)) return reply.code(404).send({ error: 'session_not_found' });
    const state = await store.getRecovery(request.params.id);
    const link = await store.getLinkStatus(request.params.id);
    return { enabled: state.enabled, inspection_required: state.dirty && !state.retired && !link.structurally_linked, retired: state.retired === true };
  });
  app.get<{ Params: { id: string } }>('/v1/sessions/:id/link-status', async (request, reply) => {
    if (!SESSION_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_session_id' });
    if (!await store.exists(request.params.id)) return reply.code(404).send({ error: 'session_not_found' });
    reply.header('cache-control', 'no-store');
    return store.getLinkStatus(request.params.id);
  });
  app.put<{ Params: { id: string } }>('/v1/sessions/:id/recovery', async (request, reply) => {
    if (!SESSION_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_session_id' });
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || typeof (body as { enabled?: unknown }).enabled !== 'boolean') return reply.code(400).send({ error: 'invalid_request' });
    return withSessionLock(request.params.id, async () => {
      if (!await store.exists(request.params.id)) return reply.code(404).send({ error: 'session_not_found' });
      const enabled = (body as { enabled: boolean }).enabled;
      if (enabled) {
        const state = await store.getRecovery(request.params.id);
        const credentials = await store.loadCredentials(request.params.id);
        if (state.retired || !credentials.registered || !credentials.me?.id || !credentials.account || (manager && manager.status(request.params.id) !== 'disconnected')) return reply.code(409).send({ error: 'session_not_eligible' });
      }
      await store.setRecovery(request.params.id, enabled);
      return { enabled };
    });
  });
  app.post<{ Params: { id: string } }>('/v1/sessions/:id/pair-code', async (request, reply) => {
    if (!SESSION_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_session_id' });
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2 ||
        (body as { confirm?: unknown }).confirm !== 'LINK_TEST_ACCOUNT' ||
        typeof (body as { phone?: unknown }).phone !== 'string' ||
        !/^[1-9]\d{7,14}$/.test((body as { phone: string }).phone)) return reply.code(400).send({ error: 'invalid_pairing_request' });
    if (!manager) return reply.code(503).send({ error: 'connections_disabled' });
    const phone = (body as { phone: string }).phone;
    return withSessionLock(request.params.id, async () => {
      if (!await store.exists(request.params.id)) return reply.code(404).send({ error: 'session_not_found' });
      if (manager.isFenced() || manager.status(request.params.id) !== 'disconnected') return reply.code(409).send({ error: 'session_not_available' });
      const state = await store.getRecovery(request.params.id);
      if (state.retired || state.dirty) return reply.code(409).send({ error: 'session_not_available' });
      const creds = await store.loadCredentials(request.params.id);
      if (creds.registered || creds.me?.id || creds.account || creds.pairingCode) return reply.code(409).send({ error: 'session_not_new' });
      try {
        const code = await manager.startPairCode(request.params.id, phone);
        reply.header('pragma', 'no-cache').header('referrer-policy', 'no-referrer');
        return { id: request.params.id, status: manager.status(request.params.id), code };
      } catch {
        // The code may have been generated even if the response was lost.
        // The dirty marker is retained; do not retry the same session blindly.
        const disconnectCode = manager.pairingDisconnectCode(request.params.id);
        return reply.code(503).send({ error: 'pairing_unavailable', stage: manager.pairingDiagnostic(request.params.id) ?? 'unknown', ...(disconnectCode === undefined ? {} : { disconnect_code: disconnectCode }) });
      }
    });
  });
  app.post<{ Params: { id: string } }>('/v1/sessions/:id/connect', async (request, reply) => {
    if (!SESSION_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_session_id' });
    if (request.body != null) return reply.code(400).send({ error: 'body_not_allowed' });
    if (!manager) return reply.code(503).send({ error: 'connections_disabled' });
    return withSessionLock(request.params.id, async () => {
      if (!await store.exists(request.params.id)) return reply.code(404).send({ error: 'session_not_found' });
      const current = manager.status(request.params.id);
      if (current !== 'disconnected' && current !== 'failed') return reply.code(409).send({ error: 'session_not_available' });
      const recovery = await store.getRecovery(request.params.id);
      if (recovery.retired) return reply.code(409).send({ error: 'session_retired' });
      const credentials = await store.loadCredentials(request.params.id);
      if (!credentials.registered || !credentials.me?.id || !credentials.account) return reply.code(409).send({ error: 'session_not_linked' });
      try { if (current === 'failed') await manager.reconnect(request.params.id); else await manager.start(request.params.id, { resumeLinked: true }); }
      catch { return reply.code(503).send({ error: 'connection_unavailable' }); }
      return reply.code(202).send({ id: request.params.id, status: manager.status(request.params.id) });
    });
  });
  app.post<{ Params: { id: string } }>('/v1/sessions/:id/disconnect', async (request, reply) => {
    if (!SESSION_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_session_id' });
    if (request.body != null) return reply.code(400).send({ error: 'body_not_allowed' });
    return withSessionLock(request.params.id, async () => {
      if (!await store.exists(request.params.id)) return reply.code(404).send({ error: 'session_not_found' });
      // An explicit disconnect must not be undone by automatic recovery.
      try { await store.setRecovery(request.params.id, false, { pauseMapped: true }); }
      catch {
        if (manager) await manager.fenceAll();
        return reply.code(503).send({ error: 'storage_unavailable' });
      }
      if (manager) {
        try { await manager.stop(request.params.id); }
        catch { return reply.code(503).send({ error: 'connection_requires_inspection' }); }
      }
      const state = await store.getRecovery(request.params.id);
      const current = manager?.status(request.params.id) ?? 'disconnected';
      const link = await store.getLinkStatus(request.params.id);
      return { id: request.params.id, status: state.retired ? 'retired' : current === 'disconnected' && state.dirty && !link.structurally_linked ? 'inspection_required' : current };
    });
  });
  app.post<{ Params: { id: string } }>('/v1/sessions/:id/retire', async (request, reply) => {
    if (!SESSION_ID.test(request.params.id)) return reply.code(400).send({ error: 'invalid_session_id' });
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || (body as { confirm?: unknown }).confirm !== 'RETIRE_SESSION') return reply.code(400).send({ error: 'confirmation_required' });
    return withSessionLock(request.params.id, async () => {
      if (!await store.exists(request.params.id)) return reply.code(404).send({ error: 'session_not_found' });
      const state = await store.getRecovery(request.params.id);
      if (state.retired) return { id: request.params.id, status: 'retired' };
      if (!state.dirty) return reply.code(409).send({ error: 'session_not_eligible' });
      try {
        if (manager) await manager.retire(request.params.id);
        else await store.retireSession(request.params.id);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'SESSION_BUSY' || code === 'SESSION_NOT_DIRTY') return reply.code(409).send({ error: 'session_not_available' });
        throw error;
      }
      return { id: request.params.id, status: 'retired' };
    });
  });
  app.setErrorHandler((error, _request, reply) => {
    const code = (error as { statusCode?: unknown })?.statusCode;
    const status = typeof code === 'number' && code >= 400 && code < 500 ? code : 500;
    void reply.code(status).send({ error: status === 500 ? 'internal_error' : 'invalid_request' });
  });
  app.addHook('onClose', async () => {
    if (manager) await manager.close();
    await store.close();
  });
  return app;
}
