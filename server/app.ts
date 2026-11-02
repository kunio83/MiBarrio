import express, { type Request } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import { z, ZodError } from 'zod';
import { registerPin } from './pin.js';
import type { EmailSender } from './email-provider.js';
import { Store, now, passwordHash, passwordMatches, tokenHash, SESSION_DAYS } from './store.js';
import type { Member, Position } from '../shared/types.js';
import { registerVisits } from './visits.js';
import { registerPassPreview } from './pass-preview.js';
import { registerNotifications, type Notifications } from './notifications.js';
import { registerEmailNotifications, type EmailNotifications } from './email-notifications.js';
import { registerReleases } from './releases.js';
import { registerBackup, lastBackup } from './backup-route.js';
import { registerNotices } from './notices.js';
import { registerEnrollment } from './enrollment.js';
import { androidAssetLinks } from './android-app-links.js';
import { registerAudio, type AudioConverter } from './audio.js';

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
function fail(status: number, message: string): never { throw new HttpError(status, message); }
const pos = z.object({
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000), measuredAt: z.string().datetime(), source: z.literal('device'),
}).strict();
const text = (max: number) => z.string().trim().min(1).max(max);
const houseSchema = z.object({ code: text(40), label: text(100), lat: z.number().min(-90).max(90).nullable(), lng: z.number().min(-180).max(180).nullable() }).strict().refine(h => (h.lat === null) === (h.lng === null), 'Ingresá ambas coordenadas o ninguna.');
function validatePosition(p: Position) {
  const age = Date.now() - Date.parse(p.measuredAt);
  if (age < -30000 || age > 120000) fail(422, 'La ubicación es antigua. Volvé a obtenerla.');
}
function cookie(req: Request) {
  const v = req.headers.cookie?.split(';').map(c => c.trim()).find(c => c.startsWith('mb_session='));
  return v?.slice('mb_session='.length) ?? '';
}

export function createApp(store: Store, options: { demo?: boolean; name?: string; secureCookie?: boolean; publicOrigin?: string; notifications?: Notifications; emailNotifications?: EmailNotifications; releaseDir?: string; apkUploadToken?: string; backupToken?: string; audioConverter?: AudioConverter; email?: EmailSender } = {}) {
  const app = express();
  const demo = Boolean(options.demo);
  const loginAttempts = new Map<string, { count: number; until: number }>();
  app.disable('x-powered-by');
  app.get('/.well-known/assetlinks.json', (_req, res) => { res.set('Cache-Control', 'public, max-age=3600').json(androidAssetLinks); });
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'geolocation=(self), camera=(self), microphone=(self)' });
    next();
  });
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  registerReleases(app, options.releaseDir, options.apkUploadToken);
  registerBackup(app, store, options.backupToken);
  app.use('/api/incidents/:id/audio', express.json({ limit: '1400kb' }));
  app.use('/api/neighborhood-notices', express.json({ limit: '900kb' }));
  app.use(express.json({ limit: '256kb' }));
  const sessionCookie = { httpOnly: true, sameSite: 'strict' as const, secure: Boolean(options.secureCookie), maxAge: SESSION_DAYS * 86400000, path: '/' };
  store.extendLiveSessions();
  // Keep both the server session and the phone's cookie alive while the app is used.
  app.use('/api', (req, res, next) => { const token = cookie(req); if (token && store.renewSession(token)) res.cookie('mb_session', token, sessionCookie); next(); });
  app.use('/api', (req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (req.get('X-MiBarrio') !== '1') return next(new HttpError(403, 'Solicitud no autorizada.'));
      const origin = req.get('Origin');
      const allowed = options.publicOrigin ? [options.publicOrigin] : [`http://${req.get('host')}`, `https://${req.get('host')}`, 'http://127.0.0.1:5173', 'http://localhost:5173'];
      if (origin && !allowed.includes(origin)) return next(new HttpError(403, 'Origen no autorizado.'));
    }
    next();
  });
  const user = (req: Request) => store.session(cookie(req)) ?? fail(401, 'Ingresá para continuar.');
  const admin = (req: Request) => { const u = user(req); if (u.role !== 'admin') fail(403, 'Solo administración puede realizar esta acción.'); return u; };
  app.get('/api/admin/readiness', (req, res) => {
    admin(req);
    const active = store.members();
    const validDevices = store.all('SELECT d.member_id,d.kind FROM push_devices d JOIN members m ON m.id=d.member_id JOIN sessions s ON s.token_hash=d.session_hash AND s.member_id=d.member_id WHERE m.active=1 AND s.expires_at>?', now());
    const count = (sql: string, ...args: (string | number)[]) => Number(store.get(sql, ...args)?.n ?? 0);
    const since = new Date(Date.now() - 86400000).toISOString();
    const summarize = (table: 'push_events' | 'email_jobs') => store.all(`SELECT status,COUNT(*) AS count FROM ${table} WHERE created_at>? GROUP BY status`, since);
    res.json({
      demo, sessionDays: SESSION_DAYS,
      members: { active: active.length, residents: active.filter(m => m.role === 'resident').length, porters: active.filter(m => m.role === 'porter').length, managers: active.filter(m => m.role === 'manager').length, admins: active.filter(m => m.role === 'admin').length },
      houses: { total: store.houses().length, mapped: count('SELECT COUNT(*) n FROM houses WHERE lat IS NOT NULL AND lng IS NOT NULL'), expected: store.get('SELECT expected_houses FROM neighborhood WHERE id=1')?.expected_houses ?? null },
      push: { configured: options.notifications?.ready() ?? { web: false, android: false }, membersWithValidDevices: new Set(validDevices.map(d => d.member_id)).size, validDevices: validDevices.length, staleDevices: count('SELECT COUNT(*) n FROM push_devices') - validDevices.length, last24Hours: summarize('push_events') },
      email: { configured: store.emailEnabled, optedInMembers: count('SELECT COUNT(*) n FROM members m LEFT JOIN email_preferences p ON p.member_id=m.id WHERE m.active=1 AND COALESCE(p.enabled,1)=1'), reservedLast24Hours: count('SELECT COUNT(*) n FROM email_send_budget WHERE reserved_at>?', since), last24Hours: summarize('email_jobs') },
      backup: { configured: Boolean(options.backupToken), last: lastBackup(store) },
      hardwareReady: false,
    });
  });
  registerVisits(app, store, user, fail, options.publicOrigin);
  registerPassPreview(app, store, options.publicOrigin);
  registerNotifications(app, store, options.notifications, user, fail, cookie);
  registerEmailNotifications(app, store, user);
  const access = (req: Request) => { const u = user(req); const id = String(req.params.id); if (!store.canRead(id, u)) fail(404, 'Incidente no disponible.'); return { u, id, incident: store.incident(id) }; };
  const owner = (req: Request) => { const r = access(req); if (r.incident.creator.id !== r.u.id) fail(403, 'Solo quien emitió el incidente puede realizar esta acción.'); return r; };
  registerAudio(app, store, access, fail, options.audioConverter);
  registerEnrollment(app, store, admin, fail, options.publicOrigin);
  registerNotices(app, store, user, fail);
  // Unread notices per Novedades section, so each section shows its own badge.
  const unread = (rows: Record<string, unknown>[]) => { const byKind = { porter: 0, community: 0, report: 0 } as Record<'porter' | 'community' | 'report', number>; for (const r of rows) byKind[r.kind as keyof typeof byKind] = Number(r.n); return { unreadNotices: byKind.porter + byKind.community + byKind.report, unreadByKind: byKind }; };
  const login = (res: express.Response, u: Member) => {
    res.cookie('mb_session', store.createSession(u.id), sessionCookie);
    res.json({ user: u });
  };
  registerPin(app, store, user, fail, login, options.email);
  app.get('/api/status', (_req, res) => res.json({ name: options.name ?? 'MiBarrio', demo, serviceMode: options.publicOrigin ? 'online' : 'local-pilot', pushReady: store.notificationsEnabled, hardwareReady: false, pinResetReady: !!options.email?.ready, deployCommit: process.env.DEPLOY_COMMIT ?? null }));
  app.get('/api/demo-accounts', (_req, res) => { if (!demo) fail(404, 'No disponible.'); res.json(store.members().filter(m => m.id.startsWith('demo-'))); });
  app.post('/api/demo-login', (req, res) => {
    if (!demo) fail(404, 'No disponible.');
    const { id } = z.object({ id: text(80) }).parse(req.body);
    const u = store.member(id);
    if (!u?.active || !u.id.startsWith('demo-')) fail(403, 'Perfil de prueba no disponible.');
    login(res, u);
  });
  app.post('/api/login', (req, res) => {
    const { email, pin } = z.object({ email: z.string().trim().email().max(254).transform(s => s.toLowerCase()), pin: z.string().regex(/^\d{4}$/) }).strict().parse(req.body);
    const key = req.ip ?? 'local';
    const attempt = loginAttempts.get(key);
    if (attempt && attempt.until > Date.now() && attempt.count >= 30) fail(429, 'Demasiados intentos. Esperá unos minutos.');
    if (!attempt || attempt.until <= Date.now()) loginAttempts.set(key, { count: 1, until: Date.now() + 10 * 60000 });
    else attempt.count++;
    const accountKey = tokenHash(email);
    const limit = store.get('SELECT * FROM login_limits WHERE account_hash=?', accountKey);
    if (limit && Number(limit.blocked_until) > Date.now()) fail(429, 'Demasiados intentos. Volvé a intentar en 15 minutos.');
    const memberRow = store.get('SELECT id,password_hash,active FROM members WHERE email=?', email);
    const pendingRow = memberRow ? null : store.get("SELECT id,password_hash,status FROM registration_requests WHERE email=? AND status IN ('pending','rejected')", email);
    const row = memberRow ?? (pendingRow ? { ...pendingRow, active: 1 } : null);
    // Constant-cost password work also for unknown accounts.
    const valid = passwordMatches(pin, row ? String(row.password_hash) : `00000000000000000000000000000000:${'00'.repeat(64)}`);
    if (!row || !row.active || !valid) {
      const failed = limit && Number(limit.reset_at) > Date.now() ? Number(limit.failed) + 1 : 1;
      store.run('INSERT INTO login_limits VALUES (?,?,?,?) ON CONFLICT(account_hash) DO UPDATE SET failed=excluded.failed,reset_at=excluded.reset_at,blocked_until=excluded.blocked_until', accountKey, failed, Date.now() + 15 * 60000, failed >= 5 ? Date.now() + 15 * 60000 : 0);
      fail(401, 'Correo o PIN incorrectos.');
    }
    store.run('DELETE FROM login_limits WHERE account_hash=?', accountKey);
    loginAttempts.delete(key);
    if (pendingRow) { res.json({ pending: true, status: pendingRow.status }); return; }
    login(res, store.member(String(row.id))!);
  });
  app.post('/api/logout', (req, res) => {
    store.run('DELETE FROM sessions WHERE token_hash=?', tokenHash(cookie(req)));
    res.clearCookie('mb_session', { path: '/', sameSite: 'strict', secure: Boolean(options.secureCookie) }); res.json({ ok: true });
  });
  app.get('/api/bootstrap', (req, res) => {
    const u = user(req);
    const neighborhood = store.get('SELECT * FROM neighborhood WHERE id=1');
    res.json({ user: u, members: store.members(), contacts: ['porter', 'manager'].includes(u.role) ? [] : store.all('SELECT contact_id FROM contacts WHERE member_id=?', u.id).map(r => String(r.contact_id)),
      incidents: store.incidents(u), sirens: store.sirens(u), houses: store.houses(), ...unread(store.all(`SELECT n.kind, COUNT(*) AS n FROM neighborhood_notices n WHERE n.status NOT IN ('archived','resolved') AND n.author_id<>?1
        AND NOT EXISTS (SELECT 1 FROM notice_reads r WHERE r.notice_id=n.id AND r.member_id=?1)
        AND ((n.kind='porter' AND EXISTS (SELECT 1 FROM notice_recipients p WHERE p.notice_id=n.id AND p.member_id=?1)) OR n.kind='community' OR (n.kind='report' AND ?2 IN ('manager','admin'))) GROUP BY n.kind`, u.id, u.role)),
      pendingVisits: Number(store.get("SELECT COUNT(*) AS n FROM visits v JOIN members m ON m.id=v.host_id WHERE v.status='pending' AND v.ends_at>? AND m.active=1 AND (? IN ('porter','admin') OR v.host_id=?)", now(), u.role, u.id)?.n ?? 0),
      config: { name: neighborhood ? String(neighborhood.name) : options.name ?? 'MiBarrio', location: neighborhood ? String(neighborhood.location) : 'Carlos Spegazzini, Ezeiza', mapCenter: { lat: neighborhood?.center_lat == null ? -34.927686 : Number(neighborhood.center_lat), lng: neighborhood?.center_lng == null ? -58.607191 : Number(neighborhood.center_lng) }, expectedHouses: neighborhood?.expected_houses == null ? null : Number(neighborhood.expected_houses), demo, pushReady: store.notificationsEnabled, hardwareReady: false, serviceMode: options.publicOrigin ? 'online' : 'local-pilot' } });
  });
  app.put('/api/contacts', (req, res) => {
    const u = user(req);
    if (u.role === 'porter') fail(403, 'Portería envía avisos a todo el barrio y no tiene círculo privado.');
    if (u.role === 'manager') fail(403, 'La administración del barrio no tiene círculo privado.');
    const { ids } = z.object({ ids: z.array(text(80)).max(500) }).parse(req.body);
    const unique = [...new Set(ids)];
    for (const id of unique) if (id === u.id || !store.member(id)?.active) fail(422, 'Elegí contactos activos distintos a tu cuenta.');
    store.transaction(() => {
      store.run('DELETE FROM contacts WHERE member_id=?', u.id);
      for (const id of unique) store.run('INSERT INTO contacts VALUES (?,?)', u.id, id);
    }); res.json({ ids: unique });
  });
  app.post('/api/incidents', (req, res) => {
    const u = user(req);
    const body = z.object({ kind: z.enum(['panic', 'alert']), audience: z.enum(['private', 'house']).default('private'), recipients: z.array(text(80)).max(1000).default([]), note: z.string().trim().max(1000).default(''), requestKey: z.string().uuid(), position: pos.optional() }).strict().parse(req.body);
    if (u.role === 'manager' && body.kind !== 'panic') fail(403, 'La administración del barrio puede activar un pánico. Para informar, publicá un aviso.');
    const hash = tokenHash(JSON.stringify({ kind: body.kind, audience: body.audience, recipients: [...new Set(body.recipients)].sort(), note: body.note }));
    const existing = store.get('SELECT id,request_hash FROM incidents WHERE creator_id=? AND request_key=?', u.id, body.requestKey);
    if (existing) {
      if (existing.request_hash !== hash) fail(409, 'Este identificador ya corresponde a otra solicitud.');
      return res.json(store.incident(String(existing.id)));
    }
    if (body.position) validatePosition(body.position);
    const community = body.kind === 'panic' || u.role === 'porter';
    const household = !community && body.audience === 'house';
    if (household && !store.get('SELECT code FROM houses WHERE code=?', u.house)) fail(422, 'Tu cuenta necesita una casa válida. Consultá a administración.');
    const recipients = household ? store.members().filter(m => m.id !== u.id && m.role !== 'porter' && m.house === u.house).map(m => m.id) : community ? store.members().filter(m => m.id !== u.id).map(m => m.id) : [...new Set(body.recipients)];
    if (!community && !recipients.length) fail(422, household ? 'Todavía no hay otros miembros aprobados en tu casa.' : 'Elegí al menos un vecino o Portería.');
    for (const id of recipients) if (id === u.id || !store.member(id)?.active) fail(422, 'La lista incluye un contacto no disponible.');
    const id = randomUUID(); const time = now();
    store.transaction(() => {
      store.run('INSERT INTO incidents (id,creator_id,kind,note,created_at,updated_at,request_key,request_hash,position_json,position_received_at) VALUES (?,?,?,?,?,?,?,?,?,?)', id, u.id, body.kind, body.note, time, time, body.requestKey, hash, body.position ? JSON.stringify(body.position) : null, body.position ? time : null);
      store.run('UPDATE incidents SET audience=?,household=?,creator_house=? WHERE id=?', community ? 'community' : 'private', Number(household), u.house, id);
      for (const recipient of recipients) store.run('INSERT INTO participants (incident_id,member_id) VALUES (?,?)', id, recipient);
      store.event(id, u.id, 'created'); store.queue(id, 'created');
    }); res.status(201).json(store.incident(id));
  });
  app.get('/api/incidents/:id', (req, res) => { const r = access(req); res.json(r.incident); });
  app.post('/api/incidents/:id/ack', (req, res) => {
    const { u, id, incident } = access(req);
    if (incident.status === 'resolved' || incident.status === 'cancelled') fail(409, 'El incidente ya finalizó.');
    if (incident.creator.id === u.id) fail(422, 'El emisor no confirma recepción de su propio incidente.');
    store.transaction(() => {
      const changed = store.run('UPDATE participants SET acknowledged_at=? WHERE incident_id=? AND member_id=? AND acknowledged_at IS NULL', now(), id, u.id);
      if (changed.changes) store.event(id, u.id, 'acknowledged');
    }); res.json(store.incident(id));
  });
  app.post('/api/incidents/:id/claim', (req, res) => {
    const { u, id, incident } = access(req);
    if (incident.creator.id === u.id) fail(422, 'Pediste ayuda. Otro participante puede tomar el caso.');
    if (u.role === 'porter' || u.role === 'manager') fail(403, 'Podés confirmar lectura y contactar; la ayuda la coordinan los vecinos.');
    store.transaction(() => {
      const changed = store.run("UPDATE incidents SET claimed_by=?,status='claimed' WHERE id=? AND status='open' AND claimed_by IS NULL", u.id, id);
      if (!changed.changes) fail(409, 'Otro vecino tomó el caso o el incidente ya finalizó.');
      store.run('UPDATE participants SET acknowledged_at=COALESCE(acknowledged_at,?) WHERE incident_id=? AND member_id=?', now(), id, u.id);
      store.event(id, u.id, 'claimed'); store.queue(id, 'claimed');
    }); res.json(store.incident(id));
  });
  app.post('/api/incidents/:id/:action', (req, res, next) => {
    const action = String(req.params.action);
    if (!['resolve', 'cancel', 'release'].includes(action)) return next();
    const { u, id, incident } = access(req);
    if (incident.status === 'resolved' || incident.status === 'cancelled') fail(409, 'El incidente ya finalizó.');
    if (action === 'cancel' && incident.creator.id !== u.id) fail(403, 'Solo el emisor puede cancelar.');
    if (action === 'resolve' && incident.creator.id !== u.id && incident.claimedBy?.id !== u.id) fail(403, 'Solo el emisor o quien ayuda puede resolver.');
    if (action === 'release' && incident.claimedBy?.id !== u.id) fail(403, 'Solo quien tomó el caso puede liberarlo.');
    store.transaction(() => {
      if (action === 'release') store.run("UPDATE incidents SET status='open',claimed_by=NULL WHERE id=?", id);
      else {
        store.run('UPDATE incidents SET status=? WHERE id=?', action === 'cancel' ? 'cancelled' : 'resolved', id);
        store.run('UPDATE tracking SET stopped_at=COALESCE(stopped_at,?) WHERE incident_id=?', now(), id);
      }
      store.event(id, u.id, action === 'release' ? 'released' : action === 'cancel' ? 'cancelled' : 'resolved');
      store.queue(id, action);
    }); res.json(store.incident(id));
  });
  app.post('/api/incidents/:id/position', (req, res) => {
    const { u, id, incident } = owner(req); const p = pos.parse(req.body); validatePosition(p);
    if (['resolved', 'cancelled'].includes(incident.status)) fail(409, 'El incidente ya finalizó.');
    store.transaction(() => {
      store.run('UPDATE incidents SET position_json=?,position_received_at=? WHERE id=?', JSON.stringify(p), now(), id);
      store.event(id, u.id, 'position_shared');
    }); res.json(store.incident(id));
  });
  app.post('/api/incidents/:id/tracking', (req, res) => {
    const { u, id, incident } = owner(req);
    z.object({ consent: z.literal(true) }).parse(req.body);
    if (['resolved', 'cancelled'].includes(incident.status)) fail(409, 'El incidente ya finalizó.');
    if (incident.tracking) fail(409, 'Esta sesión ya fue iniciada. No se renueva automáticamente.');
    const trackingId = randomUUID();
    store.transaction(() => {
      store.run('INSERT INTO tracking (id,incident_id,expires_at) VALUES (?,?,?)', trackingId, id, new Date(Date.now() + 60 * 60000).toISOString());
      store.event(id, u.id, 'tracking_started');
    }); res.json(store.incident(id));
  });
  app.post('/api/incidents/:id/tracking/points', (req, res) => {
    const { incident } = owner(req); const p = pos.parse(req.body); validatePosition(p);
    const t = incident.tracking;
    if (!t || t.stoppedAt || t.expiresAt <= now() || ['resolved', 'cancelled'].includes(incident.status)) fail(410, 'La sesión de ubicación terminó.');
    store.run('INSERT OR IGNORE INTO tracking_points VALUES (?,?,?,?,?)', randomUUID(), t.id, JSON.stringify(p), now(), p.measuredAt);
    res.json({ ok: true, expiresAt: t.expiresAt });
  });
  app.post('/api/incidents/:id/tracking/stop', (req, res) => {
    const { u, id, incident } = owner(req);
    if (!incident.tracking) fail(404, 'No hay sesión de ubicación.');
    store.transaction(() => {
      const change = store.run('UPDATE tracking SET stopped_at=? WHERE incident_id=? AND stopped_at IS NULL', now(), id);
      if (change.changes) store.event(id, u.id, 'tracking_stopped');
    }); res.json(store.incident(id));
  });
  app.post('/api/sirens', (req, res) => {
    const u = user(req); const { label, model } = z.object({ label: text(80), model: text(120) }).strict().parse(req.body);
    const id = randomUUID(); store.run('INSERT INTO sirens (id,owner_id,label,model,created_at) VALUES (?,?,?,?,?)', id, u.id, label, model, now());
    store.audit(u.id, 'siren_registered_unverified', id); res.status(201).json(store.sirens(u));
  });
  app.patch('/api/sirens/:id', (req, res) => {
    const u = user(req); const { communityOptIn } = z.object({ communityOptIn: z.boolean() }).strict().parse(req.body);
    const id = String(req.params.id);
    const changed = store.run('UPDATE sirens SET community_opt_in=? WHERE id=? AND owner_id=?', Number(communityOptIn), id, u.id);
    if (!changed.changes) fail(404, 'Equipo no disponible.');
    store.audit(u.id, communityOptIn ? 'siren_opted_in' : 'siren_opted_out', id); res.json(store.sirens(u));
  });
  app.delete('/api/sirens/:id', (req, res) => {
    const u = user(req); const id = String(req.params.id);
    if (!store.run('DELETE FROM sirens WHERE id=? AND owner_id=?', id, u.id).changes) fail(404, 'Equipo no disponible.');
    store.audit(u.id, 'siren_removed', id); res.json(store.sirens(u));
  });
  app.post('/api/admin/invitations', (req, res) => {
    const u = admin(req); const body = z.object({ name: text(100), house: text(40), role: z.enum(['resident', 'porter', 'manager']).default('resident') }).strict().parse(req.body);
    if (body.role === 'resident' && store.houses().length && !store.get('SELECT code FROM houses WHERE code=?', body.house)) fail(422, 'Elegí una casa del padrón.');
    const token = randomBytes(32).toString('base64url'); const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    store.run('INSERT INTO invitations VALUES (?,?,?,?,?,?,?)', tokenHash(token), body.name, body.house, body.role, expiresAt, null, u.id);
    store.audit(u.id, 'invitation_created', tokenHash(token)); res.status(201).json({ token, expiresAt });
  });
  app.get('/api/invitations/:token', (req, res) => {
    const r = store.get('SELECT name,house,role FROM invitations WHERE token_hash=? AND used_at IS NULL AND expires_at>?', tokenHash(String(req.params.token)), now());
    if (!r) fail(404, 'La invitación venció o ya se utilizó.'); res.json(r);
  });
  app.post('/api/register', (req, res) => {
    const emailField = z.string().trim().email().max(254).transform(s => s.toLowerCase());
    const { token, email, pin } = z.object({ token: text(100), email: emailField, emailConfirmation: emailField, pin: z.string().regex(/^\d{4}$/) }).strict()
      .refine(body => body.email === body.emailConfirmation, { message: 'Los correos no coinciden.', path: ['emailConfirmation'] }).parse(req.body);
    const id = randomUUID();
    const hash = passwordHash(pin);
    store.transaction(() => {
      const invite = store.get('SELECT * FROM invitations WHERE token_hash=? AND used_at IS NULL AND expires_at>?', tokenHash(token), now());
      if (!invite) fail(404, 'La invitación venció o ya se utilizó.');
      if (invite.role === 'resident' && store.houses().length && !store.get('SELECT code FROM houses WHERE code=?', String(invite.house))) fail(422, 'La casa de esta invitación no está en el padrón. Consultá a administración.');
      if (store.get('SELECT id FROM members WHERE email=?', email)) fail(409, 'No se pudo crear esta cuenta. Consultá a administración.');
      store.run('INSERT INTO members VALUES (?,?,?,?,?,?,1)', id, String(invite.name), String(invite.house), String(invite.role), email, hash);
      store.run('INSERT INTO email_preferences (member_id,email,enabled) VALUES (?,?,1)', id, email);
      store.run('UPDATE invitations SET used_at=? WHERE token_hash=?', now(), tokenHash(token));
      store.audit(String(invite.created_by), 'member_registered', id);
    }); login(res, store.member(id)!);
  });
  // A neighbor who forgot the PIN cannot recover it alone. Administration sets a new one and tells them.
  // Sessions are kept on purpose: revoking them would silently stop panic notifications on their phones.
  app.post('/api/admin/members/:id/pin', (req, res) => {
    const u = admin(req); const id = String(req.params.id);
    const { pin } = z.object({ pin: z.string().regex(/^\d{4}$/, 'El PIN tiene que tener 4 números.') }).strict().parse(req.body);
    const row = store.get('SELECT email,active FROM members WHERE id=?', id);
    if (!row || !row.active) fail(404, 'Cuenta no disponible.');
    store.transaction(() => {
      store.run('UPDATE members SET password_hash=? WHERE id=?', passwordHash(pin), id);
      store.run('DELETE FROM login_limits WHERE account_hash=?', tokenHash(String(row!.email)));
      store.audit(u.id, 'member_pin_reset', id);
    });
    res.json({ ok: true });
  });
  // Delete an account for good (wrong enrollment, a test account) so its email can enroll again.
  // Accounts with history (alerts, visits, notices, actions) are only deactivated, to keep records intact.
  app.delete('/api/admin/members/:id', (req, res) => {
    const u = admin(req); const id = String(req.params.id);
    const row = store.get('SELECT role,email FROM members WHERE id=?', id);
    if (!row) fail(404, 'Cuenta no disponible.');
    if (id === u.id || row!.role === 'admin') fail(422, 'No se puede borrar una cuenta de administración.');
    const history = [
      'SELECT 1 FROM incidents WHERE creator_id=?1 OR claimed_by=?1', 'SELECT 1 FROM participants WHERE member_id=?1', 'SELECT 1 FROM incident_events WHERE actor_id=?1',
      'SELECT 1 FROM visits WHERE host_id=?1 OR entered_by=?1 OR exited_by=?1', 'SELECT 1 FROM visit_events WHERE actor_id=?1',
      'SELECT 1 FROM neighborhood_notices WHERE author_id=?1 OR updated_by=?1', 'SELECT 1 FROM notice_answers WHERE member_id=?1', 'SELECT 1 FROM invitations WHERE created_by=?1', 'SELECT 1 FROM registration_requests WHERE reviewed_by=?1',
    ].some(sql => store.get(sql + ' LIMIT 1', id));
    if (history) fail(409, 'Esta cuenta tiene historial en el barrio. Dala de baja en lugar de borrarla.');
    store.transaction(() => {
      for (const sql of ['DELETE FROM push_deliveries WHERE event_id IN (SELECT id FROM push_events WHERE recipient_id=?)', 'DELETE FROM push_events WHERE recipient_id=?', 'DELETE FROM email_jobs WHERE recipient_id=?', 'DELETE FROM outbox WHERE recipient_id=?',
        'DELETE FROM push_devices WHERE member_id=?', 'DELETE FROM sessions WHERE member_id=?', 'DELETE FROM email_preferences WHERE member_id=?', 'DELETE FROM contacts WHERE member_id=?1 OR contact_id=?1',
        'DELETE FROM sirens WHERE owner_id=?', 'DELETE FROM notice_reads WHERE member_id=?', 'DELETE FROM notice_recipients WHERE member_id=?', 'DELETE FROM audit WHERE actor_id=?']) store.run(sql, id);
      store.run('DELETE FROM registration_requests WHERE email=?', String(row!.email));
      store.run('DELETE FROM login_limits WHERE account_hash=?', tokenHash(String(row!.email)));
      store.run('DELETE FROM members WHERE id=?', id);
      store.audit(u.id, 'member_deleted', id);
    });
    res.json({ ok: true });
  });
  app.patch('/api/admin/members/:id', (req, res) => {
    const u = admin(req); const id = String(req.params.id); const { active, house } = z.object({ active: z.boolean().optional(), house: text(40).optional() }).strict().refine(b => b.active !== undefined || b.house !== undefined).parse(req.body);
    if (house !== undefined && !store.get('SELECT code FROM houses WHERE code=?', house)) fail(422, 'Elegí una casa del padrón.');
    if (id === u.id && active === false) fail(422, 'No podés desactivar tu propia cuenta.');
    if (!store.member(id)) fail(404, 'Cuenta no disponible.');
    store.transaction(() => {
      if (house !== undefined) { if (['porter', 'manager'].includes(store.member(id)?.role ?? '')) fail(422, 'Portería y la administración del barrio no pertenecen a una casa.'); store.run('UPDATE members SET house=? WHERE id=?', house, id); store.audit(u.id, 'member_house_changed', id); }
      if (active !== undefined) store.run('UPDATE members SET active=? WHERE id=?', Number(active), id);
      if (active === false) {
        store.run('DELETE FROM sessions WHERE member_id=?', id);
        store.run('DELETE FROM contacts WHERE member_id=? OR contact_id=?', id, id);
        store.run('UPDATE sirens SET community_opt_in=0 WHERE owner_id=?', id);
        store.run('UPDATE tracking SET stopped_at=COALESCE(stopped_at,?) WHERE incident_id IN (SELECT id FROM incidents WHERE creator_id=?)', now(), id);
        store.run("UPDATE incidents SET status='open',claimed_by=NULL,updated_at=? WHERE status='claimed' AND claimed_by=?", now(), id);
      }
      if (active !== undefined) store.audit(u.id, active ? 'member_enabled' : 'member_disabled', id);
    }); res.json({ ok: true });
  });
  app.put('/api/admin/neighborhood', (req, res) => {
    const u = admin(req); const body = z.object({ name: text(100), location: text(150), mapCenter: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).strict().optional(), expectedHouses: z.number().int().min(1).max(10000).nullable().optional() }).strict().parse(req.body);
    store.transaction(() => {
      const old = store.get('SELECT * FROM neighborhood WHERE id=1');
      store.run('INSERT INTO neighborhood (id,name,location,center_lat,center_lng,expected_houses) VALUES (1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,location=excluded.location,center_lat=excluded.center_lat,center_lng=excluded.center_lng,expected_houses=excluded.expected_houses', body.name, body.location, body.mapCenter?.lat ?? (old?.center_lat == null ? null : Number(old.center_lat)), body.mapCenter?.lng ?? (old?.center_lng == null ? null : Number(old.center_lng)), body.expectedHouses === undefined ? old?.expected_houses == null ? null : Number(old.expected_houses) : body.expectedHouses);
      store.audit(u.id, 'neighborhood_updated', '1');
    });
    res.json(body);
  });
  app.post('/api/admin/houses/import', (req, res) => {
    const u = admin(req); const { houses } = z.object({ houses: z.array(houseSchema).min(1).max(1000) }).strict().parse(req.body);
    if (new Set(houses.map(h => h.code)).size !== houses.length) fail(422, 'Hay códigos de casa repetidos en la carga.');
    store.transaction(() => {
      for (const h of houses) {
        if (store.get('SELECT code FROM houses WHERE code=?', h.code)) fail(409, `La casa ${h.code} ya existe. Editala por separado.`);
        store.run('INSERT INTO houses VALUES (?,?,?,?)', h.code, h.label, h.lat, h.lng);
      }
      store.audit(u.id, 'houses_imported', String(houses.length));
    }); res.status(201).json({ houses: store.houses(), imported: houses.length });
  });
  app.put('/api/admin/house-locations', (req, res) => {
    const u = admin(req);
    const { locations } = z.object({ locations: z.array(z.object({ code: text(40), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).strict()).min(1).max(1000) }).strict().parse(req.body);
    if (new Set(locations.map(h => h.code)).size !== locations.length) fail(422, 'Hay casas repetidas en el marcado.');
    store.transaction(() => {
      for (const h of locations) {
        if (!store.get('SELECT code FROM houses WHERE code=?', h.code)) fail(404, `Casa ${h.code} no disponible.`);
        store.run('UPDATE houses SET lat=?,lng=? WHERE code=?', h.lat, h.lng, h.code);
      }
      store.audit(u.id, 'house_locations_updated', String(locations.length));
    });
    res.json({ houses: store.houses() });
  });
  app.put('/api/admin/houses/:code', (req, res) => {
    const u = admin(req); const h = houseSchema.parse(req.body);
    if (h.code !== String(req.params.code)) fail(422, 'El código de la casa no se puede cambiar.');
    if (!store.get('SELECT code FROM houses WHERE code=?', h.code)) fail(404, 'Casa no disponible.');
    store.transaction(() => { store.run('UPDATE houses SET label=?,lat=?,lng=? WHERE code=?', h.label, h.lat, h.lng, h.code); store.audit(u.id, 'house_updated', h.code); });
    res.json(h);
  });
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Ruta no disponible.')));
  app.use((error: unknown, _req: Request, res: express.Response, _next: express.NextFunction) => {
    if (error && typeof error === 'object' && 'status' in error && error.status === 413) { res.status(413).json({ error: 'Carga demasiado grande. Dividí el archivo en grupos más pequeños.' }); return; }
    if (error instanceof ZodError) { res.status(422).json({ error: 'Revisá los datos ingresados.', details: error.issues.map(e => ({ field: e.path.join('.'), message: e.message })) }); return; }
    if (error instanceof HttpError) { res.status(error.status).json({ error: error.message }); return; }
    if (error instanceof SyntaxError) { res.status(400).json({ error: 'La solicitud no es válida.' }); return; }
    console.error('Error interno:', error instanceof Error ? error.message : 'unknown');
    res.status(500).json({ error: 'No se pudo completar la acción. Volvé a intentar.' });
  });
  return app;
}
