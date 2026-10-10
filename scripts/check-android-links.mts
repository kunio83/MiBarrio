import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { androidAssetLinks } from '../server/android-app-links.js';

const sdk = process.env.ANDROID_HOME; assert(sdk);
const output = execFileSync(join(sdk, 'build-tools/36.0.0/apksigner'), ['verify', '--print-certs', 'android/app/build/outputs/apk/release/app-release.apk'], { encoding: 'utf8' });
const certificate = output.match(/Signer #1 certificate SHA-256 digest:\s*([a-f0-9]{64})/i)?.[1];
assert(certificate, 'No se encontró el certificado de firma de la APK.');
assert(androidAssetLinks[0].target.sha256_cert_fingerprints.some(value => value.replaceAll(':', '').toLowerCase() === certificate.toLowerCase()), 'El certificado no coincide con assetlinks.json.');
const origin = new URL(process.env.VITE_NATIVE_API_URL!);
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
assert(manifest.includes(`android:host="${origin.hostname}"`), 'El dominio de App Links no coincide con la API.');
assert(manifest.includes('android:autoVerify="true"'));
console.log('App Links: dominio y certificado de la APK coinciden con el servidor.');
