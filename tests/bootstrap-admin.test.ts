import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, passwordMatches } from '../server/store.js';
import { bootstrapAdmin } from '../server/bootstrap-admin.js';

test('bootstrap de primer arranque no modifica el administrador ni su PIN en despliegues posteriores', () => {
  const store = new Store(':memory:');
  try {
    assert.throws(() => bootstrapAdmin(store, { email: 'admin@example.com', pin: 'bad', name: 'Admin' }));
    assert.equal(store.members().length, 0);
    assert.equal(bootstrapAdmin(store, { email: 'ADMIN@example.com', pin: '4892', name: 'Administración' }), true);
    assert.equal(bootstrapAdmin(store, { email: 'another@example.com', pin: '8021', name: 'Otro' }), false);
    const members = store.all('SELECT * FROM members'); assert.equal(members.length, 1);
    assert.equal(members[0].email, 'admin@example.com');
    assert(passwordMatches('4892', String(members[0].password_hash)));
    assert(!passwordMatches('8021', String(members[0].password_hash)));
  } finally { store.close(); }
});
