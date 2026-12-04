import type { Candidate } from './types';
export type ImportIssue = { row: number; error: string; sheet?:string };
export type ImportPreviewRow = Partial<Candidate>&{ row:number;sheet:string;name:string;phone:string;recruiterName:string;city:string;callDate:string;action:'add'|'update' };
export type ImportResult = { imported:number;skipped:number;invalid:number;total:number;incomplete?:number;excluded?:number;errors:ImportIssue[];ready?:number;preview?:ImportPreviewRow[];updated?:number;toUpdate?:number;warnings?:ImportIssue[];sheets?:{name:string;rows:number}[];dateMin?:string;dateMax?:string };
