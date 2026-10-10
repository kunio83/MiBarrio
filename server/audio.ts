import type { Express, Request } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AUDIO_MAX_BYTES, AUDIO_MAX_MESSAGES, AUDIO_MAX_SECONDS } from '../shared/audio.js';
import type { Incident, Member } from '../shared/types.js';
import { Store, now, tokenHash } from './store.js';

export type AudioConverter = (bytes: Buffer, mime: string) => Promise<{ bytes: Buffer; durationMs: number }>;
// Decode and re-encode instead of serving an arbitrary uploaded container. MP3 plays on Android and iOS.
export const convertAudio: AudioConverter = async bytes => {
  const directory = await mkdtemp(join(tmpdir(), 'mibarrio-audio-'));
  try {
    const input = join(directory, 'input'), output = join(directory, 'audio.mp3');
    await writeFile(input, bytes);
    const progress = await new Promise<string>((resolve, reject) => {
      execFile(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'file', '-threads', '1', '-i', input, '-map', '0:a:0', '-vn', '-t', String(AUDIO_MAX_SECONDS), '-ac', '1', '-ar', '24000', '-codec:a', 'libmp3lame', '-b:a', '48k', '-map_metadata', '-1', '-progress', 'pipe:1', '-y', output], { timeout: 15000, maxBuffer: 65536, windowsHide: true }, (error, stdout) => error ? reject(error) : resolve(stdout));
    });
    const durations = [...progress.matchAll(/^out_time_us=(\d+)$/gm)].map(match => Number(match[1]) / 1000);
    const durationMs = Math.min(AUDIO_MAX_SECONDS * 1000, Math.round(Math.max(0, ...durations)));
    const result = await readFile(output);
    if (durationMs < 300 || result.length < 128 || result.length > AUDIO_MAX_BYTES) throw new Error('Invalid audio');
    return { bytes: result, durationMs };
  } finally { await rm(directory, { recursive: true, force: true }); }
};

export function registerAudio(app: Express, store: Store, access: (req: Request) => { u: Member; id: string; incident: Incident }, fail: (status: number, message: string) => never, converter = convertAudio) {
  const pending = new Set<string>();
  const schema = z.object({ requestKey: z.string().uuid(), mime: z.enum(['audio/webm', 'audio/mp4', 'audio/ogg']), data: z.string().min(16).max(Math.ceil(AUDIO_MAX_BYTES / 3) * 4).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/) }).strict();
  app.get('/api/incidents/:id/audio/:audioId', (req, res) => {
    const { id } = access(req);
    const audio = store.get('SELECT data_base64 FROM incident_audio WHERE incident_id=? AND id=?', id, String(req.params.audioId));
    if (!audio) fail(404, 'Audio no disponible.');
    res.json({ mime: 'audio/mpeg', data: audio.data_base64 });
  });
  app.post('/api/incidents/:id/audio', async (req, res) => {
    const { u, id, incident } = access(req);
    if (incident.creator.id !== u.id) fail(403, 'Solo quien activó el aviso puede enviar audio.');
    const body = schema.parse(req.body), bytes = Buffer.from(body.data, 'base64');
    if (bytes.length > AUDIO_MAX_BYTES || bytes.toString('base64') !== body.data) fail(422, 'El audio es demasiado grande o no es válido.');
    const signature = body.mime === 'audio/webm' ? bytes.subarray(0, 4).toString('hex') === '1a45dfa3' : body.mime === 'audio/ogg' ? bytes.subarray(0, 4).toString() === 'OggS' : bytes.subarray(4, 8).toString() === 'ftyp';
    if (!signature) fail(422, 'Formato de audio no válido.');
    const hash = tokenHash(body.mime + ':' + body.data);
    const previous = store.get('SELECT request_hash FROM incident_audio WHERE incident_id=? AND request_key=?', id, body.requestKey);
    if (previous) { if (previous.request_hash !== hash) fail(409, 'El envío ya existe con otro audio.'); res.json(store.incident(id)); return; }
    if (!['open', 'claimed'].includes(incident.status)) fail(410, 'El aviso ya finalizó.');
    if ((incident.audioMessages?.length ?? 0) >= AUDIO_MAX_MESSAGES) fail(422, 'Podés enviar hasta 3 audios por aviso.');
    if (pending.has(id) || pending.size >= 2) fail(429, 'Estamos procesando un audio. Volvé a intentar en unos segundos.');
    pending.add(id);
    try {
      let converted: Awaited<ReturnType<AudioConverter>>;
      try { converted = await converter(bytes, body.mime); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') fail(503, 'El servicio de audio todavía no está disponible.');
        fail(422, 'No pudimos leer el audio. Volvé a grabarlo.');
      }
      // Authorization and incident state can change while the decoder is running.
      const latest = access(req);
      if (!['open', 'claimed'].includes(latest.incident.status)) fail(410, 'El aviso ya finalizó.');
      store.transaction(() => {
        const audioId = randomUUID();
        store.run('INSERT INTO incident_audio VALUES (?,?,?,?,?,?,?,?)', audioId, id, body.requestKey, hash, now(), converted.durationMs, converted.bytes.length, converted.bytes.toString('base64'));
        store.event(id, u.id, 'audio_added');
        store.queue(id, 'audio_added:' + audioId);
      });
      res.status(201).json(store.incident(id));
    } finally { pending.delete(id); }
  });
}
