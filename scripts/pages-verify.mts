import express from 'express';
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { guides } from '../src/tutorials.js';
const app = express(); app.use('/MiBarrio', express.static(resolve('.artifacts/pages')));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
const address = server.address(); assert(address && typeof address !== 'string');
const base = `http://127.0.0.1:${address.port}/MiBarrio`;
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : 'chromium', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors: string[] = [], apiRequests: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api/')) apiRequests.push(r.url()); });
  mkdirSync('.artifacts/pages-qa', { recursive: true });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const route of ['/', '/tutoriales/', '/tutoriales/notificaciones/', '/acceder/']) {
      const response = await page.goto(`${base}${route}`); assert.equal(response?.status(), 200);
      await page.locator('h1').waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
  }
  for (const guide of guides) { await page.goto(`${base}/tutoriales/${guide.id}/`); await page.getByRole('heading', { name: guide.title, exact: true }).waitFor(); }
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`${base}/`);
  await page.getByRole('link', { name: 'Acceder al barrio', exact: true }).click();
  await page.getByRole('heading', { name: 'Estamos preparando el acceso.' }).waitFor();
  await page.screenshot({ path: '.artifacts/pages-qa/acceder.png', fullPage: true });
  await page.goto(`${base}/`); await page.screenshot({ path: '.artifacts/pages-qa/inicio.png', fullPage: true });
  assert.deepEqual(errors, []); assert.deepEqual(apiRequests, []);
  console.log('Pages verificado: 9 tutoriales, acceso pendiente, prefijo /MiBarrio/, 4 tamaños, sin errores ni solicitudes a una API inexistente.');
} finally { await browser.close(); await new Promise<void>(r => server.close(() => r())); }
