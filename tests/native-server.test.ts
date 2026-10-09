import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeServer } from '../src/native-server';
test('Android requires an explicit HTTPS server origin', () => {
  assert.equal(nativeServer('https://barrio.example.com/'), 'https://barrio.example.com');
  for (const value of [undefined, '', 'http://localhost:3001', 'https://user:secret@example.com', 'https://example.com/api', 'https://example.com/?token=secret', 'https://example.com/#fragment']) {
    assert.throws(() => nativeServer(value));
  }
});
