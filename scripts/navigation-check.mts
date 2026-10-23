// Back navigation in a real browser: the on-screen back bar, the browser/iPhone back gesture (history) and
// the Android back button (same handler, triggered through the "mibarrio-back" event the native listener uses).
import { chromium, type Page } from 'playwright-core';
import express from 'express';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';

const store = new Store(':memory:', true), app = createApp(store, { demo: true });
app.use(express.static(resolve('dist'))); app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
const address = server.address(); assert(address && typeof address !== 'string'); const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ channel: process.env.MIBARRIO_BROWSER ?? (process.platform === 'win32' ? 'chrome' : 'chromium'), headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-AR' }), page = await context.newPage();
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const api = async (path: string, data?: unknown) => { const r = await context.request.fetch(base + '/api' + path, { method: data === undefined ? 'GET' : 'POST', headers: { 'X-MiBarrio': '1' }, data }); assert(r.ok(), path); return r.json(); };
  const login = async (id: string) => { await api('/demo-login', { id: `demo-${id}` }); await page.goto(base + '/app'); await page.getByRole('button', { name: 'Pánico: pedir ayuda a todo el barrio' }).waitFor(); };
  const tab = (name: string) => page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name: new RegExp(name) }).click();
  const heading = (p: Page, name: string | RegExp) => p.getByRole('heading', { name, exact: typeof name === 'string' }).first().waitFor({ timeout: 5000 });
  const androidBack = () => page.evaluate(() => window.dispatchEvent(new Event('mibarrio-back')));
  const selectedTab = () => page.getByRole('navigation', { name: 'Navegación principal' }).locator('[aria-current="page"]').innerText();

  await login('maria');
  // Cuenta → Notificaciones: the back bar names the origin; Android back returns there, then to Inicio.
  await tab('Cuenta'); await heading(page, 'Mi cuenta');
  await page.getByRole('button', { name: 'Notificaciones', exact: true }).click(); await heading(page, 'Notificaciones');
  assert.ok(await page.getByRole('button', { name: 'Volver a Cuenta' }).isVisible(), 'barra Volver a Cuenta');
  assert.match(await selectedTab(), /Cuenta/);
  await androidBack(); await heading(page, 'Mi cuenta');
  await androidBack(); await heading(page, /Hola, María/);
  // Avisos → Novedades: the back bar returns to Avisos, not to Cuenta.
  await tab('Avisos'); await heading(page, 'Avisos');
  await page.getByRole('button', { name: /Novedades del barrio/ }).click(); await heading(page, 'Novedades');
  assert.match(await selectedTab(), /Avisos/);
  await page.getByRole('button', { name: 'Volver a Avisos' }).click(); await heading(page, 'Avisos');
  // Browser / iPhone back gesture: Cuenta → Mis vecinos → back → Cuenta → back → Inicio.
  await tab('Cuenta'); await page.getByRole('button', { name: 'Vecinos y contactos' }).click(); await heading(page, 'Mis vecinos');
  await page.goBack(); await heading(page, 'Mi cuenta');
  await page.goBack(); await heading(page, /Hola, María/);
  // A sheet closes first, without leaving the screen.
  await page.getByRole('button', { name: /Alerta privada/ }).click(); await page.getByRole('dialog').waitFor();
  await androidBack(); await page.getByRole('dialog').waitFor({ state: 'detached' }); await heading(page, /Hola, María/);
  await page.getByRole('button', { name: /Alerta privada/ }).click(); await page.getByRole('dialog').waitFor();
  await page.goBack(); await page.getByRole('dialog').waitFor({ state: 'detached' }); await heading(page, /Hola, María/);
  // On Inicio there is nothing to go back to: Android sends the app to the background (native only).
  await androidBack(); await heading(page, /Hola, María/);
  // Synthetic popstate from link handlers must not navigate.
  await tab('Cuenta'); await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate'))); await heading(page, 'Mi cuenta');

  // An incoming alarm is never dismissed by back; only its detail sheet closes.
  await api('/incidents', { kind: 'panic', recipients: [], requestKey: randomUUID(), note: 'Prueba de navegación' });
  await login('martin'); await page.getByRole('alert', { name: 'Pánico activo' }).waitFor();
  await page.getByRole('alert').getByRole('button', { name: 'Ver aviso', exact: true }).click(); await page.getByRole('dialog').waitFor();
  await androidBack(); await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.ok(await page.getByRole('alert', { name: 'Pánico activo' }).isVisible(), 'la alarma sigue visible');
  await androidBack(); assert.ok(await page.getByRole('alert', { name: 'Pánico activo' }).isVisible(), 'atrás en Inicio no descarta la alarma');
  assert.deepEqual(errors, []);
  console.log('Navegación verificada: barra de volver con origen, atrás de Android, atrás del navegador, hojas, Inicio y alarma activa.');
} finally { await browser.close(); server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); store.close(); }
