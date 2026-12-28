import { createPwaServer } from '../server.mjs';

const port = 4173;
const origin = `http://127.0.0.1:${port}`;
createPwaServer({ origin, apiUrl: 'http://127.0.0.1:3999' }).listen(port, '127.0.0.1', () => {
  console.log(`PWA e2e siap di ${origin}`);
});
