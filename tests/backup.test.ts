import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Server } from 'node:http';
import { createApp } from '../server/app.js';
import { Store } from '../server/store.js';

async function serve(backupToken?: string) {
  const store = new Store(':memory:', true);
  store.run("INSERT INTO houses VALUES ('12','Casa 12',NULL,NULL)");
  const server: Server = createApp(store, { demo: true, backupToken }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r)); const a = server.address(); assert(a && typeof a !== 'string');
  const base = `http://127.0.0.1:${a.port}/api`;
  const close = async () => { await new Promise<void>(r => { server.close(() => r()); server.closeAllConnections(); }); store.close(); };
  return { store, base, close };
}

test('backup: deshabilitado sin llave y nunca accesible con una sesión', async () => {
  const s = await serve();
  try {
    assert.equal((await fetch(s.base + '/backup')).status, 404);
    const admin = (await fetch(s.base + '/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1' }, body: JSON.stringify({ id: 'demo-admin' }) })).headers.get('set-cookie')!.split(';')[0];
    assert.equal((await fetch(s.base + '/backup', { headers: { Cookie: admin } })).status, 404);
  } finally { await s.close(); }
});

test('backup: con la llave correcta entrega una base SQLite completa, una vez cada 10 minutos', async () => {
  const token = 'llave-de-backup-de-prueba-0123456789abcdef', s = await serve(token);
  try {
    assert.equal((await fetch(s.base + '/backup')).status, 401);
    assert.equal((await fetch(s.base + '/backup', { headers: { Authorization: 'Bearer otra-llave' } })).status, 401);
    const ok = await fetch(s.base + '/backup', { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(ok.status, 200);
    const bytes = Buffer.from(await ok.arrayBuffer());
    assert.equal(bytes.subarray(0, 15).toString(), 'SQLite format 3');
    const dir = mkdtempSync(join(tmpdir(), 'mibarrio-restore-')), file = join(dir, 'copia.sqlite');
    try {
      writeFileSync(file, bytes);
      const copy = new DatabaseSync(file, { readOnly: true });
      assert.equal(copy.prepare('SELECT label FROM houses WHERE code=?').get('12')?.label, 'Casa 12');
      assert.ok(Number(copy.prepare('SELECT COUNT(*) n FROM members').get()?.n) > 0, 'incluye las cuentas');
      copy.close();
    } finally { rmSync(dir, { recursive: true, force: true }); }
    assert.equal((await fetch(s.base + '/backup', { headers: { Authorization: `Bearer ${token}` } })).status, 429);
    const last = s.store.get('SELECT bytes FROM backup_log ORDER BY id DESC LIMIT 1');
    assert.equal(Number(last?.bytes), bytes.length, 'queda registrada para el diagnóstico');
  } finally { await s.close(); }
});
