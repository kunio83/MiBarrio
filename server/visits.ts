import type { Express, Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Member } from '../shared/types.js';
import { visitToken } from '../shared/visits.js';
import { Store, now, tokenHash } from './store.js';

export function registerVisits(app: Express, store: Store, user: (req: Request) => Member, fail: (status: number, message: string) => never, publicOrigin?: string) {
  const porter = (req: Request) => { const u = user(req); if (!['porter','admin'].includes(u.role)) fail(403, 'Solo portería puede registrar ingresos y salidas.'); return u; };
  const access = (req: Request) => {
    const u = user(req), id = String(req.params.id);
    const row = store.get('SELECT * FROM visits WHERE id=?', id);
    if (!row || (!['porter', 'admin'].includes(u.role) && row.host_id !== u.id)) fail(404, 'Visita no disponible.');
    return { u, id, row: row! };
  };
  const tokenSchema = z.object({ code: z.string().max(512) }).strict();
  function byToken(req: Request) {
    const { code } = tokenSchema.parse(req.body), token = visitToken(code, publicOrigin ?? `${req.protocol}://${req.get('host')}`);
    if (!token) fail(404, 'Pase no disponible.');
    return store.get('SELECT * FROM visits WHERE token_hash=?', tokenHash(token)) ?? fail(404, 'Pase no disponible.');
  }
  app.post('/api/visit-passes/view', (req, res) => {
    const row = byToken(req), v = store.visit(String(row.id));
    res.json({ state: v.state, startsAt: v.startsAt, endsAt: v.endsAt });
  });
  app.post('/api/visits/scan', (req, res) => {
    const u = porter(req), row = byToken(req);
    store.audit(u.id, 'visit_scanned', String(row.id)); res.json(store.visit(String(row.id)));
  });
  app.get('/api/visits', (req, res) => {
    const u = user(req);
    const query = z.object({ filter: z.enum(['pending','inside','history']).default('pending'), q: z.string().trim().max(80).default(''), cursor: z.string().max(300).optional() }).parse(req.query);
    let sql = 'SELECT v.id,v.created_at FROM visits v JOIN members m ON m.id=v.host_id WHERE 1=1'; const args: (string | number)[] = [];
    if (!['porter', 'admin'].includes(u.role)) { sql += ' AND v.host_id=?'; args.push(u.id); }
    if (query.filter === 'pending') { sql += " AND v.status='pending' AND v.ends_at>? AND m.active=1"; args.push(now()); }
    else if (query.filter === 'inside') sql += " AND v.status='entered'";
    else { sql += " AND (v.status IN ('cancelled','exited') OR (v.status='pending' AND (v.ends_at<=? OR m.active=0)))"; args.push(now()); }
    if (query.q) { sql += " AND instr(lower(v.guest_name || ' ' || v.plate || ' ' || v.house),lower(?))>0"; args.push(query.q); }
    if (query.cursor) {
      let cursor: { date: string; id: string };
      try { cursor = z.object({ date: z.string().datetime(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString())); }
      catch { fail(422, 'Página no válida.'); }
      sql += ' AND (v.created_at<? OR (v.created_at=? AND v.id<?))'; args.push(cursor!.date, cursor!.date, cursor!.id);
    }
    const rows = store.all(sql + ' ORDER BY v.created_at DESC,v.id DESC LIMIT 51', ...args), page = rows.slice(0,50), last = page.at(-1);
    res.json({ items: page.map(r => store.visit(String(r.id))), nextCursor: rows.length > 50 && last ? Buffer.from(JSON.stringify({ date: last.created_at, id: last.id })).toString('base64url') : null });
  });
  app.post('/api/visits', (req, res) => {
    const u = user(req); if (u.role !== 'resident') fail(403, 'La invitación la crea el vecino anfitrión.');
    const body = z.object({ guestName: z.string().trim().min(2).max(100), plate: z.string().trim().max(16).default(''), startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }), requestKey: z.string().uuid() }).strict().parse(req.body);
    const start = new Date(body.startsAt), end = new Date(body.endsAt);
    const normalized = { guestName: body.guestName, plate: body.plate.toUpperCase(), startsAt: start.toISOString(), endsAt: end.toISOString() };
    const hash = tokenHash(JSON.stringify(normalized));
    const previous = store.get('SELECT * FROM visits WHERE host_id=? AND request_key=?', u.id, body.requestKey);
    if (previous) { if (previous.request_hash !== hash) fail(409, 'Esta solicitud ya corresponde a otra visita.'); return res.json(store.visit(String(previous.id))); }
    if (end.getTime() <= Date.now() || end <= start || end.getTime() - start.getTime() > 7 * 86400000 || start.getTime() > Date.now() + 90 * 86400000) fail(422, 'Elegí un horario válido: hasta 7 días de duración y 90 días de anticipación.');
    if (store.houses().length && !store.get('SELECT code FROM houses WHERE code=?', u.house)) fail(422, 'Tu casa no está en el padrón. Consultá a administración.');
    const id = randomUUID(), nonce = randomUUID(), token = store.visitPass(id, nonce);
    store.transaction(() => {
      store.run('INSERT INTO visits (id,host_id,house,guest_name,plate,starts_at,ends_at,created_at,token_hash,pass_nonce,request_key,request_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, u.id, u.house, normalized.guestName, normalized.plate, normalized.startsAt, normalized.endsAt, now(), tokenHash(token), nonce, body.requestKey, hash);
      store.visitEvent(id, u.id, 'created');
    }); res.status(201).json(store.visit(id));
  });
  app.get('/api/visits/:id/pass', (req, res) => {
    const { u, id, row } = access(req);
    if (row.host_id !== u.id) fail(403, 'Solo el anfitrión puede compartir el pase.');
    const v = store.visit(id); if (!['authorized','scheduled'].includes(v.state)) fail(409, 'Este pase ya no se puede compartir.');
    res.json({ token: store.visitPass(id, String(row.pass_nonce)) });
  });
  app.get('/api/visits/:id', (req, res) => { const { id } = access(req); res.json(store.visit(id)); });
  app.post('/api/visits/:id/cancel', (req, res) => {
    const { u, id, row } = access(req);
    if (u.role === 'porter' || (row.host_id !== u.id && u.role !== 'admin')) fail(403, 'Solo el anfitrión o administración puede cancelar.');
    if (row.status === 'cancelled') return res.json(store.visit(id));
    store.transaction(() => {
      if (!store.run("UPDATE visits SET status='cancelled' WHERE id=? AND status='pending'", id).changes) fail(409, 'La visita ya ingresó o finalizó.');
      store.visitEvent(id, u.id, 'cancelled');
    }); res.json(store.visit(id));
  });
  app.post('/api/visits/:id/enter', (req, res) => {
    const u = porter(req), id = String(req.params.id);
    const { requestKey } = z.object({ identityConfirmed: z.literal(true), requestKey: z.string().uuid() }).strict().parse(req.body);
    store.transaction(() => {
      const row = store.get('SELECT * FROM visits WHERE id=?', id); if (!row) fail(404, 'Visita no disponible.');
      if (row.entry_key === requestKey && row.entered_by === u.id) return;
      if (store.visit(id).state !== 'authorized') fail(409, 'Pase fuera de horario, revocado, vencido o ya utilizado.');
      if (!store.run("UPDATE visits SET status='entered',entered_at=?,entered_by=?,entry_key=? WHERE id=? AND status='pending'", now(), u.id, requestKey, id).changes) fail(409, 'La visita ya fue registrada.');
      store.visitEvent(id, u.id, 'entered');
    }); res.json(store.visit(id));
  });
  app.post('/api/visits/:id/exit', (req, res) => {
    const u = porter(req), id = String(req.params.id);
    const { requestKey } = z.object({ requestKey: z.string().uuid() }).strict().parse(req.body);
    store.transaction(() => {
      const row = store.get('SELECT * FROM visits WHERE id=?', id); if (!row) fail(404, 'Visita no disponible.');
      if (row.exit_key === requestKey && row.exited_by === u.id) return;
      if (!store.run("UPDATE visits SET status='exited',exited_at=?,exited_by=?,exit_key=? WHERE id=? AND status='entered'", now(), u.id, requestKey, id).changes) fail(409, 'La visita no está dentro del barrio.');
      store.visitEvent(id, u.id, 'exited');
    }); res.json(store.visit(id));
  });
}
