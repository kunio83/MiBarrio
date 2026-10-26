import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';
import type { EmailMessage } from '../server/email-provider.js';

async function fixture(ready = true) {
  const store = new Store(':memory:', true), mails: EmailMessage[] = [];
  store.run("UPDATE members SET email='maria@example.com' WHERE id='demo-maria'");
  const server = createApp(store, { demo: true, email: { ready, async send(m) { mails.push(m); } } }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  const a = server.address(); assert(a && typeof a !== 'string');
  const req = async (path: string, body?: unknown, cookie = '') => { const r = await fetch(`http://127.0.0.1:${a.port}/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' }; };
  const code = () => /(\d{6})/.exec(mails.at(-1)!.text)![1];
  return { store, mails, req, code, close: async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); store.close(); } };
}

test('olvidé mi PIN: código por correo, vence con intentos y deja entrar con el PIN nuevo', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.req('/status')).body.pinResetReady, true);
    assert.equal((await f.req('/pin-reset/request', { email: 'MARIA@example.com' })).status, 200);
    assert.equal(f.mails.length, 1); assert.equal(f.mails[0].to, 'maria@example.com'); assert.match(f.mails[0].subject, /\d{6}/);
    assert.equal((await f.req('/pin-reset/request', { email: 'maria@example.com' })).status, 429, 'un correo cada 2 minutos');
    // Unknown emails get the same answer and no mail.
    assert.equal((await f.req('/pin-reset/request', { email: 'nadie@example.com' })).status, 200); assert.equal(f.mails.length, 1);
    const good = f.code(), bad = good === '000000' ? '111111' : '000000';
    assert.equal((await f.req('/pin-reset/confirm', { email: 'maria@example.com', code: bad, pin: '4321' })).status, 422);
    const ok = await f.req('/pin-reset/confirm', { email: 'maria@example.com', code: good, pin: '4321' });
    assert.equal(ok.status, 200); assert.equal(ok.body.user.id, 'demo-maria'); assert.ok(ok.cookie);
    assert.equal((await f.req('/pin-reset/confirm', { email: 'maria@example.com', code: good, pin: '9999' })).status, 422, 'el código se usa una vez');
    assert.equal((await f.req('/login', { email: 'maria@example.com', pin: '4321' })).status, 200);
    // Change the PIN from Cuenta.
    assert.equal((await f.req('/account/pin', { currentPin: '1111', pin: '2222' }, ok.cookie)).status, 422);
    assert.equal((await f.req('/account/pin', { currentPin: '4321', pin: '2222' }, ok.cookie)).status, 200);
    assert.equal((await f.req('/login', { email: 'maria@example.com', pin: '2222' })).status, 200);
  } finally { await f.close(); }
});

test('cinco intentos fallidos invalidan el código', async () => {
  const f = await fixture();
  try {
    await f.req('/pin-reset/request', { email: 'maria@example.com' }); const good = f.code(), bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await f.req('/pin-reset/confirm', { email: 'maria@example.com', code: bad, pin: '4321' });
    assert.equal((await f.req('/pin-reset/confirm', { email: 'maria@example.com', code: good, pin: '4321' })).status, 422);
  } finally { await f.close(); }
});

test('sin correo configurado se deriva a la administración', async () => {
  const f = await fixture(false);
  try {
    assert.equal((await f.req('/status')).body.pinResetReady, false);
    assert.equal((await f.req('/pin-reset/request', { email: 'maria@example.com' })).status, 503);
  } finally { await f.close(); }
});
