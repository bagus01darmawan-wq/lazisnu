import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';

test('Firebase faye-websocket dependency can exchange a message', { timeout: 10_000 }, async (t) => {
  // Resolve from the actual backend/Firebase dependency chain, not an
  // unrelated copy that might happen to be hoisted into the workspace root.
  let fromDependency = createRequire(new URL('../apps/backend/package.json', import.meta.url));
  for (const name of ['firebase-admin', '@firebase/database-compat', '@firebase/database']) {
    fromDependency = createRequire(fromDependency.resolve(name));
  }
  const WebSocket = fromDependency('faye-websocket');
  const server = createServer();
  const sockets = new Set();
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.on('upgrade', (request, socket, head) => {
    const connection = new WebSocket(request, socket, head);
    connection.onmessage = (event) => connection.send(`echo:${event.data}`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const client = new WebSocket.Client(`ws://127.0.0.1:${server.address().port}`);
  const message = await new Promise((resolve, reject) => {
    client.onopen = () => client.send('test');
    client.onmessage = (event) => resolve(event.data);
    client.onerror = () => reject(new Error('WebSocket handshake or message failed'));
  });
  assert.equal(message, 'echo:test');
  client.close();
});
