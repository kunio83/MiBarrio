import type { Express, Request, Response } from 'express';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { Member } from '../shared/types.js';
import type { EmailSender } from './email-provider.js';
import { Store, passwordHash, passwordMatches, tokenHash } from './store.js';

// A neighbor who forgot the PIN gets a 6-digit code by email instead of waiting for administration.
// Codes last 15 minutes and allow 5 tries; at most one email every 2 minutes and 5 a day per account.
// The answer never says whether an email belongs to an account. Sessions on other phones are kept so
// panic notifications keep arriving there.
const CODE_MS = 15 * 60000, RESEND_MS = 2 * 60000, DAILY = 5, TRIES = 5;
const pin = z.string().regex(/^\d{4}$/, 'El PIN tiene que tener 4 números.');
const email = z.string().trim().email().max(254).transform(s => s.toLowerCase());

export function registerPin(app: Express, store: Store, user: (req: Request) => Member, fail: (status: number, message: string) => never, login: (res: Response, u: Member) => void, sender?: EmailSender) {
  app.post('/api/pin-reset/request', async (req, res) => {
    const body = z.object({ email }).strict().parse(req.body);
    if (!sender?.ready) fail(503, 'El correo no está disponible. Pedile un PIN nuevo a la administración de MiBarrio.');
    const account = tokenHash('pin:' + body.email), time = Date.now(), day = new Date().toISOString().slice(0, 10);
    const row = store.get('SELECT * FROM pin_codes WHERE account_hash=?', account);
    if (row && time - Number(row.sent_at) < RESEND_MS) fail(429, 'Ya te mandamos un código. Esperá 2 minutos para pedir otro.');
    const sentToday = row && row.day === day ? Number(row.sent_today) : 0;
    if (sentToday >= DAILY) fail(429, 'Pediste muchos códigos hoy. Probá mañana o pedile el PIN a la administración.');
    const member = store.get('SELECT id FROM members WHERE email=? AND active=1', body.email);
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    store.run('INSERT INTO pin_codes VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_hash) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts=0,sent_at=excluded.sent_at,day=excluded.day,sent_today=excluded.sent_today',
      account, member ? tokenHash(account + code) : '', time + CODE_MS, 0, time, day, sentToday + 1);
    if (member) {
      try { await sender.send({ to: body.email, subject: `Tu código de MiBarrio: ${code}`, text: `Tu código para elegir un PIN nuevo en MiBarrio es ${code}.\n\nVence en 15 minutos. Si no lo pediste, ignorá este correo: tu PIN sigue igual.`, key: `pin-${account.slice(0, 16)}-${time}` }); }
      catch { store.run('UPDATE pin_codes SET sent_at=0 WHERE account_hash=?', account); fail(502, 'No pudimos enviar el correo. Probá de nuevo en un rato.'); }
      store.audit(String(member.id), 'pin_code_sent', String(member.id));
    }
    res.json({ ok: true });
  });
  app.post('/api/pin-reset/confirm', (req, res) => {
    const body = z.object({ email, code: z.string().regex(/^\d{6}$/, 'El código tiene 6 números.'), pin }).strict().parse(req.body);
    const account = tokenHash('pin:' + body.email), row = store.get('SELECT * FROM pin_codes WHERE account_hash=?', account);
    if (!row || !row.code_hash || Number(row.expires_at) < Date.now() || Number(row.attempts) >= TRIES) fail(422, 'El código venció o no es válido. Pedí uno nuevo.');
    if (row!.code_hash !== tokenHash(account + body.code)) { store.run('UPDATE pin_codes SET attempts=attempts+1 WHERE account_hash=?', account); fail(422, 'El código no coincide. Revisalo en tu correo.'); }
    const member = store.get('SELECT id FROM members WHERE email=? AND active=1', body.email) ?? fail(422, 'El código venció o no es válido. Pedí uno nuevo.');
    store.transaction(() => {
      store.run('UPDATE members SET password_hash=? WHERE id=?', passwordHash(body.pin), String(member.id));
      store.run('UPDATE pin_codes SET code_hash=\'\' WHERE account_hash=?', account);
      store.run('DELETE FROM login_limits WHERE account_hash=?', tokenHash(body.email));
      store.audit(String(member.id), 'pin_reset_by_email', String(member.id));
    });
    login(res, store.member(String(member.id))!);
  });
  app.post('/api/account/pin', (req, res) => {
    const u = user(req), body = z.object({ currentPin: pin, pin }).strict().parse(req.body);
    const row = store.get('SELECT password_hash FROM members WHERE id=?', u.id)!;
    if (!passwordMatches(body.currentPin, String(row.password_hash))) fail(422, 'El PIN actual no es correcto.');
    store.run('UPDATE members SET password_hash=? WHERE id=?', passwordHash(body.pin), u.id); store.audit(u.id, 'pin_changed', u.id);
    res.json({ ok: true });
  });
}
