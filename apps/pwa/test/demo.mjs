import { createPwaServer } from '../server.mjs';
import { createFixture, listen } from './fixture.mjs';

// DEMO_BROKEN_RECAP=1: server tiruan mengirim rekap MWC berbentuk salah ([]) agar
// jaring pengaman layar (PageBoundary) bisa diuji lewat klik sebagai kecamatan-uji.
const fixture = createFixture({
  freshTask: true,
  brokenRecap: process.env.DEMO_BROKEN_RECAP === '1',
});
const apiUrl = await listen(fixture.server);
const origin = 'http://127.0.0.1:4173';
await listen(createPwaServer({ apiUrl, origin }), 4173);
console.log('Demo Lazisnu PWA · ' + origin);
console.log('Akun sintetis: petugas-uji / uji-saja · QR: LAZ-UJI-001');
