import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApp } from '../server/app.js';
import { Store } from '../server/store.js';
import type { Bootstrap, Incident, Siren } from '../shared/types.js';

let store: Store; let server: Server; let base: string;
type ResponseResult<T> = { status: number; body: T; cookie: string };
async function req<T = Record<string, unknown>>(path: string, cookie = '', method = 'GET', body?: unknown, headers: Record<string, string> = {}): Promise<ResponseResult<T>> {
  const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1', Cookie: cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() as T, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
}
async function as(id: string) { const r = await req('/api/demo-login', '', 'POST', { id: `demo-${id}` }); assert.equal(r.status, 200); return r.cookie; }
async function create(cookie: string, kind = 'alert', recipients = ['demo-martin'], requestKey = randomUUID()) {
  return req<Incident>('/api/incidents', cookie, 'POST', { kind, recipients, requestKey, note: 'Prueba de integración' });
}
function point(offset = 0) { return { lat: -34.9, lng: -58.6, accuracy: 12, measuredAt: new Date(Date.now() + offset).toISOString(), source: 'device' }; }
async function invite(admin: string, role = 'resident') {
  const r = await req<{ token: string }>('/api/admin/invitations', admin, 'POST', { name: 'Vecino real de prueba', house: '209', role });
  assert.equal(r.status, 201); return r.body.token;
}
beforeEach(async () => {
  store = new Store(':memory:', true);
  server = createApp(store, { demo: true }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  const address = server.address(); assert(address && typeof address !== 'string'); base = `http://127.0.0.1:${address.port}`;
});

test('un pánico activo antiguo sigue visible aunque existan más de cien avisos finalizados', async () => {
  const maria = await as('maria'), active = await create(maria, 'panic', []);
  store.run('UPDATE incidents SET created_at=? WHERE id=?', '2000-01-01T00:00:00.000Z', active.body.id);
  for (let index = 0; index < 140; index++) store.run("INSERT INTO incidents (id,creator_id,kind,status,note,created_at,updated_at,request_key,request_hash) VALUES (?,?,?,?,?,?,?,?,?)", randomUUID(), 'demo-maria', 'alert', 'resolved', 'Prueba de historial', new Date(Date.now() + index).toISOString(), new Date().toISOString(), randomUUID(), 'fixture');
  store.run("INSERT INTO incidents (id,creator_id,kind,status,note,created_at,updated_at,request_key,request_hash) VALUES (?,?,?,?,?,?,?,?,?)", randomUUID(), 'demo-clara', 'alert', 'open', 'Privado ajeno', new Date().toISOString(), new Date().toISOString(), randomUUID(), 'fixture');
  const result = await req<Bootstrap>('/api/bootstrap', maria);
  assert.equal(result.body.incidents.length, 101); assert.equal(result.body.incidents[0].id, active.body.id);
  assert(!result.body.incidents.some(i => i.note === 'Privado ajeno'));
});
afterEach(async () => { await new Promise<void>((r, reject) => { server.close(e => e ? reject(e) : r()); server.closeAllConnections(); }); store.close(); });

test('exige sesión y no cachea información de cuenta', async () => {
  assert.equal((await req('/api/bootstrap')).status, 401);
  const cookie = await as('maria'); const r = await fetch(`${base}/api/bootstrap`, { headers: { Cookie: cookie } });
  assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.status, 200);
});
test('privada: solo seleccionados, sin acceso implícito para portería o administración', async () => {
  const maria = await as('maria'); const martin = await as('martin'); const porter = await as('porteria'); const admin = await as('admin'); const clara = await as('clara');
  const { body: i } = await create(maria);
  assert.equal((await req(`/api/incidents/${i.id}`, martin)).status, 200);
  for (const c of [porter, admin, clara]) {
    assert.equal((await req(`/api/incidents/${i.id}`, c)).status, 404);
    assert.equal((await req<Bootstrap>('/api/bootstrap', c)).body.incidents.length, 0);
    assert.equal((await req(`/api/incidents/${i.id}/ack`, c, 'POST')).status, 404);
  }
  assert.deepEqual(store.all('SELECT recipient_id FROM outbox').map(r => r.recipient_id), ['demo-martin']);
});
test('portería recibe una alerta únicamente al ser seleccionada y solo confirma lectura', async () => {
  const m = await as('maria'); const p = await as('porteria'); const { body: i } = await create(m, 'alert', ['demo-porteria']);
  assert.equal((await req(`/api/incidents/${i.id}/ack`, p, 'POST')).status, 200);
  assert.equal((await req(`/api/incidents/${i.id}/claim`, p, 'POST')).status, 403);
});
test('pánico toma destinatarios del padrón, sin esperar ubicación', async () => {
  const m = await as('maria'); const { body: i, status } = await create(m, 'panic', ['demo-martin']);
  assert.equal(status, 201); assert.equal(i.recipients.length, 4); assert.equal(i.position, null);
  assert(i.recipients.some(r => r.id === 'demo-porteria'));
  assert.equal(store.get('SELECT COUNT(*) AS n FROM outbox')?.n, 4);
});
test('portería no tiene círculo; sus alertas van a todo el padrón aunque mande un contacto', async () => {
  const p = await as('porteria');
  assert.equal((await req('/api/contacts', p, 'PUT', { ids: ['demo-maria'] })).status, 403);
  for (const ids of [[], ['demo-maria']]) {
    const r = await create(p, 'alert', ids);
    assert.equal(r.status, 201); assert.equal(r.body.audience, 'community');
    assert.equal(r.body.recipients.length, 4); assert.equal(r.body.kind, 'alert');
    assert(!r.body.recipients.some(m => m.id === 'demo-porteria'));
  }
  assert.deepEqual((await req<Bootstrap>('/api/bootstrap', p)).body.contacts, []);
});
test('solo administración carga casas, la importación es atómica y no crea vecinos', async () => {
  const a = await as('admin'), p = await as('porteria'), m = await as('maria');
  const houses = [{ code: '12', label: 'Casa 12', lat: -34.9, lng: -58.6 }, { code: '200', label: 'Lote 200', lat: null, lng: null }];
  for (const cookie of [p, m]) assert.equal((await req('/api/admin/houses/import', cookie, 'POST', { houses })).status, 403);
  assert.equal((await req('/api/admin/houses/import', a, 'POST', { houses })).status, 201);
  assert.equal(store.members().length, 5); assert.equal(store.houses().length, 2);
  assert.equal((await req('/api/admin/houses/import', a, 'POST', { houses: [{ ...houses[0], code: '201' }, houses[0]] })).status, 409);
  assert.equal(store.houses().length, 2);
  assert.equal((await req('/api/admin/houses/import', a, 'POST', { houses: [{ ...houses[0], code: '202', lat: 91 }] })).status, 422);
  assert.equal((await req('/api/admin/houses/12', a, 'PUT', { ...houses[0], label: 'Casa corregida' })).status, 200);
  const b = (await req<Bootstrap>('/api/bootstrap', m)).body;
  assert.equal(b.houses.find(h => h.code === '12')?.label, 'Casa corregida');
  assert.equal((await req('/api/admin/neighborhood', a, 'PUT', { name: 'Mi barrio real', location: 'Spegazzini' })).status, 200);
  assert.equal((await req<Bootstrap>('/api/bootstrap', p)).body.config.name, 'Mi barrio real');
});
test('marcado conjunto exige administrador y guarda todas las ubicaciones o ninguna', async () => {
  const a = await as('admin'), m = await as('maria'), p = await as('porteria');
  const houses = ['1', '2'].map(code => ({ code, label: `Casa ${code}`, lat: null, lng: null }));
  await req('/api/admin/houses/import', a, 'POST', { houses });
  const locations = [{ code: '1', lat: -34.9, lng: -58.6 }, { code: '2', lat: -34.91, lng: -58.61 }];
  for (const cookie of [m, p]) assert.equal((await req('/api/admin/house-locations', cookie, 'PUT', { locations })).status, 403);
  assert.equal((await req('/api/admin/house-locations', a, 'PUT', { locations: [locations[0], { ...locations[1], code: 'missing' }] })).status, 404);
  assert(store.houses().every(h => h.lat === null));
  assert.equal((await req('/api/admin/house-locations', a, 'PUT', { locations: [locations[0], locations[0]] })).status, 422);
  assert.equal((await req('/api/admin/house-locations', a, 'PUT', { locations: [{ ...locations[0], lat: 91 }] })).status, 422);
  assert.equal((await req('/api/admin/house-locations', a, 'PUT', { locations })).status, 200);
  assert.deepEqual(store.houses(), houses.map((h, i) => ({ ...h, ...locations[i] })));
  assert.equal(store.members().length, 5);
});
test('invitaciones vinculan residentes a una casa existente y permiten varias cuentas por casa', async () => {
  const a = await as('admin');
  await req('/api/admin/houses/import', a, 'POST', { houses: [{ code: '12', label: 'Casa 12', lat: null, lng: null }] });
  assert.equal((await req('/api/admin/invitations', a, 'POST', { name: 'Nuevo', house: '209', role: 'resident' })).status, 422);
  for (const name of ['Uno', 'Dos']) assert.equal((await req('/api/admin/invitations', a, 'POST', { name, house: '12', role: 'resident' })).status, 201);
  assert.equal((await req('/api/admin/invitations', a, 'POST', { name: 'Portería', house: 'Acceso', role: 'porter' })).status, 201);
});
test('guarda centro y cantidad de casas, conserva esos campos al editar solo el nombre', async () => {
  const a = await as('admin'), m = await as('maria');
  const data = { name: 'Barrio', location: 'Spegazzini', expectedHouses: 33, mapCenter: { lat: -34.927686, lng: -58.607191 } };
  assert.equal((await req('/api/admin/neighborhood', m, 'PUT', data)).status, 403);
  assert.equal((await req('/api/admin/neighborhood', a, 'PUT', data)).status, 200);
  await req('/api/admin/neighborhood', a, 'PUT', { name: 'Nombre corregido', location: 'Spegazzini' });
  const b = (await req<Bootstrap>('/api/bootstrap', m)).body;
  assert.equal(b.config.expectedHouses, 33); assert.deepEqual(b.config.mapCenter, data.mapCenter);
  assert.equal(store.houses().length, 0); // The reference center never creates houses or pretends to locate them.
  assert.equal((await req('/api/admin/neighborhood', a, 'PUT', { ...data, mapCenter: { lat: 91, lng: 0 } })).status, 422);
});
test('no acepta privadas vacías, auto destinatario ni miembro inexistente', async () => {
  const m = await as('maria');
  for (const ids of [[], ['demo-maria'], ['missing']]) assert.equal((await create(m, 'alert', ids)).status, 422);
});
test('reintentos conservan un incidente y su distribución', async () => {
  const m = await as('maria'); const key = randomUUID(); const first = await create(m, 'alert', ['demo-martin'], key); const second = await create(m, 'alert', ['demo-martin'], key);
  assert.equal(second.status, 200); assert.equal(first.body.id, second.body.id);
  assert.equal(store.get('SELECT COUNT(*) AS n FROM incidents')?.n, 1); assert.equal(store.get('SELECT COUNT(*) AS n FROM outbox')?.n, 1);
  assert.equal((await create(m, 'panic', [], key)).status, 409);
});
test('destinatarios congelados: editar contactos no amplía una privada ya emitida', async () => {
  const m = await as('maria'); const { body: i } = await create(m);
  await req('/api/contacts', m, 'PUT', { ids: ['demo-clara'] });
  const current = (await req<Incident>(`/api/incidents/${i.id}`, m)).body;
  assert.deepEqual(current.recipients.map(r => r.id), ['demo-martin']);
});
test('toma concurrente tiene un responsable; otro vecino no resuelve', async () => {
  const m = await as('maria'); const a = await as('martin'); const b = await as('clara'); const { body: i } = await create(m, 'panic');
  const responses = await Promise.all([req(`/api/incidents/${i.id}/claim`, a, 'POST'), req(`/api/incidents/${i.id}/claim`, b, 'POST')]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const current = store.incident(i.id); const loser = current.claimedBy?.id === 'demo-martin' ? b : a;
  assert.equal((await req(`/api/incidents/${i.id}/resolve`, loser, 'POST')).status, 403);
  assert.equal((await req(`/api/incidents/${i.id}/cancel`, loser, 'POST')).status, 403);
});
test('acuses repetidos no duplican eventos', async () => {
  const m = await as('maria'); const r = await as('martin'); const { body: i } = await create(m);
  await req(`/api/incidents/${i.id}/ack`, r, 'POST'); await req(`/api/incidents/${i.id}/ack`, r, 'POST');
  assert.equal(store.incident(i.id).events.filter(e => e.action === 'acknowledged').length, 1);
});
test('seguimiento requiere consentimiento y pertenencia; solo emisor sube puntos', async () => {
  const m = await as('maria'); const a = await as('martin'); const b = await as('clara'); const { body: i } = await create(m);
  assert.equal((await req(`/api/incidents/${i.id}/tracking`, m, 'POST', { consent: false })).status, 422);
  assert.equal((await req(`/api/incidents/${i.id}/tracking`, m, 'POST', { consent: true })).status, 200);
  assert.equal((await req(`/api/incidents/${i.id}/tracking/points`, a, 'POST', point())).status, 403);
  assert.equal((await req(`/api/incidents/${i.id}/tracking/points`, b, 'POST', point())).status, 404);
  assert.equal((await req(`/api/incidents/${i.id}/tracking/points`, m, 'POST', point())).status, 200);
  assert.equal((await req<Incident>(`/api/incidents/${i.id}`, a)).body.position?.lat, -34.9);
});
test('vencimiento servidor corta muestras sin depender del reloj del teléfono', async () => {
  const m = await as('maria'); const { body: i } = await create(m);
  await req(`/api/incidents/${i.id}/tracking`, m, 'POST', { consent: true });
  store.run('UPDATE tracking SET expires_at=? WHERE incident_id=?', new Date(Date.now() - 1000).toISOString(), i.id);
  assert.equal((await req(`/api/incidents/${i.id}/tracking/points`, m, 'POST', point())).status, 410);
  assert.equal((await req(`/api/incidents/${i.id}/tracking`, m, 'POST', { consent: true })).status, 409);
});
test('detener seguimiento oculta el último punto en vivo y rechaza nuevos', async () => {
  const m = await as('maria'); const r = await as('martin'); const { body: i } = await create(m);
  await req(`/api/incidents/${i.id}/tracking`, m, 'POST', { consent: true });
  await req(`/api/incidents/${i.id}/tracking/points`, m, 'POST', point());
  await req(`/api/incidents/${i.id}/tracking/stop`, m, 'POST');
  assert.equal((await req(`/api/incidents/${i.id}/tracking/points`, m, 'POST', point())).status, 410);
  assert.equal((await req<Incident>(`/api/incidents/${i.id}`, r)).body.position, null);
});
test('cancelar conserva registro y detiene seguimiento', async () => {
  const m = await as('maria'); const { body: i } = await create(m);
  await req(`/api/incidents/${i.id}/tracking`, m, 'POST', { consent: true });
  const closed = await req<Incident>(`/api/incidents/${i.id}/cancel`, m, 'POST');
  assert.equal(closed.body.status, 'cancelled'); assert(closed.body.tracking?.stoppedAt);
  assert.equal((await req(`/api/incidents/${i.id}/position`, m, 'POST', point())).status, 409);
});
test('rechaza coordenadas antiguas o inválidas', async () => {
  const m = await as('maria'); const { body: i } = await create(m);
  assert.equal((await req(`/api/incidents/${i.id}/position`, m, 'POST', point(-180000))).status, 422);
  assert.equal((await req(`/api/incidents/${i.id}/position`, m, 'POST', { ...point(), lat: 100 })).status, 422);
});
test('sirenas no verificadas, opt-in propio y sin comandos físicos', async () => {
  const m = await as('maria'); const a = await as('martin');
  const { body: sirens } = await req<Siren[]>('/api/sirens', m, 'POST', { label: 'Casa 12', model: 'Modelo a validar' }); const id = sirens[0]!.id;
  assert.equal(sirens[0]!.communityOptIn, false); assert.equal(sirens[0]!.status, 'unverified');
  assert.equal((await req(`/api/sirens/${id}`, a, 'PATCH', { communityOptIn: true })).status, 404);
  assert.equal((await req(`/api/sirens/${id}`, a, 'DELETE')).status, 404);
  assert.equal((await req<Siren[]>(`/api/sirens/${id}`, m, 'PATCH', { communityOptIn: true })).body[0]!.communityOptIn, true);
  await create(m, 'panic'); assert.equal(store.get('SELECT COUNT(*) AS n FROM outbox')?.n, 4);
});
test('invitación crea cuenta con PIN de cuatro dígitos y es de un solo uso', async () => {
  const a = await as('admin'); const token = await invite(a);
  const registration = { token, email: 'nuevo@example.com', emailConfirmation: ' NUEVO@example.com ', pin: '4287' };
  assert.equal((await req('/api/register', '', 'POST', { ...registration, pin: '123' })).status, 422);
  assert.equal((await req('/api/register', '', 'POST', { ...registration, emailConfirmation: 'otro@example.com' })).status, 422);
  assert.equal((await req('/api/register', '', 'POST', { token, email: registration.email, pin: registration.pin })).status, 422);
  const created = await req('/api/register', '', 'POST', registration); assert.equal(created.status, 200);
  assert.equal((await req('/api/register', '', 'POST', registration)).status, 404);
  assert.equal((await req('/api/login', '', 'POST', { email: 'NUEVO@example.com', pin: '4287' })).status, 200);
});
test('cinco PIN incorrectos bloquean la cuenta temporalmente en la base', async () => {
  const a = await as('admin'); const token = await invite(a);
  await req('/api/register', '', 'POST', { token, email: 'lock@example.com', emailConfirmation: 'lock@example.com', pin: '9631' });
  for (let i = 0; i < 5; i++) assert.equal((await req('/api/login', '', 'POST', { email: 'lock@example.com', pin: '0000' })).status, 401);
  assert.equal((await req('/api/login', '', 'POST', { email: 'lock@example.com', pin: '9631' })).status, 429);
  assert.equal(store.get('SELECT failed FROM login_limits')?.failed, 5);
  store.run('UPDATE login_limits SET reset_at=0,blocked_until=0');
  assert.equal((await req('/api/login', '', 'POST', { email: 'lock@example.com', pin: '9631' })).status, 200);
});
test('baja revoca sesión, contactos y nuevas distribuciones', async () => {
  const a = await as('admin'); const m = await as('maria'); const r = await as('martin'); const { body: i } = await create(m);
  assert.equal((await req('/api/admin/members/demo-martin', a, 'PATCH', { active: false })).status, 200);
  assert.equal((await req(`/api/incidents/${i.id}`, r)).status, 401);
  assert(!((await req<Bootstrap>('/api/bootstrap', m)).body.contacts.includes('demo-martin')));
  assert.equal((await create(m, 'panic')).body.recipients.length, 3);
});
test('vecino no administra padrón; CSRF y origen ajeno se rechazan', async () => {
  const m = await as('maria');
  assert.equal((await req('/api/admin/invitations', m, 'POST', { name: 'X', house: '1' })).status, 403);
  assert.equal((await req('/api/contacts', m, 'PUT', { ids: [] }, { 'X-MiBarrio': '' })).status, 403);
  assert.equal((await req('/api/contacts', m, 'PUT', { ids: [] }, { Origin: 'https://otro.example' })).status, 403);
});
test('modo normal no habilita identidades ficticias ni bypass de login', async () => {
  const normal = createApp(store).listen(0, '127.0.0.1'); await new Promise<void>(r => normal.once('listening', r));
  const address = normal.address(); assert(address && typeof address !== 'string');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/demo-login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1' }, body: JSON.stringify({ id: 'demo-admin' }) });
    assert.equal(response.status, 404);
  } finally { await new Promise<void>(r => { normal.close(() => r()); normal.closeAllConnections(); }); }
});
test('datos de archivo persisten al reabrir la base y sesiones guardan hash', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mibarrio-test-'));
  let db: Store | null = null;
  try {
    db = new Store(join(directory, 'test.sqlite'), true); const token = db.createSession('demo-maria');
    assert.notEqual(db.get('SELECT token_hash FROM sessions')?.token_hash, token);
    db.close(); db = new Store(join(directory, 'test.sqlite'));
    assert.equal(db.session(token)?.id, 'demo-maria'); assert.equal(db.members().length, 5);
  } finally {
    db?.close();
    assert(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    rmSync(directory, { recursive: true, force: true });
  }
});
test('bootstrap crea un administrador real, guarda PIN hasheado y no sobrescribe cuentas', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mibarrio-bootstrap-'));
  let db: Store | null = null;
  try {
    const env = { ...process.env, DATA_DIR: directory, ADMIN_EMAIL: 'admin@example.com', ADMIN_PIN: '8072', ADMIN_NAME: 'Comisión real' };
    const output = execFileSync(process.execPath, ['--import', 'tsx', 'server/bootstrap.ts'], { env, encoding: 'utf8' });
    assert(!output.includes('8072'));
    db = new Store(join(directory, 'mibarrio.sqlite'));
    const member = db.members()[0]!; assert.equal(member.role, 'admin'); assert.equal(member.name, 'Comisión real');
    assert.notEqual(db.get('SELECT password_hash FROM members')?.password_hash, '8072');
    db.close(); db = null;
    assert.throws(() => execFileSync(process.execPath, ['--import', 'tsx', 'server/bootstrap.ts'], { env, stdio: 'pipe' }));
  } finally {
    db?.close(); assert(resolve(directory).startsWith(resolve(tmpdir()) + sep)); rmSync(directory, { recursive: true, force: true });
  }
});
test('backup produce una base íntegra aun con datos persistentes en WAL', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mibarrio-backup-'));
  let db: Store | null = null; let copy: Store | null = null;
  try {
    db = new Store(join(directory, 'mibarrio.sqlite'), true);
    const token = db.createSession('demo-maria');
    const destination = join(directory, 'backups');
    execFileSync(process.execPath, ['--import', 'tsx', 'server/backup.ts'], { env: { ...process.env, DATA_DIR: directory, BACKUP_DIR: destination }, stdio: 'pipe' });
    const file = readdirSync(destination).find(f => f.endsWith('.sqlite')); assert(file);
    copy = new Store(join(destination, file));
    assert.equal(copy.session(token)?.id, 'demo-maria'); assert.equal(copy.members().length, 5);
    assert.equal(copy.get('PRAGMA integrity_check')?.integrity_check, 'ok');
  } finally {
    copy?.close(); db?.close(); assert(resolve(directory).startsWith(resolve(tmpdir()) + sep)); rmSync(directory, { recursive: true, force: true });
  }
});
