import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { nativeFingerprint } from './native-fingerprint.mjs';
const apk = readFileSync('android/app/build/outputs/apk/release/app-release.apk');
if (apk.length < 100000 || apk[0] !== 80 || apk[1] !== 75) throw new Error('APK inválida');
const directory = '.artifacts/android-release';
mkdirSync(directory, { recursive: true });
writeFileSync(`${directory}/mibarrio.apk`, apk);
writeFileSync(`${directory}/android.json`, JSON.stringify({ available: true, nativeFingerprint: nativeFingerprint(), appId: 'app.mibarrio.mobile', versionCode: Number(process.env.APK_VERSION_CODE), versionName: process.env.APK_VERSION_NAME, sha256: createHash('sha256').update(apk).digest('hex'), size: apk.length, publishedAt: new Date().toISOString(), url: 'mibarrio.apk', pushConfigured: process.env.VITE_NATIVE_PUSH_CONFIGURED === 'true', commit: process.env.GITHUB_SHA }, null, 2));
