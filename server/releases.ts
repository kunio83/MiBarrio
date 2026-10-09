import express, { type Express } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function registerReleases(app: Express, directory: string | undefined, uploadToken: string | undefined) {
  type Release = { versionCode: number; versionName: string; sha256: string; size: number; publishedAt: string };
  function metadata(): Release | null {
    if (!directory || !existsSync(join(directory, 'android.json'))) return null;
    const data = JSON.parse(readFileSync(join(directory, 'android.json'), 'utf8')) as Release;
    return /^[a-f0-9]{64}$/.test(data.sha256) && existsSync(join(directory, `${data.sha256}.apk`)) ? data : null;
  }
  app.get('/api/releases/android', (_req, res) => { const release = metadata(); res.set('Cache-Control', 'no-store').json(release ? { available: true, ...release, url: '/downloads/mibarrio.apk' } : { available: false }); });
  app.get('/downloads/mibarrio.apk', (_req, res) => { const release = metadata(); if (!release || !directory) return void res.status(404).send('La APK todavía no está publicada.'); res.set('Cache-Control', 'no-store'); res.type('application/vnd.android.package-archive'); res.download(join(directory, `${release.sha256}.apk`), `MiBarrio-${release.versionName}.apk`); });
  app.put('/api/releases/android', (req, res, next) => {
    const candidate = req.get('Authorization')?.replace(/^Bearer /, '') ?? '';
    const hash = (value: string) => createHash('sha256').update(value).digest();
    if (!uploadToken || !directory || !timingSafeEqual(hash(candidate), hash(uploadToken))) return void res.status(401).json({ error: 'Publicación no autorizada.' });
    next();
  }, express.raw({ type: 'application/vnd.android.package-archive', limit: '100mb' }), (req, res) => {
    const body = req.body as unknown, code = Number(req.get('X-Version-Code')), versionName = req.get('X-Version-Name') ?? '';
    if (!Buffer.isBuffer(body) || body.length < 100000 || body[0] !== 0x50 || body[1] !== 0x4b || !Number.isSafeInteger(code) || code < 1 || !/^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$/.test(versionName)) return void res.status(422).json({ error: 'APK o versión no válida.' });
    const sha256 = createHash('sha256').update(body).digest('hex');
    if (sha256 !== req.get('X-APK-SHA256')) return void res.status(422).json({ error: 'Checksum incorrecto.' });
    const old = metadata();
    if (old && (code < old.versionCode || (code === old.versionCode && old.sha256 !== sha256))) return void res.status(409).json({ error: 'La versión debe aumentar.' });
    mkdirSync(directory!, { recursive: true });
    writeFileSync(join(directory!, `${sha256}.tmp`), body, { mode: 0o600 }); renameSync(join(directory!, `${sha256}.tmp`), join(directory!, `${sha256}.apk`));
    const release: Release = { versionCode: code, versionName, sha256, size: body.length, publishedAt: new Date().toISOString() };
    writeFileSync(join(directory!, 'android.tmp'), JSON.stringify(release), { mode: 0o600 }); renameSync(join(directory!, 'android.tmp'), join(directory!, 'android.json'));
    res.status(201).json({ available: true, ...release, url: '/downloads/mibarrio.apk' });
  });
}
