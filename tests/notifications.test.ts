import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';
import { Store } from '../server/store.js';
import { Notifications, validPushEndpoint, type PushPayload } from '../server/notifications.js';

let store: Store, service: Notifications, server: Server, base: string;
let sent: { address: string; payload: PushPayload }[], failSend: unknown;
async function req(path: string, cookie = '', method = 'GET', body?: unknown) {
  const r = await fetch(`${base}/api${path}`, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-MiBarrio': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
}
async function as(name: string) { return (await req('/demo-login', '', 'POST', { id: `demo-${name}` })).cookie; }
async function device(cookie: string, id = randomUUID()) { assert.equal((await req('/notifications/devices', cookie, 'POST', { id, kind: 'android', token: `test-fcm-token-${id}`, label: 'Teléfono de prueba' })).status, 201); return id; }
async function incident(cookie: string, kind = 'alert', recipients = ['demo-martin']) { const r = await req('/incidents', cookie, 'POST', { kind, recipients, requestKey: randomUUID(), note: 'MENSAJE PRIVADO QUE NO DEBE APARECER EN EL PUSH' }); assert.equal(r.status, 201); return r.body; }
beforeEach(async () => {
  store = new Store(':memory:', true); sent = []; failSend = null;
  service = new Notifications(store, { web: true, android: true, publicKey: 'public-test-key', async send(_kind, address, payload) { if (failSend) throw failSend; sent.push({ address, payload }); } });
  server = createApp(store, { demo: true, notifications: service }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r)); const address = server.address(); assert(address && typeof address !== 'string'); base = `http://127.0.0.1:${address.port}`;
});
afterEach(async () => { await service.stop(); await new Promise<void>((r, reject) => { server.close(e => e ? reject(e) : r()); server.closeAllConnections(); }); store.close(); });

test('push privado se envía solo al destinatario y no incluye mensaje, nombre, casa ni GPS', async () => {
  const m = await as('maria'), martin = await as('martin'), clara = await as('clara'), porter = await as('porteria');
  await device(martin); await device(clara); await device(porter);
  const i = await incident(m); await service.drain();
  assert.equal(sent.length, 1); assert.equal(sent[0].payload.recipientId, 'demo-martin'); assert.equal(sent[0].payload.url, `/app?incident=${i.id}`);
  assert(!JSON.stringify(sent[0].payload).includes('MENSAJE PRIVADO')); assert(!JSON.stringify(sent[0].payload).includes('María'));
  assert.equal(store.get('SELECT status FROM push_events')?.status, 'accepted');
  assert.equal(store.get('SELECT status FROM outbox')?.status, 'provider_accepted');
  await service.drain(); assert.equal(sent.length, 1);
});
test('pánico incluye dispositivos de todos los otros miembros activos', async () => {
  const maria = await as('maria'); for (const id of ['martin','clara','porteria','admin']) await device(await as(id));
  await incident(maria, 'panic', []); await service.drain(); assert.equal(sent.length, 4); assert(sent.every(s => s.payload.title.includes('Pánico')));
  assert(sent.every(s => s.payload.severity === 'panic' && s.payload.body.includes('PÁNICO')));
});
test('logout, baja y cambio de cuenta impiden enviar avisos pendientes a un dispositivo anterior', async () => {
  const maria = await as('maria'), martin = await as('martin'), clara = await as('clara'); const id = await device(martin);
  await incident(maria); await device(clara, id); await service.drain(); assert.equal(sent.length, 0);
  const martin2 = await as('martin'); await device(martin2, id); await incident(maria); await req('/logout', martin2, 'POST'); await service.drain(); assert.equal(sent.length, 0);
  const martin3 = await as('martin'); await device(martin3, id); await incident(maria); store.run('UPDATE members SET active=0 WHERE id=?', 'demo-martin'); await service.drain(); assert.equal(sent.length, 0);
});
test('reintento se conserva en SQLite y un endpoint vencido se elimina sin duplicar otros dispositivos', async () => {
  const m = await as('maria'), martin = await as('martin'); await device(martin); await incident(m);
  failSend = { statusCode: 503 }; await service.drain(); assert.equal(store.get('SELECT attempts FROM push_deliveries')?.attempts, 1); assert.equal(sent.length, 0);
  store.run('UPDATE push_deliveries SET next_attempt_at=?', new Date(Date.now()-1000).toISOString());
  failSend = null; const restarted = new Notifications(store, service.sender); await restarted.drain(); assert.equal(sent.length, 1);
  await incident(m); failSend = { code: 'messaging/registration-token-not-registered' }; await service.drain(); assert.equal(store.get('SELECT COUNT(*) n FROM push_devices')?.n, 0);
});
test('notificaciones viejas y pánicos cancelados no se entregan tardíamente', async () => {
  const m = await as('maria'); await device(await as('martin')); const i = await incident(m, 'panic', []);
  await req(`/incidents/${i.id}/cancel`, m, 'POST'); await service.drain(); assert(!sent.some(s => s.payload.title.includes('Pánico')));
  sent = []; await incident(m); store.run('UPDATE push_events SET expires_at=?', new Date(Date.now()-1000).toISOString()); await service.drain(); assert.equal(sent.length, 0);
});
test('prueba es por dispositivo, tiene límite y no crea incidentes; visitas avisan a portería y al anfitrión', async () => {
  const m = await as('maria'), porter = await as('porteria'); const d = await device(m); await device(m); await device(porter);
  assert.equal((await req('/notifications/test', m, 'POST', { deviceId: d })).status, 202); await service.drain(); assert.equal(sent.length, 1);
  assert.equal((await req('/notifications/test', m, 'POST', { deviceId: d })).status, 429); assert.equal(store.get('SELECT COUNT(*) n FROM incidents')?.n, 0);
  assert.equal((await req('/notifications/test', porter, 'POST', { deviceId: d })).status, 404);
  sent = []; const v = (await req('/visits', m, 'POST', { guestName: 'Nombre privado de visita', startsAt: new Date(Date.now()-1000).toISOString(), endsAt: new Date(Date.now()+3600000).toISOString(), requestKey: randomUUID() })).body;
  await service.drain(); assert.equal(sent.length, 1); assert.equal(sent[0].payload.recipientId, 'demo-porteria'); assert(!JSON.stringify(sent).includes('Nombre privado'));
  sent = []; await req(`/visits/${v.id}/enter`, porter, 'POST', { requestKey: randomUUID(), identityConfirmed: true }); await service.drain(); assert.equal(sent.length, 2); assert(sent.every(s => s.payload.recipientId === 'demo-maria'));
});
test('inscripciones requieren sesión, no revelan tokens y no admiten URL internas o arbitrarias', async () => {
  assert.equal((await req('/notifications/devices')).status, 401);
  const m = await as('maria'); await device(m); const result = await req('/notifications/devices', m); assert(!JSON.stringify(result.body).includes('test-fcm-token'));
  const body = { id: randomUUID(), kind: 'web', label: 'Navegador', subscription: { endpoint: 'https://127.0.0.1/internal', keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) } } };
  assert.equal((await req('/notifications/devices', m, 'POST', body)).status, 422);
  for (const url of ['http://fcm.googleapis.com/a','https://example.com/a','https://fcm.googleapis.com.evil.test/a','https://u:p@fcm.googleapis.com/a','https://fcm.googleapis.com:1234/a']) assert(!validPushEndpoint(url));
  for (const url of ['https://fcm.googleapis.com/a','https://updates.push.services.mozilla.com/wpush/v2/a','https://web.push.apple.com/a']) assert(validPushEndpoint(url));
});

test('un dispositivo con sesión vencida no figura habilitado y puede reactivarse sin crear duplicados', async () => {
  const first = await as('martin'), id = await device(first), second = await as('martin');
  store.run('UPDATE sessions SET expires_at=? WHERE token_hash=(SELECT session_hash FROM push_devices WHERE id=?)', new Date(Date.now() - 1000).toISOString(), id);
  const expired = (await req('/notifications/devices', second)).body.devices.find((d: { id: string }) => d.id === id);
  assert.equal(expired.usable, false);
  await device(second, id);
  const refreshed = (await req('/notifications/devices', second)).body.devices;
  assert.equal(refreshed.length, 1); assert.equal(refreshed[0].usable, true);
});

test('no permite sustituir un dispositivo ajeno con otro token y el diagnóstico no expone secretos', async () => {
  const martin = await as('martin'), maria = await as('maria'), id = await device(martin);
  assert.equal((await req('/notifications/devices', maria, 'POST', { id, kind: 'android', token: 'otro-token-de-prueba-123456789', label: 'Otro teléfono' })).status, 403);
  assert.equal(store.get('SELECT member_id FROM push_devices WHERE id=?', id)?.member_id, 'demo-martin');
  failSend = { statusCode: 403, message: 'DETALLE_PRIVADO_DEL_PROVEEDOR' };
  await req('/notifications/test', martin, 'POST', { deviceId: id }); await service.drain();
  const result = (await req('/notifications/devices', martin)).body;
  assert.deepEqual(result.test.errors, ['provider_http_403']); assert(!JSON.stringify(result).includes('DETALLE_PRIVADO'));
  assert(!JSON.stringify(result).includes('test-fcm-token'));
  assert.equal((await req('/notifications/devices', maria)).body.test, null);
});

test('la sesión se renueva con el uso: a la semana el teléfono sigue recibiendo pánicos', async () => {
  const martin = await as('martin'), maria = await as('maria'); await device(martin);
  const token = (c: string) => c.slice('mb_session='.length);
  const expiry = (_c: string) => Date.parse(String(store.get('SELECT expires_at FROM sessions WHERE token_hash=(SELECT session_hash FROM push_devices WHERE member_id=?)', 'demo-martin')?.expires_at));
  assert.ok(expiry(martin) > Date.now() + 364 * 86400000, 'una sesión nueva dura un año');
  // Same state the old 7-day rule produced six days and 23 hours after logging in.
  store.run('UPDATE sessions SET expires_at=? WHERE token_hash=(SELECT session_hash FROM push_devices WHERE member_id=?)', new Date(Date.now() + 3600000).toISOString(), 'demo-martin');
  const r = await fetch(`${base}/api/bootstrap`, { headers: { Cookie: martin, 'X-MiBarrio': '1' } });
  assert.equal(r.status, 200);
  const setCookie = r.headers.get('set-cookie') ?? '';
  assert.ok(setCookie.startsWith(`mb_session=${token(martin)}`), 'reenvía la misma cookie');
  assert.match(setCookie, /Max-Age=31536000/);
  assert.ok(expiry(martin) > Date.now() + 364 * 86400000, 'usar la app extiende la sesión');
  // A second request within the hour does not rewrite the session or the cookie.
  assert.equal((await fetch(`${base}/api/bootstrap`, { headers: { Cookie: martin, 'X-MiBarrio': '1' } })).headers.get('set-cookie'), null);
  await incident(maria, 'panic', []); await service.drain();
  assert.ok(sent.some(s => s.payload.recipientId === 'demo-martin'), 'el pánico llega al teléfono renovado');
});

test('al arrancar se extienden las sesiones vigentes sin revivir las vencidas', async () => {
  const martin = await as('martin'), clara = await as('clara'); await device(martin); await device(clara);
  const hash = (id: string) => String(store.get('SELECT session_hash FROM push_devices WHERE member_id=?', id)?.session_hash);
  store.run('UPDATE sessions SET expires_at=? WHERE token_hash=?', new Date(Date.now() + 2 * 86400000).toISOString(), hash('demo-martin'));
  store.run('UPDATE sessions SET expires_at=? WHERE token_hash=?', new Date(Date.now() - 1000).toISOString(), hash('demo-clara'));
  store.extendLiveSessions();
  const at = (id: string) => Date.parse(String(store.get('SELECT expires_at FROM sessions WHERE token_hash=?', hash(id))?.expires_at));
  assert.ok(at('demo-martin') > Date.now() + 364 * 86400000);
  assert.ok(at('demo-clara') < Date.now(), 'una sesión vencida no se reactiva');
});

test('cerrar sesión sigue cortando los avisos al instante', async () => {
  const martin = await as('martin'), maria = await as('maria'); await device(martin);
  assert.equal((await req('/logout', martin, 'POST')).status, 200);
  await incident(maria, 'panic', []); await service.drain();
  assert.ok(!sent.some(s => s.payload.recipientId === 'demo-martin'));
});

test('la prueba se demora para poder bloquear el teléfono; los avisos reales salen al instante', async () => {
  const delayed = new Notifications(store, service.sender, { testDelayMs: 10000 });
  const m = await as('maria'), martin = await as('martin'); const d = await device(m); await device(martin);
  assert.equal((await req('/notifications/test', m, 'POST', { deviceId: d })).status, 202);
  await delayed.drain(); assert.equal(sent.length, 0, 'todavía no salió');
  store.run("UPDATE push_deliveries SET next_attempt_at=?", new Date(Date.now() - 1000).toISOString());
  await delayed.drain(); assert.equal(sent.length, 1, 'sale cuando se cumple la demora');
  await incident(m); await delayed.drain();
  assert.ok(sent.some(s => s.payload.recipientId === 'demo-martin'), 'una alerta real no espera');
  await delayed.stop();
});
