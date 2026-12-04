import {createHash} from 'node:crypto';
import {ApiError, getDb} from './store';
export type HhRecord = {id:string; url:string; summary:string[]; contactStatus:string; detailStatus:string; sections:{title:string;text:string}[]; employment?:{date:string;company:string;position:string;description:string}[]; photo?:string; pdfBase64?:string; pdfOrigin?:string; pdfSource?:string; pdfError?:string};
export function validateHhRecord(value:unknown): HhRecord {
  const r=value as HhRecord;
  if(!r || typeof r.id!=='string' || !/^[A-Za-z0-9_-]{1,60}$/.test(r.id) || !Array.isArray(r.summary) || r.summary.length!==10 || r.summary.some(s=>typeof s!=='string'||s.length>100000) || !Array.isArray(r.sections) || r.sections.length>200 || r.sections.some(s=>!s||typeof s.title!=='string'||typeof s.text!=='string'||s.title.length>1000||s.text.length>200000) || typeof r.contactStatus!=='string' || typeof r.detailStatus!=='string') throw new ApiError('Некорректное резюме HH');
  let url:URL; try {url=new URL(r.url);}catch{throw new ApiError('Некорректная ссылка HH');}
  if(url.protocol!=='https:' || !/^(?:[a-z0-9-]+\.)*hh\.kz$/i.test(url.hostname) || url.port || url.username || url.password || url.pathname!==`/resume/${r.id}`) throw new ApiError('Некорректная ссылка HH');
  const record:HhRecord={id:r.id,url:url.href,summary:r.summary,contactStatus:r.contactStatus.slice(0,200),detailStatus:r.detailStatus.slice(0,200),sections:r.sections.map(s=>({title:s.title,text:s.text}))};
  if(r.employment!==undefined){if(!Array.isArray(r.employment)||r.employment.length>150||r.employment.some(e=>!e||['date','company','position','description'].some(k=>typeof e[k as keyof typeof e]!=='string'||e[k as keyof typeof e].length>200000)))throw new ApiError('Некорректный опыт работы');record.employment=r.employment.map(e=>({date:e.date,company:e.company,position:e.position,description:e.description}));}
  if(r.photo!==undefined){if(typeof r.photo!=='string'||r.photo.length>3000000||!/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(r.photo))throw new ApiError('Некорректное фото');record.photo=r.photo;}
  if(r.pdfBase64!==undefined){if(typeof r.pdfBase64!=='string'||r.pdfBase64.length>16000000||!/^JVBERi0[A-Za-z0-9+/=]+$/.test(r.pdfBase64))throw new ApiError('Некорректный PDF');record.pdfBase64=r.pdfBase64;record.pdfOrigin=r.pdfOrigin==='crm'?'crm':'hh';}
  if(JSON.stringify({...record,pdfBase64:undefined}).length>4000000)throw new ApiError('Слишком большое резюме');
  return record;
}
export function archiveDb(){
  const db=getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS hh_resume_archive (owner_id TEXT NOT NULL REFERENCES users(id), resume_id TEXT NOT NULL, data TEXT NOT NULL, search_text TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(owner_id,resume_id)); CREATE INDEX IF NOT EXISTS hh_archive_owner ON hh_resume_archive(owner_id,updated_at)`);
  db.exec(`CREATE TABLE IF NOT EXISTS hh_resume_pdf (owner_id TEXT NOT NULL, resume_id TEXT NOT NULL, source TEXT NOT NULL, content_hash TEXT NOT NULL, file BLOB NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(owner_id,resume_id));`);
  return db;
}
export function saveHhRecords(owner:string, records:HhRecord[]){
  const db=archiveDb(); let inserted=0,updated=0;
  db.exec('BEGIN IMMEDIATE');
  try{
    for(const record of records){
      const previous=db.prepare('SELECT data FROM hh_resume_archive WHERE owner_id=? AND resume_id=?').get(owner,record.id) as {data:string}|undefined;
      let merged=record;
      if(previous){
        const old=JSON.parse(previous.data) as HhRecord;
        const sections=old.sections.reduce((n,s)=>n+s.text.length,0)>record.sections.reduce((n,s)=>n+s.text.length,0)?old.sections:record.sections;
        merged={...record,summary:record.summary.map((s,i)=>s||old.summary[i]),photo:record.photo||old.photo,employment:record.employment?.length?record.employment:old.employment,sections,detailStatus:sections===old.sections?old.detailStatus:record.detailStatus};
        updated++;
      }else inserted++;
      const nativePdf=record.pdfBase64;
      merged={...merged,pdfBase64:undefined,pdfOrigin:undefined,pdfSource:undefined,pdfError:undefined};
      if(nativePdf)db.prepare('INSERT INTO hh_resume_pdf VALUES (?,?,?,?,?,?) ON CONFLICT(owner_id,resume_id) DO UPDATE SET source=excluded.source,content_hash=excluded.content_hash,file=excluded.file,created_at=excluded.created_at').run(owner,record.id,record.pdfOrigin||'hh',recordHash(merged),Buffer.from(nativePdf,'base64'),new Date().toISOString());
      db.prepare('INSERT INTO hh_resume_archive VALUES (?,?,?,?,?) ON CONFLICT(owner_id,resume_id) DO UPDATE SET data=excluded.data,search_text=excluded.search_text,updated_at=excluded.updated_at').run(owner,record.id,JSON.stringify(merged),[...merged.summary,...merged.sections.map(s=>s.title+' '+s.text)].join(' ').toLocaleLowerCase('ru'),new Date().toISOString());
    }
    db.exec('COMMIT');return {inserted,updated};
  }catch(error){db.exec('ROLLBACK');throw error;}
}

export function recordHash(record:HhRecord){const {pdfBase64,pdfOrigin,pdfSource,pdfError,...core}=record;return createHash('sha256').update('hh-layout-4.1-v2:').update(JSON.stringify(core)).digest('hex');}
export function getHhRecord(owner:string,id:string):HhRecord{
 const row=archiveDb().prepare('SELECT data FROM hh_resume_archive WHERE owner_id=? AND resume_id=?').get(owner,id) as {data:string}|undefined;
 if(!row)throw new ApiError('Резюме не найдено',404);return JSON.parse(row.data);
}
