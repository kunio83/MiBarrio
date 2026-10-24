import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';
import { memberAppPath } from '../shared/app-links.js';

async function fixture() {
  const store = new Store(':memory:',true); store.run("INSERT INTO houses VALUES ('12','Casa 12',NULL,NULL)"); store.run("INSERT INTO houses VALUES ('18','Casa 18',NULL,NULL)");
  const server = createApp(store,{demo:true}).listen(0,'127.0.0.1'); await new Promise<void>(done=>server.once('listening',done));
  const address=server.address(); assert(address && typeof address !== 'string');
  const req=async(path:string,cookie='',method='GET',body?:unknown)=>{const r=await fetch('http://127.0.0.1:'+address.port+'/api'+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json','X-MiBarrio':'1'},body:body===undefined?undefined:JSON.stringify(body)});return{status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]??''};};
  const login=async(id:string)=>(await req('/demo-login','','POST',{id:'demo-'+id})).cookie;
  const admin=await login('admin'); const link=await req('/admin/enrollment',admin,'PUT',{enabled:true}); const token=new URL(link.body.url).hash.slice(6);
  const signup=(email:string,house='12')=>({token,name:'Vecina '+email.split('@')[0],house,email,emailConfirmation:email,pin:'1234',requestKey:randomUUID()});
  return{store,req,login,admin,token,signup,close:async()=>{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));store.close();}};
}
test('registro múltiple por casa queda pendiente, no filtra datos y solo administración aprueba',async()=>{
  const f=await fixture();try{
    const publicInfo=await f.req('/enrollment/'+f.token);assert.equal(publicInfo.status,200);assert.equal(publicInfo.body.houses[0].lat,undefined);assert.equal(publicInfo.body.members,undefined);
    for(const email of ['uno@example.com','dos@example.com'])assert.equal((await f.req('/enrollment','','POST',f.signup(email))).status,201);
    assert.equal(f.store.members().length,5);
    const pendingLogin=await f.req('/login','','POST',{email:'uno@example.com',pin:'1234'});assert.equal(pendingLogin.status,200);assert.equal(pendingLogin.body.pending,true);assert.equal(pendingLogin.cookie,'');
    assert.equal((await f.req('/bootstrap')).status,401);
    const rows=(await f.req('/admin/registrations',f.admin)).body;assert.equal(rows.length,2);assert.equal(rows[0].password_hash,undefined);
    assert.equal((await f.req('/admin/registrations',await f.login('porteria'))).status,403);
    assert.equal((await f.req('/admin/members/'+rows[0].id,f.admin,'PATCH',{active:true})).status,404);
    assert.equal((await f.req('/admin/registrations/'+rows[0].id,await f.login('maria'),'PATCH',{decision:'approve'})).status,403);
    for(const row of rows)assert.equal((await f.req('/admin/registrations/'+row.id,f.admin,'PATCH',{decision:'approve'})).status,200);
    assert.equal(f.store.members().filter(m=>m.house==='12').length,3);
    const active=await f.req('/login','','POST',{email:'uno@example.com',pin:'1234'});assert(active.cookie);assert.equal((await f.req('/bootstrap',active.cookie)).status,200);
    assert.equal((await f.req('/admin/registrations/'+rows[0].id,f.admin,'PATCH',{decision:'approve'})).status,409);
  }finally{await f.close();}
});
test('enlace renovable y cerrable, correo repetido, casa válida, rol limitado y reintento único',async()=>{
  const f=await fixture();try{
    const body=f.signup('uno@example.com');assert.equal((await f.req('/enrollment','','POST',{...body,emailConfirmation:'otro@example.com'})).status,422);
    assert.equal((await f.req('/enrollment','','POST',{...body,house:'999'})).status,422);
    assert.equal((await f.req('/enrollment','','POST',{...body,role:'admin'})).status,422);
    assert.equal((await f.req('/enrollment','','POST',body)).status,201);assert.equal((await f.req('/enrollment','','POST',body)).status,200);
    assert.equal((await f.req('/enrollment','','POST',{...body,name:'Otro nombre'})).status,409);
    assert.equal((await f.req('/enrollment','','POST',{...body,requestKey:randomUUID()})).status,409);
    await f.req('/admin/enrollment',f.admin,'PUT',{enabled:false});assert.equal((await f.req('/enrollment/'+f.token)).status,404);assert.equal((await f.req('/enrollment','','POST',f.signup('dos@example.com'))).status,404);
    await f.req('/admin/enrollment',f.admin,'PUT',{enabled:true,renew:true});assert.equal((await f.req('/enrollment/'+f.token)).status,404);
    assert.equal((await f.req('/admin/registrations',f.admin)).body.length,1);
  }finally{await f.close();}
});
test('rechazo permite nueva solicitud y la aprobación puede corregir la casa',async()=>{
  const f=await fixture();try{
    await f.req('/enrollment','','POST',f.signup('uno@example.com'));const row=(await f.req('/admin/registrations',f.admin)).body[0];
    await f.req('/admin/registrations/'+row.id,f.admin,'PATCH',{decision:'reject'});
    assert.equal((await f.req('/login','','POST',{email:'uno@example.com',pin:'1234'})).body.status,'rejected');
    assert.equal((await f.req('/enrollment','','POST',f.signup('uno@example.com'))).status,201);const replacement=(await f.req('/admin/registrations',f.admin)).body[0];
    await f.req('/admin/registrations/'+replacement.id,f.admin,'PATCH',{decision:'approve',house:'18'});assert.equal(f.store.member(replacement.id)?.house,'18');
  }finally{await f.close();}
});
test('Mi casa ignora destinatarios ajenos, conserva audiencia y no incluye incorporaciones posteriores',async()=>{
  const f=await fixture();try{
    await f.req('/admin/members/demo-martin',f.admin,'PATCH',{house:'12'});const maria=await f.login('maria'),martin=await f.login('martin');
    const body={kind:'alert',audience:'house',recipients:['demo-clara','demo-porteria'],requestKey:randomUUID(),note:'Para mi casa'};
    const created=await f.req('/incidents',maria,'POST',body);assert.equal(created.status,201);assert.equal(created.body.audience,'house');assert.deepEqual(created.body.recipients.map((m:{id:string})=>m.id),['demo-martin']);
    assert.equal((await f.req('/incidents/'+created.body.id,martin)).status,200);
    for(const id of ['clara','admin','porteria'])assert.equal((await f.req('/incidents/'+created.body.id,await f.login(id))).status,404);
    await f.req('/admin/members/demo-clara',f.admin,'PATCH',{house:'12'});assert.equal((await f.req('/incidents/'+created.body.id,await f.login('clara'))).status,404);
    assert.equal((await f.req('/incidents',maria,'POST',body)).body.id,created.body.id);
    assert.equal((await f.req('/incidents',maria,'POST',{...body,audience:'private'})).status,409);
    assert.equal(f.store.all('SELECT recipient_id FROM outbox').length,1);
    await f.req('/admin/members/demo-maria',f.admin,'PATCH',{house:'18'});
    assert.equal((await f.req('/incidents/'+created.body.id,maria)).body.creator.house,'12');
    assert.equal((await f.req('/incidents',maria,'POST',{...body,requestKey:randomUUID()})).status,422);
  }finally{await f.close();}
});
test('Mi casa exige otro miembro aprobado y portería sigue enviando a todo el barrio',async()=>{
  const f=await fixture();try{
    const body={kind:'alert',audience:'house',recipients:[],requestKey:randomUUID()};assert.equal((await f.req('/incidents',await f.login('maria'),'POST',body)).status,422);
    const porter=await f.req('/incidents',await f.login('porteria'),'POST',body);assert.equal(porter.body.audience,'community');assert.equal(porter.body.recipients.length,4);
    assert.equal((await f.req('/admin/members/demo-maria',f.admin,'PATCH',{house:'999'})).status,422);
    assert.equal((await f.req('/admin/members/demo-porteria',f.admin,'PATCH',{house:'12'})).status,422);
  }finally{await f.close();}
});
test('App Links de inscripción aceptan solo token y dominio propios',()=>{
  const origin='https://mibarrio.example',token='a'.repeat(43);assert.equal(memberAppPath(origin+'/app#alta='+token,origin),'/app#alta='+token);
  assert.equal(memberAppPath('https://evil.example/app#alta='+token,origin),null);assert.equal(memberAppPath(origin+'/app#alta='+token+'&alta='+token,origin),null);assert.equal(memberAppPath(origin+'/app?evil=1#alta='+token,origin),null);
});

test('aprobación automática: el vecino entra al instante, con las mismas validaciones y volviendo a manual cuando se desactiva',async()=>{
  const f=await fixture();try{
    const on=await f.req('/admin/enrollment',f.admin,'PUT',{enabled:true,autoApprove:true});assert.equal(on.body.autoApprove,true);
    assert.equal((await f.req('/admin/enrollment',(await f.login('maria')),'PUT',{enabled:true,autoApprove:false})).status,403,'solo administración cambia el modo');
    const created=await f.req('/enrollment','','POST',f.signup('auto@example.com'));assert.equal(created.status,201);assert.equal(created.body.status,'approved');
    const entry=await f.req('/login','','POST',{email:'auto@example.com',pin:'1234'});assert.equal(entry.status,200);assert.notEqual(entry.cookie,'');
    assert.equal((await f.req('/bootstrap',entry.cookie)).status,200,'ve el barrio sin esperar');
    assert.equal((await f.req('/admin/registrations',f.admin)).body.length,0,'no quedan pendientes');
    assert.equal((await f.req('/enrollment','','POST',f.signup('auto@example.com'))).status,409,'no repite correos');
    assert.equal((await f.req('/enrollment','','POST',f.signup('otra@example.com','99'))).status,422,'la casa tiene que existir');
    await f.req('/admin/enrollment',f.admin,'PUT',{enabled:true,autoApprove:false});
    const manual=await f.req('/enrollment','','POST',f.signup('manual@example.com'));assert.equal(manual.body.status,'pending');
    await f.req('/admin/enrollment',f.admin,'PUT',{enabled:false});
    assert.equal((await f.req('/enrollment','','POST',f.signup('cerrado@example.com'))).status,404,'con el enlace cerrado no entra nadie');
  }finally{await f.close();}
});
