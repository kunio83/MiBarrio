import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
async function verify(cookie: string) {
  assert.equal((await req('/notifications/email/request-code', cookie, 'POST')).status, 202);
  const code = sent.at(-1)!.text.match(/\b\d{6}\b/)![0];
  assert.equal((await req('/notifications/email/verify', cookie, 'POST', { code })).status, 200); return code;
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

test('correo exige sesión, confirma solo la dirección de la cuenta y el código es de un solo uso', async () => {
  assert.equal((await req('/notifications/email')).status,401);
  const m=await as('martin'); const code=await verify(m);
  const status=(await req('/notifications/email',m)).body; assert(status.enabled && status.verified);
  assert.equal(sent[0].to,store.get('SELECT email FROM members WHERE id=?','demo-martin')!.email);
  assert(!JSON.stringify(store.get('SELECT * FROM email_preferences')).includes(code));
  assert.equal((await req('/notifications/email/verify',m,'POST',{code})).status,422);
  assert.equal((await req('/notifications/email/request-code',m,'POST')).status,429);
});
test('códigos vencidos y cinco intentos incorrectos no habilitan correo',async()=>{
  const m=await as('martin');await req('/notifications/email/request-code',m,'POST');const valid=sent.at(-1)!.text.match(/\b\d{6}\b/)![0];const code=valid==='111111'?'222222':'111111';
  for(let i=0;i<5;i++)assert.equal((await req('/notifications/email/verify',m,'POST',{code})).status,422);
  assert.equal((await req('/notifications/email/verify',m,'POST',{code:valid})).status,422);
  assert.equal((await req('/notifications/email',m)).body.enabled,false);
  store.run('UPDATE email_preferences SET attempts=0,code_expires_at=?',new Date(Date.now()-1000).toISOString());
  assert.equal((await req('/notifications/email/verify',m,'POST',{code:valid})).status,422);
});
test('correo privado respeta destinatarios y no incluye GPS, nombre ni nota; no depende de una sesión push',async()=>{
  const maria=await as('maria'),martin=await as('martin');await verify(martin);await verify(await as('admin'));sent=[];
  const i=await incident(maria);await req('/logout',martin,'POST');await service.drain();
  assert.equal(sent.length,1);assert(sent[0].text.includes(i.id));assert(!JSON.stringify(sent[0]).includes('SECRETO'));assert(!JSON.stringify(sent[0]).includes('María'));
  assert(sent[0].text.includes('https://barrio.test/app?incident='));await service.drain();assert.equal(sent.length,1);
});
test('pánico envía a todos los destinatarios con correo confirmado; no al emisor ni a cuentas sin confirmar',async()=>{
  const maria=await as('maria');await verify(maria);await verify(await as('martin'));await verify(await as('porteria'));sent=[];
  await incident(maria,'panic',[]);await service.drain();assert.equal(sent.length,2);assert(sent.every(m=>m.subject.includes('Pánico')));
  assert.equal(store.get('SELECT COUNT(*) n FROM email_jobs')!.n,2);
});
test('desactivar correo, dar de baja y cancelar el incidente impiden envíos pendientes',async()=>{
  const maria=await as('maria'),martin=await as('martin');await verify(martin);sent=[];
  await incident(maria);await req('/notifications/email',martin,'DELETE');await service.drain();assert.equal(sent.length,0);
  store.run('UPDATE email_preferences SET enabled=1');const i=await incident(maria);await req(`/incidents/${i.id}/cancel`,maria,'POST');await service.drain();assert.equal(sent.length,0);
  await incident(maria);store.run('UPDATE members SET active=0 WHERE id=?','demo-martin');await service.drain();assert.equal(sent.length,0);
});
test('reintentos persisten y los avisos vencidos no se envían al recuperar el proveedor',async()=>{
  const maria=await as('maria');await verify(await as('martin'));sent=[];await incident(maria);failSend=true;await service.drain();
  assert.equal(store.get('SELECT attempts FROM email_jobs')!.attempts,1);store.run('UPDATE email_jobs SET next_attempt_at=?',now());failSend=false;
  const restarted=new EmailNotifications(store,service.sender,'https://barrio.test');await restarted.drain();assert.equal(sent.length,1);
  await incident(maria);store.run("UPDATE email_jobs SET expires_at=? WHERE status='pending'",new Date(Date.now()-1000).toISOString());await restarted.drain();assert.equal(sent.length,1);
});
test('el límite incluye códigos de verificación y evita dejar alarmas en cola para el día siguiente',async()=>{
  const maria=await as('maria');await verify(await as('martin'));sent=[];await incident(maria);
  const limited=new EmailNotifications(store,service.sender,'https://barrio.test',1);await limited.drain();assert.equal(sent.length,0);
  assert.equal(store.get('SELECT status FROM email_jobs')!.status,'quota_exceeded');assert.equal(limited.reserve(),false);
});
