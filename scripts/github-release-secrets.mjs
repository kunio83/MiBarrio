import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const repo = process.argv[2];
if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Uso: node scripts/github-release-secrets.mjs owner/repo');
const credentials = JSON.parse(readFileSync('data/android-signing/credentials.json', 'utf8'));
const lines = readFileSync('data/deploy-secrets.env', 'utf8').split(/\r?\n/);
const token = lines.find(l => l.startsWith('APK_UPLOAD_TOKEN='))?.slice('APK_UPLOAD_TOKEN='.length);
if (!token) throw new Error('Falta APK_UPLOAD_TOKEN local.');
const secrets = {
  APK_UPLOAD_TOKEN: token,
  ANDROID_KEYSTORE_BASE64: readFileSync('data/android-signing/mibarrio-release.jks').toString('base64'),
  ANDROID_KEYSTORE_PASSWORD: credentials.storePassword,
  ANDROID_KEY_PASSWORD: credentials.keyPassword,
};
if (existsSync('android/app/google-services.json')) secrets.ANDROID_GOOGLE_SERVICES_JSON = readFileSync('android/app/google-services.json', 'utf8');
for (const [name, value] of Object.entries(secrets)) {
  if (!value) throw new Error('Falta valor de ' + name);
  execFileSync('gh', ['secret', 'set', name, '--repo', repo], { input: value, stdio: ['pipe', 'pipe', 'pipe'] });
  console.log('Secret configurado: ' + name);
}
