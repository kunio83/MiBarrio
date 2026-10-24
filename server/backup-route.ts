import type { Express } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, now } from './store.js';

// Off-site backups: Railway Hobby has no volume backups, so a scheduled job on the owner's VPS downloads a
// consistent copy of the database every night. The route is disabled unless BACKUP_TOKEN is set, accepts only
// that dedicated bearer token (never a session), and allows one copy every 10 minutes.
export const BACKUP_INTERVAL_MS = 10 * 60000;
export function registerBackup(app: Express, store: Store, token: string | undefined) {
  store.db.exec('CREATE TABLE IF NOT EXISTS backup_log (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, bytes INTEGER NOT NULL)');
  let lastServed = 0;
  const expected = token ? createHash('sha256').update(token).digest() : null;
  app.get('/api/backup', (req, res) => {
    if (!expected) { res.status(404).json({ error: 'No disponible.' }); return; }
    const header = req.get('Authorization') ?? '', given = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!given || !timingSafeEqual(createHash('sha256').update(given).digest(), expected)) { res.status(401).json({ error: 'No autorizado.' }); return; }
    if (Date.now() - lastServed < BACKUP_INTERVAL_MS) { res.status(429).json({ error: 'Esperá unos minutos antes de otra copia.' }); return; }
    lastServed = Date.now();
    const dir = mkdtempSync(join(tmpdir(), 'mibarrio-backup-')), file = join(dir, 'mibarrio.sqlite');
    try {
      store.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      const bytes = readFileSync(file);
      store.run('INSERT INTO backup_log (created_at,bytes) VALUES (?,?)', now(), bytes.length);
      store.run('DELETE FROM backup_log WHERE id NOT IN (SELECT id FROM backup_log ORDER BY id DESC LIMIT 60)');
      res.set({ 'Content-Type': 'application/vnd.sqlite3', 'Content-Disposition': 'attachment; filename="mibarrio.sqlite"' }).send(bytes);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
export function lastBackup(store: Store) {
  const row = store.get('SELECT created_at,bytes FROM backup_log ORDER BY id DESC LIMIT 1');
  return row ? { at: String(row.created_at), bytes: Number(row.bytes) } : null;
}
