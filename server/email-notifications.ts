import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Express, Request } from 'express';
import { z } from 'zod';
import type { Member } from '../shared/types.js';
import { Store, now, tokenHash } from './store.js';
import type { EmailSender } from './email-provider.js';

export class EmailNotifications {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  constructor(readonly store: Store, readonly sender: EmailSender, readonly origin: string | undefined, readonly dailyLimit = 300) {
    if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 300) throw new Error('EMAIL_DAILY_LIMIT debe estar entre 1 y 300.');
    store.emailEnabled = sender.ready && !!origin?.startsWith('https://');
  }
  reserve() {
    return this.store.transaction(() => {
      const since = new Date(Date.now() - 86400000).toISOString();
      this.store.run('DELETE FROM email_send_budget WHERE reserved_at<?', new Date(Date.now() - 2 * 86400000).toISOString());
      if (Number(this.store.get('SELECT COUNT(*) AS n FROM email_send_budget WHERE reserved_at>?', since)?.n) >= this.dailyLimit) return false;
      this.store.run('INSERT INTO email_send_budget VALUES (?,?)', randomUUID(), now()); return true;
    });
  }
  start() { if (!this.store.emailEnabled) return; const tick = () => void this.drain().catch(() => console.error('No se pudo procesar la cola de correo.')); tick(); this.timer = setInterval(tick, 2000); }
  async stop() { clearInterval(this.timer); while (this.running) await new Promise(r => setTimeout(r, 50)); }
  private recipient(id: string) {
    return this.store.get('SELECT m.email FROM members m JOIN email_preferences p ON p.member_id=m.id WHERE m.id=? AND m.active=1 AND p.enabled=1 AND p.verified_at IS NOT NULL AND p.email=m.email', id);
  }
  async drain() {
    if (this.running || !this.store.emailEnabled) return; this.running = true;
    try {
      const jobs = this.store.all("SELECT * FROM email_jobs WHERE status='pending' AND next_attempt_at<=? ORDER BY created_at LIMIT 100", now());
      for (let offset = 0; offset < jobs.length; offset += 10) await Promise.all(jobs.slice(offset, offset + 10).map(async job => {
        const id = String(job.id), incidentId = String(job.incident_id), memberId = String(job.recipient_id);
        const member = this.store.member(memberId), incident = this.store.get('SELECT status,kind,created_at FROM incidents WHERE id=?', incidentId), recipient = this.recipient(memberId);
        if (String(job.expires_at) <= now() || !member?.active || !recipient || !incident || !['open','claimed'].includes(String(incident.status)) || !this.store.canRead(incidentId, member)) { this.store.run("UPDATE email_jobs SET status='skipped' WHERE id=?", id); return; }
        if (job.lease_until && String(job.lease_until) > now()) return;
        const claimed = this.store.run("UPDATE email_jobs SET lease_until=?,attempts=attempts+1 WHERE id=? AND status='pending' AND (lease_until IS NULL OR lease_until<=?)", new Date(Date.now()+60000).toISOString(), id, now());
        if (!claimed.changes) return;
        if (!this.reserve()) { this.store.run("UPDATE email_jobs SET status='quota_exceeded',lease_until=NULL,last_code='daily_limit' WHERE id=?", id); return; }
        const panic = incident.kind === 'panic';
        try {
          await this.sender.send({ to: String(recipient.email), subject: panic ? 'Pánico comunitario · MiBarrio' : 'Alerta recibida · MiBarrio', text: `${panic ? 'Se registró un pánico comunitario.' : 'Tenés una alerta privada o un aviso del barrio.'}\nFecha del aviso: ${incident.created_at}\nAbrí MiBarrio para ver su estado y confirmar lectura:\n${this.origin}/app?incident=${incidentId}\n\nLa situación puede haber cambiado: consultá el estado en la app. Para desactivar estos correos: Cuenta → Notificaciones.`, key: id });
          this.store.run("UPDATE email_jobs SET status='accepted',lease_until=NULL,last_code=NULL WHERE id=?", id);
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          const failed = [400,401,403,404].includes(status ?? 0) || Number(job.attempts)+1 >= 3;
          this.store.run('UPDATE email_jobs SET status=?,lease_until=NULL,next_attempt_at=?,last_code=? WHERE id=?', failed ? 'failed' : 'pending', new Date(Date.now()+15000).toISOString(), status === 429 ? 'provider_limit' : 'provider_error', id);
        }
      }));
    } finally { this.running = false; }
  }
}

export function registerEmailNotifications(app: Express, store: Store, service: EmailNotifications | undefined, user: (req: Request) => Member, fail: (status: number, message: string) => never) {
  const address = (id: string) => String(store.get('SELECT email FROM members WHERE id=?', id)!.email);
  app.get('/api/notifications/email', (req, res) => {
    const u = user(req), email = address(u.id), row = store.get('SELECT * FROM email_preferences WHERE member_id=? AND email=?', u.id, email);
    res.json({ available: store.emailEnabled, email, enabled: !!row?.enabled, verified: !!row?.verified_at, pending: !!row?.code_hash && String(row.code_expires_at) > now(), last: store.get('SELECT status,created_at FROM email_jobs WHERE recipient_id=? ORDER BY created_at DESC LIMIT 1', u.id) ?? null });
  });
  app.post('/api/notifications/email/request-code', async (req, res, next) => {
    try {
      const u = user(req); if (!store.emailEnabled || !service) fail(503, 'El correo todavía no está configurado.');
      const row = store.get('SELECT requested_at FROM email_preferences WHERE member_id=?', u.id);
      if (row?.requested_at && Date.parse(String(row.requested_at)) > Date.now()-60000) fail(429, 'Esperá un minuto antes de pedir otro código.');
      if (!service!.reserve()) fail(429, 'Se alcanzó el límite gratuito de correo. Probá más tarde; push sigue disponible.');
      const email = address(u.id), code = String(randomInt(0,1000000)).padStart(6,'0');
      store.run('INSERT INTO email_preferences (member_id,email,code_hash,code_expires_at,requested_at) VALUES (?,?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET enabled=CASE WHEN email_preferences.email=excluded.email THEN email_preferences.enabled ELSE 0 END,verified_at=CASE WHEN email_preferences.email=excluded.email THEN email_preferences.verified_at ELSE NULL END,email=excluded.email,code_hash=excluded.code_hash,code_expires_at=excluded.code_expires_at,requested_at=excluded.requested_at,attempts=0', u.id, email, tokenHash(`${u.id}:${email}:${code}`), new Date(Date.now()+600000).toISOString(), now());
      try { await service!.sender.send({ to: email, subject: 'Confirmá los avisos por correo · MiBarrio', text: `Tu código para activar avisos por correo es: ${code}\nVence en 10 minutos. Ingresalo en Cuenta → Notificaciones. No lo compartas. Si no lo pediste, ignorá este mensaje.`, key: randomUUID() }); }
      catch { fail(503, 'No se pudo enviar el código. Revisá el servicio de correo y volvé a intentar en un minuto.'); }
      res.status(202).json({ status: 'code_sent' });
    } catch (error) { next(error); }
  });
  app.post('/api/notifications/email/verify', (req, res) => {
    const u = user(req), { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).strict().parse(req.body);
    const email = address(u.id), row = store.get('SELECT * FROM email_preferences WHERE member_id=? AND email=?', u.id, email);
    if (!row?.code_hash || String(row.code_expires_at) <= now() || Number(row.attempts) >= 5) fail(422, 'Pedí un código nuevo.');
    if (!timingSafeEqual(Buffer.from(tokenHash(`${u.id}:${email}:${code}`)), Buffer.from(String(row!.code_hash)))) { store.run('UPDATE email_preferences SET attempts=attempts+1 WHERE member_id=?', u.id); fail(422, 'Código incorrecto.'); }
    store.run('UPDATE email_preferences SET enabled=1,verified_at=?,code_hash=NULL,code_expires_at=NULL,attempts=0 WHERE member_id=?', now(), u.id);
    res.json({ enabled: true });
  });
  app.delete('/api/notifications/email', (req, res) => { const u = user(req); store.run('UPDATE email_preferences SET enabled=0,code_hash=NULL,code_expires_at=NULL WHERE member_id=?', u.id); res.json({ enabled: false }); });
}
