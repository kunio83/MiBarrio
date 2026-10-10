import test from 'node:test';
import assert from 'node:assert/strict';
import { memberAppPath } from '../shared/app-links.js';
import { visitLink } from '../shared/visits.js';
import { androidAssetLinks } from '../server/android-app-links.js';

test('enlaces Android: solo acepta pases y pantallas conocidas del servidor HTTPS propio', () => {
  const origin = 'https://mibarrio-api-production.up.railway.app', token = 'a'.repeat(43);
  assert.equal(memberAppPath(visitLink(token, origin), origin), `/app#pase=${token}`);
  assert.equal(memberAppPath(origin + '/app?section=visits', origin), '/app?section=visits');
  assert.equal(memberAppPath(origin + '/app?section=notifications', origin), '/app?section=notifications');
  const id = '00000000-0000-0000-0000-000000000001';
  assert.equal(memberAppPath(origin + `/app?incident=${id}`, origin), `/app?incident=${id}`);
  for (const bad of ['javascript:alert(1)', 'https://example.com/app', origin + '/admin', origin + '/app?redirect=https://example.com', origin + '/app?section=visits&section=notifications', origin + '/app#pase=123', origin.replace('https:', 'http:') + '/app']) assert.equal(memberAppPath(bad, origin), null);
  assert.equal(androidAssetLinks[0].target.package_name, 'app.mibarrio.mobile');
  assert.match(androidAssetLinks[0].target.sha256_cert_fingerprints[0], /^([A-F0-9]{2}:){31}[A-F0-9]{2}$/);
});
