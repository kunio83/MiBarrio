import {Capacitor} from '@capacitor/core';
import {CapacitorUpdater} from '@capgo/capacitor-updater';
import publicKey from '../config/ota-public-key.json';
import {verifyOta} from '../shared/ota';
import {createOtaRuntime} from '../shared/ota-lifecycle';
const manifest='https://kunio83.github.io/MiBarrio/downloads/ota.json';
export const otaEnabled=()=>Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('CapacitorUpdater');
export const currentNativeFingerprint=()=>__NATIVE_FINGERPRINT__;
const runtime=createOtaRuntime(CapacitorUpdater,localStorage,__NATIVE_FINGERPRINT__,__WEB_VERSION__,async()=>{
 const response=await fetch(manifest,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('No se pudo comprobar la actualización');
 return verifyOta(await response.json(),publicKey,manifest);
});
let started=false;
export async function prepareOtaStart(){if(otaEnabled())await runtime.prepareStart();}
export async function otaAppReady(){
 if(started||!otaEnabled())return; started=true;
 await runtime.ready();
 void checkOta().catch(()=>{});
}
export type OtaStatus = 'ready' | 'current';
// 'ready' means a compatible bundle is staged and only needs a restart.
export function otaStatus():OtaStatus{return otaEnabled()&&runtime.pending()?'ready':'current';}
export async function checkOta():Promise<OtaStatus>{
 if(otaEnabled())await runtime.check();
 return otaStatus();
}
// User-triggered restart into the staged bundle. Resolves false when there was nothing to apply.
export async function applyOta():Promise<boolean>{return otaEnabled()?runtime.applyPending():false;}
