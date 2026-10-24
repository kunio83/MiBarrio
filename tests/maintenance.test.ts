import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';
import { Store } from '../server/store.js';
import { resetActivity } from '../server/maintenance.js';

test('la limpieza previa al lanzamiento borra la actividad de prueba y conserva cuentas, casas y sesiones', async () => {
  const store = new Store(':memory:', true); store.run("INSERT INTO houses VALUES ('12','Casa 12',NULL,NULL)");
  const server: Server = createApp(store, { demo: true }).listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  const a = server.address(); assert(a && typeof a !== 'string');
  const req = async (path: string, cookie = '', body?: unknown) => fetch(`http://127.0.0.1:${a.port}/api${path}`, { method: body ? 'POST' : 'GET', headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-MiBarrio': '1' }, body: body ? JSON.stringify(body) : undefined });
  try {
    const maria = (await req('/demo-login', '', { id: 'demo-maria' })).headers.get('set-cookie')!.split(';')[0];
    const admin = (await req('/demo-login', '', { id: 'demo-admin' })).headers.get('set-cookie')!.split(';')[0];
    assert.equal((await req('/incidents', maria, { kind: 'panic', recipients: [], requestKey: randomUUID(), note: 'prueba' })).status, 201);
    assert.equal((await req('/visits', maria, { guestName: 'Invitado', plate: '', startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(), requestKey: randomUUID() })).status, 201);
    assert.equal((await req('/admin/invitations', admin, { name: 'Portería', house: 'Portería', role: 'porter' })).status, 201);
    store.run('INSERT INTO sirens (id,owner_id,label,model,community_opt_in,created_at) VALUES (?,?,?,?,0,?)', randomUUID(), 'demo-maria', 'Sirena', 'Modelo', new Date().toISOString());
    const members = store.all('SELECT id FROM members').length, sessions = store.all('SELECT token_hash FROM sessions').length;
    const removed = resetActivity(store, '2026-10-launch');
    assert.ok(removed && removed.incidents === 1 && removed.visits === 1 && removed.invitations === 1 && removed.sirens === 1);
    for (const table of ['incidents', 'participants', 'incident_events', 'visits', 'invitations', 'sirens', 'push_events']) assert.equal(store.all(`SELECT * FROM ${table}`).length, 0, table);
    assert.equal(store.all('SELECT id FROM members').length, members); assert.equal(store.all('SELECT token_hash FROM sessions').length, sessions);
    assert.equal(store.all('SELECT code FROM houses').length, 1); assert.ok(store.get("SELECT value FROM app_secrets WHERE name='visit_pass'"), 'conserva la clave de QR');
    assert.equal((await req('/bootstrap', maria)).status, 200, 'la sesión sigue activa');
    assert.equal(resetActivity(store, '2026-10-launch'), null, 'la misma etiqueta no se ejecuta dos veces');
    assert.equal(resetActivity(store, undefined), null, 'sin variable no hace nada');
  } finally { await new Promise<void>(r => { server.close(() => r()); server.closeAllConnections(); }); store.close(); }
});
