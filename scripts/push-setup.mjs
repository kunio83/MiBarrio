import webpush from 'web-push';
import { randomBytes } from 'node:crypto';
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
const file = 'data/deploy-secrets.env';
if (existsSync(file)) throw new Error('El archivo ya existe; conservá las claves actuales.');
mkdirSync('data', { recursive: true });
const keys = webpush.generateVAPIDKeys();
writeFileSync(file, `VAPID_PUBLIC_KEY=${keys.publicKey}\nVAPID_PRIVATE_KEY=${keys.privateKey}\nAPK_UPLOAD_TOKEN=${randomBytes(32).toString('hex')}\n`, { mode: 0o600 });
console.log('Claves creadas en data/deploy-secrets.env (excluido de Git). Configuralas en Railway; APK_UPLOAD_TOKEN también en GitHub Secrets.');
