import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';
import { Store, tokenHash } from '../server/store.js';
import type { Bootstrap, GuestPass, Visit, VisitPage } from '../shared/types.js';
import { visitToken, visitLink } from '../shared/visits.js';

let store: Store, server: Server, base: string;
async function req<T = Record<string, unknown>>(path: string, cookie = '', method = 'GET', body?: unknown) {
  const response = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json() as T, cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
}
async function as(id: string) { return (await req('/demo-login', '', 'POST', { id: `demo-${id}` })).cookie; }
function invitation(overrides = {}) { return { guestName: 'Invitado de prueba', plate: 'ab123cd', startsAt: new Date(Date.now()-60000).toISOString(), endsAt: new Date(Date.now()+3600000).toISOString(), requestKey: randomUUID(), ...overrides }; }
async function create(cookie: string, overrides = {}) { const r = await req<Visit>('/visits', cookie, 'POST', invitation(overrides)); assert.equal(r.status, 201); return r.body; }
async function pass(cookie: string, id: string) { const r = await req<{ token: string }>(`/visits/${id}/pass`, cookie); assert.equal(r.status, 200); return r.body.token; }
async function enter(cookie: string, id: string, key = randomUUID()) { return req<Visit>(`/visits/${id}/enter`, cookie, 'POST', { requestKey: key, identityConfirmed: true }); }
beforeEach(async () => {
  store = new Store(':memory:', true); server = createApp(store, { demo: true }).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address(); assert(address && typeof address !== 'string'); base = `http://127.0.0.1:${address.port}`;
});
afterEach(async () => { await new Promise<void>((resolve, reject) => { server.close(e => e ? reject(e) : resolve()); server.closeAllConnections(); }); store.close(); });

test('visitas privadas del anfitrión y registro completo de portería; pase público sin datos personales', async () => {
  const maria = await as('maria'), clara = await as('clara'), porter = await as('porteria'), admin = await as('admin');
  const visit = await create(maria), token = await pass(maria, visit.id);
  assert.equal(visit.house, '12'); assert.equal(visit.plate, 'AB123CD'); assert.equal(visit.state, 'authorized');
  assert.equal((await req(`/visits/${visit.id}`)).status, 401);
  assert.equal((await req(`/visits/${visit.id}`, clara)).status, 404);
  assert.equal((await req(`/visits/${visit.id}/pass`, clara)).status, 404);
  for (const cookie of [porter, admin]) {
    assert.equal((await req(`/visits/${visit.id}`, cookie)).status, 200);
    assert.equal((await req(`/visits/${visit.id}/pass`, cookie)).status, 403);
    assert.equal((await req('/visits', cookie, 'POST', invitation())).status, 403);
  }
  assert.equal((await req<VisitPage>('/visits', clara)).body.items.length, 0);
  assert.equal((await req<VisitPage>('/visits', porter)).body.items.length, 1);
  const publicPass = await req<GuestPass>('/visit-passes/view', '', 'POST', { code: token });
  assert.equal(publicPass.status, 200); assert.deepEqual(Object.keys(publicPass.body).sort(), ['endsAt','startsAt','state']);
  assert.equal((await req('/visit-passes/view', '', 'POST', { code: randomUUID() })).status, 404);
  assert.equal(store.get('SELECT token_hash FROM visits WHERE id=?', visit.id)?.token_hash, tokenHash(token));
  assert.equal(token, await pass(maria, visit.id));
  assert.equal((await req<Bootstrap>('/bootstrap', porter)).body.pendingVisits, 1);
  assert.equal((await req<Bootstrap>('/bootstrap', clara)).body.pendingVisits, 0);
});

test('crear es idempotente y valida horarios, casa, nombre y solicitudes reutilizadas', async () => {
  const maria = await as('maria'), body = invitation();
  const first = await req<Visit>('/visits', maria, 'POST', body), retry = await req<Visit>('/visits', maria, 'POST', body);
  assert.equal(first.status, 201); assert.equal(retry.status, 200); assert.equal(first.body.id, retry.body.id);
  assert.equal((await req('/visits', maria, 'POST', { ...body, guestName: 'Otra persona' })).status, 409);
  for (const invalid of [ { guestName: ' ' }, { endsAt: new Date(Date.now()-120000).toISOString() }, { endsAt: new Date(Date.now()+8*86400000).toISOString() }, { startsAt: new Date(Date.now()+91*86400000).toISOString(), endsAt: new Date(Date.now()+92*86400000).toISOString() } ]) {
    assert.equal((await req('/visits', maria, 'POST', invitation(invalid))).status, 422);
  }
  store.run('INSERT INTO houses VALUES (?,?,?,?)', '99', 'Casa 99', null, null);
  assert.equal((await req('/visits', maria, 'POST', invitation())).status, 422);
  assert.equal(store.get('SELECT COUNT(*) n FROM visits')?.n, 1);
});

test('escanear no consume el QR; ingresar exige identidad y rol; ingreso y salida únicos con reintentos seguros', async () => {
  const maria = await as('maria'), porter = await as('porteria'), visit = await create(maria), token = await pass(maria, visit.id);
  assert.equal((await req('/visits/scan', maria, 'POST', { code: token })).status, 403);
  const scan = await req<Visit>('/visits/scan', porter, 'POST', { code: `mibarrio:visit:${token}` });
  assert.equal(scan.status, 200); assert.equal(scan.body.state, 'authorized'); assert.equal(scan.body.enteredAt, null);
  assert.equal((await req(`/visits/${visit.id}/enter`, porter, 'POST', { requestKey: randomUUID() })).status, 422);
  assert.equal((await enter(maria, visit.id)).status, 403);
  const key = randomUUID(); assert.equal((await enter(porter, visit.id, key)).body.state, 'inside');
  assert.equal((await enter(porter, visit.id, key)).status, 200);
  assert.equal((await enter(porter, visit.id)).status, 409);
  assert.equal((await req(`/visits/${visit.id}/cancel`, maria, 'POST', {})).status, 409);
  assert.equal((await req(`/visits/${visit.id}/pass`, maria)).status, 409);
  const exitKey = randomUUID(), exitBody = { requestKey: exitKey };
  assert.equal((await req<Visit>(`/visits/${visit.id}/exit`, porter, 'POST', exitBody)).body.state, 'exited');
  assert.equal((await req(`/visits/${visit.id}/exit`, porter, 'POST', exitBody)).status, 200);
  assert.equal((await req(`/visits/${visit.id}/exit`, porter, 'POST', { requestKey: randomUUID() })).status, 409);
  assert.equal((await enter(porter, visit.id)).status, 409);
  assert.deepEqual(store.visit(visit.id).events.map(e => e.action), ['created','entered','exited']);
});

test('dos operadores simultáneos no registran dos ingresos', async () => {
  const maria = await as('maria'), porter = await as('porteria'), admin = await as('admin'), visit = await create(maria);
  const results = await Promise.all([enter(porter, visit.id), enter(admin, visit.id)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200,409]);
  assert.equal(store.visit(visit.id).events.filter(e => e.action === 'entered').length, 1);
});

test('vencimiento, horario futuro, cancelación y baja del vecino se verifican en servidor', async () => {
  const maria = await as('maria'), porter = await as('porteria'), clara = await as('clara');
  const future = await create(maria, { startsAt: new Date(Date.now()+3600000).toISOString(), endsAt: new Date(Date.now()+7200000).toISOString() });
  assert.equal(future.state, 'scheduled'); assert.equal((await enter(porter, future.id)).status, 409);
  const expired = await create(maria), expiredToken = await pass(maria, expired.id);
  store.run('UPDATE visits SET ends_at=? WHERE id=?', new Date(Date.now()-1000).toISOString(), expired.id);
  assert.equal((await enter(porter, expired.id)).status, 409);
  assert.equal((await req<GuestPass>('/visit-passes/view', '', 'POST', { code: expiredToken })).body.state, 'expired');
  const cancelled = await create(maria), token = await pass(maria, cancelled.id);
  assert.equal((await req(`/visits/${cancelled.id}/cancel`, clara, 'POST', {})).status, 404);
  assert.equal((await req(`/visits/${cancelled.id}/cancel`, porter, 'POST', {})).status, 403);
  for (let i=0; i<2; i++) assert.equal((await req(`/visits/${cancelled.id}/cancel`, maria, 'POST', {})).status, 200);
  assert.equal((await enter(porter, cancelled.id)).status, 409);
  assert.equal((await req<GuestPass>('/visit-passes/view', '', 'POST', { code: token })).body.state, 'cancelled');
  const revoked = await create(maria), inside = await create(maria); await enter(porter, inside.id);
  store.run('UPDATE members SET active=0 WHERE id=?', 'demo-maria');
  assert.equal((await enter(porter, revoked.id)).status, 409);
  assert.equal((await req<Visit>(`/visits/${inside.id}/exit`, porter, 'POST', { requestKey: randomUUID() })).body.state, 'exited');
  assert.equal((await req<VisitPage>('/visits', porter)).body.items.length, 0);
});

test('registro pagina sin duplicados, busca por patente y separa pendientes, dentro e historial', async () => {
  const maria = await as('maria'), porter = await as('porteria');
  for (let i=0; i<52; i++) await create(maria, { guestName: `Visita ${i}`, plate: `TEST${i}` });
  const page = (await req<VisitPage>('/visits', porter)).body;
  assert.equal(page.items.length, 50); assert(page.nextCursor);
  const second = (await req<VisitPage>(`/visits?cursor=${encodeURIComponent(page.nextCursor)}`, porter)).body;
  assert.equal(second.items.length, 2); assert.equal(second.nextCursor, null);
  assert.equal(new Set([...page.items, ...second.items].map(v => v.id)).size, 52);
  const found = (await req<VisitPage>('/visits?q=test51', porter)).body.items; assert.equal(found.length, 1);
  await enter(porter, found[0].id);
  assert.equal((await req<VisitPage>('/visits?filter=inside', porter)).body.items.length, 1);
  await req(`/visits/${found[0].id}/exit`, porter, 'POST', { requestKey: randomUUID() });
  assert.equal((await req<VisitPage>('/visits?filter=history', porter)).body.items.length, 1);
  assert.equal((await req('/visits?cursor=basura', porter)).status, 422);
});

test('el lector acepta solamente tokens de MiBarrio y no navega a URL externas', () => {
  const token = 'a'.repeat(43);
  assert.equal(visitToken(`mibarrio:visit:${token}`), token);
  assert.equal(visitToken(token), token);
  for (const code of ['https://example.com', 'mibarrio:visit:123', '', 'a'.repeat(44)]) assert.equal(visitToken(code), null);
});

test('QR HTTPS: admite solo el dominio y la ruta propios y conserva los QR anteriores', async () => {
  const maria = await as('maria'), porter = await as('porteria'), visit = await create(maria), token = await pass(maria, visit.id);
  const link = visitLink(token, base);
  assert.equal(visitToken(link, base), token);
  for (const bad of [visitLink(token, 'https://example.com'), `${base}/app?redirect=otro#pase=${token}`, `${base}/otro#pase=${token}`, `${link}&pase=${token}`, `${link}&otro=1`, `https://user:password@example.com/app#pase=${token}`]) assert.equal(visitToken(bad, base), null);
  assert.equal((await req('/visits/scan', '', 'POST', { code: link })).status, 401);
  assert.equal((await req('/visits/scan', maria, 'POST', { code: link })).status, 403);
  assert.equal((await req('/visits/scan', porter, 'POST', { code: visitLink(token, 'https://example.com') })).status, 404);
  assert.equal((await req<Visit>('/visits/scan', porter, 'POST', { code: link })).body.id, visit.id);
  assert.equal((await req<Visit>('/visits/scan', porter, 'POST', { code: `mibarrio:visit:${token}` })).body.id, visit.id);
  assert.equal(store.visit(visit.id).state, 'authorized');
  assert.deepEqual(store.visit(visit.id).events.map(e => e.action), ['created']);
});
