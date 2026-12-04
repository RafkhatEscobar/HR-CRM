import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {archiveDb,getHhRecord,recordHash} from './hh-archive';
import {resumeHtml} from './hh-resume-view';

type Pdf={source:string;content_hash:string;file:Uint8Array};
const state=globalThis as unknown as {hhPdfQueue?:Promise<unknown>;hhPdfPending?:Map<string,Promise<Pdf>>};
function browserPath(){const candidates=[process.env.HR_PDF_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'];const found=candidates.find(p=>p&&existsSync(p));if(!found)throw Error('Для PDF установите Microsoft Edge или Chrome либо укажите HR_PDF_BROWSER');return found;}
async function render(html:string):Promise<Buffer>{
 const folder=await mkdtemp(path.join(tmpdir(),'hr-hh-pdf-'));
 try{
  const input=path.join(folder,'resume.html'),output=path.join(folder,'resume.pdf');await writeFile(input,html,'utf8');
  await new Promise<void>((resolve,reject)=>{
   const child=spawn(browserPath(),['--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync',`--user-data-dir=${path.join(folder,'profile')}`,'--no-pdf-header-footer',`--print-to-pdf=${output}`,pathToFileURL(input).href],{windowsHide:true,stdio:'ignore'});
   const timer=setTimeout(()=>{child.kill();reject(Error('Создание PDF заняло слишком много времени'));},45000);
   child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Не удалось создать PDF'));});
  });
  const pdf=await readFile(output);if(pdf.subarray(0,5).toString()!=='%PDF-')throw Error('Некорректный PDF');return pdf;
 }finally{
  // Only remove the directory created above, never an arbitrary path.
  if(path.dirname(path.resolve(folder))===path.resolve(tmpdir())&&path.basename(folder).startsWith('hr-hh-pdf-'))await rm(folder,{recursive:true,force:true,maxRetries:5,retryDelay:300}).catch(()=>{});
 }
}
export function ensureHhPdf(owner:string,id:string):Promise<Pdf>{
 const key=owner+':'+id;state.hhPdfPending??=new Map();const pending=state.hhPdfPending.get(key);if(pending)return pending;
 const job=(state.hhPdfQueue||Promise.resolve()).catch(()=>{}).then(async()=>{
  const record=getHhRecord(owner,id),db=archiveDb(),hash=recordHash(record);
  const old=db.prepare('SELECT source,content_hash,file FROM hh_resume_pdf WHERE owner_id=? AND resume_id=?').get(owner,id) as Pdf|undefined;
  if(old&&(old.source==='hh'||old.content_hash===hash))return old;
  const file=await render(resumeHtml(record));
  // Do not cache stale output if a new version arrived while printing.
  if(recordHash(getHhRecord(owner,id))===hash)db.prepare('INSERT INTO hh_resume_pdf VALUES (?,?,?,?,?,?) ON CONFLICT(owner_id,resume_id) DO UPDATE SET source=excluded.source,content_hash=excluded.content_hash,file=excluded.file,created_at=excluded.created_at').run(owner,id,'crm',hash,file,new Date().toISOString());
  return {source:'crm',content_hash:hash,file};
 }).finally(()=>state.hhPdfPending?.delete(key));
 state.hhPdfPending.set(key,job);state.hhPdfQueue=job;return job;
}
export function queueHhPdf(owner:string,id:string){void ensureHhPdf(owner,id).catch(error=>console.error('[hh-pdf]',id,error.message));}
