import { expect, test } from '@playwright/test';
import type { Page, TestInfo } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN, pasangMockApi, PETUGAS } from './mock-api.ts';

const FOLDER_BUKTI = fileURLToPath(new URL('../test-results', import.meta.url));

async function simpanBukti(page: Page, testInfo: TestInfo, nama: string) {
  const folder = path.join(FOLDER_BUKTI, testInfo.project.name);
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: path.join(folder, `${nama}.png`), fullPage: true });
}

async function masuk(page: Page, identifier: string, password: string) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Masuk ke akun' })).toBeVisible();
  await page.locator('#identifier').fill(identifier);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
}

async function masukPetugas(page: Page) {
  await masuk(page, 'petugas-uji', 'uji-saja');
  await expect(page.getByRole('heading', { name: /Assalamu'alaikum, Petugas/ })).toBeVisible();
}

test('[login-sukses] login berhasil membuka Beranda petugas', async ({ page }, testInfo) => {
  await pasangMockApi(page, { user: PETUGAS });
  await masukPetugas(page);
  await expect(page.getByRole('heading', { name: /Assalamu'alaikum, Petugas/ })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navigasi petugas' })).toBeVisible();
  await expect(page.getByText('Tersinkron').first()).toBeVisible();
  await simpanBukti(page, testInfo, 'login-sukses');
});

test('[login-gagal] login gagal menampilkan banner error', async ({ page }, testInfo) => {
  await pasangMockApi(page, { user: PETUGAS });
  await masuk(page, 'petugas-uji', 'sandi-salah');
  await expect(page.getByRole('alert')).toContainText('Nomor handphone atau kata sandi salah.');
  await expect(page.getByRole('heading', { name: 'Masuk ke akun' })).toBeVisible();
  await simpanBukti(page, testInfo, 'login-gagal');
});

test('[daftar-tugas] daftar tugas tampil dengan pencarian', async ({ page }, testInfo) => {
  await pasangMockApi(page, { user: PETUGAS });
  await masukPetugas(page);
  await page.getByRole('button', { name: 'Tugas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Daftar Tugas' })).toBeVisible();
  await expect(page.getByText('1 tugas ditampilkan')).toBeVisible();
  await expect(page.getByText('Kaleng Uji').first()).toBeVisible();
  await expect(page.getByLabel('Cari tugas')).toBeVisible();
  await simpanBukti(page, testInfo, 'daftar-tugas');
});

test('[detail-tugas] membuka detail tugas dan informasi kaleng', async ({ page }, testInfo) => {
  await pasangMockApi(page, { user: PETUGAS });
  await masukPetugas(page);
  await page.getByRole('button', { name: 'Tugas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Daftar Tugas' })).toBeVisible();
  await page.locator('.task-item-main').first().click();
  await expect(page.getByRole('heading', { name: 'Detail penjemputan' })).toBeVisible();
  await expect(page.getByText('LAZ-UJI-001').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lanjutkan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tidak Dijemput' })).toBeVisible();
  await page.getByRole('button', { name: 'Lihat informasi kaleng' }).click();
  await expect(page.getByText('Penjemputan terakhir')).toBeVisible();
  await expect(page.getByText('Alamat sintetis PWA').first()).toBeVisible();
  await simpanBukti(page, testInfo, 'detail-tugas');
});

test('[antrean-offline-online] antrean offline lalu sinkron saat online', async ({ page }, testInfo) => {
  const state = await pasangMockApi(page, { user: PETUGAS });
  await masukPetugas(page);
  await page.getByRole('button', { name: 'Tugas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Daftar Tugas' })).toBeVisible();
  await page.locator('.task-item-main').first().click();
  await expect(page.getByRole('heading', { name: 'Detail penjemputan' })).toBeVisible();

  await page.context().setOffline(true);
  await expect(page.getByText('Data tersimpan di perangkat').first()).toBeVisible();
  await page.getByRole('button', { name: 'Lanjutkan' }).click();
  await expect(page.getByRole('heading', { name: 'Catat penjemputan' })).toBeVisible();
  await page.locator('#nominal').fill('15000');
  await page.getByRole('button', { name: 'Simpan Penjemputan' }).click();
  await expect(page.getByRole('heading', { name: 'Konfirmasi Penjemputan' })).toBeVisible();
  await page.getByRole('button', { name: 'Konfirmasi & Simpan' }).click();
  await expect(page.getByRole('heading', { name: 'Penjemputan Tersimpan' })).toBeVisible();
  await expect(page.getByText('belum dikonfirmasi server')).toBeVisible();
  await simpanBukti(page, testInfo, 'antrean-offline');

  await page.context().setOffline(false);
  await expect.poll(() => state.batchCalls).toBe(1);
  await expect(page.getByText('Semua data tersinkronisasi').first()).toBeVisible();
  await page.getByRole('button', { name: 'Kembali ke Beranda' }).click();
  await page.getByRole('button', { name: 'Riwayat', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Riwayat Tugas' })).toBeVisible();
  await expect(page.getByText('Dikonfirmasi server').first()).toBeVisible();
  await expect(page.getByText('Rp 15.000').first()).toBeVisible();
  await simpanBukti(page, testInfo, 'antrean-online');
});

test('[error-render] penanganan error render mempertahankan navigasi', async ({ page }, testInfo) => {
  await pasangMockApi(page, { user: ADMIN, laporanRusak: true });
  await masuk(page, 'admin-uji', 'uji-saja');
  await expect(page.getByRole('heading', { name: 'Halaman ini gagal dimuat' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Muat ulang' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navigasi akun' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Profil', exact: true })).toBeVisible();
  await simpanBukti(page, testInfo, 'error-render');
});
