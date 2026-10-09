import { execFileSync } from 'node:child_process';
try {
  const raw = process.env.FCM_SERVICE_ACCOUNT_TRANSFER;
  if (!raw) throw new Error();
  const account = JSON.parse(raw);
  if (account.type !== 'service_account' || !account.project_id || !account.private_key || !account.client_email) throw new Error();
  execFileSync('npx', ['--yes', '@railway/cli@5.64.1', 'variable', 'set', 'FCM_SERVICE_ACCOUNT_JSON=' + JSON.stringify(account), '--service', process.env.RAILWAY_SERVICE_ID, '--environment', process.env.RAILWAY_ENVIRONMENT_ID], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 });
  console.log('Firebase configurado en Railway. Se solicito redeploy.');
} catch { console.error('No se pudo configurar Firebase. Comprobar secrets y permisos; no se muestran claves.'); process.exitCode = 1; }
