#!/usr/bin/env node
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AREA = ['apps/backend/src', 'apps/web/src', 'apps/mobile/src'];
const LEWATI = new Set(['node_modules', '.next', 'dist', 'build', 'coverage', '.git']);
const POLA_TES = /\.(?:test\.(?:ts|tsx|js|jsx|mjs)|spec\.(?:ts|tsx))$/;

const pelanggaran = [];

function pindai(relDir) {
  const absDir = join(ROOT, relDir);
  if (!existsSync(absDir)) return;
  for (const nama of readdirSync(absDir)) {
    if (LEWATI.has(nama)) continue;
    const relPath = join(relDir, nama);
    const absPath = join(ROOT, relPath);
    const info = statSync(absPath);
    if (info.isDirectory()) {
      pindai(relPath);
    } else if (POLA_TES.test(nama)) {
      const posix = relative(ROOT, absPath).split(sep).join('/');
      if (!posix.includes('/__tests__/')) pelanggaran.push(posix);
    }
  }
}

for (const area of AREA) pindai(area);
pelanggaran.sort();

if (pelanggaran.length > 0) {
  console.error('❌ Berkas tes di luar folder __tests__:');
  for (const berkas of pelanggaran) console.error(`  - ${berkas}`);
  console.error('Pindahkan ke folder __tests__ di samping folder sumbernya (D-18).');
  process.exit(1);
}

console.log('✅ Semua berkas tes berada di folder __tests__.');
