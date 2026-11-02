import { chromium } from 'playwright-core';
import express from 'express';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';
import { visitLink } from '../shared/visits.js';

const store = new Store(':memory:', true), app = createApp(store, { demo: true });
app.use(express.static(resolve('dist'))); app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(done => server.once('listening', done));
const address = server.address(); assert(address && typeof address !== 'string'); const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ channel: process.env.MIBARRIO_BROWSER ?? (process.platform === 'win32' ? 'chrome' : 'chromium'), headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage();
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const post = async (path: string, data: unknown) => { const res = await context.request.post(base + '/api' + path, { headers: { 'X-MiBarrio': '1' }, data }); assert(res.ok()); return res.json(); };
  await post('/demo-login', { id: 'demo-maria' });
  const visit = await post('/visits', { guestName: 'Invitada de prueba de enlaces', startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(), requestKey: randomUUID() });
  const response = await context.request.get(`${base}/api/visits/${visit.id}/pass`); const { token } = await response.json();
  const link = visitLink(token, base);
  // New guest links (/pase/<token>) and the old ones (/#visita=<token>) both open the pass.
  await page.goto(`${base}/pase/${token}`); await page.locator('.visit-qr').waitFor();
  await page.goto(`${base}/#visita=${token}`); await page.locator('.visit-qr').waitFor();
  const image = await page.locator('.visit-qr').getAttribute('src'); assert(image?.startsWith('data:image/png;base64,'));
  await post('/logout', {}); await page.goto(link);
  await page.getByRole('heading', { name: 'Entrá a tu barrio' }).waitFor();
  assert.equal(new URL(page.url()).hash, `#pase=${token}`);
  await page.locator('.demo-grid').getByRole('button', { name: /Portería/ }).click();
  await page.getByRole('dialog').getByRole('heading', { name: visit.guestName }).waitFor();
  assert.equal(store.visit(visit.id).state, 'authorized');
  const enter = page.getByRole('button', { name: 'Confirmar ingreso', exact: true }); assert(await enter.isDisabled());
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'pase.png', mimeType: 'image/png', buffer: Buffer.from(image.split(',')[1], 'base64') });
  await page.getByRole('dialog').getByRole('heading', { name: visit.guestName }).waitFor();
  // The WhatsApp preview image is a real, scannable QR: portería reads it like the pass itself.
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
  const preview = await context.request.get(`${base}/pase/${token}/qr.png`); assert(preview.ok());
  await page.locator('input[type=file]').setInputFiles({ name: 'vista-previa.png', mimeType: 'image/png', buffer: await preview.body() });
  await page.getByRole('dialog').getByRole('heading', { name: visit.guestName }).waitFor();
  assert.equal(store.visit(visit.id).state, 'authorized');
  await page.getByRole('checkbox', { name: 'Verifiqué la identidad de quien llegó' }).check(); await enter.click();
  await page.getByText('Dentro del barrio', { exact: true }).first().waitFor(); assert.equal(store.visit(visit.id).state, 'inside');
  await page.goto(link); await page.getByRole('button', { name: 'Registrar salida', exact: true }).waitFor();
  assert.equal(store.visit(visit.id).events.filter(e => e.action === 'entered').length, 1);
  await page.goto(visitLink('b'.repeat(43), base)); await page.getByText('Pase no disponible.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0); assert.equal(await page.getByRole('button', { name: 'Registrar salida', exact: true }).count(), 0);
  await post('/logout', {}); await post('/demo-login', { id: 'demo-clara' }); await page.reload(); await page.goto(link);
  await page.getByText('Solo portería puede registrar el ingreso.', { exact: true }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Confirmar ingreso' }).count(), 0);
  assert.deepEqual(errors, []);
  console.log('QR HTTPS verificado: enlace /pase con vista previa escaneable, login conserva el pase, lectura real de imagen, permisos por rol, confirmación obligatoria y sin duplicar ingresos.');
} finally { await browser.close(); server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); store.close(); }
