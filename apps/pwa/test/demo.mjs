import { createPwaServer } from '../server.mjs';
import { createFixture, listen } from './fixture.mjs';

const fixture = createFixture({ freshTask: true });
const apiUrl = await listen(fixture.server);
const origin = 'http://127.0.0.1:4173';
await listen(createPwaServer({ apiUrl, origin }), 4173);
console.log('Demo Lazisnu PWA · ' + origin);
console.log('Akun sintetis: petugas-uji / uji-saja · QR: LAZ-UJI-001');
