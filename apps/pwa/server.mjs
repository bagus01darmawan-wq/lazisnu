import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { constants } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const accessCookie = 'lazisnu_pwa_access';
const refreshCookie = 'lazisnu_pwa_refresh';
const authRoutes = new Map([
  ['/api/login', '/v1/auth/login'],
  ['/api/request-otp', '/v1/auth/request-otp'],
  ['/api/verify-otp', '/v1/auth/verify-otp'],
  ['/api/refresh', '/v1/auth/refresh'],
  ['/api/logout', '/v1/auth/logout'],
]);
const pickupRoles = ['PETUGAS'];
const financeRoles = ['STAF_KEUANGAN'];
const setoranRoles = [...pickupRoles, ...financeRoles];
const collectingRoles = ['STAF_PENGUMPULAN'];
const districtRoles = ['ADMIN_KECAMATAN'];
const rantingRoles = ['ADMIN_RANTING'];
const reportingRoles = [...rantingRoles, ...districtRoles];
const pwaRoles = [...setoranRoles, ...collectingRoles, ...reportingRoles];
const sessionIdRoute = /^\/api\/account\/sessions\/[0-9a-f-]{36}$/i;

function accountEndpoint(path, method) {
  if (path === '/api/account/sessions' && (method === 'GET' || method === 'DELETE')) return [method, pwaRoles];
  if (sessionIdRoute.test(path)) return ['DELETE', pwaRoles];
  if (path === '/api/account/password/status') return ['GET', pickupRoles];
  if (path === '/api/account/password/otp' || path === '/api/account/password') return ['POST', pickupRoles];
}
function officeEndpoint(path, method) {
  if (path === '/api/staf/ringkasan') return ['GET', collectingRoles];
  // Draf penugasan: daftar/rincian/approve dibuka untuk SP dan SK (SK baca + setujui,
  // tidak mengubah/menghapus item — itu kewenangan SP, dijaga backend).
  if (path === '/api/admin/period-drafts') return ['GET', [...collectingRoles, ...financeRoles]];
  // Item draf: hanya SP yang boleh ubah petugas (PATCH) atau keluarkan (DELETE).
  if ((method === 'PATCH' || method === 'DELETE')
      && /^\/api\/admin\/period-drafts\/items\/[0-9a-f-]{36}$/i.test(path)) {
    return [method, collectingRoles];
  }
  const draft = path.match(/^\/api\/admin\/period-drafts\/[0-9a-f-]{36}(\/approve)?$/i);
  if (draft) return [draft[1] ? 'POST' : 'GET', [...collectingRoles, ...financeRoles]];
  if (path === '/api/admin/laporan-mwc') return ['GET', districtRoles];
  // Ringkasan ranting (overview Admin Ranting): scope ditentukan server dari token.
  if (path === '/api/admin/branch/dashboard') return ['GET', rantingRoles];
  // BA ranting: AR/AK + SK. SK baca daftar/PDF dan (keputusan pemilik) juga dapat
  // menerbitkan PDF; SP tetap ditolak (bukan peran keuangan/manajer).
  if (path === '/api/admin/branch-submissions'
      || /^\/api\/admin\/branch-submissions\/[0-9a-f-]{36}\/(?:berita-acara|pdf|pdf-versions)$/i.test(path)) return ['GET', [...reportingRoles, ...financeRoles]];
  if (/^\/api\/admin\/branch-submissions\/[0-9a-f-]{36}\/pdf\/generate$/i.test(path)) return ['POST', [...reportingRoles, ...financeRoles]];
}
const submissionRoutes = new Map([
  ['/api/submissions', ['GET', pickupRoles]],
  ['/api/submissions/signed-history', ['GET', pickupRoles]],
  ['/api/keuangan/inbox', ['GET', financeRoles]],
  ['/api/keuangan/history', ['GET', financeRoles]],
  // Daftar setoran PPK ranting untuk Admin Ranting (tab Rekap).
  ['/api/ranting/setoran', ['GET', rantingRoles]],
  ['/api/period-context', ['GET', pwaRoles]],
  ['/api/period-info', ['GET', pwaRoles]],
]);

function submissionEndpoint(path) {
  if (submissionRoutes.has(path)) return submissionRoutes.get(path);
  const action = path.match(/^\/api\/submissions\/[0-9a-f-]{36}\/(sign|countersign|force-finalize|reopen|berita-acara|pdf|pdf-versions)$/i)?.[1];
  if (action === 'sign') return ['POST', pickupRoles];
  if (action === 'countersign') return ['POST', financeRoles];
  // Finalkan setoran macet dan buka kembali setoran FINAL: khusus Admin Ranting,
  // mengikuti mobile. Kunci periode tetap bukan UI PWA; server memeriksa scope,
  // alasan, status, dan versi.
  if (action === 'force-finalize' || action === 'reopen') return ['POST', rantingRoles];
  // Baca BA PPK: petugas, keuangan, dan Admin Ranting (membaca sebelum memfinalkan).
  if (action) return ['GET', [...setoranRoles, ...rantingRoles]];
}
const mobileRoutes = new Map([
  ['/api/tasks', 'GET'],
  ['/api/dashboard', 'GET'],
  ['/api/tasks/stats-range', 'GET'],
  ['/api/collections/batch', 'POST'],
  ['/api/collections', 'POST'],
  ['/api/history', 'GET'],
  ['/api/visits', 'GET'],
  ['/api/periods/complete', 'POST'],
]);
function mobileEndpoint(path) {
  if (/^\/api\/assignments\/[0-9a-f-]{36}\/(?:field-state|can-details|proposal-status)$/i.test(path)) return 'GET';
  if (/^\/api\/assignments\/[0-9a-f-]{36}\/(?:skip|reopen)$/i.test(path)
      || /^\/api\/cans\/[0-9a-f-]{36}\/visits$/i.test(path)
      || /^\/api\/visits\/[0-9a-f-]{36}\/correct$/i.test(path)
      || /^\/api\/collections\/[0-9a-f-]{36}\/resubmit$/i.test(path)) return 'POST';
  return /^\/api\/scan\/LAZ-[A-Z0-9]+(?:-[A-Z0-9]+)+$/.test(path) ? 'GET' : mobileRoutes.get(path);
}
// Batch 12: Web Push PWA untuk semua peran PWA.
function pushEndpoint(path, method) {
  if (path === '/api/push/config' && method === 'GET') return ['GET', pwaRoles];
  if (path === '/api/push/subscriptions' && (method === 'POST' || method === 'DELETE')) return [method, pwaRoles];
}
function upstreamTarget(path, admin) {
  if (path === '/api/push/config') return '/v1/mobile/web-push/config';
  if (path === '/api/push/subscriptions') return '/v1/mobile/web-push/subscriptions';
  return (admin ? '/v1' : '/v1/mobile') + path.slice(4);
}

const publicFiles = new Set(['/', '/manifest.webmanifest', '/sw.js', '/icon-192.png', '/icon-512.png', '/logo.svg', '/logo-white.svg']);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

class RequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function cookiesOf(request) {
  return Object.fromEntries((request.headers.cookie ?? '').split('; ').map(cookie => {
    const delimiter = cookie.indexOf('=');
    return [cookie.slice(0, delimiter), cookie.slice(delimiter + 1)];
  }));
}

function claimsOf(token) {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return claims && typeof claims === 'object' ? claims : {};
  } catch {
    return {};
  }
}

function sessionUser(user) {
  if (!user || !pwaRoles.includes(user.role) || typeof user.id !== 'string' || !user.id) {
    throw new RequestError(403, 'ROLE_UNSUPPORTED', 'Peran akun ini belum tersedia di Lazisnu PWA.');
  }
  return {
    id: user.id,
    role: user.role,
    full_name: typeof user.full_name === 'string' ? user.full_name : 'Petugas',
    branch_name: typeof user.branch_name === 'string' ? user.branch_name : null,
  };
}

async function readJson(request, limit = 64 * 1024) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new RequestError(415, 'JSON_REQUIRED', 'Permintaan harus JSON.');
  }
  if (Number(request.headers['content-length']) > limit) {
    throw new RequestError(413, 'BODY_TOO_LARGE', 'Ukuran permintaan terlalu besar.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new RequestError(413, 'BODY_TOO_LARGE', 'Ukuran permintaan terlalu besar.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new RequestError(400, 'INVALID_JSON', 'Format permintaan tidak valid.');
  }
}

function send(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function errorResponse(response, error) {
  send(response, error.status, { success: false, error: { code: error.code, message: error.message } });
}

export function createPwaServer({
  apiUrl, origin, dist = fileURLToPath(new URL('./dist', import.meta.url)), revision = 'local', requireHttps = false,
}) {
  if (!apiUrl) throw new Error('Set LAZISNU_API_URL ke origin backend Lazisnu.');
  const publicOrigin = new URL(origin);
  if (requireHttps && (publicOrigin.protocol !== 'https:' || origin !== publicOrigin.origin)) {
    throw new Error('PWA_ORIGIN harus origin HTTPS kanonis tanpa path.');
  }
  const upstream = new URL(apiUrl);
  for (const url of [publicOrigin, upstream]) {
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const internalService = url === upstream && /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/i.test(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (loopback || internalService))) {
      throw new Error('Origin PWA dan backend harus memakai HTTPS, loopback HTTP, atau nama service internal HTTP.');
    }
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('Konfigurasi URL harus berupa origin tanpa path atau kredensial.');
    }
  }

  const connectUpstream = upstream.protocol === 'https:' ? httpsRequest : httpRequest;
  const secure = publicOrigin.protocol === 'https:' ? '; Secure' : '';
  function cookie(name, token, ttl) {
    return name + '=' + token + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' + ttl + secure;
  }

  function clearSession(response) {
    response.setHeader('Set-Cookie', [cookie(accessCookie, '', 0), cookie(refreshCookie, '', 0)]);
  }

  function saveSession(response, session, expectedId) {
    const { access_token: access, refresh_token: refresh } = session ?? {};
    const tokenFormat = /^[\w-]+\.[\w-]+\.[\w-]+$/;
    if (typeof access !== 'string' || typeof refresh !== 'string' || !tokenFormat.test(access) || !tokenFormat.test(refresh)) {
      throw new RequestError(502, 'INVALID_SESSION', 'Respons sesi server tidak valid.');
    }
    const accessClaims = claimsOf(access);
    const refreshClaims = claimsOf(refresh);
    const now = Math.floor(Date.now() / 1000);
    if (accessClaims.userId !== expectedId || refreshClaims.userId !== expectedId
      || !Number.isInteger(accessClaims.exp) || !Number.isInteger(refreshClaims.exp)
      || accessClaims.exp <= now || refreshClaims.exp <= now) {
      throw new RequestError(502, 'INVALID_SESSION', 'Respons sesi server tidak valid.');
    }
    response.setHeader('Set-Cookie', [
      cookie(accessCookie, access, accessClaims.exp - now),
      cookie(refreshCookie, refresh, refreshClaims.exp - now),
    ]);
  }

  async function requestUpstream(route, { method = 'GET', body, token, search = '' } = {}) {
    try {
      const headers = { Accept: 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const payload = body === undefined ? undefined : JSON.stringify(body);
      if (payload !== undefined) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }
      // Only the configured origin controls the connection. The allowlisted
      // route and query are sent as the HTTP request path, never resolved as a URL.
      const response = await new Promise((resolve, reject) => {
        const outgoing = connectUpstream(upstream, {
          method, headers, path: route + search,
          signal: AbortSignal.timeout(route.endsWith('/pdf') ? 30000 : 12000),
        }, resolve);
        outgoing.once('error', reject);
        outgoing.end(payload);
      });
      // The proxy must not follow backend redirects or forward them to clients.
      if (response.statusCode >= 300 && response.statusCode < 400) {
        response.destroy();
        throw new Error('Unexpected backend redirect');
      }
      response.setEncoding('utf8');
      let text = '';
      for await (const chunk of response) text += chunk;
      return { status: response.statusCode, body: JSON.parse(text) };
    } catch {
      throw new RequestError(502, 'BACKEND_UNAVAILABLE', 'Server Lazisnu belum dapat dihubungi.');
    }
  }

  async function handleAuth(request, response, path, tokens) {
    const route = authRoutes.get(path);
    if (path === '/api/logout') {
      if (tokens.refresh || tokens.access) {
        const result = await requestUpstream(route, {
          method: 'POST', body: { refresh_token: tokens.refresh }, token: tokens.access,
        });
        if (result.status >= 500) return send(response, result.status, result.body);
      }
      clearSession(response);
      return send(response, 200, { success: true });
    }

    const input = await readJson(request);
    if (path === '/api/refresh') {
      const expectedId = request.headers['x-pwa-account'];
      if (!tokens.refresh || claimsOf(tokens.refresh).userId !== expectedId || !expectedId) {
        throw new RequestError(401, 'SESSION_REQUIRED', 'Silakan masuk kembali.');
      }
      const result = await requestUpstream(route, { method: 'POST', body: { refresh_token: tokens.refresh } });
      if (!result.body.success) return send(response, result.status, result.body);
      saveSession(response, result.body.data, expectedId);
      return send(response, 200, { success: true });
    }

    if (path === '/api/request-otp') {
      const result = await requestUpstream(route, { method: 'POST', body: { phone: input.phone } });
      return send(response, result.status, result.body);
    }

    const fields = path === '/api/login'
      ? { identifier: input.identifier, password: input.password }
      : { phone: input.phone, otp: input.otp };
    const result = await requestUpstream(route, {
      method: 'POST',
      body: { ...fields, device_id: input.device_id, device_label: 'Lazisnu PWA' },
    });
    if (!result.body.success) return send(response, result.status, result.body);
    const user = sessionUser(result.body.data?.user);
    saveSession(response, result.body.data, user.id);
    return send(response, 200, { success: true, data: user });
  }

  async function handleAccount(request, response, path, token, claims) {
    const method = request.method;
    if (path === '/api/account/sessions' || sessionIdRoute.test(path)) {
      if (method === 'DELETE' && !claims.did) {
        throw new RequestError(409, 'DEVICE_SESSION_REQUIRED', 'Masuk kembali untuk mengenali perangkat ini.');
      }
      if (sessionIdRoute.test(path)) {
        const list = await requestUpstream('/v1/auth/sessions', { token });
        if (!list.body.success) return send(response, list.status, list.body);
        const session = list.body.data.find(item => item.id === path.split('/').at(-1));
        if (!session) throw new RequestError(404, 'SESSION_NOT_FOUND', 'Sesi tidak ditemukan.');
        if (session.is_current !== false) throw new RequestError(409, 'SESSION_NOT_OTHER', 'Gunakan Keluar untuk perangkat ini.');
      }
      const result = await requestUpstream('/v1/auth' + path.slice('/api/account'.length), { method, token });
      if (method === 'GET' && result.body.success) {
        const data = result.body.data.map(({ id, device_label, last_used_at, created_at, is_current }) =>
          ({ id, device_label, last_used_at, created_at, is_current }));
        return send(response, result.status, { success: true, data });
      }
      return send(response, result.status, result.body);
    }

    const status = await requestUpstream('/v1/auth/password/status', { token, search: '?include_otp_phone=1' });
    if (!status.body.success) return send(response, status.status, status.body);
    const { password_set, password_set_at, otp_phone } = status.body.data;
    const phone = typeof otp_phone === 'string' && /^[0-9]{10,15}$/.test(otp_phone) ? otp_phone : null;
    if (method === 'GET') {
      const masked_phone = phone ? phone.slice(0, 4) + '••••' + phone.slice(-3) : null;
      return send(response, 200, { success: true, data: { password_set, password_set_at, masked_phone } });
    }
    if (!phone) throw new RequestError(409, 'OTP_PHONE_UNAVAILABLE', 'Nomor penerima OTP tidak tersedia.');
    const input = await readJson(request);
    const requesting = path.endsWith('/otp');
    const result = await requestUpstream(requesting ? '/v1/auth/request-otp' : '/v1/auth/password', {
      method, token,
      body: requesting ? { phone } : { phone, otp: input.otp, new_password: input.new_password },
    });
    return send(response, result.status, result.body);
  }

  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy',
      "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(request.url, publicOrigin);
      const { pathname: path } = url;
      if (url.origin !== publicOrigin.origin) throw new RequestError(400, 'INVALID_REQUEST', 'Permintaan tidak valid.');

      if (path === '/health' && request.method === 'GET') {
        try {
          const assets = ['index.html', 'manifest.webmanifest', 'sw.js'];
          await Promise.all(assets.map(file => access(resolve(dist, file), constants.R_OK)));
        } catch {
          throw new RequestError(503, 'PWA_ASSETS_UNAVAILABLE', 'Aset PWA belum tersedia.');
        }
        return send(response, 200, { success: true, data: { status: 'ready', revision } });
      }

      if (!path.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(request.method) ||
            !(publicFiles.has(path) || /^\/assets\/[a-zA-Z0-9_.-]+\.(?:js|css|png)$/.test(path))) {
          throw new RequestError(404, 'NOT_FOUND', 'Halaman tidak ditemukan.');
        }
        const asset = path === '/' ? '/index.html' : path;
        const content = await readFile(resolve(dist, '.' + asset));
        response.writeHead(200, {
          'Content-Type': types[extname(asset)] ?? 'application/octet-stream',
          'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        });
        return response.end(request.method === 'HEAD' ? undefined : content);
      }

      if (['POST', 'PATCH', 'DELETE'].includes(request.method) && request.headers.origin !== publicOrigin.origin) {
        throw new RequestError(403, 'INVALID_ORIGIN', 'Buka aplikasi dari alamat resminya.');
      }
      const jar = cookiesOf(request);
      const tokens = { access: jar[accessCookie], refresh: jar[refreshCookie] };

      if (authRoutes.has(path) && request.method === 'POST') {
        return await handleAuth(request, response, path, tokens);
      }

      if (path === '/api/session' && request.method === 'GET') {
        if (!tokens.access) throw new RequestError(401, 'SESSION_REQUIRED', 'Silakan masuk kembali.');
        const result = await requestUpstream('/v1/auth/me', { token: tokens.access });
        if (!result.body.success) return send(response, result.status, result.body);
        if (result.body.data?.officer?.is_active === false) {
          throw new RequestError(403, 'OFFICER_DISABLED', 'Akun petugas tidak aktif.');
        }
        return send(response, 200, { success: true, data: sessionUser(result.body.data) });
      }

      const account = path.startsWith('/api/account/');
      const admin = path.startsWith('/api/admin/');
      const ownerContact = /^\/api\/collections\/[0-9a-f-]{36}\/owner-whatsapp$/i.test(path)
        && ['GET', 'POST'].includes(request.method);
      const endpoint = (account ? accountEndpoint(path, request.method) : officeEndpoint(path, request.method))
        ?? submissionEndpoint(path) ?? pushEndpoint(path, request.method)
        ?? [ownerContact ? request.method : mobileEndpoint(path), pickupRoles];
      const [method, allowedRoles] = endpoint;
      if (!method || method !== request.method) {
        throw new RequestError(404, 'NOT_FOUND', 'Rute tidak tersedia.');
      }
      const claims = claimsOf(tokens.access);
      if (!tokens.access) throw new RequestError(401, 'SESSION_REQUIRED', 'Silakan masuk kembali.');
      // This binds the selected browser account. The upstream still verifies the JWT and authorizes the resource.
      if (claims.userId !== request.headers['x-pwa-account'] || !claims.userId) {
        throw new RequestError(403, 'ACCOUNT_CHANGED', 'Akun aktif telah berubah. Buka ulang aplikasi.');
      }
      if (!allowedRoles.includes(claims.role)) {
        throw new RequestError(403, 'FORBIDDEN', 'Peran ini tidak dapat mengakses layanan tersebut.');
      }
      if (account) return await handleAccount(request, response, path, tokens.access, claims);
      const target = upstreamTarget(path, admin);
      const signing = path.endsWith('/sign') || path.endsWith('/countersign');
      const body = (method === 'POST' || method === 'PATCH'
        || (method === 'DELETE' && path === '/api/push/subscriptions'))
        ? await readJson(request, signing ? 70 * 1024 : undefined)
        : undefined;
      if (admin && method === 'POST' && Object.keys(body).length) {
        throw new RequestError(400, 'INVALID_REQUEST', 'Persetujuan tidak menerima parameter tambahan.');
      }
      const result = await requestUpstream(target, { method, body, token: tokens.access, search: url.search });
      return send(response, result.status, result.body);
    } catch (error) {
      if (response.headersSent || response.destroyed) return;
      if (error instanceof RequestError) return errorResponse(response, error);
      if (error.code === 'ENOENT') {
        return errorResponse(response, new RequestError(404, 'NOT_FOUND', 'Aset aplikasi tidak ditemukan.'));
      }
      return errorResponse(response, new RequestError(500, 'SERVER_ERROR', 'Aplikasi belum dapat melayani permintaan.'));
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4173);
  const origin = process.env.PWA_ORIGIN ?? 'http://localhost:' + port;
  createPwaServer({
    origin,
    apiUrl: process.env.LAZISNU_API_URL,
    revision: process.env.PWA_REVISION,
    requireHttps: process.env.PWA_REQUIRE_HTTPS === '1',
  })
    .listen(port, process.env.PWA_HOST ?? '127.0.0.1', () => {
      console.log('Lazisnu PWA siap di ' + origin);
    });
}
