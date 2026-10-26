import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import express from 'express';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';

// Use an isolated demo database. Never send real messages or read production accounts.
const store = new Store(':memory:', true);
const app = createApp(store, { demo: true });
app.use(express.static(resolve('dist')));
app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(done => server.once('listening', done));
const address = server.address(); assert(address && typeof address !== 'string');
const base = `http://127.0.0.1:${address.port}`;
mkdirSync('.artifacts/accessibility', { recursive: true });
const browser = await chromium.launch({ channel: process.env.MIBARRIO_BROWSER ?? (process.platform === 'win32' ? 'chrome' : 'chromium'), headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-AR', reducedMotion: 'reduce' });
const page = await context.newPage();
const report: Record<string, unknown>[] = [];
const errors: string[] = [];
page.on('pageerror', error => errors.push(error.message));
async function request(path: string, data?: unknown) {
  const response = await context.request.fetch(base + '/api' + path, { method: data === undefined ? 'GET' : 'POST', headers: { 'X-MiBarrio': '1' }, data });
  assert(response.ok(), `${path}: ${response.status()}`); return response.json();
}
async function login(id: string) {
  await request('/demo-login', { id: `demo-${id}` });
  await page.goto(base + '/app');
  await page.getByRole('button', { name: /^Pánico: mantené apretado/ }).waitFor();
}
async function tab(name: string) { await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name: new RegExp(name) }).click(); }
async function audit(name: string) {
  await page.evaluate(() => document.fonts.ready);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  report.push({ screen: name, violations: result.violations });
  await page.screenshot({ path: `.artifacts/accessibility/${name}.png`, fullPage: false });
  writeFileSync('.artifacts/accessibility/report.json', JSON.stringify(report, null, 2));
  if (result.violations.length) console.log(JSON.stringify({ screen: name, issues: result.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target, summary: n.failureSummary })) })) }));
}
async function reflow(name: string) {
  for (const size of [320, 390, 768]) for (const scale of [1, 2]) {
    await page.setViewportSize({ width: size, height: 844 });
    await page.evaluate(scale => { document.documentElement.style.fontSize = `${112.5 * scale}%`; }, scale);
    await page.waitForTimeout(100);
    const overflow = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body, .modal[open]')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className || e.tagName));
    assert.deepEqual(overflow, [], `${name}, width=${size}, text=${scale * 100}%`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  const spacing = await page.addStyleTag({ content: 'body * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }' });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const overflow = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body, .modal[open]')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className || e.tagName));
    assert.deepEqual(overflow, [], `${name}, width=${width}, WCAG text spacing`);
  }
  await spacing.evaluate(element => element.remove());
  await page.setViewportSize({ width: 390, height: 844 });
}
try {
  await page.goto(base); await audit('presentacion'); await reflow('presentacion');
  await page.goto(base + '/app'); await page.getByRole('heading', { name: 'Entrá a tu barrio' }).waitFor();
  await audit('acceso'); await reflow('acceso');
  await page.getByLabel('PIN de acceso').fill('1234');
  await page.getByRole('button', { name: 'Mostrar PIN', exact: true }).click();
  assert.equal(await page.getByLabel('PIN de acceso').getAttribute('type'), 'text');
  await page.getByRole('button', { name: 'Ocultar PIN', exact: true }).click();
  assert.equal(await page.getByLabel('PIN de acceso').getAttribute('type'), 'password');
  // The demo server has no email provider: the login points to administration instead of offering the code.
  assert.equal(await page.getByRole('button', { name: 'Olvidé mi PIN' }).count(), 0);
  await login('maria'); await audit('inicio'); await reflow('inicio');
  assert.equal(await page.getByText('Sin conexión', { exact: true }).count(), 0, 'la barra no muestra estado cuando hay conexión');
  await page.getByRole('button', { name: 'Alerta privada' }).click();
  assert.ok(await page.getByRole('dialog').getAttribute('aria-labelledby'));
  // An accidental tap outside the sheet must not discard an in-progress alert.
  await page.mouse.click(2, 2);
  assert.ok(await page.getByRole('dialog').isVisible());
  await audit('crear-alerta'); await reflow('crear-alerta');
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
  await tab('Cuenta'); await audit('cuenta'); await reflow('cuenta');
  await page.getByRole('button', { name: 'Notificaciones', exact: true }).click();
  await page.getByRole('heading', { name: 'Notificaciones', exact: true }).waitFor(); await audit('notificaciones'); await reflow('notificaciones');
  await tab('Visitas'); await page.getByRole('button', { name: 'Invitar', exact: true }).click();
  await audit('crear-visita'); await reflow('crear-visita');
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
  await request('/incidents', { kind: 'panic', recipients: [], requestKey: randomUUID(), note: 'Necesito ayuda en casa. Aviso de prueba local.' });
  await login('martin'); await page.getByRole('alert', { name: 'Pánico activo' }).waitFor();
  await audit('panico-recibido'); await reflow('panico-recibido');
  await page.getByRole('alert').getByRole('button', { name: 'Ver aviso', exact: true }).click();
  await page.getByRole('dialog').waitFor(); await audit('detalle-aviso'); await reflow('detalle-aviso');
  await page.getByRole('dialog').getByRole('button', { name: 'Me enteré', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
  await tab('Alertas'); await audit('alertas'); await reflow('alertas');
  await tab('Novedades'); await page.getByRole('heading', { name: 'Novedades', exact: true }).waitFor(); await audit('novedades'); await reflow('novedades');
  await login('admin'); await tab('Cuenta'); await page.getByRole('button', { name: 'Barrio y casas', exact: true }).click();
  await page.getByRole('heading', { name: 'Barrio y casas' }).waitFor(); await audit('casas'); await reflow('casas');
  await tab('Cuenta'); await page.getByRole('button', { name: 'Administración', exact: true }).click(); await page.getByRole('heading', { name: 'Administración', exact: true }).waitFor();
  await audit('cuentas'); await reflow('cuentas');
  await page.getByRole('button', { name: /María Fernández/ }).click(); await page.getByRole('dialog').waitFor(); await audit('ficha-cuenta'); await reflow('ficha-cuenta');
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
  assert.deepEqual(errors, []);
  const failures = report.filter(r => (r.violations as unknown[]).length);
  assert.equal(failures.length, 0, `${failures.length} pantallas tienen hallazgos WCAG. Ver .artifacts/accessibility/report.json.`);
  console.log('Accesibilidad: 14 pantallas sin hallazgos automáticos WCAG 2.1 A/AA, reflujo a 320/390/768px y texto al 200%.');
} finally {
  await browser.close(); server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); store.close();
}
