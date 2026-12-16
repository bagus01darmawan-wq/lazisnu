import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openSessionStore } from '../dist/session-store.js';

// No mapped sessions, real WhatsApp sockets, or non-loopback service.
test('antrean berjalan saat direktori belum siap dan shutdown membatalkan penantian', { timeout: 20000 }, async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-startup-dummy-'));
  const key = randomBytes(32);
  const adminToken = randomBytes(32).toString('base64url');
  const directoryToken = randomBytes(32).toString('base64url');
  const branch = randomUUID();
  const created = Date.now();
  const store = await openSessionStore(directory, key);
  await store.mutateQueue((jobs) => {
    jobs.push({
      id: randomUUID(), branch, phone: '10000000001', text: 'dummy', kind: 'text',
      created, expires: created + 60000, status: 'queued', nextAt: 0,
      activeSession: null, activeCount: 0, visited: [], eventSignature: '',
      eventSeen: false, attempts: [],
    });
  });
  await store.close();

  const backend = createServer((_request, reply) => {
    reply.writeHead(503, { 'content-type': 'application/json' }).end('{"error":"offline"}');
  });
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const gatewayPort = reservation.address().port;
  await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));

  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH,
      WA_SESSION_DIR: directory,
      WA_SESSION_KEY: key.toString('base64'),
      WA_GATEWAY_TOKEN: adminToken,
      WA_GATEWAY_PORT: String(gatewayPort),
      WA_GATEWAY_EXPERIMENTAL_SOCKET: '1',
      WA_GATEWAY_AUTO_RECOVER: '0',
      WA_GATEWAY_DIRECTORY_URL: `http://127.0.0.1:${backend.address().port}`,
      WA_GATEWAY_DIRECTORY_TOKEN: directoryToken,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.resume();
  child.stderr.resume();
  const exited = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    try { await exited; } finally { clearTimeout(timer); }
    backend.closeAllConnections();
    await new Promise((resolve) => backend.close(resolve));
    key.fill(0);
    await rm(directory, { recursive: true, force: true });
  });

  let status;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && status !== 'waiting_directory') {
    try {
      const response = await fetch(`http://127.0.0.1:${gatewayPort}/v1/branches/${branch}/jobs`, {
        headers: { authorization: `Bearer ${adminToken}` },
        signal: AbortSignal.timeout(500),
      });
      if (response.ok) status = (await response.json()).jobs[0]?.status;
    } catch { /* Wait for the isolated gateway listener. */ }
    if (status !== 'waiting_directory') await delay(100);
  }
  assert.equal(status, 'waiting_directory');
  child.kill('SIGTERM');
  const [code, signal] = await exited;
  assert.equal(code, 0);
  assert.equal(signal, null);
});
