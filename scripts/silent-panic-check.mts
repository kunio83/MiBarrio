// Silent panic on the sender's phone: checked by default, no red screen, siren class or detail sheet there,
// while a neighbor still gets the full alarm. Unchecking it is remembered and brings the alarm back.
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
    await page.goto(base + '/app'); await page.getByRole('button', { name: 'Pánico: pedir ayuda a todo el barrio' }).waitFor(); return page;
  };
  const redScreen = (p: Awaited<ReturnType<typeof open>>) => p.evaluate(() => document.body.classList.contains('panic-screen-active'));
  const maria = await open('maria'), martin = await open('martin');
  const send = async () => {
    await maria.getByRole('button', { name: 'Pánico: pedir ayuda a todo el barrio' }).click();
    const box = maria.getByRole('checkbox', { name: /Pánico silencioso en este celular/ });
    const checked = await box.isChecked();
    return { box, checked, confirm: () => maria.getByRole('button', { name: /^Confirmar pánico/ }).click() };
  };
  // Default: silent here.
  const first = await send(); assert.equal(first.checked, true, 'tildado por defecto');
  await first.confirm(); await maria.getByRole('status', { name: 'Aviso enviado' }).waitFor();
  assert.equal(await redScreen(maria), false, 'sin pantalla roja en quien envía');
  assert.equal(await maria.locator('dialog[open]').count(), 0, 'no abre el detalle rojo');
  assert.equal(await maria.getByRole('alert', { name: 'Pánico activo' }).count(), 0);
  await martin.getByRole('alert', { name: 'Pánico activo' }).waitFor(); assert.equal(await redScreen(martin), true, 'el vecino recibe la alarma completa');
  // Cancel, then send with the box unchecked: the choice is remembered and the alarm shows again.
  await maria.getByRole('status', { name: 'Aviso enviado' }).getByRole('button', { name: 'Ver aviso' }).click();
  maria.once('dialog', d => void d.accept()); await maria.getByRole('button', { name: 'Lo activé por error' }).click();
  await maria.getByRole('status', { name: 'Aviso enviado' }).waitFor({ state: 'detached' });
  await maria.keyboard.press('Escape'); await maria.locator('dialog[open]').waitFor({ state: 'detached' });
  const second = await send(); await second.box.uncheck(); await second.confirm();
  await maria.getByRole('alert', { name: 'Pánico activo' }).waitFor(); assert.equal(await redScreen(maria), true);
  await maria.reload(); await maria.getByRole('alert', { name: 'Pánico activo' }).waitFor();
  assert.equal(await maria.evaluate(() => localStorage.getItem('mibarrio-silent-panic')), 'no', 'la elección queda en este celular');
  console.log('Pánico silencioso verificado: tildado por defecto, sin sirena ni pantalla roja en quien envía, alarma completa en el vecino y elección recordada.');
} finally { await browser.close(); server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); store.close(); }
