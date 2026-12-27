// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import { middleware } from '../middleware';

const SECRET = 'test-middleware-secret-at-least-32-chars';

async function tokenFor(role: string, expiresIn = '1h') {
  return new SignJWT({ role })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(expiresIn)
    .sign(new TextEncoder().encode(SECRET));
}

function requestFor(path: string, cookies: Record<string, string> = {}) {
  const request = new NextRequest('http://localhost' + path);
  for (const [name, value] of Object.entries(cookies)) request.cookies.set(name, value);
  return request;
}

function locationOf(response: Response) {
  return response.headers.get('location');
}

beforeEach(() => {
  vi.stubEnv('JWT_ACCESS_SECRET', SECRET);
  process.env.JWT_ACCESS_SECRET = SECRET;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('middleware Batch 11 — tujuan per peran', () => {
  it.each(['STAF_PENGUMPULAN', 'STAF_KEUANGAN', 'PETUGAS'])(
    '%s diarahkan ke /dashboard/aplikasi dari halaman dashboard mana pun',
    async (role) => {
      const token = await tokenFor(role);
      for (const path of ['/dashboard/overview', '/dashboard/persetujuan', '/dashboard/cans']) {
        const response = await middleware(requestFor(path, { lazisnu_token: token }));
        expect(response.status).toBe(307);
        expect(locationOf(response)).toBe('http://localhost/dashboard/aplikasi');
      }
      const infoPage = await middleware(requestFor('/dashboard/aplikasi', { lazisnu_token: token }));
      expect(infoPage.headers.get('x-middleware-next')).toBe('1');
      expect(locationOf(infoPage)).toBeNull();
    },
  );

  it('login page dengan access token mengarahkan staff ke aplikasi dan admin ke overview', async () => {
    const staffToken = await tokenFor('STAF_KEUANGAN');
    const adminToken = await tokenFor('ADMIN_RANTING');
    expect(locationOf(await middleware(requestFor('/login', { lazisnu_token: staffToken }))))
      .toBe('http://localhost/dashboard/aplikasi');
    expect(locationOf(await middleware(requestFor('/login', { lazisnu_token: adminToken }))))
      .toBe('http://localhost/dashboard/overview');
  });

  it('admin tidak dialihkan dari /dashboard/persetujuan (halaman dihapus -> 404), tetapi dialihkan dari halaman aplikasi', async () => {
    for (const role of ['ADMIN_RANTING', 'ADMIN_KECAMATAN']) {
      const token = await tokenFor(role);
      const deletedPage = await middleware(requestFor('/dashboard/persetujuan', { lazisnu_token: token }));
      expect(deletedPage.headers.get('x-middleware-next')).toBe('1');
      expect(locationOf(deletedPage)).toBeNull();

      const infoPage = await middleware(requestFor('/dashboard/aplikasi', { lazisnu_token: token }));
      expect(deletedPage.status).toBe(200);
      expect(infoPage.status).toBe(307);
      expect(locationOf(infoPage)).toBe('http://localhost/dashboard/overview');
    }
  });

  it('pemulihan dengan refresh token tetap mengarahkan staf tanpa 404', async () => {
    const refresh = { lazisnu_refresh_token: 'refresh-aktif' };
    const noAccess = await middleware(requestFor('/dashboard/persetujuan', refresh));
    expect(locationOf(noAccess)).toBe('http://localhost/dashboard/overview');

    const expired = await tokenFor('STAF_PENGUMPULAN', '-1h');
    const expiredAccess = await middleware(requestFor('/dashboard/persetujuan', { ...refresh, lazisnu_token: expired }));
    expect(locationOf(expiredAccess)).toBe('http://localhost/dashboard/overview');

    const otherRoute = await middleware(requestFor('/dashboard/overview', { ...refresh, lazisnu_token: expired }));
    expect(otherRoute.headers.get('x-middleware-next')).toBe('1');
  });

  it('tanpa token dan tanpa refresh diarahkan ke login; staff tidak punya akses rute admin', async () => {
    expect(locationOf(await middleware(requestFor('/dashboard/overview')))).toBe('http://localhost/login');
    const staffToken = await tokenFor('STAF_PENGUMPULAN');
    const adminOnly = await middleware(requestFor('/dashboard/audit-log', { lazisnu_token: staffToken }));
    expect(locationOf(adminOnly)).toBe('http://localhost/dashboard/aplikasi');
  });
});
