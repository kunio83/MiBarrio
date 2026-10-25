import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import express from 'express';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';

const store = new Store(':memory:', true), app = createApp(store, { demo: true });
app.use(express.static(resolve('dist'))); app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(done => server.once('listening', done));
const address = server.address(); assert(address && typeof address !== 'string'); const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ channel: process.env.MIBARRIO_BROWSER ?? (process.platform === 'win32' ? 'chrome' : 'chromium'), headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] }), page = await context.newPage();
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const post = async (path: string, data: unknown) => { const response = await context.request.post(base + '/api' + path, { headers: { 'X-MiBarrio': '1' }, data }); assert(response.ok()); return response.json(); };
  await post('/demo-login', { id: 'demo-maria' });
  const incident = await post('/incidents', { kind: 'alert', recipients: ['demo-martin'], note: '', requestKey: randomUUID() });
  await page.goto(`${base}/app?incident=${incident.id}`);
  const hold = page.getByRole('button', { name: 'Mantené para grabar', exact: true }); await hold.waitFor();
  async function record(cancel = false) {
    await hold.scrollIntoViewIfNeeded(); const box = await hold.boundingBox(); assert(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.getByRole('button', { name: /Soltá para enviar/ }).waitFor();
    await page.waitForTimeout(1200);
    if (cancel) { await page.mouse.move(box.x + box.width / 2 - 100, box.y + box.height / 2); await page.getByRole('button', { name: /Soltá para cancelar/ }).waitFor(); }
    await page.mouse.up();
  }
  await record(true); await page.getByText('Grabación cancelada.', { exact: true }).waitFor(); assert.equal(store.all('SELECT id FROM incident_audio').length, 0);
  await record(); await page.getByText('Audio enviado.', { exact: true }).waitFor(); assert.equal(store.incident(incident.id).audioMessages?.length, 1);
  await page.getByRole('button', { name: 'Grabar sin mantener presionado', exact: true }).click();
  await page.getByRole('button', { name: /Soltá para enviar/ }).waitFor(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click(); await hold.waitFor(); assert.equal(store.all('SELECT id FROM incident_audio').length, 1);
  // A failed upload stays as a draft; retry is explicit and uses the same request key.
  let failOnce = true;
  await page.route('**/api/incidents/*/audio', route => { if (failOnce && route.request().method() === 'POST') { failOnce = false; return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Prueba sin conexión' }) }); } return route.continue(); });
  await record(); await page.getByRole('button', { name: 'Reintentar envío' }).click(); await page.getByText('Audio enviado.', { exact: true }).waitFor(); assert.equal(store.all('SELECT id FROM incident_audio').length, 2);
  const a11y = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze(); assert.deepEqual(a11y.violations.map(v => v.id), []);
  for (const width of [320, 390, 768]) { await page.setViewportSize({ width, height: 900 }); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
  mkdirSync('.artifacts/audio', { recursive: true }); await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: '.artifacts/audio/owner.png' });
  await page.evaluate(`(() => {
    const media = navigator.mediaDevices, original = media.getUserMedia.bind(media);
    Object.assign(window, { restoreAudioPermission: () => { media.getUserMedia = original; } });
    media.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  })()`);
  await page.getByRole('button', { name: 'Grabar sin mantener presionado', exact: true }).click();
  await page.getByText('Permití el micrófono para enviar audio. La alarma ya está enviada.', { exact: true }).waitFor();
  assert.equal(store.incident(incident.id).status, 'open'); assert.equal(store.all('SELECT id FROM incident_audio').length, 2);
  await page.evaluate(() => (window as unknown as { restoreAudioPermission: () => void }).restoreAudioPermission());
  await hold.focus(); await page.keyboard.down('Space'); await page.getByRole('button', { name: /Soltá para enviar/ }).waitFor(); await page.waitForTimeout(1200); await page.keyboard.up('Space');
  await page.getByText('Audio enviado.', { exact: true }).waitFor(); assert.equal(store.all('SELECT id FROM incident_audio').length, 3);
  await post('/logout', {}); await post('/demo-login', { id: 'demo-martin' }); await page.goto(`${base}/app?incident=${incident.id}`);
  await page.getByRole('button', { name: 'Escuchar audio', exact: true }).first().waitFor(); assert.equal(await page.locator('.audio-hold').count(), 0); assert.equal(await page.locator('audio').count(), 0);
  await page.getByRole('button', { name: 'Escuchar audio', exact: true }).first().click();
  await page.locator('audio').waitFor(); await page.waitForFunction(() => { const el = document.querySelector('audio'); return el && el.readyState >= 2; });
  assert.equal(await page.locator('audio').evaluate(el => (el as HTMLAudioElement).error), null);
  await page.screenshot({ path: '.artifacts/audio/recipient.png' }); assert.deepEqual(errors, []);
  console.log('Audio verificado: grabación real simulada, cancelar, enviar, reintentar, permisos, reproducción MP3, WCAG y tres anchos.');
} finally { await browser.close(); server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); store.close(); }
