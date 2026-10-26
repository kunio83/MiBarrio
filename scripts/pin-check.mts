// Forgot PIN in a real browser with a fake email provider: code by email, new PIN, straight into the app.
// Then Cuenta → Cambiar mi PIN, and the new PIN works at the login.
import { chromium } from 'playwright-core';
import express from 'express';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';
import type { EmailMessage } from '../server/email-provider.js';

const store = new Store(':memory:', true), mails: EmailMessage[] = [];
store.run("UPDATE members SET email='maria@example.com' WHERE id='demo-maria'");
const app = createApp(store, { email: { ready: true, async send(m) { mails.push(m); } } });
app.use(express.static(resolve('dist'))); app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
const address = server.address(); assert(address && typeof address !== 'string'); const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ channel: process.env.MIBARRIO_BROWSER ?? (process.platform === 'win32' ? 'chrome' : 'chromium'), headless: true });
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-AR' })).newPage();
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const scan = async () => { const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze(); assert.deepEqual(r.violations.map(v => v.id), []); };
  await page.goto(base + '/app'); await page.getByLabel('Correo electrónico').fill('maria@example.com');
  await page.getByRole('button', { name: 'Olvidé mi PIN' }).click();
  assert.equal(await page.getByLabel('Tu correo').inputValue(), 'maria@example.com', 'conserva el correo escrito');
  await scan(); await page.getByRole('button', { name: 'Enviarme el código' }).click();
  await page.getByLabel('Código del correo').waitFor(); assert.equal(mails.length, 1);
  const code = /(\d{6})/.exec(mails[0].text)![1];
  await page.getByLabel('Código del correo').fill(code); await page.getByLabel('Tu PIN nuevo').fill('4321'); await scan();
  mkdirSync('.artifacts/pin', { recursive: true }); await page.screenshot({ path: '.artifacts/pin/olvide-pin.png' });
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await page.getByRole('heading', { name: /Hola, María/ }).waitFor();
  // Change it again from Cuenta.
  await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name: /Cuenta/ }).click();
  await page.getByRole('button', { name: 'Cambiar mi PIN' }).click(); await page.getByRole('dialog').waitFor(); await scan();
  await page.getByLabel('PIN actual').fill('4321'); await page.getByLabel('PIN nuevo', { exact: true }).fill('2468'); await page.getByLabel('Repetí el PIN nuevo').fill('2468');
  await page.getByRole('button', { name: 'Guardar PIN' }).click(); await page.getByText('Listo: tu PIN nuevo ya funciona.').first().waitFor();
  const login = await page.request.post(base + '/api/login', { headers: { 'X-MiBarrio': '1' }, data: { email: 'maria@example.com', pin: '2468' } });
  assert.ok(login.ok(), 'el PIN cambiado sirve para entrar');
  assert.deepEqual(errors, []);
  console.log('PIN verificado: Olvidé mi PIN con código por correo, entrada directa, Cambiar mi PIN y WCAG.');
} finally { await browser.close(); server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); store.close(); }
