import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { Store, now } from '../server/store.js';
import { createApp } from '../server/app.js';
import { EmailNotifications } from '../server/email-notifications.js';
import type { EmailMessage } from '../server/email-provider.js';

let store: Store, service: EmailNotifications, server: Server, base: string, sent: EmailMessage[], failSend: boolean;
async function req(path: string, cookie = '', method = 'GET', body?: unknown) {
  const response = await fetch(base+'/api'+path, { method, headers: { Cookie: cookie, 'X-MiBarrio': '1', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
}
async function as(id: string) { return (await req('/demo-login', '', 'POST', { id: `demo-${id}` })).cookie; }
async function enable(cookie: string) {
  assert.equal((await req('/notifications/email', cookie, 'POST')).status, 200);
}
async function incident(cookie: string, kind = 'alert', recipients = ['demo-martin']) {
  const r = await req('/incidents', cookie, 'POST', { kind, recipients, note: 'SECRETO DEL VECINO', requestKey: randomUUID() }); assert.equal(r.status, 201); return r.body;
}
beforeEach(async () => {
  store = new Store(':memory:', true); sent = []; failSend = false;
  service = new EmailNotifications(store, { ready: true, async send(message) { if (failSend) throw { statusCode: 503 }; sent.push(message); } }, 'https://barrio.test');
  server = createApp(store, { demo: true, emailNotifications: service }).listen(0,'127.0.0.1'); await new Promise<void>(r=>server.once('listening',r));
  const address=server.address(); assert(address && typeof address !== 'string'); base=`http://127.0.0.1:${address.port}`;
});
afterEach(async () => { await service.stop(); server.closeAllConnections(); await new Promise<void>(r=>server.close(()=>r())); store.close(); });

test('correo automático exige sesión, no envía códigos y permite activar o desactivar solo la cuenta propia', async () => {
  assert.equal((await req('/notifications/email')).status,401);
  assert.equal((await req('/notifications/email','','POST')).status,401);
  const m=await as('martin');
  assert.equal((await req('/notifications/email',m)).body.enabled,true);
  assert.equal((await req('/notifications/email',m,'DELETE')).status,200);
  assert.equal((await req('/notifications/email',m)).body.enabled,false);
  assert.equal((await req('/notifications/email',m,'POST',{email:'otro@example.com'})).status,422);
  await enable(m); assert.equal((await req('/notifications/email',m)).body.enabled,true);
  assert.equal(sent.length,0);
  assert.equal((await req('/notifications/email/request-code',m,'POST')).status,404);
  assert.equal((await req('/notifications/email/verify',m,'POST',{code:'123456'})).status,404);
});

test('una invitación activa el correo al registrar, sin consumo del cupo ni comprobación adicional',async()=>{
  const admin=await as('admin');
  const invite=await req('/admin/invitations',admin,'POST',{name:'Vecina',house:'1',role:'resident'});
  assert.equal(invite.status,201);
  const registered=await req('/register','','POST',{token:invite.body.token,email:'vecina@example.com',emailConfirmation:' VECINA@example.com ',pin:'7854'});
  assert.equal(registered.status,200);
  assert.equal((await req('/notifications/email',registered.cookie)).body.enabled,true);
  assert.equal(sent.length,0);assert.equal(store.get('SELECT COUNT(*) n FROM email_send_budget')!.n,0);
});

test('correo privado respeta destinatarios y no incluye GPS, nombre ni nota; no depende de una sesión push',async()=>{
  const maria=await as('maria'),martin=await as('martin');await enable(martin);await enable(await as('admin'));sent=[];
  const i=await incident(maria);await req('/logout',martin,'POST');await service.drain();
  assert.equal(sent.length,1);assert(sent[0].text.includes(i.id));assert(!JSON.stringify(sent[0]).includes('SECRETO'));assert(!JSON.stringify(sent[0]).includes('María'));
  assert(sent[0].text.includes('https://barrio.test/app?incident='));await service.drain();assert.equal(sent.length,1);
});
test('pánico envía por defecto a todo el barrio, salvo al emisor o quien desactivó el correo',async()=>{
  const maria=await as('maria');await req('/notifications/email',await as('clara'),'DELETE');sent=[];
  await incident(maria,'panic',[]);await service.drain();assert.equal(sent.length,3);assert(sent.every(m=>m.subject.includes('Pánico')));
  assert.equal(store.get('SELECT COUNT(*) n FROM email_jobs')!.n,3);
});
test('desactivar correo, dar de baja y cancelar el incidente impiden envíos pendientes',async()=>{
  const maria=await as('maria'),martin=await as('martin');await enable(martin);sent=[];
  await incident(maria);await req('/notifications/email',martin,'DELETE');await service.drain();assert.equal(sent.length,0);
  store.run('UPDATE email_preferences SET enabled=1');const i=await incident(maria);await req(`/incidents/${i.id}/cancel`,maria,'POST');await service.drain();assert.equal(sent.length,0);
  await incident(maria);store.run('UPDATE members SET active=0 WHERE id=?','demo-martin');await service.drain();assert.equal(sent.length,0);
});
test('reintentos persisten y los avisos vencidos no se envían al recuperar el proveedor',async()=>{
  const maria=await as('maria');await enable(await as('martin'));sent=[];await incident(maria);failSend=true;await service.drain();
  assert.equal(store.get('SELECT attempts FROM email_jobs')!.attempts,1);store.run('UPDATE email_jobs SET next_attempt_at=?',now());failSend=false;
  const restarted=new EmailNotifications(store,service.sender,'https://barrio.test');await restarted.drain();assert.equal(sent.length,1);
  await incident(maria);store.run("UPDATE email_jobs SET expires_at=? WHERE status='pending'",new Date(Date.now()-1000).toISOString());await restarted.drain();assert.equal(sent.length,1);
});
test('el límite de envíos evita conservar alarmas para el día siguiente',async()=>{
  const maria=await as('maria');await incident(maria);await service.drain();assert.equal(sent.length,1);
  await incident(maria);sent=[];
  const limited=new EmailNotifications(store,service.sender,'https://barrio.test',1);await limited.drain();assert.equal(sent.length,0);
  assert.equal(store.get("SELECT status FROM email_jobs ORDER BY created_at DESC LIMIT 1")!.status,'quota_exceeded');assert.equal(limited.reserve(),false);
});

test('migración elimina los códigos, activa cuentas anteriores y conserva bajas explícitas al reiniciar',()=>{
  mkdirSync(join(process.cwd(),'.artifacts'),{recursive:true});
  const directory=mkdtempSync(join(process.cwd(),'.artifacts','email-migration-'));
  const path=join(directory,'migration.sqlite');
  let legacy: Store | undefined;
  try {
    legacy=new Store(path,true);
    legacy.db.exec(`DROP TABLE email_preferences;
      CREATE TABLE email_preferences (member_id TEXT PRIMARY KEY REFERENCES members(id),email TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,verified_at TEXT,code_hash TEXT,code_expires_at TEXT,attempts INTEGER NOT NULL DEFAULT 0,requested_at TEXT);`);
    legacy.run('INSERT INTO email_preferences (member_id,email,enabled,verified_at) VALUES (?,?,0,?)','demo-martin','demo-martin@example.invalid',now());
    legacy.run('INSERT INTO email_preferences (member_id,email,enabled,code_hash) VALUES (?,?,0,?)','demo-clara','demo-clara@example.invalid','old-code-hash');
    legacy.close(); legacy=new Store(path);
    assert.equal(legacy.get('SELECT enabled FROM email_preferences WHERE member_id=?','demo-martin')!.enabled,0);
    assert.equal(legacy.get('SELECT enabled FROM email_preferences WHERE member_id=?','demo-clara')!.enabled,1);
    assert.deepEqual(legacy.all('PRAGMA table_info(email_preferences)').map(c=>c.name),['member_id','email','enabled']);
    legacy.close(); legacy=new Store(path);
    assert.equal(legacy.get('SELECT enabled FROM email_preferences WHERE member_id=?','demo-martin')!.enabled,0);
  } finally { legacy?.close(); rmSync(directory,{recursive:true,force:true}); }
});
