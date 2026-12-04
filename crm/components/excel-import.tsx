'use client';

import {useEffect,useId,useMemo,useRef,useState,type FormEvent} from 'react';
import {AlertTriangle,ArrowRight,CalendarDays,CheckCheck,Download,FileSpreadsheet,LoaderCircle,SearchCheck,Upload} from 'lucide-react';
import {appPath} from '@/lib/base-path';
import type {ImportResult} from '@/lib/import-types';
import {localToday,type User} from '@/lib/types';
import {CANDIDATE_COLUMNS,candidateCell} from './analytics-overview';
import styles from './excel-import.module.css';

type Period='all'|'day'|'month'|'months'|'custom';
type Scope={from:string;to:string;error:string};
type Props={onChanged:()=>Promise<void>;canUpdate?:boolean;users?:User[];user?:User;onReviewNeeded?:()=>void};

function isDate(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'2200-12-31')return false;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
function monthBounds(value:string):[string,string]|null{
  if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value)||value<'1900-01'||value>'2200-12')return null;
  const [year,month]=value.split('-').map(Number);
  return [value+'-01',new Date(Date.UTC(year,month,0)).toISOString().slice(0,10)];
}
function scopeFor(period:Period,day:string,month:string,firstMonth:string,lastMonth:string,from:string,to:string):Scope{
  if(period==='all')return {from:'',to:'',error:''};
  if(period==='day')return isDate(day)?{from:day,to:day,error:''}:{from:'',to:'',error:'Укажите корректную дату обзвона.'};
  if(period==='month'){
    const bounds=monthBounds(month);
    return bounds?{from:bounds[0],to:bounds[1],error:''}:{from:'',to:'',error:'Укажите месяц для импорта.'};
  }
  if(period==='months'){
    const first=monthBounds(firstMonth),last=monthBounds(lastMonth);
    if(!first||!last)return {from:'',to:'',error:'Укажите первый и последний месяц.'};
    return first[0]<=last[1]?{from:first[0],to:last[1],error:''}:{from:'',to:'',error:'Последний месяц должен быть не раньше первого.'};
  }
  if(!isDate(from)||!isDate(to))return {from:'',to:'',error:'Укажите корректные даты начала и окончания периода.'};
  return from<=to?{from,to,error:''}:{from:'',to:'',error:'Дата окончания должна быть не раньше даты начала.'};
}

export default function ExcelImport({onChanged,users=[],user,onReviewNeeded}:Props){
  const today=localToday(),id=useId();
  const [period,setPeriod]=useState<Period>('all'),[day,setDay]=useState(today),[month,setMonth]=useState(today.slice(0,7));
  const [firstMonth,setFirstMonth]=useState(today.slice(0,7)),[lastMonth,setLastMonth]=useState(today.slice(0,7));
  const [from,setFrom]=useState(today),[to,setTo]=useState(today),[recruiterId,setRecruiterId]=useState('');
  const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<ImportResult|null>(null),[result,setResult]=useState<ImportResult|null>(null);
  const [busy,setBusy]=useState<'preview'|'import'|null>(null),[error,setError]=useState('');
  const request=useRef<AbortController|null>(null),fileInput=useRef<HTMLInputElement>(null);
  const scope=scopeFor(period,day,month,firstMonth,lastMonth,from,to);
  const owners=useMemo(()=>[...new Map([...users,...(user?[user]:[])].map(owner=>[owner.id,owner])).values()].sort((a,b)=>a.name.localeCompare(b.name,'ru')),[users,user]);

  useEffect(()=>{
    setFile(null);setPreview(null);setResult(null);setError('');setBusy(null);setRecruiterId('');setPeriod('all');
    if(fileInput.current)fileInput.current.value='';
    return()=>{request.current?.abort();request.current=null;};
  },[user?.id]);

  function changed(){setPreview(null);setResult(null);setError('');}
  async function send(mode:'preview'|'import'){
    if(!file||busy)return;
    setError('');
    if(!/\.xlsx$/i.test(file.name)){setError('Выберите файл Excel в формате .xlsx.');return;}
    if(file.size>64*1024*1024){setError('Размер файла должен быть не больше 64 МБ.');return;}
    if(scope.error){setError(scope.error);return;}
    const controller=new AbortController();request.current=controller;setBusy(mode);
    try{
      const body=new FormData();body.append('file',file);body.append('mode',mode);
      if(scope.from)body.append('from',scope.from);
      if(scope.to)body.append('to',scope.to);
      if(recruiterId)body.append('recruiterId',recruiterId);
      const response=await fetch(appPath('/api/import'),{method:'POST',body,signal:controller.signal});
      const data=await response.json();
      if(controller.signal.aborted)return;
      if(!response.ok)throw new Error(data.error||'Не удалось прочитать книгу Excel.');
      if(mode==='preview'){setPreview(data);setResult(null);}
      else{
        setResult(data);setPreview(null);
        try{await onChanged();}catch{setError('Кандидаты загружены. Не удалось обновить список: обновите страницу, чтобы увидеть их.');}
      }
    }catch(reason){if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Не удалось загрузить файл.');}
    finally{if(request.current===controller){request.current=null;setBusy(null);}}
  }

  const report=result||preview,incomplete=report?.incomplete||0,excluded=report?.excluded||0;
  const dateField=(label:string,value:string,set:(value:string)=>void,type:'date'|'month'='date')=><label className="field">{label}<input type={type} required disabled={!!busy} aria-label={label} min={type==='month'?'1900-01':'1900-01-01'} max={type==='month'?'2200-12':'2200-12-31'} value={value} onChange={event=>{set(event.target.value);changed();}}/></label>;

  return <section className="panel">
    <div className={styles.intro}><div><h2>Загрузка кандидатов из Excel</h2><p>Выберите файл и загрузите нужные строки. Каждая строка создаёт отдельную карточку, в том числе при совпадении имени или телефона.</p></div><a className="button secondary" href={appPath('/api/import/template')}><Download size={16}/>Скачать шаблон</a></div>
    <div className={styles.content}>
      <div className={styles.steps}><span><b>1</b>Выберите Excel</span><ArrowRight size={13}/><span><b>2</b>Настройте выборку</span><ArrowRight size={13}/><span><b>3</b>Загрузите кандидатов</span></div>
      <form onSubmit={(event:FormEvent)=>{event.preventDefault();void send('import');}}>
        <div className={styles.upload}><FileSpreadsheet size={37}/><div style={{minWidth:0,flex:1}}><strong>{file?file.name:'Файл с кандидатами'}</strong><p>.xlsx · до 64 МБ · исходный шаблон из 21 колонки</p><input ref={fileInput} className={styles.file} type="file" accept=".xlsx" required disabled={!!busy} aria-label="Выберите Excel с кандидатами" onChange={event=>{setFile(event.target.files?.[0]||null);changed();}}/></div></div>
        <fieldset className={styles.scope} disabled={!!busy}>
          <legend><CalendarDays size={16}/>Какие строки загрузить</legend>
          <div className={styles.scopeGrid}>
            <label className="field">Период по дате обзвона<select aria-label="Период импорта" value={period} onChange={event=>{setPeriod(event.target.value as Period);changed();}}><option value="all">Все даты из файла</option><option value="day">Один день</option><option value="month">Один месяц</option><option value="months">Несколько месяцев</option><option value="custom">Произвольный период</option></select></label>
            <label className="field" htmlFor={id+'-recruiter'}>Рекрутер из файла<select id={id+'-recruiter'} aria-label="Рекрутер из Excel" value={recruiterId} onChange={event=>{setRecruiterId(event.target.value);changed();}}><option value="">Все рекрутеры</option>{owners.map(owner=><option value={owner.id} key={owner.id}>{owner.name}{owner.active?'':' · без доступа'}</option>)}</select></label>
            {period==='day'&&dateField('Дата обзвона для импорта',day,setDay)}
            {period==='month'&&dateField('Месяц импорта',month,setMonth,'month')}
            {period==='months'&&<>{dateField('Первый месяц импорта',firstMonth,setFirstMonth,'month')}{dateField('Последний месяц импорта',lastMonth,setLastMonth,'month')}</>}
            {period==='custom'&&<>{dateField('Дата начала импорта',from,setFrom)}{dateField('Дата окончания импорта',to,setTo)}</>}
          </div>
          <p className={styles.scopeHelp}>Выбираются строки из Excel. Ответственный рекрутер сохраняется из файла.{period!=='all'&&' Строки без корректной даты не входят в выбранный период. Чтобы загрузить их для исправления, выберите «Все даты».'}</p>
          {!!scope.from&&!scope.error&&<p className={styles.scopeSummary}>Будут загружены даты: <strong>{scope.from} — {scope.to}</strong></p>}
        </fieldset>
        <p className={styles.note}>Дубли сохраняются отдельными кандидатами. Неполные строки также загружаются и выделяются отметкой «Нужно исправить». Повторная загрузка того же файла создаст новые карточки.</p>
        <div className={styles.actions}><button type="submit" className="button primary" disabled={!file||!!busy}>{busy==='import'?<LoaderCircle size={16} className="spin"/>:<Upload size={16}/>}Загрузить кандидатов</button><button type="button" className="button secondary" disabled={!file||!!busy} onClick={()=>void send('preview')}>{busy==='preview'?<LoaderCircle size={16} className="spin"/>:<SearchCheck size={16}/>}Посмотреть перед загрузкой</button>{busy&&<span role="status" className="muted">{busy==='preview'?'Читаем строки Excel…':'Сохраняем кандидатов…'}</span>}</div>
      </form>
      {error&&<div className="error-message" role="alert">{error}</div>}
      {result&&<div className={styles.success} role="status"><CheckCheck size={21}/><span>Загружено кандидатов: <strong>{result.imported}</strong>. Дубли сохранены отдельными карточками. {excluded>0&&<>За пределами выборки: <strong>{excluded}</strong>. </>}Данные доступны в списке и отчётах.</span></div>}
      {incomplete>0&&<div className={styles.attention} role="status"><AlertTriangle size={22}/><div><strong>{result?'Нужно срочно исправить карточки':'Будут созданы карточки с отметкой «Нужно исправить»'} · {incomplete}</strong><p>Данные из этих строк сохраняются. Заполните недостающие поля и исправьте значения в карточках кандидатов.</p>{result&&onReviewNeeded&&<button type="button" className="button secondary" onClick={onReviewNeeded}>Открыть карточки для исправления</button>}</div></div>}
      {report&&<div className={styles.metrics}>{[{label:'Строк кандидатов в файле',value:report.total},{label:result?'Загружено':'Попадает в выборку',value:result?result.imported:report.ready||0},{label:'Нужно исправить',value:incomplete},{label:'Вне выбранного периода / рекрутера',value:excluded}].map(metric=><div key={metric.label} className={styles.metric}><span>{metric.label}</span><strong>{metric.value.toLocaleString('ru-RU')}</strong></div>)}</div>}
      {report&&<p className={styles.note}>Листы: {report.sheets?.map(sheet=>`${sheet.name}: ${sheet.rows}`).join('; ')||'—'}. {report.dateMin&&`Даты обзвона в выборке: ${report.dateMin} — ${report.dateMax}.`}</p>}
      {preview&&!!preview.preview?.length&&<><h3 className={styles.heading}>Предпросмотр данных</h3><p className={styles.note}>Первые {preview.preview.length} строк из {preview.ready||0}. Предпросмотр не добавляет кандидатов и не обязателен для загрузки.</p><div className={styles.sample}><table><thead><tr>{['Лист / строка','Состояние',...CANDIDATE_COLUMNS.map(([,label])=>label)].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{preview.preview.map(row=><tr className={row.importIssues?.length?styles.incompleteRow:undefined} key={row.sheet+':'+row.row}><td>{row.sheet} / {row.row}</td><td>{row.importIssues?.length?<span className={styles.issueBadge} title={row.importIssues.join('\n')}><AlertTriangle size={13}/>Нужно исправить</span>:<span className={styles.readyBadge}>Готово</span>}</td>{CANDIDATE_COLUMNS.map(([key],index)=><td key={key}>{row.importOriginal&&String.fromCharCode(65+index) in row.importOriginal?row.importOriginal[String.fromCharCode(65+index)]||'—':candidateCell(row,key)}</td>)}</tr>)}</tbody></table></div></>}
      {preview&&preview.ready===0&&<p className={styles.note}>В выбранном периоде и у выбранного рекрутера строк нет. Измените выборку или выберите другой файл.</p>}
      {!!report?.errors.length&&<details className={styles.errors}><summary>Что нужно исправить · {incomplete}</summary><p>{result?'Карточки из этих строк уже сохранены с отметкой «Нужно исправить».':'Эти строки тоже будут загружены: карточки получат отметку «Нужно исправить».'} Показаны первые {report.errors.length} замечаний.</p><div className="table-scroll"><table><thead><tr><th>Лист / строка Excel</th><th>Что исправить</th></tr></thead><tbody>{report.errors.map((issue,index)=><tr key={`${issue.sheet}:${issue.row}-${index}`}><td>{issue.sheet||'—'} / {issue.row}</td><td>{issue.error}</td></tr>)}</tbody></table></div></details>}
    </div>
  </section>;
}
