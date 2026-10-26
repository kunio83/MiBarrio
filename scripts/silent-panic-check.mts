// Panic is held for 2 seconds (a short tap sends nothing). On the sender's phone it is silent by default: no red
// screen, siren or detail sheet, while a neighbor gets the full alarm and sees where to go first. Unchecking is remembered.
import { chromium } from 'playwright-core';
import express from 'express';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';

const store = new Store(':memory:', true), app = createApp(store, { demo: true });
app.use(express.static(resolve('dist'))); app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
const address = server.address(); assert(address && typeof address !== 'string'); const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ channel: process.env.MIBARRIO_BROWSER ?? (process.platform === 'win32' ? 'chrome' : 'chromium'), headless: true });
try {
  const open = async (id: string) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-AR' }), page = await context.newPage();
    await context.request.post(base + '/api/demo-login', { headers: { 'X-MiBarrio': '1' }, data: { id: `demo-${id}` } });
    await page.goto(base + '/app'); await page.getByRole('button', { name: /^Pánico: mantené apretado/ }).waitFor(); return page;
  };
  type Page = Awaited<ReturnType<typeof open>>;
  const redScreen = (p: Page) => p.evaluate(() => document.body.classList.contains('panic-screen-active'));
  const maria = await open('maria'), martin = await open('martin');
  const panic = (p: Page) => p.getByRole('button', { name: /^Pánico: mantené apretado/ });
  const silent = maria.getByRole('checkbox', { name: 'Pánico silencioso en este celular' });
  // A short tap sends nothing: the button needs 2 seconds held.
  await panic(maria).click({ delay: 300 }); await maria.waitForTimeout(2200);
  assert.equal(store.all('SELECT id FROM incidents').length, 0, 'un toque corto no envía');
  // Default: silent here, no confirmation sheet.
  assert.equal(await silent.isChecked(), true, 'tildado por defecto');
  await panic(maria).click({ delay: 2300 }); await maria.getByRole('status', { name: 'Aviso enviado' }).waitFor();
  assert.equal(store.all('SELECT id FROM incidents').length, 1);
  assert.equal(await redScreen(maria), false, 'sin pantalla roja en quien envía');
  assert.equal(await maria.locator('dialog[open]').count(), 0, 'no abre el detalle rojo');
  assert.equal(await maria.getByRole('alert', { name: 'Pánico activo' }).count(), 0);
  await martin.getByRole('alert', { name: 'Pánico activo' }).waitFor(); assert.equal(await redScreen(martin), true, 'el vecino recibe la alarma completa');
  // The neighbor sees where to go before anything else.
  await martin.getByRole('alert').getByRole('button', { name: 'Ver aviso', exact: true }).click();
  await martin.getByRole('dialog').getByText('Casa 12', { exact: true }).waitFor();
  await martin.getByRole('dialog').getByRole('button', { name: 'Me enteré', exact: true }).waitFor();
  // Cancel, then send with the box unchecked: the choice is remembered and the alarm shows again.
  await maria.getByRole('status', { name: 'Aviso enviado' }).getByRole('button', { name: 'Ver aviso' }).click();
  maria.once('dialog', d => void d.accept()); await maria.getByRole('button', { name: 'Lo activé por error' }).click();
  await maria.getByRole('status', { name: 'Aviso enviado' }).waitFor({ state: 'detached' });
  await maria.keyboard.press('Escape'); await maria.locator('dialog[open]').waitFor({ state: 'detached' });
  await silent.uncheck(); await panic(maria).click({ delay: 2300 });
  await maria.getByRole('alert', { name: 'Pánico activo' }).waitFor(); assert.equal(await redScreen(maria), true);
  await maria.reload(); await maria.getByRole('alert', { name: 'Pánico activo' }).waitFor();
  assert.equal(await maria.evaluate(() => localStorage.getItem('mibarrio-silent-panic')), 'no', 'la elección queda en este celular');
  console.log('Pánico verificado: mantener 2 segundos, tildado silencioso por defecto, sin sirena ni pantalla roja en quien envía, alarma completa en el vecino y elección recordada.');
} finally { await browser.close(); server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); store.close(); }
