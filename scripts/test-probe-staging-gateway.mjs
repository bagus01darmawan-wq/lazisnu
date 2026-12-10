import test from 'node:test';
import assert from 'node:assert/strict';
import { probe } from './probe-staging-gateway.mjs';

const queueToken = 'q'.repeat(43);
const directoryToken = 'd'.repeat(43);

test('kedua consumer harus memakai token antrean yang benar', async () => {
  const env = { WA_GATEWAY_QUEUE_URL: 'http://127.0.0.1:3100', WA_GATEWAY_QUEUE_TOKEN: queueToken };
  const fakeGateway = async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:3100/v1/status');
    assert.equal(options.redirect, 'error');
    return options.headers.authorization === `Bearer ${queueToken}`
      ? Response.json({ status: 'available', whatsapp: 'experimental' })
      : new Response(null, { status: 401 });
  };
  assert.deepEqual(await probe('consumer', env, fakeGateway), { gateway_queue: true });
  assert.deepEqual(await probe('consumer', { ...env, WA_GATEWAY_QUEUE_TOKEN: 'x'.repeat(43) }, fakeGateway), { gateway_queue: false });
});

test('consumer menolak URL salah dan gateway yang di-fence', async () => {
  let calls = 0;
  const fakeGateway = async () => { calls++; return Response.json({ status: 'available', whatsapp: 'fenced' }); };
  assert.deepEqual(await probe('consumer', { WA_GATEWAY_QUEUE_URL: 'http://example.com:3100', WA_GATEWAY_QUEUE_TOKEN: queueToken }, fakeGateway), { gateway_queue: false });
  assert.equal(calls, 0);
  assert.deepEqual(await probe('consumer', { WA_GATEWAY_QUEUE_URL: 'http://127.0.0.1:3100', WA_GATEWAY_QUEUE_TOKEN: queueToken }, fakeGateway), { gateway_queue: false });
});

test('probe gateway memisahkan health, readiness dan autentikasi direktori', async () => {
  const fakeServices = async (url, options) => {
    if (url.endsWith('/branches')) {
      return options.headers?.authorization === `Bearer ${directoryToken}`
        ? Response.json({ branches: [] })
        : new Response(null, { status: 401 });
    }
    return Response.json({ status: 'ok' });
  };
  assert.deepEqual(await probe('gateway', { WA_GATEWAY_DIRECTORY_TOKEN: directoryToken }, fakeServices), {
    gateway_health: true, backend_ready: true, gateway_directory: true,
  });
  assert.deepEqual(await probe('gateway', { WA_GATEWAY_DIRECTORY_TOKEN: 'x'.repeat(43) }, fakeServices), {
    gateway_health: true, backend_ready: true, gateway_directory: false,
  });
});

test('probe scoped membuktikan akses status dan penolakan akses admin', async () => {
  const env = { WA_GATEWAY_DIRECTORY_TOKEN: directoryToken, WA_GATEWAY_TOKEN: 'a'.repeat(43), WA_GATEWAY_QUEUE_TOKEN: queueToken };
  function gateway(adminStatus) {
    return async (url, options) => {
      if (url === 'http://127.0.0.1:3100/v1/branches') {
        assert.equal(options.headers.authorization, `Bearer ${queueToken}`);
        return new Response(null, { status: adminStatus });
      }
      if (url === 'http://127.0.0.1:3100/v1/status') {
        assert.equal(options.headers.authorization, `Bearer ${queueToken}`);
        return Response.json({ status: 'available', whatsapp: 'experimental' });
      }
      return Response.json({ status: 'ok' });
    };
  }
  assert.equal((await probe('gateway', env, gateway(403))).gateway_queue_scope, true);
  assert.equal((await probe('gateway', env, gateway(200))).gateway_queue_scope, false);
  assert.equal((await probe('gateway', env, gateway(401))).gateway_queue_scope, false);
});

test('galat fetch tidak meneruskan detail atau token ke hasil', async () => {
  const result = await probe('consumer', {
    WA_GATEWAY_QUEUE_URL: 'http://127.0.0.1:3100', WA_GATEWAY_QUEUE_TOKEN: queueToken,
  }, async () => { throw new Error(queueToken); });
  assert.deepEqual(result, { gateway_queue: false });
  assert.equal(JSON.stringify(result).includes(queueToken), false);
});
