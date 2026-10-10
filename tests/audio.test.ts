import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';
import { convertAudio, type AudioConverter } from '../server/audio.js';
import type { Incident } from '../shared/types.js';

const data = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(100)]).toString('base64');
async function fixture(converter: AudioConverter = async () => ({ bytes: Buffer.from('converted-mp3'), durationMs: 1000 })) {
  const store = new Store(':memory:', true), server = createApp(store, { demo: true, audioConverter: converter }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  const address = server.address(); assert(address && typeof address !== 'string');
  const req = async (path: string, cookie = '', method = 'GET', body?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, { method, headers: { Cookie: cookie, 'X-MiBarrio': '1', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const login = async (id: string) => (await req('/demo-login', '', 'POST', { id: 'demo-' + id })).cookie;
  const owner = await login('maria'), recipient = await login('martin');
  const incident = (await req('/incidents', owner, 'POST', { kind: 'alert', recipients: ['demo-martin'], note: '', requestKey: randomUUID() })).body as Incident;
  return { store, req, login, owner, recipient, incident, close: async () => { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); store.close(); } };
}
const recording = () => ({ data, mime: 'audio/webm', requestKey: randomUUID() });
test('audio privado: solo emisor sube, solo destinatarios escuchan y reintento no duplica', async () => {
  const f = await fixture();
  try {
    const path = `/incidents/${f.incident.id}/audio`, body = recording();
    assert.equal((await f.req(path, '', 'POST', body)).status, 401);
    assert.equal((await f.req(path, f.recipient, 'POST', body)).status, 403);
    const result = await f.req(path, f.owner, 'POST', body); assert.equal(result.status, 201);
    const audio = result.body.audioMessages[0], get = path + '/' + audio.id;
    assert.equal(result.body.data, undefined); assert.equal(audio.data, undefined);
    assert.equal((await f.req(get, f.recipient)).body.data, Buffer.from('converted-mp3').toString('base64'));
    assert.equal((await f.req(get)).status, 401);
    for (const id of ['admin', 'porteria', 'clara']) assert.equal((await f.req(get, await f.login(id))).status, 404);
    assert.equal((await f.req(path, f.owner, 'POST', body)).status, 200);
    assert.equal(f.store.all('SELECT id FROM incident_audio').length, 1);
    assert.equal((await f.req(path, f.owner, 'POST', { ...body, data: Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(100, 1)]).toString('base64') })).status, 409);
    assert.deepEqual(f.store.all("SELECT recipient_id FROM outbox WHERE event LIKE 'audio_added:%'").map(r => r.recipient_id), ['demo-martin']);
  } finally { await f.close(); }
});
test('audio rechaza archivos falsos, exceso, avisos finalizados y más de tres mensajes', async () => {
  const f = await fixture();
  try {
    const path = `/incidents/${f.incident.id}/audio`;
    assert.equal((await f.req(path, f.owner, 'POST', { ...recording(), data: Buffer.alloc(100).toString('base64') })).status, 422);
    assert.equal((await f.req(path, f.owner, 'POST', { ...recording(), mime: 'text/html' })).status, 422);
    assert.equal((await f.req(path, f.owner, 'POST', { ...recording(), data: Buffer.alloc(1024 * 1024 + 1).toString('base64') })).status, 422);
    assert.equal((await f.req(path, f.owner, 'POST', { ...recording(), data: 'x'.repeat(1600000) })).status, 413);
    for (let i = 0; i < 3; i++) assert.equal((await f.req(path, f.owner, 'POST', recording())).status, 201);
    assert.equal((await f.req(path, f.owner, 'POST', recording())).status, 422);
    await f.req(`/incidents/${f.incident.id}/cancel`, f.owner, 'POST');
    assert.equal((await f.req(path, f.owner, 'POST', recording())).status, 410);
  } finally { await f.close(); }
});
test('conversión concurrente no bloquea la API y vuelve a comprobar permisos y estado', async () => {
  let release!: () => void;
  const f = await fixture(async () => { await new Promise<void>(resolve => { release = resolve; }); return { bytes: Buffer.from('mp3'), durationMs: 1000 }; });
  try {
    const path = `/incidents/${f.incident.id}/audio`, upload = f.req(path, f.owner, 'POST', recording());
    while (!release) await new Promise(r => setTimeout(r, 5));
    assert.equal((await f.req('/bootstrap', f.owner)).status, 200);
    assert.equal((await f.req(path, f.owner, 'POST', recording())).status, 429);
    await f.req(`/incidents/${f.incident.id}/cancel`, f.owner, 'POST'); release();
    assert.equal((await upload).status, 410); assert.equal(f.store.all('SELECT id FROM incident_audio').length, 0);
  } finally { release?.(); await f.close(); }
});
test('FFmpeg convierte WebM, MP4 y Ogg a MP3 y limita audio real a 30 segundos', { skip: !process.env.FFMPEG_PATH }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mibarrio-audio-test-'));
  try {
    for (const [extension, codec, mime, seconds] of [['webm','libopus','audio/webm','1'], ['mp4','aac','audio/mp4','1'], ['ogg','libopus','audio/ogg','35']]) {
      const file = join(directory, 'sample.' + extension);
      execFileSync(process.env.FFMPEG_PATH!, ['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t',seconds!,'-c:a',codec!,file], { windowsHide: true });
      const result = await convertAudio(readFileSync(file), mime!);
      assert(result.durationMs >= 900 && result.durationMs <= 30000); assert(result.bytes.length > 1000);
      assert.equal(result.bytes.subarray(0, 3).toString(), 'ID3');
    }
    await assert.rejects(convertAudio(Buffer.from('not audio'), 'audio/webm'));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
