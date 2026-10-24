import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import express from 'express';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';
const store=new Store(':memory:',true);store.run("INSERT INTO houses VALUES ('12','Casa 12',NULL,NULL)");store.run("INSERT INTO houses VALUES ('18','Casa 18',NULL,NULL)");
const app=createApp(store,{demo:true});app.use(express.static(resolve('dist')));app.get('/{*path}',(_req,res)=>res.sendFile(resolve('dist/index.html')));
const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const address=server.address();assert(address && typeof address !== 'string');const base='http://127.0.0.1:'+address.port;
const browser=await chromium.launch({channel:process.env.MIBARRIO_BROWSER??(process.platform==='win32'?'chrome':'chromium'),headless:true});
try{
const admin=await browser.newContext({viewport:{width:390,height:844}}),page=await admin.newPage(),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
const post=async(path:string,data:unknown)=>{const r=await admin.request.post(base+'/api'+path,{headers:{'X-MiBarrio':'1'},data});assert(r.ok());return r.json();};await post('/demo-login',{id:'demo-admin'});
await page.goto(base+'/app');await page.getByRole('button',{name:'Cuenta',exact:true}).click();await page.getByRole('button',{name:'Administración',exact:true}).click();await page.getByRole('button',{name:'Abrir inscripción',exact:true}).click();await page.getByLabel('Enlace para WhatsApp').waitFor();const url=await page.getByLabel('Enlace para WhatsApp').inputValue();
mkdirSync('.artifacts/enrollment',{recursive:true});await page.screenshot({path:'.artifacts/enrollment/admin-link.png'});
const guest=await browser.newContext({viewport:{width:390,height:844}}),g=await guest.newPage();g.on('pageerror',e=>errors.push(e.message));await g.goto(url);await g.getByRole('combobox',{name:/Tu casa/}).selectOption('12');await g.getByLabel('Nombre y apellido').fill('Lucía de ejemplo');await g.getByLabel('Correo electrónico',{exact:true}).fill('lucia@example.com');await g.getByLabel('Reingresá tu correo').fill('lucia@example.com');await g.getByLabel('Elegí un PIN de 4 números').fill('1234');
assert.equal(await g.getByLabel('Reingresá tu correo').getAttribute('autocomplete'),'off');
for(const width of [320,390,768]){await g.setViewportSize({width,height:900});assert(await g.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
await g.setViewportSize({width:390,height:844});const scan=await new AxeBuilder({page:g}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();assert.deepEqual(scan.violations.map(v=>v.id),[]);await g.screenshot({path:'.artifacts/enrollment/register.png'});
await g.getByRole('button',{name:'Crear mi cuenta',exact:true}).click();await g.getByRole('heading',{name:'Tu cuenta está creada'}).waitFor();await g.screenshot({path:'.artifacts/enrollment/registered.png'});await g.getByRole('button',{name:'Comprobar aprobación',exact:true}).click();await g.getByText('Todavía falta la aprobación de administración.',{exact:true}).waitFor();assert.equal((await guest.request.get(base+'/api/bootstrap')).status(),401);
await page.getByRole('button',{name:'Actualizar solicitudes',exact:true}).click();await page.getByText('Lucía de ejemplo',{exact:true}).waitFor();await page.screenshot({path:'.artifacts/enrollment/approve.png'});await page.getByRole('button',{name:'Aprobar',exact:true}).click();await page.getByText('No hay altas pendientes.',{exact:true}).waitFor();
await g.getByRole('button',{name:'Comprobar aprobación',exact:true}).click();await g.getByRole('button',{name:'Mi casa',exact:false}).waitFor();await g.screenshot({path:'.artifacts/enrollment/home.png'});await g.getByRole('button',{name:'Mi casa',exact:false}).click();await g.getByRole('heading',{name:'Avisar a mi casa'}).waitFor();await g.getByLabel('Compartir ubicación',{exact:false}).uncheck();await g.screenshot({path:'.artifacts/enrollment/house-alert.png'});await g.getByRole('button',{name:'Enviar a mi casa',exact:true}).click();await g.getByRole('heading',{name:'Aviso a mi casa',exact:true}).waitFor();const incident=store.all('SELECT id FROM incidents')[0];assert(incident);const item=store.incident(String(incident.id));assert.equal(item.audience,'house');assert.deepEqual(item.recipients.map(m=>m.id),['demo-maria']);await g.getByRole('heading',{name:'Audio opcional'}).waitFor();await g.screenshot({path:'.artifacts/enrollment/house-detail.png'});
assert.deepEqual((await new AxeBuilder({page:g}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id),[]);
const outsider=await admin.request.get(base+'/api/incidents/'+incident.id);assert.equal(outsider.status(),404);assert.deepEqual(errors,[]);console.log('Registro por enlace, aprobación, entrada, Mi casa, aislamiento y WCAG verificados en navegador.');
}finally{await browser.close();server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));store.close();}
