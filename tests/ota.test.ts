import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {verifyOta,shouldDownloadOta,type OtaRelease} from '../shared/ota';
import {createOtaRuntime,type Updater} from '../shared/ota-lifecycle';
const keys=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const release:OtaRelease={schema:1,version:'ota-'+'a'.repeat(40),native:'b'.repeat(64),sequence:2201,url:'bundle.zip',sha256:'c'.repeat(64),size:1000};
const envelope=(r:unknown)=>{const payload=JSON.stringify(r);return {payload,signature:sign('RSA-SHA256',Buffer.from(payload),keys.privateKey).toString('base64')};};
const manifest='https://example.com/downloads/ota.json';
test('OTA: signed manifest, integrity metadata and restricted HTTPS destination',async()=>{
 const r=await verifyOta(envelope(release),keys.publicKey,manifest);
 assert.equal(r.url,'https://example.com/downloads/bundle.zip');assert.equal(r.sha256,release.sha256);
 const modified=envelope(release); modified.payload=modified.payload.replace('2201','2202');
 await assert.rejects(verifyOta(modified,keys.publicKey,manifest));
 await assert.rejects(verifyOta({...modified,signature:'bad'},keys.publicKey,manifest));
 for(const url of ['https://evil.com/a.zip','../outside.zip','http://example.com/downloads/a.zip','bundle.apk','bundle.zip?redirect=1'])
  await assert.rejects(verifyOta(envelope({...release,url}),keys.publicKey,manifest));
 await assert.rejects(verifyOta(envelope({...release,size:40*1024*1024}),keys.publicKey,manifest));
});
test('OTA: refuses incompatible native shell, replay, current and failed versions',()=>{
 assert.equal(shouldDownloadOta(release,release.native,'builtin',0,[]),true);
 assert.equal(shouldDownloadOta(release,'different','builtin',0,[]),false);
 assert.equal(shouldDownloadOta(release,release.native,release.version,0,[]),false);
 assert.equal(shouldDownloadOta(release,release.native,'builtin',2201,[]),false);
 assert.equal(shouldDownloadOta(release,release.native,'builtin',0,[release.version]),false);
});
function fixture(){
 const map=new Map<string,string>();const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};
 let current={id:'builtin',version:'1',status:'success'},downloads=0,sets=0,available=true;
 const downloaded={id:'new-id',version:release.version,status:'pending'};
 const updater:Updater={
 current:async()=>({bundle:current}),list:async()=>({bundles:available?[downloaded]:[]}),
 set:async()=>{sets++;throw Error('simulated JS context destroyed');},
 notifyAppReady:async()=>({bundle:current}),
 download:async options=>{downloads++;assert.equal(options.checksum,release.sha256);return downloaded;}
 };
 const runtime=()=>createOtaRuntime(updater,storage,release.native,'old',async()=>release);
 return {map,updater,storage,runtime,setCurrent:()=>{current=downloaded;},missing:()=>{available=false;},downloads:()=>downloads,sets:()=>sets};
}
test('OTA: coalesces downloads, stages only, installs exclusively at next cold start',async()=>{
 const f=fixture(),a=f.runtime(); await Promise.all([a.check(),a.check()]);
 assert.equal(f.downloads(),1);assert.equal(f.sets(),0);
 await a.check();assert.equal(f.downloads(),1);
 await assert.rejects(f.runtime().prepareStart(),/context destroyed/);assert.equal(f.sets(),1);
 f.setCurrent();const b=f.runtime();await b.prepareStart();await b.ready();await b.check();
 assert.equal(f.downloads(),1);assert.equal(f.map.has('mibarrio-ota-pending'),false);
 assert.equal(f.map.get('mibarrio-ota-sequence'),'2201');
});
test('OTA: fallback blocks failed bundle from repeated installation/download',async()=>{
 const f=fixture();await f.runtime().check();await assert.rejects(f.runtime().prepareStart());
 // The native watchdog has restored builtin after the new UI failed to acknowledge readiness.
 await f.runtime().prepareStart();await f.runtime().check();
 assert.equal(f.sets(),1);assert.equal(f.downloads(),1);
 assert.ok(f.map.get('mibarrio-ota-failed')?.includes(release.version));
});
test('OTA: missing downloads are discarded; offline check never blocks readiness',async()=>{
 const f=fixture();await f.runtime().check();f.missing();await f.runtime().prepareStart();
 assert.equal(f.sets(),0);assert.equal(f.map.has('mibarrio-ota-pending'),false);
});

test('OTA: offline update checks leave the installed app ready and usable',async()=>{
 const f=fixture();const offline=createOtaRuntime(f.updater,f.storage,release.native,'old',async()=>{throw Error('offline');});
 await offline.prepareStart();await offline.ready();await assert.rejects(offline.check(),/offline/);
 assert.equal(f.sets(),0);assert.equal(f.downloads(),0);
});

test('OTA: Aplicar ahora activates the staged bundle once and reports when nothing is pending',async()=>{
 const f=fixture();
 assert.equal(await f.runtime().applyPending(),false);assert.equal(f.sets(),0);
 await f.runtime().check();
 assert.deepEqual(f.runtime().pending()?.version,release.version);
 await assert.rejects(f.runtime().applyPending(),/context destroyed/);assert.equal(f.sets(),1);
 assert.equal(f.runtime().pending(),null);
 // A second tap while the restart is in flight must not re-run set().
 assert.equal(await f.runtime().applyPending(),false);assert.equal(f.sets(),1);
 // The new context sees the bundle active: nothing to stage, readiness clears the record.
 f.setCurrent();const b=f.runtime();await b.prepareStart();await b.ready();
 assert.equal(f.map.has('mibarrio-ota-pending'),false);assert.equal(f.map.get('mibarrio-ota-sequence'),'2201');
});
test('OTA: Aplicar ahora ignores bundles for another native shell or missing downloads',async()=>{
 const f=fixture();await f.runtime().check();
 const other=createOtaRuntime(f.updater,f.storage,'other-native','old',async()=>release);
 assert.equal(await other.applyPending(),false);assert.equal(other.pending(),null);assert.equal(f.sets(),0);
 f.missing();assert.equal(await f.runtime().applyPending(),false);assert.equal(f.sets(),0);assert.equal(f.map.has('mibarrio-ota-pending'),false);
});

test('OTA automática: solo al volver tras un rato fuera y nunca durante algo que no debe cortarse', async () => {
 const {autoApplyAllowed, OTA_APPLY_WINDOW_MS} = await import('../shared/ota-lifecycle');
 const now = 1_000_000, base = { pending: true, idleResumeAt: now - 1000, now, unsafe: false };
 assert.equal(autoApplyAllowed(base), true, 'volvió hace un segundo después de un rato fuera');
 assert.equal(autoApplyAllowed({ ...base, pending: false }), false, 'no hay mejora descargada');
 assert.equal(autoApplyAllowed({ ...base, unsafe: true }), false, 'alarma, hoja abierta, audio o ubicación en vivo');
 assert.equal(autoApplyAllowed({ ...base, idleResumeAt: 0 }), false, 'nunca estuvo fuera el tiempo suficiente');
 assert.equal(autoApplyAllowed({ ...base, idleResumeAt: now - OTA_APPLY_WINDOW_MS - 1 }), false, 'ya está usando la app');
});
