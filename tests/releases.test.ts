import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerReleases } from '../server/releases.js';

test('descarga APK requiere publicación íntegra y autorizada; versiones anteriores no reemplazan una actualización', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mibarrio-release-test-'));
  const app = express(); registerReleases(app, directory, 'test-private-upload-token');
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  const address = server.address(); assert(address && typeof address !== 'string'); const base = `http://127.0.0.1:${address.port}`;
  // Synthetic ZIP header only in isolated test storage, never in public/downloads.
  const apk = Buffer.concat([Buffer.from('PK'), randomBytes(100000)]);
  const hash = createHash('sha256').update(apk).digest('hex');
  const upload = (token: string, checksum: string, code = 2, body = apk) => fetch(`${base}/api/releases/android`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/vnd.android.package-archive', 'X-Version-Code': String(code), 'X-Version-Name': '0.1.2', 'X-APK-SHA256': checksum }, body });
  try {
    assert.deepEqual(await (await fetch(`${base}/api/releases/android`)).json(), { available: false });
    assert.equal((await fetch(`${base}/downloads/mibarrio.apk`)).status, 404);
    assert.equal((await upload('wrong', hash)).status, 401);
    assert.equal((await upload('test-private-upload-token', 'bad')).status, 422);
    assert.equal((await upload('test-private-upload-token', hash)).status, 201);
    assert.equal((await upload('test-private-upload-token', hash)).status, 201);
    assert.equal((await upload('test-private-upload-token', hash, 1)).status, 409);
    const download = await fetch(`${base}/downloads/mibarrio.apk`); assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), apk);
    const other = Buffer.from(apk); other[100] ^= 1;
    assert.equal((await upload('test-private-upload-token', createHash('sha256').update(other).digest('hex'), 1, other)).status, 409);
    assert.equal((await (await fetch(`${base}/api/releases/android`)).json()).sha256, hash);
  } finally { await new Promise<void>(r => { server.close(() => r()); server.closeAllConnections(); }); rmSync(directory, { recursive: true }); }
});
