import { execFileSync } from 'node:child_process';

// Read configuration only in the private Actions runner. Never print keys,
// addresses, account details, raw provider bodies, or subprocess errors.
async function main() {
  let variables;
  try {
    variables = JSON.parse(execFileSync('npx', ['--yes', '@railway/cli@5.64.1', 'variable', 'list',
      '--service', process.env.RAILWAY_SERVICE_ID, '--environment', process.env.RAILWAY_ENVIRONMENT_ID, '--json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }));
  } catch { console.log('No se pudo consultar la configuración de Railway.'); process.exitCode = 1; return; }
  const summary = {
    configured: !!(variables.BREVO_API_KEY && variables.EMAIL_FROM),
    keyHasWhitespace: typeof variables.BREVO_API_KEY === 'string' && variables.BREVO_API_KEY !== variables.BREVO_API_KEY.trim(),
    senderHasWhitespace: typeof variables.EMAIL_FROM === 'string' && variables.EMAIL_FROM !== variables.EMAIL_FROM.trim(),
  };
  if (!summary.configured) { console.log(JSON.stringify(summary)); process.exitCode = 1; return; }
  const headers = { 'api-key': variables.BREVO_API_KEY, Accept: 'application/json' };
  const account = await fetch('https://api.brevo.com/v3/account', { headers, signal: AbortSignal.timeout(20000) });
  summary.accountHttpStatus = account.status;
  const details = await account.json().catch(() => ({}));
  if (account.ok) {
    summary.transactionalEnabled = details.relay?.enabled === true;
    const response = await fetch('https://api.brevo.com/v3/senders', { headers, signal: AbortSignal.timeout(20000) });
    summary.sendersHttpStatus = response.status;
    const senders = await response.json().catch(() => ({}));
    if (response.ok && Array.isArray(senders.senders)) {
      const sender = senders.senders.find(s => typeof s.email === 'string' && s.email.toLowerCase() === variables.EMAIL_FROM.toLowerCase());
      summary.senderRegistered = !!sender;
      summary.senderActive = sender?.active === true;
    }
  } else {
    // Classify IP restrictions without exposing the IP or other body contents.
    summary.ipRestriction = /un(?:recognised|recognized|authori[sz]ed).*ip|ip.*(?:not.*authori[sz]ed|blocked)/i.test(String(details.message ?? ''));
  }
  console.log(JSON.stringify(summary));
}
main().catch(() => { console.log('No se pudo completar la comprobación de Brevo.'); process.exitCode = 1; });
