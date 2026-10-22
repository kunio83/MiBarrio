import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';

test('diagnóstico de lanzamiento: solo administración y sin correos, tokens ni datos privados', async () => {
  const store = new Store(':memory:', true), server = createApp(store, { demo: true }).listen(0, '127.0.0.1');
  await new Promise<void>(done => server.once('listening', done));
  const address = server.address(); assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal((await fetch(origin + '/api/admin/readiness')).status, 401);
    for (const name of ['maria', 'porteria', 'admin']) {
      const login = await fetch(origin + '/api/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MiBarrio': '1' }, body: JSON.stringify({ id: `demo-${name}` }) });
      const response = await fetch(origin + '/api/admin/readiness', { headers: { Cookie: login.headers.get('set-cookie')!.split(';')[0] } });
      assert.equal(response.status, name === 'admin' ? 200 : 403);
      if (name === 'admin') {
        const report = await response.json(); assert.equal(report.sessionDays, 365); assert.equal(report.push.validDevices, 0); assert.equal(report.members.porters, 1);
        assert(!JSON.stringify(report).includes('password')); assert(!JSON.stringify(report).includes('@')); assert(!JSON.stringify(report).includes('María'));
      }
    }
  } finally { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); store.close(); }
});
