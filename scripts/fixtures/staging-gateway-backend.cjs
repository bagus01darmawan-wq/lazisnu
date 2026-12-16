// Isolated Compose fixture: dummy directory and readiness, no real backend.
const http = require('node:http');
const token = process.env.WA_GATEWAY_DIRECTORY_TOKEN;
http.createServer((request, reply) => {
  if (request.url === '/health/ready') {
    reply.writeHead(200, { 'content-type': 'application/json' }).end('{"status":"ready"}');
  } else if (request.url === '/v1/internal/whatsapp-gateway/branches') {
    if (request.headers.authorization !== `Bearer ${token}`) return reply.writeHead(401).end();
    reply.writeHead(200, { 'content-type': 'application/json' }).end('{"branches":[]}');
  } else reply.writeHead(404).end();
}).listen(4001, '127.0.0.1');
