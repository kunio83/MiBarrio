import {Capacitor} from '@capacitor/core';
import {App} from '@capacitor/app';
import {CapacitorUpdater} from '@capgo/capacitor-updater';
import publicKey from '../config/ota-public-key.json';
import {verifyOta} from '../shared/ota';
import {createOtaRuntime,autoApplyAllowed,OTA_IDLE_MS} from '../shared/ota-lifecycle';
const manifest='https://kunio83.github.io/MiBarrio/downloads/ota.json';
export const otaEnabled=()=>Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('CapacitorUpdater');
export const currentNativeFingerprint=()=>__NATIVE_FINGERPRINT__;
const runtime=createOtaRuntime(CapacitorUpdater,localStorage,__NATIVE_FINGERPRINT__,__WEB_VERSION__,async()=>{
 const response=await fetch(manifest,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('No se pudo comprobar la actualización');
 return verifyOta(await response.json(),publicKey,manifest);
});
let started=false,backgroundAt=0,idleResumeAt=0,blocker:()=>boolean=()=>false;
// The app registers extra conditions that must not be interrupted (live location sharing).
export function setOtaBlocker(fn:()=>boolean){blocker=fn;}
const unsafe=()=>Boolean(document.querySelector('dialog[open]'))||document.body.classList.contains('panic-screen-active')||document.body.classList.contains('alert-screen-active')||document.body.classList.contains('own-panic-silent')||blocker();
async function maybeAutoApply(){
 if(!otaEnabled()||!autoApplyAllowed({pending:Boolean(runtime.pending()),idleResumeAt,now:Date.now(),unsafe:unsafe()}))return false;
 return runtime.applyPending();
}
export async function prepareOtaStart(){if(otaEnabled())await runtime.prepareStart();}
export async function otaAppReady(){
 if(started||!otaEnabled())return; started=true;
 await runtime.ready();
 void App.addListener('appStateChange',state=>{
  if(!state.isActive){backgroundAt=Date.now();return;}
  if(backgroundAt&&Date.now()-backgroundAt>=OTA_IDLE_MS)idleResumeAt=Date.now();
  backgroundAt=0;
  void maybeAutoApply().catch(()=>{});
 });
 void checkOta().catch(()=>{});
}
export type OtaStatus = 'ready' | 'current';
// 'ready' means a compatible bundle is staged and only needs a restart.
export function otaStatus():OtaStatus{return otaEnabled()&&runtime.pending()?'ready':'current';}
export async function checkOta():Promise<OtaStatus>{
 if(otaEnabled())await runtime.check();
 const status=otaStatus();
 // A download that finishes right after a long absence is applied in the same return.
 if(status==='ready')void maybeAutoApply().catch(()=>{});
 return status;
}
// User-triggered restart into the staged bundle. Resolves false when there was nothing to apply.
export async function applyOta():Promise<boolean>{return otaEnabled()?runtime.applyPending():false;}
