import type { Express, Request } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Store, now, passwordHash, passwordMatches, tokenHash } from './store.js';
import type { Member } from '../shared/types.js';

// autoApprove: the owner does not know every neighbor, so a link can create active accounts at once.
// The link still expires in 30 days and can be closed or renewed; administration can delete or deactivate accounts.
type Link = { token: string; enabled: boolean; expiresAt: string; autoApprove?: boolean };
export function registerEnrollment(app: Express, store: Store, admin: (req: Request) => Member, fail: (status: number, message: string) => never, origin?: string) {
  const link = (): Link | null => { const row = store.get("SELECT value FROM app_secrets WHERE name='enrollment'"); return row ? JSON.parse(String(row.value)) as Link : null; };
  const view = (req: Request) => { const value = link(); return { enabled: !!value?.enabled && value.expiresAt > now(), autoApprove: value?.autoApprove === true, expiresAt: value?.expiresAt ?? null, url: value ? (origin ?? req.protocol + '://' + req.get('host')) + '/app#alta=' + value.token : null }; };
  const validLink = (token: string) => { const value = link(); if (!value || !value.enabled || value.expiresAt <= now() || tokenHash(token) !== tokenHash(value.token)) fail(404, 'La inscripción está cerrada o el enlace venció. Consultá a administración.'); };
  app.get('/api/admin/enrollment', (req, res) => { admin(req); res.json(view(req)); });
  app.put('/api/admin/enrollment', (req, res) => {
    const u = admin(req), body = z.object({ enabled: z.boolean(), renew: z.boolean().default(false), autoApprove: z.boolean().optional() }).strict().parse(req.body);
    let value = link();
    if (!value || body.renew || (body.enabled && value.expiresAt <= now())) value = { token: randomBytes(32).toString('base64url'), enabled: body.enabled, expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() };
    else value.enabled = body.enabled;
    if (body.autoApprove !== undefined) value.autoApprove = body.autoApprove;
    store.transaction(() => { store.run("INSERT INTO app_secrets VALUES ('enrollment',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value", JSON.stringify(value)); store.audit(u.id, body.renew ? 'enrollment_renewed' : body.enabled ? 'enrollment_opened' : 'enrollment_closed', 'neighborhood'); });
    res.json(view(req));
  });
  app.get('/api/enrollment/:token', (req, res) => {
    validLink(String(req.params.token));
    res.json({ name: String(store.get('SELECT name FROM neighborhood WHERE id=1')?.name ?? 'MiBarrio'), autoApprove: link()?.autoApprove === true, houses: store.houses().map(h => ({ code: h.code, label: h.label })) });
  });
  app.post('/api/enrollment', (req, res) => {
    const email = z.string().trim().email().max(254).transform(v => v.toLowerCase());
    const body = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), name: z.string().trim().min(2).max(100), house: z.string().trim().min(1).max(40), email, emailConfirmation: email, pin: z.string().regex(/^\d{4}$/), requestKey: z.string().uuid() }).strict().refine(v => v.email === v.emailConfirmation, 'Los correos no coinciden.').parse(req.body);
    validLink(body.token);
    if (!store.get('SELECT code FROM houses WHERE code=?', body.house)) fail(422, 'Elegí una casa del padrón.');
    const key = tokenHash('enrollment:' + (req.ip ?? 'local')), limit = store.get('SELECT * FROM login_limits WHERE account_hash=?', key);
    if (limit && Number(limit.reset_at) > Date.now() && Number(limit.failed) >= 100) fail(429, 'Demasiadas solicitudes. Volvé a intentar más tarde.');
    store.run('INSERT INTO login_limits VALUES (?,?,?,0) ON CONFLICT(account_hash) DO UPDATE SET failed=excluded.failed,reset_at=excluded.reset_at', key, limit && Number(limit.reset_at) > Date.now() ? Number(limit.failed) + 1 : 1, Date.now() + 3600000);
    const prior = store.get('SELECT * FROM registration_requests WHERE request_key=?', body.requestKey);
    if (prior) {
      if (prior.email !== body.email || prior.name !== body.name || prior.house !== body.house || !passwordMatches(body.pin, String(prior.password_hash))) fail(409, 'Este envío corresponde a otra solicitud.');
      res.json({ pending: true, status: prior.status }); return;
    }
    if (store.get('SELECT id FROM members WHERE email=?', body.email) || store.get("SELECT id FROM registration_requests WHERE email=? AND status!='rejected'", body.email)) fail(409, 'Este correo ya tiene una cuenta o solicitud. Probá ingresar con tu PIN.');
    if (Number(store.get("SELECT COUNT(*) AS n FROM registration_requests WHERE status='pending'")?.n ?? 0) >= 2000) fail(429, 'Hay muchas solicitudes pendientes. Consultá a administración.');
    const hash = passwordHash(body.pin);
    if (link()?.autoApprove) {
      const id = randomUUID();
      store.transaction(() => {
        store.run("INSERT INTO registration_requests (id,name,house,email,password_hash,created_at,request_key,status,reviewed_at) VALUES (?,?,?,?,?,?,?,'approved',?) ON CONFLICT(email) DO UPDATE SET id=excluded.id,name=excluded.name,house=excluded.house,password_hash=excluded.password_hash,status='approved',created_at=excluded.created_at,reviewed_at=excluded.reviewed_at,request_key=excluded.request_key", id, body.name, body.house, body.email, hash, now(), body.requestKey, now());
        store.run('INSERT INTO members VALUES (?,?,?,?,?,?,1)', id, body.name, body.house, 'resident', body.email, hash);
        store.run('INSERT INTO email_preferences (member_id,email,enabled) VALUES (?,?,1)', id, body.email);
        store.audit(id, 'registration_auto_approved', id);
      });
      res.status(201).json({ pending: false, status: 'approved' }); return;
    }
    store.run("INSERT INTO registration_requests (id,name,house,email,password_hash,created_at,request_key) VALUES (?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET id=excluded.id,name=excluded.name,house=excluded.house,password_hash=excluded.password_hash,status='pending',created_at=excluded.created_at,reviewed_at=NULL,reviewed_by=NULL,request_key=excluded.request_key", randomUUID(), body.name, body.house, body.email, hash, now(), body.requestKey);
    res.status(201).json({ pending: true, status: 'pending' });
  });
  app.get('/api/admin/registrations', (req, res) => { admin(req); res.json(store.all("SELECT id,name,house,email,created_at FROM registration_requests WHERE status='pending' ORDER BY created_at,id")); });
  app.patch('/api/admin/registrations/:id', (req, res) => {
    const u = admin(req), body = z.object({ decision: z.enum(['approve','reject']), house: z.string().trim().min(1).max(40).optional() }).strict().parse(req.body);
    store.transaction(() => {
      const row = store.get("SELECT * FROM registration_requests WHERE id=? AND status='pending'", String(req.params.id));
      if (!row) fail(409, 'La solicitud ya se revisó o no está disponible.');
      const house = body.house ?? String(row.house);
      if (body.decision === 'approve') {
        if (!store.get('SELECT code FROM houses WHERE code=?', house)) fail(422, 'Elegí una casa del padrón.');
        if (store.get('SELECT id FROM members WHERE email=?', String(row.email))) fail(409, 'Ese correo ya tiene una cuenta. Rechazá la solicitud duplicada.');
        store.run('INSERT INTO members VALUES (?,?,?,?,?,?,1)', String(row.id), String(row.name), house, 'resident', String(row.email), String(row.password_hash));
        store.run('INSERT INTO email_preferences (member_id,email,enabled) VALUES (?,?,1)', String(row.id), String(row.email));
      }
      store.run('UPDATE registration_requests SET status=?,house=?,reviewed_at=?,reviewed_by=? WHERE id=?', body.decision === 'approve' ? 'approved' : 'rejected', house, now(), u.id, String(row.id));
      store.audit(u.id, body.decision === 'approve' ? 'registration_approved' : 'registration_rejected', String(row.id));
    }); res.json({ ok: true });
  });
}
