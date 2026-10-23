import {shouldDownloadOta,type OtaRelease} from './ota';
type Bundle={id:string;version:string;status:string};
export type Updater={
 current():Promise<{bundle:Bundle}>;
 list():Promise<{bundles:Bundle[]}>;
 set(options:{id:string}):Promise<void>;
 notifyAppReady():Promise<{bundle:Bundle}>;
 download(options:{url:string;version:string;checksum:string}):Promise<Bundle>;
};
type Pending={id:string;version:string;native:string;sequence:number;attempted?:boolean};
export function createOtaRuntime(updater:Updater,storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>,native:string,builtVersion:string,fetchRelease:()=>Promise<OtaRelease>) {
 const pendingKey='mibarrio-ota-pending',failedKey='mibarrio-ota-failed',sequenceKey='mibarrio-ota-sequence';
 const read=<T,>(key:string,fallback:T):T=>{try{return JSON.parse(storage.getItem(key)||'null')??fallback;}catch{return fallback;}};
 const save=(key:string,value:unknown)=>storage.setItem(key,JSON.stringify(value));
 let checking:Promise<void>|undefined;
 // Marks the staged bundle as attempted and asks the native side to activate it. Native set()
 // destroys this JS context, so on success the returned promise never resolves.
 async function activate(pending:Pending){
  const {bundles}=await updater.list();
  if(!bundles.some(b=>b.id===pending.id&&b.status!=='error')){storage.removeItem(pendingKey);return false;}
  save(pendingKey,{...pending,attempted:true});
  await updater.set({id:pending.id});
  await new Promise<void>(()=>{});
  return true;
 }
 return {
  // Called once on a fresh WebView, before rendering. Never on foreground/resume.
  async prepareStart(){
   const pending=read<Pending|null>(pendingKey,null); if(!pending)return;
   const {bundle}=await updater.current();
   if(bundle.id===pending.id)return;
   if(pending.attempted){save(failedKey,[...read<string[]>(failedKey,[]),pending.version].slice(-20));storage.removeItem(pendingKey);return;}
   if(pending.native!==native){storage.removeItem(pendingKey);return;}
   await activate(pending);
  },
  // Explicit user action ("Aplicar ahora"): restart into the staged bundle without waiting for a cold start.
  async applyPending(){
   const pending=read<Pending|null>(pendingKey,null);
   if(!pending||pending.attempted||pending.native!==native)return false;
   const {bundle}=await updater.current();
   if(bundle.id===pending.id)return false;
   return activate(pending);
  },
  // Staged bundle that will be applied on the next start, if any.
  pending(){
   const pending=read<Pending|null>(pendingKey,null);
   return pending&&pending.native===native&&pending.version!==builtVersion&&!pending.attempted?pending:null;
  },
  async ready(){
   const {bundle}=await updater.notifyAppReady();
   const pending=read<Pending|null>(pendingKey,null);
   if(pending?.id===bundle.id){save(sequenceKey,pending.sequence);storage.removeItem(pendingKey);}
  },
  check():Promise<void>{
   return checking??=(async()=>{
    const release=await fetchRelease(),{bundle}=await updater.current();
    const current=bundle.id==='builtin'?builtVersion:bundle.version;
    if(!shouldDownloadOta(release,native,current,read<number>(sequenceKey,0),read<string[]>(failedKey,[])))return;
    if(read<Pending|null>(pendingKey,null)?.version===release.version)return;
    const downloaded=await updater.download({url:release.url,version:release.version,checksum:release.sha256});
    if(downloaded.status==='error'||downloaded.version!==release.version)throw Error('Descarga OTA incompleta');
    save(pendingKey,{id:downloaded.id,version:release.version,native,sequence:release.sequence});
   })().finally(()=>{checking=undefined;});
  }
 };
}

// Automatic apply while the app keeps running: only right after the neighbor comes back from at least
// OTA_IDLE_MS away, and never while something must not be interrupted (an alarm on screen, an open sheet
// or form, audio recording, live location). Cold starts still apply on their own in prepareStart().
export const OTA_IDLE_MS = 5 * 60000, OTA_APPLY_WINDOW_MS = 60000;
export function autoApplyAllowed(s: { pending: boolean; idleResumeAt: number; now: number; unsafe: boolean }) {
 return s.pending && !s.unsafe && s.idleResumeAt > 0 && s.now - s.idleResumeAt >= 0 && s.now - s.idleResumeAt <= OTA_APPLY_WINDOW_MS;
}
