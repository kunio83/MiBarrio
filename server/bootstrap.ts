import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { passwordHash, Store } from './store.js';

const dataDir = resolve(process.env.DATA_DIR ?? 'data');
const input = z.object({
  email: z.string().email().transform(v => v.toLowerCase()), pin: z.string().regex(/^\d{4}$/),
  name: z.string().trim().min(1).max(100),
}).safeParse({ email: process.env.ADMIN_EMAIL, pin: process.env.ADMIN_PIN, name: process.env.ADMIN_NAME ?? 'Administración' });
if (!input.success) {
  console.error('Definí ADMIN_EMAIL, ADMIN_PIN (4 números) y opcionalmente ADMIN_NAME antes de ejecutar setup:admin.');
  process.exit(1);
}
mkdirSync(dataDir, { recursive: true });
const store = new Store(resolve(dataDir, 'mibarrio.sqlite'));
try {
  if (store.get("SELECT id FROM members WHERE role='admin' AND active=1 LIMIT 1")) throw new Error('Ya existe una cuenta administradora. El bootstrap no modifica cuentas existentes.');
  const id = randomUUID();
  store.transaction(() => {
    store.run('INSERT INTO members VALUES (?,?,?,?,?,?,1)', id, input.data.name, 'Comisión', 'admin', input.data.email, passwordHash(input.data.pin));
    store.audit(id, 'administrator_bootstrapped', id);
  });
  console.log('Cuenta administradora creada. El PIN no se imprime ni se guarda en texto plano.');
} finally { store.close(); }
