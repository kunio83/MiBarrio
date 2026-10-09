import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Store } from './store.js';
import { bootstrapAdmin } from './bootstrap-admin.js';

const dataDir = resolve(process.env.DATA_DIR ?? 'data');
mkdirSync(dataDir, { recursive: true });
const store = new Store(resolve(dataDir, 'mibarrio.sqlite'));
try {
  if (!bootstrapAdmin(store, { email: process.env.ADMIN_EMAIL, pin: process.env.ADMIN_PIN, name: process.env.ADMIN_NAME ?? 'Administración' })) throw new Error('Ya existe una cuenta administradora. El bootstrap no modifica cuentas existentes.');
  console.log('Cuenta administradora creada. El PIN no se imprime ni se guarda en texto plano.');
} finally { store.close(); }
