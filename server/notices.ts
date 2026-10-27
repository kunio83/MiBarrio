import type { Express,Request } from 'express';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {execFile} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Store,now,tokenHash} from './store.js';import type {Member} from '../shared/types.js';import {canPublishNotice as publishRule,canUpdateNotice as updateRule,seesHouseMessages,WAITING} from '../shared/notices.js';
const word=(max:number)=>z.string().trim().min(1).max(max);
export async function cleanNoticePhoto(data:string){
 const bytes=Buffer.from(data,'base64');if(bytes.toString('base64')!==data || bytes.length>600000 || !(bytes.subarray(0,3).toString('hex')==='ffd8ff' || bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'))throw Error('Invalid photo');
 const dir=await mkdtemp(join(tmpdir(),'mibarrio-photo-'));try{
 const input=join(dir,'input'),output=join(dir,'photo.jpg');await writeFile(input,bytes);
 await new Promise<void>((resolve,reject)=>execFile(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-max_alloc','67108864','-protocol_whitelist','file','-threads','1','-i',input,'-frames:v','1','-vf',"scale=w='min(1000,iw)':h='min(1000,ih)':force_original_aspect_ratio=decrease",'-map_metadata','-1','-q:v','5','-y',output],{timeout:10000,maxBuffer:65536,windowsHide:true},e=>e?reject(e):resolve()));const result=await readFile(output);if(result.length>600000)throw Error('Too large');return result.toString('base64');
 }finally{await rm(dir,{recursive:true,force:true});}
}
const canPublishNotice=(u:Member,kind:string)=>publishRule(u.role,kind),canUpdateNotice=(u:Member,kind:string)=>updateRule(u.role,kind),gate=seesHouseMessages;
function answerOf(store:Store,id:string){const a=store.get('SELECT a.answer,a.created_at,m.name FROM notice_answers a JOIN members m ON m.id=a.member_id WHERE a.notice_id=?',id);return a?{value:a.answer as 'allow'|'deny',name:String(a.name),at:String(a.created_at)}:null;}
export function canReadNotice(store:Store,id:string,user:Member){const row=store.get('SELECT kind FROM neighborhood_notices WHERE id=?',id);return !!row && (row.kind!=='porter'||gate(user.role)||!!store.get('SELECT notice_id FROM notice_recipients WHERE notice_id=? AND member_id=?',id,user.id));}
// Only someone the notice is for confirms it: never its author, and a house message only that house.
function canConfirmNotice(store:Store,row:Record<string,unknown>,user:Member){return row.author_id!==user.id&&(row.kind!=='porter'||!!store.get('SELECT notice_id FROM notice_recipients WHERE notice_id=? AND member_id=?',String(row.id),user.id));}
// Reads that count: the house for its messages, anyone but the author otherwise.
const countedReads="FROM notice_reads r JOIN members m ON m.id=r.member_id WHERE r.notice_id=?1 AND r.member_id<>?2 AND (?3<>'porter' OR EXISTS(SELECT 1 FROM notice_recipients p WHERE p.notice_id=r.notice_id AND p.member_id=r.member_id))";
export function registerNotices(app:Express,store:Store,user:(r:Request)=>Member,fail:(s:number,m:string)=>never){
 const access=(req:Request)=>{const u=user(req),id=String(req.params.id);if(!canReadNotice(store,id,u))fail(404,'Novedad no disponible.');return{u,id,row:store.get('SELECT * FROM neighborhood_notices WHERE id=?',id)!};};
 const converting=new Set<string>();
 const schema=z.object({kind:z.enum(['porter','community','report']),category:word(60),title:word(140),body:z.string().trim().max(1500).default(''),house:word(40).optional(),lat:z.number().min(-90).max(90).optional(),lng:z.number().min(-180).max(180).optional(),photo:z.string().max(800000).optional(),requestKey:z.string().uuid()}).strict().refine(b=>(b.lat===undefined)===(b.lng===undefined),'Elegí ambas coordenadas.');
 app.get('/api/neighborhood-notices',(req,res)=>{
 const u=user(req),q=z.object({kind:z.enum(['porter','community','report']),cursor:z.string().max(80).optional()}).parse(req.query);
 const rows=store.all("SELECT n.*,m.name,m.house AS author_house FROM neighborhood_notices n JOIN members m ON m.id=n.author_id WHERE n.kind=? AND (? IS NULL OR n.created_at||n.id<?) AND (n.kind!='porter' OR ? IN ('porter','admin') OR EXISTS(SELECT 1 FROM notice_recipients p WHERE p.notice_id=n.id AND p.member_id=?)) ORDER BY n.created_at DESC,n.id DESC LIMIT 51",q.kind,q.cursor??null,q.cursor??null,u.role,u.id);
 const more=rows.length>50,items=rows.slice(0,50).map(r=>({id:String(r.id),kind:r.kind,category:r.category,title:r.title,body:r.body,house:r.house,...(u.role==='manager'&&r.kind==='report'?{author:r.author_house?'Casa '+r.author_house:'Un vecino',authorId:null}:{author:r.name,authorId:r.author_id}),createdAt:r.created_at,updatedAt:r.updated_at,status:r.status,lat:r.lat,lng:r.lng,hasPhoto:!!r.photo_base64,read:!!store.get('SELECT notice_id FROM notice_reads WHERE notice_id=? AND member_id=?',String(r.id),u.id),readCount:Number(store.get('SELECT COUNT(*) n '+countedReads,String(r.id),String(r.author_id),String(r.kind))?.n??0),canConfirm:canConfirmNotice(store,r,u),
 // Portería and admin see who in the house saw a message, so they know the package notice arrived.
 answer:answerOf(store,String(r.id)),
 ...(r.kind==='porter'&&seesHouseMessages(u.role)?{readers:store.all('SELECT m.name,r.created_at '+countedReads+' ORDER BY r.created_at',String(r.id),String(r.author_id),'porter').map(x=>({name:String(x.name),at:String(x.created_at)}))}:{})}));
 const last=rows[49];res.json({items,nextCursor:more?String(last.created_at)+String(last.id):null});
 });
 app.post('/api/neighborhood-notices',async(req,res)=>{
 const u=user(req),b=schema.parse(req.body);if(!canPublishNotice(u,b.kind))fail(403,b.kind==='porter'?'Solo portería puede avisar a una casa.':'Solo portería o administración pueden publicar avisos.');
 if(b.kind==='porter'&&(!b.house||!store.get('SELECT code FROM houses WHERE code=?',b.house)))fail(422,'Elegí una casa del padrón.');
 if(b.kind==='report'&&b.lat===undefined)fail(422,'Marcá el problema en el mapa.');
 if(b.kind!=='report'&&(b.photo||b.lat!==undefined||b.house && b.kind==='community'))fail(422,'Estos datos corresponden a otro tipo de novedad.');
 const hash=tokenHash(JSON.stringify(b));const existing=store.get('SELECT id,request_hash FROM neighborhood_notices WHERE author_id=? AND request_key=?',u.id,b.requestKey);if(existing){if(existing.request_hash!==hash)fail(409,'Este envío corresponde a otra novedad.');res.json({id:existing.id});return;}
 if(Number(store.get('SELECT COUNT(*) n FROM neighborhood_notices WHERE author_id=? AND created_at>?',u.id,new Date(Date.now()-86400000).toISOString())?.n??0)>=50)fail(429,'Ya publicaste muchas novedades hoy.');
 let photo:string|null=null;if(b.photo){if(converting.has(u.id)||converting.size>=2)fail(429,'Estamos procesando una foto. Reintentá en unos segundos.');converting.add(u.id);try{photo=await cleanNoticePhoto(b.photo);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')fail(503,'El servicio de fotos no está disponible. Podés enviar el reporte sin foto.');fail(422,'No pudimos leer la foto. Elegí una imagen JPEG o PNG.');}finally{converting.delete(u.id);}}
 const current=user(req);if(!canPublishNotice(current,b.kind))fail(403,'No tenés permiso para publicar.');
 const id=randomUUID(),time=now();store.transaction(()=>{
 const again=store.get('SELECT id FROM neighborhood_notices WHERE author_id=? AND request_key=?',u.id,b.requestKey);if(again)fail(409,'El envío ya se registró. Actualizá la pantalla.');
 store.run('INSERT INTO neighborhood_notices VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,b.kind,b.category,b.title,b.body,b.kind==='porter'?b.house!:null,u.id,time,time,'pending',b.lat??null,b.lng??null,photo,b.requestKey,hash,null);
 const recipients=b.kind==='porter'?store.members().filter(m=>m.house===b.house&&m.role!=='porter'):b.kind==='community'?store.members():store.members().filter(m=>m.role==='manager'||m.role==='admin');
 for(const m of recipients){if(b.kind==='porter')store.run('INSERT INTO notice_recipients VALUES (?,?)',id,m.id);if(m.id!==u.id)store.notify('notice',id,m.id,'created');}
 store.audit(u.id,'notice_created',id);
 });res.status(201).json({id});
 });
 app.get('/api/neighborhood-notices/:id/photo',(req,res)=>{const{row}=access(req);if(!row.photo_base64)fail(404,'No hay foto.');res.json({mime:'image/jpeg',data:row.photo_base64});});
 app.post('/api/neighborhood-notices/:id/read',(req,res)=>{const{u,id,row}=access(req);if(!canConfirmNotice(store,row,u))fail(422,'Solo quien recibe el aviso confirma la lectura.');store.run('INSERT OR IGNORE INTO notice_reads VALUES (?,?,?)',id,u.id,now());res.json({ok:true});});
 // A visitor without a pass: the house answers "Dejar pasar" or "No lo conozco" and portería is notified at once.
 // The first answer from the house is final, so portería never sees it flip while the visitor waits.
 app.post('/api/neighborhood-notices/:id/answer',(req,res)=>{const{u,id,row}=access(req);const{answer}=z.object({answer:z.enum(['allow','deny'])}).strict().parse(req.body);
 if(row.kind!=='porter'||row.category!==WAITING)fail(422,'Este aviso no necesita respuesta.');if(!canConfirmNotice(store,row,u))fail(422,'Solo la casa de la visita puede responder.');if(row.status!=='pending')fail(409,'Portería ya cerró este aviso.');
 store.transaction(()=>{if(store.get('SELECT notice_id FROM notice_answers WHERE notice_id=?',id))fail(409,'Alguien de tu casa ya respondió.');store.run('INSERT INTO notice_answers VALUES (?,?,?,?)',id,u.id,answer,now());store.run('INSERT OR IGNORE INTO notice_reads VALUES (?,?,?)',id,u.id,now());store.audit(u.id,'notice_answer_'+answer,id);
 for(const m of store.all("SELECT id FROM members WHERE active=1 AND (id=? OR role='porter')",String(row.author_id)))store.notify('notice',id,String(m.id),'answer:'+answer);});
 res.json({ok:true});});
 // Administration removes a notice for good (a test, a mistake): with its photo, recipients, reads, answers and pending pushes.
 // Archive or resolve keeps the record; delete is only for things that should never have existed.
 app.delete('/api/neighborhood-notices/:id',(req,res)=>{const{u,id}=access(req);if(u.role!=='admin')fail(403,'Solo la administración de MiBarrio puede eliminar novedades.');
 store.transaction(()=>{store.run("DELETE FROM push_deliveries WHERE event_id IN (SELECT id FROM push_events WHERE subject_type='notice' AND subject_id=?)",id);store.run("DELETE FROM push_events WHERE subject_type='notice' AND subject_id=?",id);
 for(const table of ['notice_answers','notice_reads','notice_recipients'])store.run(`DELETE FROM ${table} WHERE notice_id=?`,id);store.run('DELETE FROM neighborhood_notices WHERE id=?',id);store.audit(u.id,'notice_deleted',id);});res.json({ok:true});});
 app.patch('/api/neighborhood-notices/:id',(req,res)=>{
 const{u,id,row}=access(req);if(!canUpdateNotice(u,String(row.kind)))fail(403,row.kind==='report'?'Solo la administración del barrio puede actualizar un problema.':'No podés actualizar el estado de esta novedad.');
 const{status}=z.object({status:z.enum(['pending','doing','resolved','archived'])}).strict().parse(req.body);if(row.kind!=='report'&&status==='doing')fail(422,'Este estado corresponde a problemas.');
 if(row.status!==status)store.transaction(()=>{store.run('UPDATE neighborhood_notices SET status=?,updated_at=?,updated_by=? WHERE id=?',status,now(),u.id,id);store.audit(u.id,'notice_'+status,id);if(row.kind==='report')store.notify('notice',id,String(row.author_id),'status:'+timeKey());});res.json({ok:true});
 });
}
function timeKey(){return randomUUID();}
