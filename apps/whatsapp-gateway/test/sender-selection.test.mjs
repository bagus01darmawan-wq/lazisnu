import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseSender } from '../dist/sender-selection.js';

const mapping = Object.freeze({ primary: 'utama', backup: 'cadangan' });
const choose = (active, visited, exhausted, available) => chooseSender(mapping, active, visited, exhausted, new Set(available));

test('utama diprioritaskan saat keduanya tersedia, tanpa mengubah posisi', () => {
  assert.deepEqual(choose(null, [], false, ['utama', 'cadangan']), { sender:'utama' });
  assert.deepEqual(mapping, { primary:'utama', backup:'cadangan' });
});
test('cadangan digunakan saat utama terputus atau jatah percobaan habis', () => {
  assert.deepEqual(choose(null, [], false, ['cadangan']), { sender:'cadangan', previous:'utama' });
  assert.deepEqual(choose('utama', [], true, ['utama','cadangan']), { sender:'cadangan', previous:'utama' });
  assert.deepEqual(mapping, { primary:'utama', backup:'cadangan' });
});
test('setelah kedua nomor habis atau tidak tersedia, tunggu perubahan', () => {
  assert.equal(choose('cadangan', ['utama'], true, ['utama','cadangan']), null);
  assert.equal(choose(null, [], false, []), null);
});
test('setiap pesan baru kembali memprioritaskan utama setelah terhubung', () => {
  assert.deepEqual(choose('cadangan', ['utama'], false, ['utama','cadangan']), { sender:'cadangan' });
  assert.deepEqual(choose(null, [], false, ['utama','cadangan']), { sender:'utama' });
  assert.deepEqual(chooseSender({ primary:null, backup:'cadangan' }, null, [], false, new Set(['cadangan'])), { sender:'cadangan' });
});
