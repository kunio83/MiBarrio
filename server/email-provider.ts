import { z } from 'zod';
export type EmailMessage = { to: string; subject: string; text: string; key: string };
export type EmailSender = { ready: boolean; send: (message: EmailMessage) => Promise<void> };
export function emailProvider(env = process.env): EmailSender {
  const ready = !!(env.BREVO_API_KEY && env.EMAIL_FROM && env.APP_ORIGIN?.startsWith('https://'));
  if (ready) z.string().email().parse(env.EMAIL_FROM);
  return { ready, async send(message) {
    if (!ready) throw Object.assign(new Error('Correo no configurado'), { statusCode: 503 });
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': env.BREVO_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'MiBarrio', email: env.EMAIL_FROM }, to: [{ email: message.to }], subject: message.subject, textContent: message.text, headers: { idempotencyKey: message.key } }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Object.assign(new Error('El proveedor rechazó el correo'), { statusCode: response.status });
  } };
}
