import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string };
const appVersion = packageJson.version ?? '0.0.0';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  esbuild: { jsx: 'automatic' },
  build: { target: 'safari16.4' },
  plugins: [{
    name: 'lazisnu-offline-shell',
    apply: 'build',
    generateBundle(_options, bundle) {
      const worker = readFileSync(new URL('./src/service-worker.js', import.meta.url), 'utf8');
      const publicFiles = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'logo.svg', 'logo-white.svg'];
      const files = ['/', ...publicFiles.map(name => '/' + name)];
      const hash = createHash('sha256').update(worker);
      for (const name of publicFiles) {
        hash.update(readFileSync(new URL('./public/' + name, import.meta.url)));
      }
      for (const [name, item] of Object.entries(bundle)) {
        if (name.startsWith('assets/')) files.push('/' + name);
        hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
      }
      const source = 'const CACHE = ' + JSON.stringify('lazisnu-shell-' + hash.digest('hex').slice(0, 16))
        + ';\nconst FILES = ' + JSON.stringify(files) + ';\n' + worker;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  }],
});
