export type Task={id:string;candidateId:string;candidateName:string;assigneeId:string;assigneeName:string;creatorName:string;creatorId:string;title:string;dueAt:string;kind:'call'|'meeting'|'other';status:'open'|'done';note:string;createdAt:string;updatedAt:string;version:number};
export type Notice={id:string;title:string;body:string;candidateId:string;peer?:string;createdAt:string;read:boolean;kind:string};
export type WorkData={tasks:Task[];staleDays:number;stale:{id:string;days:number}[];notifications:Notice[]};
export type DuplicateMatch={id?:string;name:string;recruiterId:string;recruiterName:string;city?:string;direction?:string;stage?:string;accessible:boolean};
