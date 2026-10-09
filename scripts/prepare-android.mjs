import { writeFileSync, appendFileSync } from 'node:fs';
for (const name of ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_PASSWORD']) if (!process.env[name]) throw new Error(`Falta ${name}`);
const google = process.env.ANDROID_GOOGLE_SERVICES_JSON;
if (google) {
  const config = JSON.parse(google);
  if (!config.client?.some(c => c.client_info?.android_client_info?.package_name === 'app.mibarrio.mobile')) throw new Error('Paquete Firebase incorrecto');
  writeFileSync('android/app/google-services.json', JSON.stringify(config), { mode: 0o600 });
}
writeFileSync('android/app/mibarrio-release.jks', Buffer.from(process.env.ANDROID_KEYSTORE_BASE64, 'base64'), { mode: 0o600 });
const run = Number(process.env.GITHUB_RUN_NUMBER), attempt = Number(process.env.GITHUB_RUN_ATTEMPT);
if (!Number.isInteger(run) || run < 1 || !Number.isInteger(attempt) || attempt < 1 || attempt > 99) throw new Error('Numeración de compilación inválida');
appendFileSync(process.env.GITHUB_ENV, `APK_VERSION_CODE=${100000 + run * 100 + attempt}\nAPK_VERSION_NAME=0.2.${run}${attempt > 1 ? `-r${attempt}` : ''}\nVITE_NATIVE_PUSH_CONFIGURED=${Boolean(google)}\n`);
