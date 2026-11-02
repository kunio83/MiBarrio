import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';

test('el enlace del pase trae la vista previa con el QR, solo mientras el pase sirve', async () => {
  const store = new Store(':memory:', true);
  store.run("INSERT OR REPLACE INTO neighborhood (id,name,location) VALUES (1,'Laguna Azul 2','Carlos Spegazzini, Ezeiza')");
  const server = createApp(store, { demo: true, publicOrigin: 'https://barrio.example' }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  const a = server.address(); assert(a && typeof a !== 'string'); const base = `http://127.0.0.1:${a.port}`;
  try {
    const login = await fetch(base + '/api/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1' }, body: JSON.stringify({ id: 'demo-maria' }) });
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const api = async (path: string, body?: unknown) => (await fetch(base + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
    const visit = await api('/visits', { guestName: 'Juan Pérez', plate: '', startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(), requestKey: randomUUID() });
    const { token } = await api(`/visits/${visit.id}/pass`);
    const page = await fetch(`${base}/pase/${token}`), html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, new RegExp(`<meta property="og:image" content="https://barrio.example/pase/${token}/qr.png" />`));
    assert.match(html, /og:title" content="Pase de visita · Laguna Azul 2"/);
    assert.match(html, /Mostrá este QR en portería\. Válido del/);
    assert.doesNotMatch(html, /Juan Pérez/, 'la vista previa no muestra el nombre de la visita');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
    const png = await fetch(`${base}/pase/${token}/qr.png`), bytes = Buffer.from(await png.arrayBuffer());
    assert.equal(png.status, 200); assert.equal(png.headers.get('content-type'), 'image/png');
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG'); assert.equal(bytes.readUInt32BE(16), 1200); assert.equal(bytes.readUInt32BE(20), 630);
    // Unknown links reveal nothing; a cancelled pass loses its QR preview.
    const unknown = await (await fetch(`${base}/pase/${'x'.repeat(43)}`)).text();
    assert.doesNotMatch(unknown, /og:image/); assert.match(unknown, /Abrí el enlace para ver tu pase/);
    assert.equal((await fetch(`${base}/pase/${'x'.repeat(43)}/qr.png`)).status, 404);
    await api(`/visits/${visit.id}/cancel`, {});
    assert.doesNotMatch(await (await fetch(`${base}/pase/${token}`)).text(), /og:image/);
    assert.equal((await fetch(`${base}/pase/${token}/qr.png`)).status, 404);
  } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); store.close(); }
});
