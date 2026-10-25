import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';
import { Store, passwordHash } from '../server/store.js';

let store: Store, server: Server, base: string;
async function req(path: string, cookie = '', method = 'GET', body?: unknown) {
  const r = await fetch(`${base}/api${path}`, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-MiBarrio': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
}
const as = async (id: string) => (await req('/demo-login', '', 'POST', { id: `demo-${id}` })).cookie;
const notice = (kind: string) => ({ kind, category: 'Prueba', title: 'Novedad de prueba', body: 'Detalle', ...(kind === 'porter' ? { house: '12' } : kind === 'report' ? { lat: -34.92, lng: -58.6 } : {}), requestKey: randomUUID() });
// The management company joins through an administration invitation, like portería.
async function manager() {
  const admin = await as('admin');
  const invite = await req('/admin/invitations', admin, 'POST', { name: 'Administración Laguna', house: 'Administración', role: 'manager' });
  assert.equal(invite.status, 201);
  const reg = await req('/register', '', 'POST', { token: invite.body.token, email: 'adm@example.invalid', emailConfirmation: 'adm@example.invalid', pin: '2468' });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  const id = String(store.get("SELECT id FROM members WHERE role='manager'")!.id);
  return { cookie: reg.cookie, id };
}
const pushedTo = (subject: string) => store.all("SELECT recipient_id FROM push_events WHERE subject_id=?", subject).map(r => String(r.recipient_id)).sort();

beforeEach(async () => {
  store = new Store(':memory:', true); store.notificationsEnabled = true;
  for (const code of ['12', '18', '24']) store.run('INSERT INTO houses VALUES (?,?,NULL,NULL)', code, 'Casa ' + code);
  server = createApp(store, { demo: true }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r)); const a = server.address(); assert(a && typeof a !== 'string'); base = `http://127.0.0.1:${a.port}`;
});
afterEach(async () => { await new Promise<void>((r, reject) => { server.close(e => e ? reject(e) : r()); server.closeAllConnections(); }); store.close(); });

test('una base creada antes del rol nuevo se migra sin perder cuentas ni sesiones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mibarrio-roles-')), file = join(dir, 'old.sqlite');
  try {
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE members (id TEXT PRIMARY KEY, name TEXT NOT NULL, house TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('resident','porter','admin')), email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), expires_at TEXT NOT NULL);`);
    old.prepare('INSERT INTO members VALUES (?,?,?,?,?,?,1)').run('m1', 'Vecina', '12', 'resident', 'v@example.invalid', passwordHash('1234'));
    old.prepare('INSERT INTO sessions VALUES (?,?,?)').run('hash', 'm1', new Date(Date.now() + 86400000).toISOString());
    old.close();
    const migrated = new Store(file);
    try {
      assert.equal(migrated.get('SELECT name FROM members WHERE id=?', 'm1')?.name, 'Vecina');
      assert.equal(migrated.get('SELECT member_id FROM sessions WHERE token_hash=?', 'hash')?.member_id, 'm1');
      migrated.run('INSERT INTO members VALUES (?,?,?,?,?,?,1)', 'm2', 'Administración', 'Administración', 'manager', 'a@example.invalid', passwordHash('1234'));
      assert.deepEqual(migrated.all('PRAGMA foreign_key_check'), []);
    } finally { migrated.close(); }
    const reopened = new Store(file); reopened.close(); // idempotent: a second start does not rebuild again
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('administración del barrio no gestiona usuarios, casas ni visitas', async () => {
  const { cookie: m, id } = await manager(), maria = await as('maria');
  assert.equal((await req('/visits', maria, 'POST', { guestName: 'Invitado', plate: '', startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(), requestKey: randomUUID() })).status, 201);
  for (const [path, method, body] of [['/admin/enrollment', 'GET'], ['/admin/registrations', 'GET'], ['/admin/invitations', 'POST', { name: 'X', house: '12', role: 'resident' }], ['/admin/members/demo-maria', 'PATCH', { active: false }], ['/admin/members/demo-maria/pin', 'POST', { pin: '1111' }], ['/admin/readiness', 'GET']] as const)
    assert.equal((await req(path, m, method, body)).status, 403, path);
  assert.deepEqual((await req('/visits', m)).body.items, [], 'no ve las visitas de los vecinos');
  const boot = (await req('/bootstrap', m)).body;
  assert.equal(boot.pendingVisits, 0); assert.deepEqual(boot.contacts, []);
  assert.equal((await req('/contacts', m, 'PUT', { ids: ['demo-maria'] })).status, 403);
  assert.equal((await req('/admin/members/' + id, await as('admin'), 'PATCH', { house: '12' })).status, 422, 'no pertenece a una casa');
});

test('administración del barrio recibe pánicos, puede activarlos y no envía alertas ni coordina ayuda', async () => {
  const { cookie: m, id } = await manager(), maria = await as('maria');
  const panic = await req('/incidents', maria, 'POST', { kind: 'panic', recipients: [], requestKey: randomUUID(), note: '' });
  assert.equal(panic.status, 201);
  assert.ok(pushedTo(panic.body.id).includes(id), 'recibe el pánico');
  assert.equal((await req(`/incidents/${panic.body.id}/claim`, m, 'POST')).status, 403);
  assert.equal((await req('/incidents', m, 'POST', { kind: 'alert', recipients: ['demo-maria'], requestKey: randomUUID(), note: '' })).status, 403);
  assert.equal((await req('/incidents', m, 'POST', { kind: 'panic', recipients: [], requestKey: randomUUID(), note: '' })).status, 201);
});

test('los tickets llegan a la administración del barrio y a administración, no a portería, y muestran solo la casa', async () => {
  const { cookie: m, id } = await manager(), maria = await as('maria'), porter = await as('porteria'), admin = await as('admin');
  const ticket = await req('/neighborhood-notices', maria, 'POST', notice('report'));
  assert.equal(ticket.status, 201);
  assert.deepEqual(pushedTo(ticket.body.id), ['demo-admin', id].sort());
  const seen = (await req('/neighborhood-notices?kind=report', m)).body.items[0];
  assert.equal(seen.author, 'Casa 12'); assert.equal(seen.authorId, null);
  assert.equal((await req(`/neighborhood-notices/${ticket.body.id}`, porter, 'PATCH', { status: 'doing' })).status, 403, 'portería no cambia tickets');
  assert.equal((await req(`/neighborhood-notices/${ticket.body.id}`, m, 'PATCH', { status: 'doing' })).status, 200);
  assert.ok(pushedTo(ticket.body.id).includes('demo-maria'), 'el vecino recibe el cambio de estado');
  assert.equal((await req(`/neighborhood-notices/${ticket.body.id}`, admin, 'PATCH', { status: 'resolved' })).status, 200);
});

test('avisos: administración del barrio y portería publican para todos; los mensajes de portería a una casa siguen privados', async () => {
  const { cookie: m } = await manager(), porter = await as('porteria');
  assert.equal((await req('/neighborhood-notices', m, 'POST', notice('community'))).status, 201);
  assert.equal((await req('/neighborhood-notices', porter, 'POST', notice('community'))).status, 201);
  assert.equal((await req('/neighborhood-notices', m, 'POST', notice('porter'))).status, 403);
  const house = await req('/neighborhood-notices', porter, 'POST', notice('porter'));
  assert.equal(house.status, 201);
  assert.deepEqual((await req('/neighborhood-notices?kind=porter', m)).body.items, []);
  assert.equal((await req(`/neighborhood-notices/${house.body.id}/read`, m, 'POST')).status, 404);
});

test('administración restablece el PIN sin cerrar las sesiones del vecino', async () => {
  const admin = await as('admin'), maria = await as('maria');
  assert.equal((await req('/admin/members/demo-maria/pin', admin, 'POST', { pin: '12a4' })).status, 422);
  assert.equal((await req('/admin/members/demo-maria/pin', maria, 'POST', { pin: '4321' })).status, 403);
  for (let i = 0; i < 5; i++) await req('/login', '', 'POST', { email: 'demo-maria@example.invalid', pin: '0000' });
  assert.equal((await req('/login', '', 'POST', { email: 'demo-maria@example.invalid', pin: '4321' })).status, 429, 'bloqueada por intentos');
  assert.equal((await req('/admin/members/demo-maria/pin', admin, 'POST', { pin: '4321' })).status, 200);
  assert.equal((await req('/login', '', 'POST', { email: 'demo-maria@example.invalid', pin: '4321' })).status, 200, 'el PIN nuevo funciona y quita el bloqueo');
  assert.equal((await req('/bootstrap', maria)).status, 200, 'su sesión anterior sigue activa');
});

test('borrar cuenta: solo sin historial, nunca administración, y el correo puede volver a inscribirse', async () => {
  const admin = await as('admin'), maria = await as('maria');
  assert.equal((await req('/admin/members/demo-clara', maria, 'DELETE')).status, 403);
  assert.equal((await req('/admin/members/demo-admin', admin, 'DELETE')).status, 422);
  assert.equal((await req('/incidents', maria, 'POST', { kind: 'panic', recipients: [], requestKey: randomUUID(), note: '' })).status, 201);
  assert.equal((await req('/admin/members/demo-maria', admin, 'DELETE')).status, 409, 'con historial se da de baja');
  const invite = await req('/admin/invitations', admin, 'POST', { name: 'Vecina de prueba', house: '18', role: 'resident' });
  const reg = await req('/register', '', 'POST', { token: invite.body.token, email: 'repetida@example.invalid', emailConfirmation: 'repetida@example.invalid', pin: '1357' });
  assert.equal(reg.status, 200);
  const id = String(store.get('SELECT id FROM members WHERE email=?', 'repetida@example.invalid')!.id);
  assert.equal((await req(`/admin/members/${id}`, admin, 'DELETE')).status, 200);
  assert.equal(store.get('SELECT id FROM members WHERE id=?', id), undefined);
  assert.equal((await req('/bootstrap', reg.cookie)).status, 401, 'su sesión deja de valer');
  const again = await req('/admin/invitations', admin, 'POST', { name: 'Vecina de prueba', house: '18', role: 'resident' });
  assert.equal((await req('/register', '', 'POST', { token: again.body.token, email: 'repetida@example.invalid', emailConfirmation: 'repetida@example.invalid', pin: '2468' })).status, 200, 'el mismo correo vuelve a inscribirse');
});

test('Novedades sin leer: cuenta los avisos para cada uno y baja al confirmar lectura', async () => {
  const { cookie: m } = await manager(), porter = await as('porteria'), maria = await as('maria'), martin = await as('martin');
  const unread = async (c: string) => (await req('/bootstrap', c)).body.unreadNotices;
  const house = await req('/neighborhood-notices', porter, 'POST', notice('porter'));
  assert.equal(house.status, 201);
  assert.equal(await unread(maria), 1, 'la casa 12 ve el paquete');
  assert.equal(await unread(martin), 0, 'otra casa no');
  assert.equal(await unread(m), 0, 'la administración del barrio no ve mensajes privados de una casa');
  assert.equal(await unread(porter), 0, 'quien lo envió no lo cuenta');
  await req(`/neighborhood-notices/${house.body.id}/read`, maria, 'POST');
  assert.equal(await unread(maria), 0);
  assert.equal((await req('/neighborhood-notices', maria, 'POST', notice('report'))).status, 201);
  assert.equal(await unread(m), 1, 'el problema reportado le cuenta a la administración del barrio');
});
