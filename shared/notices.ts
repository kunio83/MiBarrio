export type NoticeKind = 'porter' | 'community' | 'report';
export interface NeighborhoodNotice { id:string; kind:NoticeKind; category:string; title:string; body:string; house:string|null; author:string; authorId:string|null; createdAt:string; updatedAt:string; status:'pending'|'doing'|'resolved'|'archived'; lat:number|null; lng:number|null; hasPhoto:boolean; read:boolean; readCount:number; canConfirm:boolean; readers?:{name:string;at:string}[]; answer:{value:'allow'|'deny';name:string;at:string}|null }
// Portería's notice for someone at the gate without a pass: the house answers whether to let them in.
export const WAITING='Visita esperando';
export interface NoticePage { items:NeighborhoodNotice[]; nextCursor:string|null }
// Portería → house messages are private to that house, portería and admin (not the management company).
export const seesHouseMessages=(role:string)=>role==='porter'||role==='admin';
// Problem tickets belong to the management company and admin; portería does not handle them.
export const canPublishNotice=(role:string,kind:string)=>kind==='report'||(kind==='porter'?seesHouseMessages(role):role!=='resident');
export const canUpdateNotice=(role:string,kind:string)=>kind==='report'?role==='manager'||role==='admin':kind==='porter'?seesHouseMessages(role):role!=='resident';
