import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = resolve(process.env.DATA_DIR ?? 'data');
const destinationDir = resolve(process.env.BACKUP_DIR ?? 'data/backups');
mkdirSync(destinationDir, { recursive: true });
const file = resolve(destinationDir, `mibarrio-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
const db = new DatabaseSync(resolve(dataDir, 'mibarrio.sqlite'), { readOnly: true });
try {
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  console.log('Backup consistente creado:', file);
} finally { db.close(); }
