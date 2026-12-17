// Candidate inventory only. Output goes to stdout; this script writes no files.
// Usage: node scripts/audit-baileys-async.mjs /path/to/unpatched/baileys
// Redirect to a new review file, never to audit/baileys-async-inventory.json.
// Static indicators miss indirect calls, native work and external dependencies.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { BAILEYS_VERSION, ORIGINAL_SOCKET_SHA256, SOCKET_RELATIVE_PATH } from './offline-batch-patch.mjs';

const sha256 = (source) => createHash('sha256').update(source).digest('hex');

async function listJavaScript(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const lists = await Promise.all(entries.map((entry) => {
    const target = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Unexpected symbolic link in package lib');
    if (entry.isDirectory()) return listJavaScript(target);
    return entry.isFile() && entry.name.endsWith('.js') ? [target] : [];
  }));
  return lists.flat();
}

function collectSites(file, source) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const sites = [];
  function visit(node) {
    let kind;
    if (ts.isFunctionLike(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) kind = 'async_function';
    else if (ts.isVoidExpression(node)) kind = 'void_expression';
    else if (ts.isNewExpression(node) && node.expression.getText(ast) === 'Promise') kind = 'new_promise';
    else if (ts.isCallExpression(node)) {
      const call = node.expression.getText(ast);
      if (/^(setTimeout|setInterval|setImmediate|queueMicrotask|process\.nextTick)$/.test(call)) kind = 'scheduler';
      else if (/\.(on|once|addListener|addEventListener|process)$/.test(call)) kind = 'listener_or_process';
      else if (/\.(then|catch|finally)$/.test(call)) kind = 'promise_callback';
      else if (/\.(transaction|enqueue|add|runExclusive)$/.test(call)) kind = 'queue_or_transaction';
    }
    if (kind) sites.push({ line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1, kind });
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return sites;
}

async function main(args) {
  if (args.length !== 1 || !args[0]) throw new Error('Usage: node scripts/audit-baileys-async.mjs /path/to/unpatched/baileys');
  const root = path.resolve(args[0]);
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (pkg.name !== '@whiskeysockets/baileys' || pkg.version !== BAILEYS_VERSION) {
    throw new Error('Baileys package or version does not match the reviewed pin');
  }
  const files = [];
  for (const file of (await listJavaScript(path.join(root, 'lib'))).sort()) {
    const name = path.relative(root, file).split(path.sep).join('/');
    const source = await readFile(file);
    const hash = sha256(source);
    if (name === SOCKET_RELATIVE_PATH && hash !== ORIGINAL_SOCKET_SHA256) {
      throw new Error('Baileys socket source is patched or differs from the reviewed original');
    }
    files.push({ file: name, sha256: hash, sites: collectSites(name, source.toString('utf8')) });
  }
  if (!files.some(({ file }) => file === SOCKET_RELATIVE_PATH)) throw new Error('Missing Baileys socket source');
  process.stdout.write(JSON.stringify({
    version: pkg.version, scope: 'Baileys lib/*.js recursively; static indicators only', files,
  }, null, 2) + '\n');
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
