import type { Express, Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Store, now, tokenHash } from './store.js';
import { canReadNotice } from './notices.js';
import type { Member } from '../shared/types.js';

export type PushPayload = { title: string; body: string; url: string; tag: string; recipientId: string; eventId: string; severity: 'panic' | 'alert' | 'info' };
export type PushSender = { web: boolean; android: boolean; publicKey: string | null; send: (kind: string, address: string, payload: PushPayload) => Promise<void> };
const allowedHost = (host: string) => host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' || host.endsWith('.push.services.mozilla.com') || host.endsWith('.push.apple.com') || host === 'web.push.apple.com' || host.endsWith('.notify.windows.com');
export function validPushEndpoint(endpoint: string) {
  try { const url = new URL(endpoint); return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash && allowedHost(url.hostname); } catch { return false; }
}
export class Notifications {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  // testDelayMs: a test notification is held back so the neighbor can lock the phone first. With the app open,
  // Android does not show a notification, so an instant test looked like a failure even when it arrived.
  constructor(readonly store: Store, readonly sender: PushSender, readonly options: { testDelayMs?: number } = {}) { store.notificationsEnabled = sender.web || sender.android; }
  ready() { return { web: this.sender.web, android: this.sender.android, publicKey: this.sender.publicKey }; }
  start() { if (!this.store.notificationsEnabled) return; const tick = () => void this.drain().catch(() => console.error('No se pudo procesar la cola push. Se reintentará.')); tick(); this.timer = setInterval(tick, 2000); }
  async stop() { clearInterval(this.timer); while (this.running) await new Promise(r => setTimeout(r, 50)); }
  private valid(event: Record<string, unknown>) {
    if (String(event.expires_at) <= now() || !this.store.member(String(event.recipient_id))?.active) return false;
    if (event.subject_type === 'test') return true;
    if (event.subject_type === 'notice') return canReadNotice(this.store,String(event.subject_id),this.store.member(String(event.recipient_id))!);
    if (event.subject_type === 'incident') {
      const i = this.store.get('SELECT status FROM incidents WHERE id=?', String(event.subject_id));
      const member = this.store.member(String(event.recipient_id))!;
      return !!i && this.store.canRead(String(event.subject_id), member) && (event.event !== 'created' || ['open','claimed'].includes(String(i.status)));
    }
    const row = this.store.get('SELECT host_id,status FROM visits WHERE id=?', String(event.subject_id));
    if (!row) return false;
    const user = this.store.member(String(event.recipient_id))!;
    return (row.host_id === user.id || ['porter','admin'].includes(user.role)) && (event.event !== 'created' || ['authorized','scheduled'].includes(this.store.visit(String(event.subject_id)).state));
  }
  async drain() {
    if (this.running) return; this.running = true;
    try {
      const events = this.store.all("SELECT * FROM push_events WHERE status='pending' ORDER BY created_at LIMIT 500");
      // A slow provider/device must not serialize notifications for the entire neighborhood.
      for (let offset = 0; offset < events.length; offset += 20) {
        await Promise.all(events.slice(offset, offset + 20).map(event => this.deliver(event)));
      }
    } finally { this.running = false; }
  }
  private async deliver(event: Record<string, unknown>) {
        const id = String(event.id), member = String(event.recipient_id);
        if (!this.valid(event)) { this.store.run("UPDATE push_events SET status='expired' WHERE id=?", id); return; }
        const devices = this.store.all('SELECT d.* FROM push_devices d JOIN sessions s ON s.token_hash=d.session_hash WHERE d.member_id=? AND s.member_id=d.member_id AND s.expires_at>?', member, now()).filter(d => !event.device_id || d.id === event.device_id);
        if (!devices.length) { this.store.run("UPDATE push_events SET status='no_devices' WHERE id=?", id); return; }
        for (const device of devices) {
          if (!this.valid(event)) break;
          this.store.run('INSERT OR IGNORE INTO push_deliveries (id,event_id,device_id,next_attempt_at) VALUES (?,?,?,?)', randomUUID(), id, String(device.id), event.subject_type === 'test' && this.options.testDelayMs ? new Date(Date.now() + this.options.testDelayMs).toISOString() : now());
          const delivery = this.store.get('SELECT * FROM push_deliveries WHERE event_id=? AND device_id=?', id, String(device.id))!;
          if (delivery.status !== 'pending' || String(delivery.next_attempt_at) > now() || (delivery.lease_until && String(delivery.lease_until) > now())) continue;
          // Persistent lease permits recovery after a crash without two active workers claiming the same job.
          const lease = new Date(Date.now()+60000).toISOString();
          const claimed = this.store.run("UPDATE push_deliveries SET lease_until=?,attempts=attempts+1 WHERE id=? AND status='pending' AND (lease_until IS NULL OR lease_until<=?)", lease, String(delivery.id), now());
          if (!claimed.changes) continue;
          const current = this.store.get('SELECT d.id FROM push_devices d JOIN sessions s ON s.token_hash=d.session_hash WHERE d.id=? AND d.member_id=? AND s.member_id=d.member_id AND s.expires_at>?', String(device.id), member, now());
          if (!current || !this.valid(event)) { this.store.run("UPDATE push_deliveries SET status='skipped',lease_until=NULL WHERE id=?", String(delivery.id)); continue; }
          const incidentRow = event.subject_type === 'incident' ? this.store.get('SELECT kind,household FROM incidents WHERE id=?', String(event.subject_id)) : null;
          const panic = incidentRow?.kind === 'panic' && event.event === 'created';
          const house = !panic && !!incidentRow?.household && event.event === 'created';
          const alert = event.subject_type === 'incident' && event.event === 'created';
          const audio = event.subject_type === 'incident' && String(event.event).startsWith('audio_added:');
          const payload: PushPayload = { title: panic ? '🚨 Pánico comunitario · MiBarrio' : house ? '🏠 Aviso de tu casa · MiBarrio' : alert ? '⚠️ Alerta recibida · MiBarrio' : 'MiBarrio', body: panic ? 'PÁNICO EN EL BARRIO. Abrí el aviso y confirmá lectura.' : house ? 'Alguien de tu casa envió un aviso. Abrí MiBarrio y confirmá lectura.' : alert ? 'Un vecino necesita atención. Abrí el aviso y confirmá lectura.' : event.subject_type === 'test' ? 'Notificación de prueba. Abrí MiBarrio para confirmar que la recibiste.' : event.subject_type === 'notice' ? (event.event === 'answer:allow' ? 'La casa respondió: dejar pasar a la visita.' : event.event === 'answer:deny' ? 'La casa respondió: no conoce a la visita.' : 'Tenés una novedad del barrio. Abrí MiBarrio para verla.') : event.subject_type === 'visit' ? 'Hay una novedad de visitas. Abrí MiBarrio para verla.' : audio ? 'El vecino agregó un audio al aviso. Abrí MiBarrio para escucharlo.' : 'Hay un aviso para vos. Abrí MiBarrio para verlo.', url: event.subject_type === 'incident' ? `/app?incident=${event.subject_id}` : event.subject_type === 'notice' ? '/app?section=news-'+String(this.store.get('SELECT kind FROM neighborhood_notices WHERE id=?',String(event.subject_id))?.kind??'porter') : event.subject_type === 'visit' ? '/app?section=visits' : '/app?section=notifications', tag: `mibarrio-${id}`, recipientId: member, eventId: id, severity: panic ? 'panic' : alert ? 'alert' : 'info' };
          try {
            await this.sender.send(String(device.kind), String(device.address_json), payload);
            this.store.run("UPDATE push_deliveries SET status='accepted',lease_until=NULL,last_code=NULL WHERE id=?", String(delivery.id));
          } catch (e) {
            const err = e as { statusCode?: number; code?: string };
            const invalid = [404,410].includes(err.statusCode ?? 0) || ['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(err.code ?? '');
            const permanent = invalid || [400,401,403].includes(err.statusCode ?? 0) || Number(delivery.attempts)+1 >= 5;
            if (invalid) this.store.run('DELETE FROM push_devices WHERE id=? AND member_id=? AND address_hash=?', String(device.id), member, String(device.address_hash));
            const knownCodes = ['messaging/mismatched-credential', 'messaging/authentication-error', 'messaging/invalid-argument', 'messaging/server-unavailable', 'messaging/internal-error', 'messaging/third-party-auth-error'];
            const httpCode = [400,401,403,429,500,502,503,504].includes(err.statusCode ?? 0) ? `provider_http_${err.statusCode}` : null;
            const code = invalid ? 'device_expired' : knownCodes.includes(err.code ?? '') ? err.code! : httpCode ?? (permanent ? 'provider_rejected' : 'retry');
            this.store.run('UPDATE push_deliveries SET status=?,lease_until=NULL,next_attempt_at=?,last_code=? WHERE id=?', permanent ? 'failed' : 'pending', new Date(Date.now()+Math.min(60000,2000*2**Number(delivery.attempts))).toISOString(), code, String(delivery.id));
          }
        }
        if (!this.store.get("SELECT id FROM push_deliveries WHERE event_id=? AND status='pending'", id)) {
          const accepted = !!this.store.get("SELECT id FROM push_deliveries WHERE event_id=? AND status='accepted'", id);
          this.store.run('UPDATE push_events SET status=? WHERE id=?', accepted ? 'accepted' : 'failed', id);
          if (event.subject_type === 'incident') this.store.run('UPDATE outbox SET status=? WHERE incident_id=? AND recipient_id=? AND event=?', accepted ? 'provider_accepted' : 'failed', String(event.subject_id), member, String(event.event));
        }
  }
}

export function registerNotifications(app: Express, store: Store, service: Notifications | undefined, user: (req: Request) => Member, fail: (code: number, message: string) => never, session: (req: Request) => string) {
  app.get('/api/notifications/config', (_req, res) => res.json(service?.ready() ?? { web: false, android: false, publicKey: null }));
  app.get('/api/notifications/identity', (req, res) => res.json({ id: user(req).id }));
  app.get('/api/notifications/devices', (req, res) => {
    const u = user(req);
    const test = store.get("SELECT id,status,created_at FROM push_events WHERE recipient_id=? AND subject_type='test' ORDER BY created_at DESC LIMIT 1", u.id);
    const devices = store.all('SELECT d.id,d.kind,d.label,d.updated_at,s.expires_at AS sessionExpiresAt FROM push_devices d LEFT JOIN sessions s ON s.token_hash=d.session_hash AND s.member_id=d.member_id WHERE d.member_id=?', u.id).map(d => ({ ...d, usable: !!d.sessionExpiresAt && String(d.sessionExpiresAt) > now() }));
    res.json({ devices, test: test ? { status: test.status, created_at: test.created_at, errors: store.all('SELECT DISTINCT last_code FROM push_deliveries WHERE event_id=? AND last_code IS NOT NULL', String(test.id)).map(d => d.last_code) } : null });
  });
  app.post('/api/notifications/devices', (req, res) => {
    const u = user(req);
    const subscription = z.object({ endpoint: z.string().max(4096).refine(validPushEndpoint), keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }).strict(), expirationTime: z.number().nullable().optional() }).strict();
    const body = z.discriminatedUnion('kind', [z.object({ id: z.string().uuid(), kind: z.literal('web'), subscription, label: z.string().trim().min(1).max(80) }).strict(), z.object({ id: z.string().uuid(), kind: z.literal('android'), token: z.string().min(20).max(4096).regex(/^[A-Za-z0-9_:.-]+$/), label: z.string().trim().min(1).max(80) }).strict()]).parse(req.body);
    if (!service?.sender[body.kind]) fail(503, 'Este canal de notificaciones todavía no está configurado.');
    const address = body.kind === 'web' ? JSON.stringify(body.subscription) : JSON.stringify({ token: body.token });
    const hash = tokenHash(body.kind === 'web' ? body.subscription.endpoint : body.token);
    const previous = store.get('SELECT member_id,address_hash FROM push_devices WHERE id=?', body.id);
    // Shared phones may switch accounts with the same endpoint/token; a guessed UUID is insufficient.
    if (previous && previous.member_id !== u.id && previous.address_hash !== hash) fail(403, 'Este identificador corresponde a otro dispositivo.');
    const duplicate = store.get('SELECT id FROM push_devices WHERE address_hash=? AND id<>?', hash, body.id); if (duplicate) fail(409, 'Este dispositivo ya tiene otra inscripción. Desactivala y volvé a activarlo.');
    if (!store.get('SELECT id FROM push_devices WHERE id=?', body.id) && Number(store.get('SELECT COUNT(*) n FROM push_devices WHERE member_id=?', u.id)?.n) >= 10) fail(422, 'Desactivá un dispositivo anterior antes de agregar otro.');
    store.run('INSERT INTO push_devices VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET member_id=excluded.member_id,session_hash=excluded.session_hash,kind=excluded.kind,address_json=excluded.address_json,address_hash=excluded.address_hash,label=excluded.label,updated_at=excluded.updated_at', body.id, u.id, tokenHash(session(req)), body.kind, address, hash, body.label, now(), now());
    res.status(201).json({ id: body.id });
  });
  app.delete('/api/notifications/devices/:id', (req, res) => { store.run('DELETE FROM push_devices WHERE id=? AND member_id=?', String(req.params.id), user(req).id); res.json({ ok: true }); });
  app.post('/api/notifications/test', (req, res) => {
    const u = user(req), { deviceId } = z.object({ deviceId: z.string().uuid() }).strict().parse(req.body);
    const device = store.get('SELECT kind FROM push_devices WHERE id=? AND member_id=?', deviceId, u.id);
    if (!device) fail(404, 'Activá primero este dispositivo.');
    if (!service?.sender[device!.kind as 'web' | 'android']) fail(503, 'El canal de este dispositivo no está configurado.');
    if (store.get("SELECT id FROM push_events WHERE subject_type='test' AND recipient_id=? AND created_at>?", u.id, new Date(Date.now()-30000).toISOString())) fail(429, 'Esperá 30 segundos antes de otra prueba.');
    store.notify('test', randomUUID(), u.id, 'test', deviceId); res.status(202).json({ status: 'queued' });
  });
}
