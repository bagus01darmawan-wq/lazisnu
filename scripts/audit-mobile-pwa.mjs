#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const DOC_PATH = resolve(ROOT, 'docs/mobile-blueprint.md');
const VERDICTS_PATH = resolve(ROOT, 'docs/audit/mobile-pwa-audit-verdicts.json');
const REPORT_PATH = resolve(ROOT, 'docs/audit/mobile-pwa-audit-terbaru.md');
const VERDICTS = new Set(['lulus', 'perlu-perbaikan', 'belum', 'belum-ditinjau', 'ditunda']);

function fail(message, code = 2) {
  process.stderr.write(message + '\n');
  process.exit(code);
}

function parseArgs(argv) {
  const options = {
    phases: [], ids: [], write: false, out: null, json: false, strict: false,
    initVerdicts: false, verbose: false, help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--phase') {
      const value = argv[i + 1];
      if (!value) fail('--phase membutuhkan nilai, contoh: --phase F0');
      options.phases.push(...value.split(',').map(v => v.trim().toUpperCase()).filter(Boolean));
      i += 1;
    } else if (arg === '--id') {
      const value = argv[i + 1];
      if (!value) fail('--id membutuhkan nilai, contoh: --id F0-01');
      options.ids.push(...value.split(',').map(v => v.trim().toUpperCase()).filter(Boolean));
      i += 1;
    } else if (arg === '--write') options.write = true;
    else if (arg === '--out') {
      options.out = argv[i + 1];
      if (!options.out) fail('--out membutuhkan path berkas');
      i += 1;
    } else if (arg === '--json') options.json = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--init-verdicts') options.initVerdicts = true;
    else if (arg === '--verbose') options.verbose = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else fail(`Argumen tidak dikenal: ${arg}\nJalankan dengan --help untuk daftar perintah.`);
  }
  return options;
}

function usage() {
  return `Auditor checklist implementasi PWA vs blueprint mobile.

Pemakaian:
  node scripts/audit-mobile-pwa.mjs [opsi]

Opsi:
  --phase F0,F1        Hanya fase tertentu (boleh diulang)
  --id F0-01,F1-02     Hanya item tertentu (boleh diulang)
  --write              Tulis laporan lengkap ke docs/audit/mobile-pwa-audit-terbaru.md
  --out <path>         Path laporan bila --write dipakai
  --json               Keluaran JSON
  --verbose            Tampilkan bukti per cek di terminal
  --init-verdicts      Buat/perbarui kerangka docs/audit/mobile-pwa-audit-verdicts.json
  --strict             Gagal (exit 1) bila ada item terpilih yang belum selesai penuh
  --help               Tampilkan bantuan ini

Kode keluar:
  0  selesai tanpa gerbang gagal
  1  gerbang --strict gagal
  2  konfigurasi/berkas checklist tidak valid
`;
}

function readDoc() {
  if (!existsSync(DOC_PATH)) fail(`Dokumen blueprint tidak ditemukan: ${DOC_PATH}`);
  return readFileSync(DOC_PATH, 'utf8');
}

function parseChecklist(markdown) {
  const lines = markdown.split(/\r?\n/);
  const rows = [];
  const seen = new Set();
  const rowPattern = /^\|\s*(F\d+-\d+)\s*\|(.*?)\|(.*?)\|\s*\[([ xX~])\]\s*\|\s*$/;
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(rowPattern);
    if (!match) continue;
    const id = match[1];
    if (seen.has(id)) fail(`ID checklist ganda di dokumen: ${id} (baris ${index + 1})`);
    seen.add(id);
    rows.push({
      id,
      phase: id.split('-')[0],
      title: match[2].trim(),
      criteria: match[3].trim(),
      done: match[4].toLowerCase() === 'x',
      deferred: match[4] === '~',
      line: index + 1,
    });
  }
  if (!rows.length) fail('Tidak ada baris checklist berformat tabel di docs/mobile-blueprint.md.');
  return rows;
}

function parseConfig(markdown) {
  const match = markdown.match(/<!--\s*MOBILE-PWA-CHECKLIST-CONFIG\s*([\s\S]*?)\s*MOBILE-PWA-CHECKLIST-CONFIG\s*-->/);
  if (!match) fail('Blok MOBILE-PWA-CHECKLIST-CONFIG tidak ditemukan di docs/mobile-blueprint.md.');
  let config;
  try {
    config = JSON.parse(match[1]);
  } catch (error) {
    fail(`Blok MOBILE-PWA-CHECKLIST-CONFIG bukan JSON valid: ${error.message}`);
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    fail('Blok MOBILE-PWA-CHECKLIST-CONFIG harus berupa objek ID → daftar cek.');
  }
  for (const [id, checks] of Object.entries(config)) {
    if (!Array.isArray(checks) || checks.length === 0) {
      fail(`Konfigurasi cek untuk ${id} harus berupa array tidak kosong.`);
    }
    for (const check of checks) {
      if (!check || typeof check.file !== 'string' || !check.file) {
        fail(`Cek untuk ${id} tidak punya "file" yang valid.`);
      }
      if (check.match !== undefined && typeof check.match !== 'string') {
        fail(`Cek untuk ${id} punya "match" yang bukan string.`);
      }
      if (check.match) {
        try {
          new RegExp(check.match, 'i');
        } catch (error) {
          fail(`Regex tidak valid pada ${id}/${check.file}: ${error.message}`);
        }
      }
    }
  }
  return config;
}

function validateConfig(rows, config) {
  const tableIds = new Set(rows.map(row => row.id));
  const configIds = new Set(Object.keys(config));
  const missing = [...tableIds].filter(id => !configIds.has(id));
  const extra = [...configIds].filter(id => !tableIds.has(id));
  if (missing.length || extra.length) {
    const parts = [];
    if (missing.length) parts.push(`ID di tabel tanpa konfigurasi cek: ${missing.join(', ')}`);
    if (extra.length) parts.push(`ID di konfigurasi tanpa baris tabel: ${extra.join(', ')}`);
    fail(parts.join('\n'));
  }
}

function normalizePath(value) {
  return value.replace(/\\/g, '/').replace(/^\.\//, '');
}

function hasWildcard(value) {
  return value.includes('*') || value.includes('?');
}

function globToRegex(pattern) {
  let result = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        result += '.*';
        index += 1;
        if (pattern[index + 1] === '/') index += 1;
      } else {
        result += '[^/]*';
      }
    } else if (char === '?') {
      result += '[^/]';
    } else if ('\\^$+?.()|{}[]'.includes(char)) {
      result += '\\' + char;
    } else {
      result += char;
    }
  }
  return new RegExp(result + '$');
}

function walkFiles(directory, output) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) walkFiles(fullPath, output);
    else if (entry.isFile()) output.push(normalizePath(relative(ROOT, fullPath)));
  }
}

function expandPattern(pattern) {
  const normalized = normalizePath(pattern);
  if (!hasWildcard(normalized)) {
    const fullPath = resolve(ROOT, normalized);
    return existsSync(fullPath) && statSync(fullPath).isFile() ? [normalized] : [];
  }
  const segments = normalized.split('/');
  const staticSegments = [];
  for (const segment of segments) {
    if (hasWildcard(segment)) break;
    staticSegments.push(segment);
  }
  const base = resolve(ROOT, staticSegments.join('/') || '.');
  if (!existsSync(base) || !statSync(base).isDirectory()) return [];
  const matcher = globToRegex(normalized);
  const files = [];
  walkFiles(base, files);
  return files.filter(file => matcher.test(file)).sort();
}

function createFileCache() {
  const textCache = new Map();
  const patternCache = new Map();
  return {
    filesFor(pattern) {
      if (!patternCache.has(pattern)) patternCache.set(pattern, expandPattern(pattern));
      return patternCache.get(pattern);
    },
    text(file) {
      if (!textCache.has(file)) textCache.set(file, readFileSync(resolve(ROOT, file), 'utf8'));
      return textCache.get(file);
    },
  };
}

function snippet(line) {
  const compact = line.trim().replace(/\s+/g, ' ');
  return compact.length > 140 ? compact.slice(0, 137) + '...' : compact;
}

function runCheck(check, cache) {
  const files = cache.filesFor(check.file);
  if (!files.length) {
    return { found: false, pattern: check.file, evidence: `berkas tidak ditemukan: ${check.file}` };
  }
  if (!check.match) {
    return { found: true, pattern: check.file, evidence: files[0] };
  }
  const regex = new RegExp(check.match, 'i');
  for (const file of files) {
    let text;
    try {
      text = cache.text(file);
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      if (regex.test(lines[index])) {
        return {
          found: true,
          pattern: `${file} :: ${check.match}`,
          evidence: `${file}:${index + 1} — ${snippet(lines[index])}`,
        };
      }
    }
  }
  return {
    found: false,
    pattern: `${check.file} :: ${check.match}`,
    evidence: `pola tidak ditemukan (${check.file}): ${check.match}`,
  };
}

function loadVerdicts(rows, options) {
  let verdicts = {};
  if (existsSync(VERDICTS_PATH)) {
    try {
      const parsed = JSON.parse(readFileSync(VERDICTS_PATH, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        fail('Berkas verdict harus berupa objek ID → penilaian.');
      }
      verdicts = parsed;
    } catch (error) {
      fail(`Tidak bisa membaca ${VERDICTS_PATH}: ${error.message}`);
    }
  }
  for (const [id, entry] of Object.entries(verdicts)) {
    if (!entry || typeof entry !== 'object') fail(`Verdict ${id} harus berupa objek.`);
    if (!VERDICTS.has(entry.verdict)) {
      fail(`Verdict ${id} tidak dikenal: ${entry.verdict}. Pilihan: ${[...VERDICTS].join(', ')}`);
    }
  }
  if (options.initVerdicts) {
    let changed = false;
    for (const row of rows) {
      if (!verdicts[row.id]) {
        verdicts[row.id] = { verdict: 'belum-ditinjau', catatan: '', ditinjau: '', oleh: '' };
        changed = true;
      }
    }
    mkdirSync(dirname(VERDICTS_PATH), { recursive: true });
    writeFileSync(VERDICTS_PATH, JSON.stringify(verdicts, null, 2) + '\n', 'utf8');
    if (changed) process.stdout.write(`Kerangka verdict ditulis: ${normalizePath(relative(ROOT, VERDICTS_PATH))}\n`);
    else process.stdout.write(`Berkas verdict sudah lengkap: ${normalizePath(relative(ROOT, VERDICTS_PATH))}\n`);
  }
  return verdicts;
}

function overallFor(auto, verdict, docDone, deferred) {
  const verdictValue = verdict?.verdict ?? 'belum-ditinjau';
  let key;
  let label;
  if (deferred || verdictValue === 'ditunda') {
    const warnings = [];
    if (verdictValue === 'lulus' && auto === 'lengkap') {
      warnings.push('Item ditunda tetapi verdict lulus dan bukti lengkap; tinjau ulang statusnya.');
    }
    return { key: 'ditunda', label: 'DITUNDA', verdictValue, warnings, done: false, deferred: true };
  }
  if (verdictValue === 'lulus' && auto === 'lengkap') {
    key = 'selesai';
    label = 'SELESAI';
  } else if (verdictValue === 'lulus') {
    key = 'konflik';
    label = `PERLU CEK (verdict lulus, bukti ${auto})`;
  } else if (verdictValue === 'perlu-perbaikan') {
    key = 'perbaikan';
    label = 'PERLU PERBAIKAN';
  } else if (verdictValue === 'belum') {
    key = 'belum';
    label = 'BELUM';
  } else if (auto === 'lengkap') {
    key = 'tinjau';
    label = 'MENUNGGU TINJAUAN AGEN';
  } else if (auto === 'sebagian') {
    key = 'sebagian';
    label = 'SEBAGIAN';
  } else {
    key = 'belum';
    label = 'BELUM';
  }
  const warnings = [];
  const fullyPassed = verdictValue === 'lulus' && auto === 'lengkap';
  if (docDone && !fullyPassed) {
    warnings.push('Sudah dicentang [x] di dokumen, tetapi belum lulus bukti otomatis + verdict agen.');
  }
  if (!docDone && fullyPassed) {
    warnings.push('Sudah lulus bukti otomatis + verdict agen, tetapi belum dicentang [x] di dokumen.');
  }
  return { key, label, verdictValue, warnings, done: docDone && fullyPassed };
}

function filterRows(rows, options) {
  let selected = rows;
  if (options.phases.length) {
    const known = new Set(rows.map(row => row.phase));
    const unknown = options.phases.filter(phase => !known.has(phase));
    if (unknown.length) fail(`Fase tidak dikenal: ${unknown.join(', ')}. Fase tersedia: ${[...known].join(', ')}`);
    selected = selected.filter(row => options.phases.includes(row.phase));
  }
  if (options.ids.length) {
    const known = new Set(rows.map(row => row.id.toUpperCase()));
    const unknown = options.ids.filter(id => !known.has(id));
    if (unknown.length) fail(`ID checklist tidak dikenal: ${unknown.join(', ')}`);
    selected = selected.filter(row => options.ids.includes(row.id.toUpperCase()));
  }
  if (!selected.length) fail('Tidak ada item checklist yang cocok dengan filter.');
  return selected;
}

function audit(rows, config, verdicts) {
  const cache = createFileCache();
  return rows.map(row => {
    const checks = config[row.id].map(check => runCheck(check, cache));
    const foundCount = checks.filter(check => check.found).length;
    const auto = foundCount === checks.length ? 'lengkap' : foundCount === 0 ? 'tidak-ada' : 'sebagian';
    const verdict = verdicts[row.id] ?? { verdict: 'belum-ditinjau', catatan: '', ditinjau: '', oleh: '' };
    const overall = overallFor(auto, verdict, row.done, row.deferred);
    return { ...row, checks, foundCount, auto, verdict, overall };
  });
}

function summarize(results) {
  const summary = {
    total: results.length,
    selesai: 0,
    lulusBelumCentang: 0,
    menungguTinjauan: 0,
    sebagian: 0,
    belum: 0,
    perluPerbaikan: 0,
    konflik: 0,
    ditunda: 0,
    centangTidakSinkron: 0,
  };
  for (const result of results) {
    if (result.overall.done) summary.selesai += 1;
    else if (result.overall.key === 'ditunda') summary.ditunda += 1;
    else if (result.overall.key === 'selesai') summary.lulusBelumCentang += 1;
    else if (result.overall.key === 'tinjau') summary.menungguTinjauan += 1;
    else if (result.overall.key === 'sebagian') summary.sebagian += 1;
    else if (result.overall.key === 'belum') summary.belum += 1;
    else if (result.overall.key === 'perbaikan') summary.perluPerbaikan += 1;
    else if (result.overall.key === 'konflik') summary.konflik += 1;
    if (result.overall.warnings.length) summary.centangTidakSinkron += 1;
  }
  return summary;
}

function escapeCell(value) {
  return String(value).replace(/\|/g, '/').replace(/\r?\n/g, ' ');
}

function timestamp() {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'full', timeStyle: 'medium', timeZone: 'Asia/Jakarta',
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

function phaseSummaryTable(results) {
  const phases = [...new Set(results.map(result => result.phase))];
  const lines = ['| Fase | Total | Selesai | Belum lulus |', '|---|---|---|---|'];
  for (const phase of phases) {
    const items = results.filter(result => result.phase === phase);
    const done = items.filter(result => result.overall.done).length;
    lines.push(`| ${phase} | ${items.length} | ${done} | ${items.length - done} |`);
  }
  return lines.join('\n');
}

function docMark(result) {
  return result.deferred ? '[~]' : result.done ? '[x]' : '[ ]';
}

function resultTable(results) {
  const lines = ['| ID | Item | Dokumen | Bukti otomatis | Verdict agen | Status |', '|---|---|---|---|---|---|'];
  for (const result of results) {
    lines.push(`| ${result.id} | ${escapeCell(result.title)} | ${docMark(result)} | ${result.auto} (${result.foundCount}/${result.checks.length}) | ${result.verdict.verdict} | ${result.overall.label} |`);
  }
  return lines.join('\n');
}

function detailBlock(result) {
  const lines = [];
  lines.push(`### ${result.id} — ${result.title}`);
  lines.push(`- Kriteria: ${result.criteria}`);
  lines.push(`- Dokumen: ${docMark(result)}${result.line ? ` (baris ${result.line})` : ''}`);
  lines.push(`- Bukti otomatis: ${result.auto} (${result.foundCount}/${result.checks.length})`);
  lines.push(`- Verdict agen: ${result.verdict.verdict}${result.verdict.oleh ? ` oleh ${result.verdict.oleh}` : ''}${result.verdict.ditinjau ? ` (${result.verdict.ditinjau})` : ''}`);
  if (result.verdict.catatan) lines.push(`- Catatan agen: ${result.verdict.catatan}`);
  lines.push(`- Status akhir: ${result.overall.label}`);
  for (const warning of result.overall.warnings) lines.push(`- Peringatan: ${warning}`);
  for (const check of result.checks) {
    lines.push(`  - ${check.found ? 'FOUND' : 'MISSING'} ${check.pattern} → ${check.evidence}`);
  }
  return lines.join('\n');
}

function markdownReport(results, summary, options, fullDetails, includeDetails = true) {
  const filters = [];
  if (options.phases.length) filters.push(`fase: ${options.phases.join(', ')}`);
  if (options.ids.length) filters.push(`id: ${options.ids.join(', ')}`);
  const lines = [];
  lines.push('# Audit Implementasi PWA vs Blueprint Mobile');
  lines.push('');
  lines.push(`Dibuat: ${timestamp()}`);
  if (filters.length) lines.push(`Filter: ${filters.join('; ')}`);
  lines.push('');
  lines.push('## Ringkasan');
  lines.push('');
  lines.push(`- Total item: ${summary.total}`);
  lines.push(`- Selesai penuh (centang + bukti lengkap + verdict lulus): ${summary.selesai}`);
  lines.push(`- Ditunda (tidak memblokir gerbang): ${summary.ditunda}`);
  lines.push(`- Lulus audit tetapi belum dicentang di dokumen: ${summary.lulusBelumCentang}`);
  lines.push(`- Menunggu tinjauan agen (bukti lengkap): ${summary.menungguTinjauan}`);
  lines.push(`- Bukti sebagian: ${summary.sebagian}`);
  lines.push(`- Belum ada bukti: ${summary.belum}`);
  lines.push(`- Perlu perbaikan (verdict agen): ${summary.perluPerbaikan}`);
  lines.push(`- Konflik verdict lulus vs bukti: ${summary.konflik}`);
  lines.push(`- Centang dokumen tidak sinkron: ${summary.centangTidakSinkron}`);
  const deferredItems = results.filter(result => result.overall.key === 'ditunda');
  if (deferredItems.length) {
    lines.push(`- Item ditunda: ${deferredItems.map(result => result.id).join(', ')}`);
  }
  lines.push('');
  lines.push('## Ringkasan per Fase');
  lines.push('');
  lines.push(phaseSummaryTable(results));
  lines.push('');
  lines.push('## Status per Checklist');
  lines.push('');
  lines.push(resultTable(results));
  lines.push('');
  const warnings = results.filter(result => result.overall.warnings.length);
  if (warnings.length) {
    lines.push('## Peringatan Centang Dokumen');
    lines.push('');
    for (const result of warnings) {
      for (const warning of result.overall.warnings) lines.push(`- ${result.id}: ${warning}`);
    }
    lines.push('');
  }
  if (includeDetails) {
    lines.push('## Detail Bukti & Penilaian');
    lines.push('');
    const detailed = fullDetails ? results : results.filter(result => result.overall.key !== 'selesai');
    if (!detailed.length) {
      lines.push('Semua item terpilih sudah selesai penuh.');
    } else {
      for (const result of detailed) {
        lines.push(detailBlock(result));
        lines.push('');
      }
    }
  }
  return lines.join('\n').trimEnd() + '\n';
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }
  const markdown = readDoc();
  const rows = parseChecklist(markdown);
  const config = parseConfig(markdown);
  validateConfig(rows, config);
  const verdicts = loadVerdicts(rows, options);
  const selectedRows = filterRows(rows, options);
  const results = audit(selectedRows, config, verdicts);
  const summary = summarize(results);

  const reportPath = options.out ? resolve(ROOT, options.out) : REPORT_PATH;
  const report = markdownReport(results, summary, options, true);

  if (options.write) {
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, report, 'utf8');
  }

  if (options.json) {
    process.stdout.write(JSON.stringify({
      generatedAt: new Date().toISOString(),
      filters: { phases: options.phases, ids: options.ids },
      summary,
      items: results.map(result => ({
        id: result.id,
        phase: result.phase,
        title: result.title,
        criteria: result.criteria,
        docChecked: result.done,
        docLine: result.line,
        evidenceStatus: result.auto,
        foundCount: result.foundCount,
        checkCount: result.checks.length,
        checks: result.checks,
        verdict: result.verdict,
        overall: result.overall,
      })),
    }, null, 2) + '\n');
  } else {
    const consoleReport = markdownReport(results, summary, options, options.verbose, options.verbose);
    process.stdout.write(consoleReport);
    if (options.write) {
      process.stdout.write(`\nLaporan lengkap ditulis ke: ${normalizePath(relative(ROOT, reportPath))}\n`);
    }
  }

  const failed = results.filter(result => !result.overall.done && result.overall.key !== 'ditunda');
  if (options.strict && failed.length) {
    process.stderr.write(`GERBANG GAGAL: ${failed.length} dari ${results.length} item belum selesai penuh: ${failed.map(item => item.id).join(', ')}\n`);
    return 1;
  }
  return 0;
}

process.exitCode = main();
