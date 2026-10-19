export type OtaRelease = { schema:1; version:string; native:string; sequence:number; url:string; sha256:string; size:number };
export type SignedOta = { payload:string; signature:string };
const fromBase64=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export async function verifyOta(value:unknown, publicKey:string, manifestUrl:string):Promise<OtaRelease> {
  const envelope=value as SignedOta;
  if(!envelope||typeof envelope.payload!=='string'||envelope.payload.length>4096||typeof envelope.signature!=='string'||envelope.signature.length>1024)throw Error('Firma OTA inválida');
  const key=await crypto.subtle.importKey('spki',fromBase64(publicKey.replace(/-----[^-]+-----|\s/g,'')),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,fromBase64(envelope.signature),new TextEncoder().encode(envelope.payload)))throw Error('Firma OTA inválida');
  const r=JSON.parse(envelope.payload) as OtaRelease, base=new URL(manifestUrl);
  if(r.schema!==1||!/^ota-[a-f0-9]{40}$/.test(r.version)||!/^[a-f0-9]{64}$/.test(r.native)||!/^[a-f0-9]{64}$/.test(r.sha256)||!Number.isSafeInteger(r.sequence)||r.sequence<1||!Number.isSafeInteger(r.size)||r.size<100||r.size>30*1024*1024||typeof r.url!=='string')throw Error('Versión OTA inválida');
  const url=new URL(r.url,base);
  if(base.protocol!=='https:'||url.origin!==base.origin||url.username||url.password||url.search||url.hash||!url.pathname.startsWith(new URL('.',base).pathname)||!url.pathname.endsWith('.zip'))throw Error('Descarga OTA inválida');
  return {...r,url:url.href};
}
export function shouldDownloadOta(release:OtaRelease, native:string, current:string, sequence:number, failed:string[]) {
 return release.native===native&&release.version!==current&&release.sequence>sequence&&!failed.includes(release.version);
}
