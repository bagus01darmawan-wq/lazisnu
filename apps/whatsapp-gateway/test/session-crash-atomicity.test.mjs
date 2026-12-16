import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openSessionStore } from '../dist/session-store.js';

// Tests SIGKILL of our own child only. The source copy has a deterministic
// pause around rename; the installed gateway code and any real sessions are untouched.
test('crash sebelum dan sesudah rename mempertahankan satu versi utuh dan status dirty', { timeout: 30000 }, async (t) => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'wa-session-crash-'));
  const copies = path.join(workspace, 'copy');
  await mkdir(copies);
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const original = await readFile(new URL('../dist/session-store.js', import.meta.url), 'utf8');
  const target = '            await rename(temp, destination);';
  assert.equal(original.split(target).length, 2, 'storage source changed; review fault injection');
  const pause = (phase) => `if (process.env.WA_TEST_CRASH_PHASE === '${phase}') { process.send('${phase}'); await new Promise(() => { setInterval(() => {}, 1000); }); }`;
  const patched = original.replace(target, `            ${pause('before')}\n${target}\n            ${pause('after')}`);
  await writeFile(path.join(copies, 'session-store.js'), patched);
  await cp(fileURLToPath(new URL('../dist/ownership-lease.js', import.meta.url)), path.join(copies, 'ownership-lease.js'));
  await cp(fileURLToPath(new URL('../dist/baileys-auth.js', import.meta.url)), path.join(copies, 'baileys-auth.js'));
  await writeFile(path.join(copies, 'package.json'), '{"type":"module"}\n');
  await symlink(fileURLToPath(new URL('../node_modules/', import.meta.url)), path.join(workspace, 'node_modules'), 'dir');
  const patchedUrl = pathToFileURL(path.join(copies, 'session-store.js')).href;
  const authUrl = pathToFileURL(path.join(copies, 'baileys-auth.js')).href;
  const childFile = path.join(copies, 'child.mjs');
  await writeFile(childFile, `import { openSessionStore } from ${JSON.stringify(patchedUrl)};
    import { createBaileysAuth } from ${JSON.stringify(authUrl)};
    import { addTransactionCapability } from '@whiskeysockets/baileys';
    const store = await openSessionStore(process.env.WA_TEST_DIR, Buffer.from(process.env.WA_TEST_KEY, 'base64'));
    const auth = await createBaileysAuth(store, process.env.WA_TEST_ID);
    const logger = { trace() {}, debug() {}, info() {}, warn() {}, error() {} };
    const keys = addTransactionCapability(auth.state.keys, logger, { maxCommitRetries: 1, delayBetweenTriesMs: 0 });
    await keys.transaction(async () => {
      await keys.set({ session: { old: null, replacement: { marker: 'DUMMY_NEW' } } });
    }, 'dummy-migration');
    process.send('unexpected-completion');`);

  for (const phase of ['before', 'after']) {
    const directory = path.join(workspace, `session-${phase}`);
    await mkdir(directory, { mode: 0o700 });
    const key = randomBytes(32);
    let owner = await openSessionStore(directory, key);
    let child;
    try {
      const id = await owner.create();
      const creds = await owner.loadCredentials(id);
      Object.assign(creds, { registered: true, me: { id: '10000000001@s.whatsapp.net' }, account: {} });
      await owner.saveCredentials(id, creds);
      await owner.setKeys(id, { session: { old: { marker: 'DUMMY_OLD' } } });
      await owner.setRecovery(id, true);
      await owner.markConnectionStarting(id);
      await owner.close();
      owner = undefined;

      child = spawn(process.execPath, [childFile], {
        env: { PATH: process.env.PATH, WA_TEST_DIR: directory, WA_TEST_KEY: key.toString('base64'), WA_TEST_ID: id, WA_TEST_CRASH_PHASE: phase },
        stdio: ['ignore', 'ignore', 'pipe', 'ipc']
      });
      const errors = [];
      child.stderr.on('data', (chunk) => errors.push(String(chunk)));
      let timeout;
      try {
        const message = await Promise.race([
          once(child, 'message').then(([value]) => value),
          once(child, 'exit').then(([code, signal]) => { throw new Error(`dummy child exited early: ${code}/${signal}: ${errors.join('')}`); }),
          new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('dummy child did not reach fault point')), 10000); })
        ]);
        assert.equal(message, phase);
      } finally { clearTimeout(timeout); }
      const ended = once(child, 'exit');
      assert.equal(child.kill('SIGKILL'), true);
      assert.equal((await ended)[1], 'SIGKILL');

      owner = await openSessionStore(directory, key);
      const data = await owner.getKeys(id, 'session', ['old', 'replacement']);
      assert.equal(data.old?.marker, phase === 'before' ? 'DUMMY_OLD' : undefined);
      assert.equal(data.replacement?.marker, phase === 'after' ? 'DUMMY_NEW' : undefined);
      assert.deepEqual(await owner.getRecovery(id), { enabled: true, dirty: true });
      assert.deepEqual(await owner.listRecovery(), { candidates: [id], blocked: 0 });
      await assert.rejects(owner.markConnectionStarting(id));
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) {
        const ended = once(child, 'exit');
        child.kill('SIGKILL');
        await ended.catch(() => {});
      }
      await owner?.close().catch(() => {});
      key.fill(0);
    }
  }
});
