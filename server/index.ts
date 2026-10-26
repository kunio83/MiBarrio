import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { createApp } from './app.js';
import { Store } from './store.js';
import { Notifications } from './notifications.js';
import { pushProvider } from './push-provider.js';
import { bootstrapAdmin } from './bootstrap-admin.js';
import { emailProvider } from './email-provider.js';
import { EmailNotifications } from './email-notifications.js';
import { resetActivity } from './maintenance.js';

const demo = process.argv.includes('--demo');
const host = process.env.HOST ?? '127.0.0.1';
if (demo && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Los perfiles de prueba solo están permitidos en loopback.');
if (demo && process.env.NODE_ENV === 'production') throw new Error('El modo de prueba no está permitido en producción.');
const dataDir = resolve(process.env.DATA_DIR ?? 'data');
mkdirSync(dataDir, { recursive: true });
const store = new Store(resolve(dataDir, demo ? 'pilot.sqlite' : 'mibarrio.sqlite'), demo);
const reset = resetActivity(store, process.env.MIBARRIO_RESET_ACTIVITY);
if (reset) console.log('Actividad de prueba borrada:', JSON.stringify(reset));
const publicOrigin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : undefined;
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !publicOrigin?.startsWith('https://')) throw new Error('Para exponer el servidor, configurá APP_ORIGIN con la URL HTTPS pública.');
if (!demo && (process.env.ADMIN_EMAIL || process.env.ADMIN_PIN)) {
  if (bootstrapAdmin(store, { email: process.env.ADMIN_EMAIL, pin: process.env.ADMIN_PIN, name: process.env.ADMIN_NAME ?? 'Administración' })) console.log('Primera cuenta administradora creada.');
  delete process.env.ADMIN_PIN;
}
const notifications = new Notifications(store, pushProvider(), { testDelayMs: 10000 });
const email = emailProvider();
const emailNotifications = new EmailNotifications(store, email, publicOrigin, Number(process.env.EMAIL_DAILY_LIMIT ?? 300));
const app = createApp(store, { demo, name: process.env.APP_NAME ?? 'MiBarrio', publicOrigin, secureCookie: publicOrigin?.startsWith('https://'), notifications, emailNotifications, releaseDir: resolve(dataDir, 'releases'), apkUploadToken: process.env.APK_UPLOAD_TOKEN , backupToken: process.env.BACKUP_TOKEN || undefined, email});
app.get('/sw.js', (_req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(resolve('dist/sw.js')); });
app.use(express.static(resolve('dist')));
app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')));
const port = Number(process.env.PORT ?? 3001);
const server = app.listen(port, host, () => {
  console.log(`MiBarrio API: http://127.0.0.1:${port}`);
  console.log(`Notificaciones configuradas: web=${notifications.sender.web}, Android=${notifications.sender.android}. Sirenas sin conectar.`);
  if (demo) console.log('Perfiles ficticios habilitados únicamente para desarrollo local.');
});
notifications.start();
emailNotifications.start();
async function stop() { await Promise.all([notifications.stop(), emailNotifications.stop()]); server.close(() => { store.close(); process.exit(0); }); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
