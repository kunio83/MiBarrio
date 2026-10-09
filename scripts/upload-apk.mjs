import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const base = process.env.APP_ORIGIN, token = process.env.APK_UPLOAD_TOKEN;
if (!base?.startsWith('https://') || !token) throw new Error('Faltan APP_ORIGIN HTTPS o APK_UPLOAD_TOKEN.');
const body = readFileSync('android/app/build/outputs/apk/release/app-release.apk');
const response = await fetch(`${new URL(base).origin}/api/releases/android`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/vnd.android.package-archive', 'X-APK-SHA256': createHash('sha256').update(body).digest('hex'), 'X-Version-Code': process.env.APK_VERSION_CODE, 'X-Version-Name': process.env.APK_VERSION_NAME }, body, signal: AbortSignal.timeout(120000) });
if (!response.ok) throw new Error(`Publicación APK falló: HTTP ${response.status}`);
console.log('APK publicada en /downloads/mibarrio.apk.');
