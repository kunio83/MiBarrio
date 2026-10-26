import { chromium, type Page } from 'playwright-core';
import express from 'express';
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';
import { guides } from '../src/tutorials.js';

// Isolated, real HTTP API + real UI. Nothing reads or modifies the pilot/production DB.
const store = new Store(':memory:', true);
if (process.argv.includes('--location-only')) store.run('INSERT INTO houses VALUES (?,?,?,?)', '12', 'Casa 12', -34.9278, -58.6073);
const app = createApp(store, { demo: true });
app.use(express.static(resolve('dist')));
app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(r => server.once('listening', r));
const address = server.address(); assert(address && typeof address !== 'string');
const base = `http://127.0.0.1:${address.port}`;
const out = resolve('public/tutorial'), qa = resolve('.artifacts/site');
mkdirSync(out, { recursive: true }); mkdirSync(qa, { recursive: true });
const channel = process.env.MIBARRIO_BROWSER ?? (process.platform === 'win32' ? 'chrome' : 'chromium');
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const errors: string[] = [], captured: string[] = [];
try {
  browser = await chromium.launch({ channel, headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', geolocation: { latitude: -34.927686, longitude: -58.607191, accuracy: 15 }, permissions: ['geolocation'], reducedMotion: 'reduce' });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  async function shot(name: string, target: Page = page) {
    if (process.argv.includes('--mapping-only') && !['casas', 'mapa', 'guardar-casa'].includes(name)) return;
    if (process.argv.includes('--location-only') && !['seguimiento', 'incidente'].includes(name)) return;
    await target.evaluate(() => document.fonts.ready);
    await target.screenshot({ path: resolve(out, `${name}.png`), animations: 'disabled' }); captured.push(name);
  }
  async function login(id: string) {
    const r = await context.request.post(`${base}/api/demo-login`, { headers: { 'X-MiBarrio': '1' }, data: { id: `demo-${id}` } }); assert(r.ok());
    await page.goto(`${base}/app`); await page.getByRole('button', { name: /^Pánico: mantené apretado/ }).waitFor();
  }
  async function tab(name: string) {
    try { await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name: new RegExp(name) }).click({ timeout: 5000 }); }
    catch (e) { await page.screenshot({ path: resolve(qa, 'failure.png') }); console.log(await page.locator('body').innerText()); throw e; }
  }
  const verifyOnly = process.argv.includes('--verify-site');
  if (!verifyOnly) {
    await page.goto(`${base}/app`); await page.getByRole('heading', { name: 'Entrá a tu barrio' }).waitFor(); // 'acceso' comes from pin-check: the real login, without demo accounts.
    await login('admin');
    const invitation = await context.request.post(`${base}/api/admin/invitations`, { headers: { 'X-MiBarrio': '1' }, data: { name: 'Lucía · ejemplo', house: '12', role: 'resident' } }); assert(invitation.ok());
    const invite = await invitation.json();
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' });
    const guestPage = await guest.newPage();
    await guestPage.goto(`${base}/?invitation=${invite.token}`); await guestPage.getByRole('heading', { name: 'Sumate a tu comunidad' }).waitFor(); await guestPage.getByText('Lucía · ejemplo', { exact: false }).waitFor(); await shot('registro', guestPage);
    await login('maria'); await shot('inicio');
    // Panic is held for 2 seconds; the silent option and 911 sit right under the button.
    await page.locator('.silent-toggle').scrollIntoViewIfNeeded(); await shot('panico');
    await page.locator('.home-911').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 300)); await shot('llamar-911');
    await page.getByRole('checkbox', { name: 'Pánico silencioso en este celular' }).uncheck();
    await page.getByRole('button', { name: /^Pánico: mantené apretado/ }).click({ delay: 2300 });
    await page.getByRole('heading', { name: 'Pánico comunitario', exact: true }).waitFor();
    page.once('dialog', dialog => void dialog.accept()); await page.getByRole('button', { name: 'Seguir 1 hora', exact: true }).click();
    await page.getByRole('button', { name: 'Dejar de compartir' }).waitFor();
    await page.locator('.person-location-pin').waitFor();
    await page.locator('.incident-location-map .leaflet-tile-loaded').first().waitFor({ timeout: 15000 });
    await page.locator('.incident-location-map .leaflet-tile').evaluateAll(images => Promise.all(images.map(image => (image as HTMLImageElement).decode())));
    await page.getByRole('region', { name: 'Mapa de ubicación del aviso' }).scrollIntoViewIfNeeded(); await shot('seguimiento');
    await page.getByRole('button', { name: 'Dejar de compartir' }).click();
    await page.getByText('La sesión de ubicación terminó', { exact: false }).waitFor(); await shot('incidente');
    page.once('dialog', dialog => void dialog.accept());
    await page.getByRole('button', { name: 'Marcar resuelto', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Pánico silencioso en este celular' }).check();
    await tab('Cuenta'); await page.getByRole('heading', { name: 'Mi cuenta' }).waitFor(); await shot('cuenta');
    await page.getByRole('button', { name: 'Notificaciones', exact: true }).click(); await page.getByRole('heading', { name: 'Notificaciones', exact: true }).waitFor(); await shot('notificaciones'); await tab('Cuenta');
    await page.getByRole('button', { name: 'Vecinos y contactos' }).click(); await page.getByRole('heading', { name: 'Mis vecinos' }).waitFor(); await shot('vecinos'); await page.getByRole('button', { name: 'Editar contactos' }).click(); await shot('contactos');
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
    await tab('Inicio'); await page.getByRole('button', { name: 'Alerta privada' }).click();
    await page.getByRole('dialog').getByLabel('Mensaje opcional').fill('¿Podés acercarte? Ejemplo del tutorial.'); await page.getByRole('dialog').getByLabel('Seguir ubicación', { exact: false }).check(); await page.getByRole('dialog').getByLabel('Seguir ubicación', { exact: false }).scrollIntoViewIfNeeded(); await shot('gps'); await page.getByRole('dialog').getByLabel('Seguir ubicación', { exact: false }).uncheck(); await page.getByRole('dialog').getByLabel('Compartir ubicación', { exact: false }).uncheck(); await page.getByRole('dialog').locator('.reach-card').scrollIntoViewIfNeeded(); await shot('alerta');
    await page.getByRole('button', { name: /Enviar a \d+ contactos/ }).click(); await page.getByRole('heading', { name: 'Alerta privada', exact: true }).waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click(); await tab('Alertas'); await page.getByRole('heading', { name: 'Alertas', exact: true }).waitFor(); await shot('avisos');
    await login('martin'); await tab('Alertas'); await page.getByRole('button', { name: /Alerta privada.*María/ }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Me enteré' }).waitFor(); await shot('respuesta');
    await page.getByRole('dialog').getByRole('button', { name: 'Me enteré', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Voy para allá' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Ya no puedo ayudar' }).waitFor(); await shot('ayudar');
    await page.getByRole('dialog').getByRole('button', { name: 'Ya no puedo ayudar' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Voy para allá' }).waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
    await tab('Cuenta'); await page.getByRole('button', { name: 'Notificaciones', exact: true }).click(); await page.getByRole('button', { name: 'Probar alarma visual y sonido', exact: true }).click();
    await page.getByText('PRUEBA DE ALARMA', { exact: true }).waitFor(); await shot('alarma'); await page.getByRole('button', { name: 'Terminar prueba', exact: true }).click();
    await login('maria'); await tab('Visitas'); await page.getByRole('button', { name: 'Invitar', exact: true }).click();
    await page.getByLabel('Nombre y apellido').fill('Lucía · visita de ejemplo'); await page.getByLabel('Patente', { exact: false }).fill('AA123BB'); await shot('crear-visita');
    await page.getByRole('button', { name: 'Crear pase', exact: true }).click(); await page.getByRole('button', { name: 'Compartir', exact: true }).waitFor(); await page.locator('.visit-qr').waitFor(); await shot('pase');
    const link = await page.getByLabel('Enlace del pase').inputValue();
    await guestPage.goto(link); await guestPage.locator('.visit-qr').waitFor(); await shot('invitado', guestPage);
    await login('porteria'); await page.getByRole('button', { name: /Alarma al barrio/ }).click(); await page.getByRole('dialog').getByLabel('Mensaje opcional').fill('Se cortó la luz en el acceso. Ejemplo del tutorial.'); await shot('aviso-porteria'); await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
    await tab('Visitas'); await page.getByRole('button', { name: /Lucía · visita de ejemplo/ }).waitFor(); await shot('porteria');
    await page.getByRole('button', { name: /Lucía · visita de ejemplo/ }).click(); await page.getByRole('checkbox', { name: /Verifiqué la identidad/ }).check(); await shot('ingreso');
    await page.getByRole('button', { name: 'Confirmar ingreso' }).click(); await page.getByRole('button', { name: 'Registrar salida' }).waitFor(); await shot('salida');
    await page.getByRole('button', { name: 'Registrar salida' }).click(); await page.getByRole('dialog').getByText('Salida registrada', { exact: true }).waitFor();
    await login('admin'); await tab('Cuenta'); await page.getByRole('button', { name: 'Barrio y casas' }).click(); await page.getByRole('heading', { name: 'Barrio y casas' }).waitFor(); await shot('casas');
    await page.getByRole('button', { name: 'Preparar casas 1 a 33' }).click(); await page.getByLabel('Casa a ubicar').selectOption('1');
    await page.getByRole('button', { name: 'Marcar casas en orden', exact: true }).click();
    const map = page.getByLabel('Mapa para ubicar las casas'), before = await map.boundingBox(); assert(before);
    await map.click({ position: { x: 160, y: 140 } }); await page.getByText('Ahora: casa 2', { exact: false }).waitFor();
    await map.click({ position: { x: 210, y: 180 } }); await page.getByText('Ahora: casa 3', { exact: false }).waitFor();
    let draft = await (await context.request.get(`${base}/api/bootstrap`)).json();
    assert(draft.houses.filter((h: { code: string }) => ['1', '2'].includes(h.code)).every((h: { lat: number | null }) => h.lat === null));
    await page.getByRole('button', { name: 'Deshacer', exact: true }).click(); await page.getByText('Ahora: casa 2', { exact: false }).waitFor();
    await map.click({ position: { x: 230, y: 190 } }); await page.getByText('Ahora: casa 3', { exact: false }).waitFor();
    const after = await map.boundingBox(); assert(after); assert.equal(after.width, before.width); assert.equal(after.height, before.height);
    await page.evaluate(() => { const el = document.querySelector('.mapping-session')!; window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 100); });
    await map.screenshot({ path: resolve(qa, 'mapa-marcar.png') }); await shot('mapa');
    await shot('guardar-casa');
    await page.getByRole('button', { name: 'Terminar de marcar y guardar', exact: true }).click(); await page.getByText('2 casas ubicadas.', { exact: true }).waitFor();
    draft = await (await context.request.get(`${base}/api/bootstrap`)).json();
    assert(draft.houses.filter((h: { code: string }) => ['1', '2'].includes(h.code)).every((h: { lat: number | null }) => h.lat !== null));
    await page.getByLabel('Casa a ubicar').selectOption('2'); await page.getByRole('button', { name: 'Marcar casas en orden', exact: true }).click();
    await page.getByText('Ahora: casa 2', { exact: false }).waitFor();
    await map.click({ position: { x: 250, y: 210 } }); await page.getByText('Ahora: casa 3', { exact: false }).waitFor();
    page.once('dialog', dialog => void dialog.accept());
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    assert.deepEqual((await (await context.request.get(`${base}/api/bootstrap`)).json()).houses, draft.houses);
    await tab('Cuenta'); await page.getByRole('button', { name: 'Administración', exact: true }).click(); await page.getByRole('heading', { name: 'Administración', exact: true }).waitFor(); await shot('admin-copias');
    await page.getByRole('button', { name: 'Crear invitación' }).click();
    await page.getByLabel('Nombre', { exact: true }).fill('Lucía · ejemplo'); await page.getByLabel('Casa o referencia').selectOption('12'); await shot('invitar-vecino');
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
    // Each account opens its own sheet with house, PIN and access actions.
    await page.getByRole('button', { name: /María Fernández/ }).click(); await page.getByRole('dialog').waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Restablecer PIN', exact: true }).click(); await page.getByLabel(/PIN nuevo para/).fill('4321');
    await page.getByLabel(/PIN nuevo para/).scrollIntoViewIfNeeded(); await shot('restablecer-pin');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    const houseSelect = page.getByRole('dialog').getByLabel(/^Casa de /); await houseSelect.selectOption({ index: 1 }); await page.getByRole('dialog').getByRole('button', { name: 'Guardar casa' }).scrollIntoViewIfNeeded(); await shot('cambiar-casa');
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
    await context.setOffline(true); await page.getByText('Sin conexión', { exact: true }).first().waitFor({ timeout: 20000 }); await page.evaluate(() => window.scrollTo(0, 0)); await shot('sin-conexion'); await context.setOffline(false);
    await page.goto(base + '/'); await page.locator('#instalar').scrollIntoViewIfNeeded(); await page.locator('#instalar').getByText(/Descargar APK ·/).waitFor({ timeout: 20000 }); await page.locator('#instalar').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70)); await shot('instalar-web');
    await guest.close();
    for (const guide of guides) for (const step of guide.steps) assert(existsSync(resolve(out, `${step.image}.png`)), `Falta captura ${step.image}`);
  }
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'es-AR', reducedMotion: 'reduce' });
  const site = await desktop.newPage(); site.on('pageerror', e => errors.push(e.message));
  await site.goto(base); await site.getByRole('heading', { name: /Un barrio/ }).waitFor();
  await site.screenshot({ path: resolve(qa, 'presentacion-desktop.png'), fullPage: true });
  await site.getByRole('link', { name: 'Cómo se usa' }).click(); await site.getByRole('heading', { name: 'Un paso a la vez.' }).waitFor();
  assert.equal(await site.locator('.guide-card').count(), guides.length);
  for (const guide of guides) {
    await site.goto(`${base}/tutoriales/${guide.id}`); await site.getByRole('heading', { name: guide.title, exact: true }).waitFor();
    assert.equal(await site.locator('.tutorial-step').count(), guide.steps.length);
    if (verifyOnly) {
      for (const image of await site.locator('.tutorial-shot img').all()) {
        await image.scrollIntoViewIfNeeded(); await image.evaluate(img => (img as HTMLImageElement).decode());
      }
    }
  }
  await site.goto(`${base}/tutoriales/invitar-visitas`);
  await site.screenshot({ path: resolve(qa, 'tutorial-desktop.png'), fullPage: true });
  await site.locator('.tutorial-shot').first().click(); assert(await site.getByRole('dialog').isVisible());
  await site.getByRole('button', { name: 'Cerrar captura' }).click();
  await site.getByRole('navigation', { name: 'Sitio público' }).getByRole('link', { name: 'Acceder' }).click(); await site.getByRole('heading', { name: 'Entrá a tu barrio' }).waitFor();
  for (const width of [320,390,768,1440]) {
    await site.setViewportSize({ width, height: 844 });
    for (const route of ['/', '/tutoriales', '/tutoriales/panico', '/app']) {
      await site.goto(`${base}${route}`); await site.locator('h1,h2').first().waitFor();
      const overflow = await site.evaluate(() => document.documentElement.scrollWidth > window.innerWidth); assert(!overflow, `Desborde ${route} a ${width}px`);
    }
  }
  await site.setViewportSize({ width: 390, height: 844 }); await site.goto(base);
  await site.getByRole('button', { name: 'Abrir menú' }).click(); await site.getByRole('navigation', { name: 'Sitio público' }).getByRole('link', { name: 'Tutoriales', exact: true }).click();
  await site.screenshot({ path: resolve(qa, 'tutorial-mobile.png'), fullPage: true });
  await site.goto(base); await site.screenshot({ path: resolve(qa, 'presentacion-mobile.png'), fullPage: true });
  assert.deepEqual(errors, []);
  writeFileSync(resolve(qa, 'verification.json'), JSON.stringify({ captured, guides: guides.length, verifiedWidths: [320,390,768,1440], pageErrors: errors, database: 'isolated :memory:', screenshotData: 'fictional', checkedAt: new Date().toISOString() }, null, 2));
  console.log(`${captured.length} capturas reales. ${guides.length} guías verificadas; 4 tamaños de pantalla; sin errores de página.`);
} finally {
  await browser?.close();
  await new Promise<void>((r, reject) => { server.close(e => e ? reject(e) : r()); server.closeAllConnections(); });
  store.close();
}
