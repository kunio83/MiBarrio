export type NoticeKind = 'porter' | 'community' | 'report';
export interface NeighborhoodNotice { id:string; kind:NoticeKind; category:string; title:string; body:string; house:string|null; author:string; authorId:string; createdAt:string; updatedAt:string; status:'pending'|'doing'|'resolved'|'archived'; lat:number|null; lng:number|null; hasPhoto:boolean; read:boolean; readCount:number }
export interface NoticePage { items:NeighborhoodNotice[]; nextCursor:string|null }
