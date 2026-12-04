 'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {BASE_PATH} from '@/lib/base-path';
import type {HhRecord} from '@/lib/hh-archive';
const labels=['ФИО','Должность','Город','Зарплата','Опыт','Последнее место работы','Телефон','Email','Мессенджеры','Резюме'];
export default function HhArchive(){
 const [rows,setRows]=useState<HhRecord[]>([]),[q,setQ]=useState(''),[page,setPage]=useState(0),[total,setTotal]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false),[detail,setDetail]=useState<HhRecord|null>(null);
 const [mode,setMode]=useState<'resume'|'pdf'>('resume'),[pdfUrl,setPdfUrl]=useState(''),[pdfError,setPdfError]=useState(''),[pdfSource,setPdfSource]=useState('');
 const file=useRef<HTMLInputElement>(null),generation=useRef(0);
 const load=useCallback(async()=>{const current=++generation.current;try{const response=await fetch(`${BASE_PATH}/api/hh-archive?q=${encodeURIComponent(q)}&page=${page}`,{cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error);if(current!==generation.current)return;setRows(data.records);setTotal(data.total);setError('');}catch(e){if(current===generation.current)setError((e as Error).message);}},[q,page]);
 useEffect(()=>{void load();const timer=setInterval(()=>void load(),5000);return()=>{clearInterval(timer);generation.current++;};},[load]);

 useEffect(()=>{
  if(!detail)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')setDetail(null);};window.addEventListener('keydown',onKey);return()=>{document.body.style.overflow=previous;window.removeEventListener('keydown',onKey);};
 },[detail]);
 useEffect(()=>{
  setPdfUrl('');setPdfError('');if(!detail||mode!=='pdf')return;
  let disposed=false,objectUrl='';const controller=new AbortController();
  void (async()=>{try{const response=await fetch(`${BASE_PATH}/api/hh-archive/${encodeURIComponent(detail.id)}`,{signal:controller.signal});if(!response.ok){const data=await response.json();throw Error(data.error||'Не удалось открыть PDF');}if(!response.headers.get('content-type')?.includes('application/pdf'))throw Error('Сервер не вернул PDF');const blob=await response.blob();if(disposed)return;objectUrl=URL.createObjectURL(blob);setPdfUrl(objectUrl);setPdfSource(response.headers.get('x-hh-pdf-source')||'crm');}catch(error){if(!disposed)setPdfError((error as Error).message);}})();
  return()=>{disposed=true;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[detail,mode]);
 async function importArchive(source:File){setBusy(true);try{
   const data=JSON.parse(await source.text());if(data.format!=='hh-candidates'||data.version!==1||!Array.isArray(data.records))throw Error('Выберите архив JSON из расширения HH');
   const ping=await fetch(`${BASE_PATH}/api/hh-archive?ping=1`);const account=await ping.json();if(!ping.ok)throw Error(account.error);
   for(const record of data.records){const response=await fetch(`${BASE_PATH}/api/hh-archive`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:account.userId,records:[record]})});if(!response.ok)throw Error((await response.json()).error);}
   await load();
 }catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function download(){
  setBusy(true);
  let writable:{write:(chunk:string)=>Promise<void>;close:()=>Promise<void>;abort:()=>Promise<void>}|undefined;
  try{
   const picker=(window as unknown as {showSaveFilePicker?:(options:unknown)=>Promise<{createWritable:()=>Promise<NonNullable<typeof writable>>}>}).showSaveFilePicker;
   const chunks:string[]=[];
   if(picker)writable=await (await picker({suggestedName:'hh-candidates-crm.json',types:[{description:'Архив кандидатов HH',accept:{'application/json':['.json']}}]})).createWritable();
   const write=async(chunk:string)=>{if(writable)await writable.write(chunk);else chunks.push(chunk);};
   await write(`{"format":"hh-candidates","version":1,"exportedAt":${JSON.stringify(new Date().toISOString())},"records":[`);
   let offset=0,count=0,expected=0;
   do{
    const response=await fetch(`${BASE_PATH}/api/hh-archive?page=${offset++}&files=1`,{cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error);expected=data.total;
    for(const record of data.records){await write((count?',':'')+JSON.stringify(record));count++;}
    if(!data.records.length)break;
   }while(count<expected);
   await write(']}');
   if(writable){await writable.close();writable=undefined;}else{const url=URL.createObjectURL(new Blob(chunks,{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='hh-candidates-crm.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  }catch(e){await writable?.abort().catch(()=>{});if((e as Error).name!=='AbortError')setError((e as Error).message);}finally{setBusy(false);}
 }

 return <section className="panel"><div className="panel-heading"><div><h2>База кандидатов HH <span className="count-pill">{total}</span></h2><p>Резюме из расширения. Автоматическое обновление каждые 5 секунд.</p></div><div className="panel-actions"><button className="button secondary" disabled={busy} onClick={()=>file.current?.click()}>Импорт архива</button><button className="button primary" disabled={busy} onClick={()=>void download()}>Скачать архив</button><input hidden ref={file} type="file" accept=".json" onChange={e=>{const source=e.target.files?.[0];e.target.value='';if(source)void importArchive(source);}}/></div></div>
 <div style={{padding:20}}><label>Поиск по резюме <input type="search" value={q} onChange={e=>{setQ(e.target.value);setPage(0);}} placeholder="ФИО, телефон, навыки, опыт"/></label><p>В расширении укажите адрес этой CRM: <strong>{typeof window==='undefined'?'':window.location.origin}{BASE_PATH}</strong>. Оставьте CRM открытой и подключите её в панели выгрузки.</p>{error&&<p role="alert" className="error-message">{error}</p>}</div>
 <div className="table-scroll"><table><thead><tr><th>Кандидат</th><th>Должность / город</th><th>Контакты</th><th>Резюме</th><th/></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><strong>{row.summary[0]||'Имя не открыто'}</strong></td><td>{row.summary[1]}<br/>{row.summary[2]}</td><td style={{whiteSpace:'pre-wrap'}}>{row.summary.slice(6,9).filter(Boolean).join(' / ')||'Не открыты'}</td><td>{row.detailStatus}</td><td><button className="button secondary" onClick={()=>{setMode('resume');setDetail(row);}}>Открыть</button></td></tr>)}</tbody></table>{!rows.length&&<p style={{padding:24}}>Резюме пока нет. Запустите сбор в расширении или импортируйте архив.</p>}</div>
 <div className="pagination"><span>Найдено: {total}</span><div><button className="button secondary" disabled={page===0} onClick={()=>setPage(page-1)}>Назад</button><span>{page+1} / {Math.max(1,Math.ceil(total/50))}</span><button className="button secondary" disabled={(page+1)*50>=total} onClick={()=>setPage(page+1)}>Вперёд</button></div></div>
 {detail&&<div className="hh-view-backdrop" role="presentation" onClick={()=>setDetail(null)}><section role="dialog" aria-modal="true" aria-label={`Резюме ${detail.summary[0]||''}`} className="hh-view-dialog" onClick={e=>e.stopPropagation()}>
 <header className="hh-view-toolbar"><div className="hh-view-name"><span className="hh-view-mark">hh</span><div><strong>{detail.summary[0]||detail.summary[1]||'Резюме'}</strong><small>{detail.summary[1]||'Сохранённое резюме'}</small></div></div><button className="hh-view-close" onClick={()=>setDetail(null)} aria-label="Закрыть резюме">×</button></header>
 <nav className="hh-view-actions" aria-label="Просмотр резюме"><div className="hh-view-tabs"><button className={mode==='resume'?'active':''} onClick={()=>setMode('resume')}>Резюме</button><button className={mode==='pdf'?'active':''} onClick={()=>setMode('pdf')}>PDF</button></div><div className="hh-view-links"><a href={`${BASE_PATH}/api/hh-archive/${encodeURIComponent(detail.id)}?download=1`}>Скачать PDF</a><a href={detail.url} target="_blank" rel="noreferrer">На hh.kz ↗</a></div></nav>
 {mode==='resume'?<iframe className="hh-view-frame" title="Оформленное резюме" src={`${BASE_PATH}/api/hh-archive/${encodeURIComponent(detail.id)}?view=html`}/>:<div className="hh-view-pdf">{pdfUrl?<><div className="hh-view-pdf-note">{pdfSource==='hh'?'Оригинальный PDF, скачанный с HH':'PDF сохранённой копии резюме, созданный в CRM'}</div><iframe className="hh-view-frame" title="PDF резюме" src={pdfUrl}/></>:<div className="hh-view-loading" role="status">{pdfError||'Подготавливаем PDF резюме…'}{pdfError&&<a href={`${BASE_PATH}/api/hh-archive/${encodeURIComponent(detail.id)}?download=1`}>Скачать файл отдельно</a>}</div>}</div>}
 </section></div>}
 </section>;
}
