import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { passwordHash, Store } from './store.js';

export function bootstrapAdmin(store: Store, credentials: unknown): boolean {
  const result = z.object({ email: z.string().email().transform(v => v.toLowerCase()), pin: z.string().regex(/^\d{4}$/), name: z.string().trim().min(1).max(100) }).safeParse(credentials);
  if (!result.success) throw new Error('Definí ADMIN_EMAIL, ADMIN_PIN (4 números) y ADMIN_NAME válidos.');
  if (store.get("SELECT id FROM members WHERE role='admin' AND active=1 LIMIT 1")) return false;
  const id = randomUUID(), input = result.data;
  store.transaction(() => {
    store.run('INSERT INTO members VALUES (?,?,?,?,?,?,1)', id, input.name, 'Comisión', 'admin', input.email, passwordHash(input.pin));
    store.audit(id, 'administrator_bootstrapped', id);
  });
  return true;
}
