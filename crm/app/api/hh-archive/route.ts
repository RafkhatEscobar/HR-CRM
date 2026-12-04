import {queueHhPdf} from '@/lib/hh-pdf';
import {requireUser, assertOrigin, errorResponse} from '@/lib/auth';
import {ApiError} from '@/lib/store';
import {archiveDb, saveHhRecords, validateHhRecord} from '@/lib/hh-archive';
export const runtime='nodejs';
function localOnly(request:Request){if(!['127.0.0.1','localhost','[::1]'].includes(new URL(request.url).hostname))throw new ApiError('Интеграция доступна в локальной CRM',403);}
export function GET(request:Request){try{
  localOnly(request);const user=requireUser(request),url=new URL(request.url);
  if(url.searchParams.has('ping'))return Response.json({app:'voronkahr',hhArchive:1,userId:user.id,name:user.name});
  const page=Math.max(0,Math.min(1000000,Number(url.searchParams.get('page'))||0))|0;
  const pageSize=url.searchParams.get('files')==='1'?1:50;
  const q=(url.searchParams.get('q')||'').slice(0,200).toLocaleLowerCase('ru');
  const db=archiveDb(),where='owner_id=? AND instr(search_text,?)>0';
  const total=(db.prepare(`SELECT COUNT(*) n FROM hh_resume_archive WHERE ${where}`).get(user.id,q) as {n:number}).n;
  const rows=db.prepare(`SELECT data,updated_at FROM hh_resume_archive WHERE ${where} ORDER BY updated_at DESC,resume_id LIMIT ? OFFSET ?`).all(user.id,q,pageSize,page*pageSize) as {data:string;updated_at:string}[];
  return Response.json({total,page,records:rows.map(row=>{const record=JSON.parse(row.data);const pdf=db.prepare(`SELECT source${url.searchParams.get('files')==='1'?',file':''} FROM hh_resume_pdf WHERE owner_id=? AND resume_id=?`).get(user.id,record.id) as {source:string;file:Uint8Array}|undefined;return {...record,updatedAt:row.updated_at,pdfSource:pdf?.source,...(url.searchParams.get('files')==='1'&&pdf?{pdfBase64:Buffer.from(pdf.file).toString('base64'),pdfOrigin:pdf.source}:{})};})},{headers:{'Cache-Control':'no-store'}});
}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{
  localOnly(request);assertOrigin(request);const user=requireUser(request);
  if(Number(request.headers.get('content-length')||0)>24000000)throw new ApiError('Пакет слишком большой',413);
  const text=await request.text();if(text.length>24000000)throw new ApiError('Пакет слишком большой',413);
  const input=JSON.parse(text);
  if(input.userId!==user.id)throw new ApiError('В CRM изменился аккаунт. Подключите расширение заново.',409);
  if(!Array.isArray(input.records)||!input.records.length||input.records.length>20)throw new ApiError('Передайте от 1 до 20 резюме');
  const records=input.records.map(validateHhRecord);
  const result=saveHhRecords(user.id,records);for(const record of records)queueHhPdf(user.id,record.id);return Response.json(result);
}catch(error){return errorResponse(error);}}
