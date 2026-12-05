// Isolated Compose fixture: deliberately slow, no WhatsApp connection.
const http = require('node:http');
const token = process.env.WA_GATEWAY_TOKEN;
setTimeout(() => {
  http.createServer((request, reply) => {
    if (request.url === '/health/live') {
      reply.writeHead(200, { 'content-type': 'application/json' }).end('{"status":"live"}');
    } else if (request.url === '/v1/status') {
      if (request.headers.authorization !== `Bearer ${token}`) return reply.writeHead(401).end();
      reply.writeHead(200, { 'content-type': 'application/json' }).end('{"status":"available","whatsapp":"experimental"}');
    } else reply.writeHead(404).end();
  }).listen(3100, '127.0.0.1');
}, 3000);
