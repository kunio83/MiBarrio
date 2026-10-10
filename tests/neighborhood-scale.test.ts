import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Store, passwordHash, tokenHash, now } from '../server/store.js';
import { createApp } from '../server/app.js';
import { Notifications } from '../server/notifications.js';

test('escala de barrio: 200 destinatarios, consultas concurrentes y reintento sin duplicar avisos', async () => {
  const store = new Store(':memory:', true), addresses: string[] = [], hash = passwordHash('5678');
  const worker = new Notifications(store, { web: false, android: true, publicKey: null, async send(_kind, address) { addresses.push(address); } });
  for (let index = 1; index <= 200; index++) {
    const id = randomUUID(), session = store.createSession('demo-admin');
    store.run('INSERT INTO members VALUES (?,?,?,?,?,?,1)', id, `Vecino de prueba ${index}`, String(index), 'resident', `fixture-${index}@example.invalid`, hash);
    store.run('UPDATE sessions SET member_id=? WHERE token_hash=?', id, tokenHash(session));
    store.run('INSERT INTO push_devices VALUES (?,?,?,?,?,?,?,?,?)', randomUUID(), id, tokenHash(session), 'android', JSON.stringify({ token: `fixture-${index}` }), tokenHash(`fixture-${index}`), 'Prueba aislada', now(), now());
  }
  const server = createApp(store, { demo: true, notifications: worker }).listen(0, '127.0.0.1');
  await new Promise<void>(done => server.once('listening', done)); const address = server.address(); assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`, cookie = `mb_session=${store.createSession('demo-maria')}`;
  const headers = { Cookie: cookie, 'Content-Type': 'application/json', 'X-MiBarrio': '1' };
  try {
    const request = { kind: 'panic', recipients: [], requestKey: randomUUID() };
    const initial = await fetch(origin + '/api/incidents', { method: 'POST', headers, body: JSON.stringify(request) }); assert.equal(initial.status, 201);
    const incident = await initial.json(); assert.equal(incident.recipients.length, 204);
    const durations = await Promise.all(Array.from({ length: 40 }, async () => {
      const start = performance.now(), response = await fetch(origin + '/api/bootstrap', { headers }); assert.equal(response.status, 200);
      const data = await response.json(); assert.equal(data.members.length, 205); assert.equal(data.incidents[0].id, incident.id); return performance.now() - start;
    }));
    await worker.drain(); assert.equal(addresses.length, 200); assert.equal(new Set(addresses).size, 200);
    const retry = await fetch(origin + '/api/incidents', { method: 'POST', headers, body: JSON.stringify(request) }); assert.equal(retry.status, 200);
    await worker.drain(); assert.equal(addresses.length, 200);
    durations.sort((a, b) => a - b); console.log(`Prueba local con proveedor simulado: 40 consultas concurrentes, p95=${Math.round(durations[37])}ms; 200 envíos únicos.`);
  } finally { await worker.stop(); server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); store.close(); }
});
