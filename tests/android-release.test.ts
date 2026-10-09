import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAndroidRelease, newerAndroidRelease } from '../shared/android-release';
const manifest = 'https://kunio83.github.io/MiBarrio/downloads/android.json';
const sample = { available: true, appId: 'app.mibarrio.mobile', versionCode: 101001, versionName: '0.2.10', sha256: 'a'.repeat(64), size: 5000000, publishedAt: '2026-10-09T12:00:00Z', url: 'mibarrio.apk', pushConfigured: false };
test('Android updates use only a newer build and resolve the Pages project path', () => {
  const release = parseAndroidRelease(sample, manifest);
  assert.equal(release.url, 'https://kunio83.github.io/MiBarrio/downloads/mibarrio.apk');
  assert.equal(newerAndroidRelease('101000', release), true);
  for (const installed of ['101001', '101002', 'unknown', '']) assert.equal(newerAndroidRelease(installed, release), false);
});
test('Android metadata rejects unsafe downloads, wrong package and invalid builds', () => {
  for (const url of ['https://evil.test/app.apk', 'javascript:alert(1)', '../other.apk', 'https://user:pass@kunio83.github.io/MiBarrio/downloads/app.apk', 'app.html']) assert.throws(() => parseAndroidRelease({ ...sample, url }, manifest));
  for (const change of [{ appId: 'other.app' }, { versionCode: 0 }, { versionCode: 2100000001 }, { versionCode: 1.5 }, { sha256: 'bad' }, { size: 20 }, { publishedAt: 'bad' }, { versionName: 'invalid' }]) assert.throws(() => parseAndroidRelease({ ...sample, ...change }, manifest));
  assert.throws(() => parseAndroidRelease(sample, manifest.replace('https:', 'http:')));
});
