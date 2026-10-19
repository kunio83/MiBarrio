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
 return {
  // Called once on a fresh WebView, before rendering. Never on foreground/resume.
  async prepareStart(){
   const pending=read<Pending|null>(pendingKey,null); if(!pending)return;
   const {bundle}=await updater.current();
   if(bundle.id===pending.id)return;
   if(pending.attempted){save(failedKey,[...read<string[]>(failedKey,[]),pending.version].slice(-20));storage.removeItem(pendingKey);return;}
   if(pending.native!==native){storage.removeItem(pendingKey);return;}
   const {bundles}=await updater.list();
   if(!bundles.some(b=>b.id===pending.id&&b.status!=='error')){storage.removeItem(pendingKey);return;}
   save(pendingKey,{...pending,attempted:true});
   await updater.set({id:pending.id});
   // Native set() destroys the JS context. Do not mount an obsolete UI.
   await new Promise<void>(()=>{});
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
