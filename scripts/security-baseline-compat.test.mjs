import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const fromBackend = createRequire(new URL('../apps/backend/package.json', import.meta.url));

function atLeast(version, minimum) {
  const actual = version.split('.').map(Number);
  for (let i = 0; i < minimum.length; i += 1) {
    if (actual[i] > minimum[i]) return true;
    if (actual[i] < minimum[i] || !Number.isInteger(actual[i])) return false;
  }
  return true;
}

test('drizzle-kit TypeScript loader uses patched esbuild', async () => {
  const fromKit = createRequire(fromBackend.resolve('drizzle-kit'));
  const fromLoader = createRequire(fromKit.resolve('@esbuild-kit/esm-loader'));
  const fromCore = createRequire(fromLoader.resolve('@esbuild-kit/core-utils'));
  const esbuild = fromCore('esbuild');
  assert.ok(atLeast(esbuild.version, [0, 25, 0]), `Unpatched esbuild ${esbuild.version}`);

  const core = fromLoader('@esbuild-kit/core-utils');
  const result = await core.transform('export const value: number = 42;', '/tmp/review-example.ts');
  assert.match(result.code, /42/);
});

test('drizzle-kit generates a migration without a database', { timeout: 30_000 }, async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'lazisnu-drizzle-compat-'));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const schema = path.join(directory, 'schema.ts');
  const output = path.join(directory, 'generated');
  const pgCore = fromBackend.resolve('drizzle-orm/pg-core');
  await writeFile(schema, `
    import { integer, pgTable, text } from ${JSON.stringify(pgCore)};
    export const reviewOnly = pgTable('review_only', {
      id: integer('id').primaryKey(),
      title: text('title').notNull(),
    });
  `);

  const executable = path.join(path.dirname(fromBackend.resolve('drizzle-kit')), 'bin.cjs');
  await run(process.execPath, [
    executable, 'generate', '--dialect=postgresql', `--schema=${schema}`, `--out=${output}`,
  ], {
    cwd: directory,
    env: { ...process.env, DATABASE_URL: '', DIRECT_URL: '' },
    timeout: 25_000,
  });
  const files = await readdir(output);
  const migration = files.find((file) => file.endsWith('.sql'));
  assert.ok(migration, 'No SQL migration was generated');
  assert.match(await readFile(path.join(output, migration), 'utf8'), /CREATE TABLE/i);
});

test('Firebase gaxios uses patched uuid for multipart requests', { timeout: 10_000 }, async (t) => {
  const fromAdmin = createRequire(fromBackend.resolve('firebase-admin'));
  const fromStorage = createRequire(fromAdmin.resolve('@google-cloud/storage'));
  const fromGaxios = createRequire(fromStorage.resolve('gaxios'));
  const version = fromGaxios('uuid/package.json').version;
  assert.ok(atLeast(version, [11, 1, 1]), `Unpatched uuid ${version}`);
  const { Gaxios } = fromStorage('gaxios');

  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk.toString();
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ contentType: request.headers['content-type'], body }));
  });
  const sockets = new Set();
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const response = await new Gaxios().request({
    url: `http://127.0.0.1:${server.address().port}/`,
    noProxy: ['127.0.0.1'],
    method: 'POST',
    multipart: [{ headers: { 'Content-Type': 'text/plain' }, content: 'test' }],
    responseType: 'json',
  });
  assert.match(response.data.contentType, /^multipart\/related; boundary=[0-9a-f-]+$/);
  assert.match(response.data.body, /test/);
});
