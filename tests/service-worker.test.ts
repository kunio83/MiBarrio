import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('worker muestra push únicamente para la cuenta vigente y evita abrir enlaces externos', async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  let identity = 'neighbor', shown = 0, opened = '';
  const self = { addEventListener: (name: string, fn: (event: unknown) => void) => { handlers[name] = fn; }, location: { origin: 'https://barrio.test' }, registration: { showNotification: async () => { shown++; } }, clients: { matchAll: async () => [], openWindow: async (url: string) => { opened = url; } } };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, URL, fetch: async () => ({ ok: Boolean(identity), json: async () => ({ id: identity }) }) });
  async function push() { let task: Promise<void> | undefined; handlers.push({ data: { json: () => ({ recipientId: 'neighbor', title: 'MiBarrio', url: '/app' }) }, waitUntil: (promise: Promise<void>) => { task = promise; } }); await task; }
  await push(); assert.equal(shown, 1);
  identity = 'another-account'; await push(); assert.equal(shown, 1);
  identity = ''; await push(); assert.equal(shown, 1);
  let task: Promise<void> | undefined;
  handlers.notificationclick({ notification: { close() {}, data: { url: 'https://external.test' } }, waitUntil: (promise: Promise<void>) => { task = promise; } });
  await task; assert.equal(opened, 'https://barrio.test/app');
});
