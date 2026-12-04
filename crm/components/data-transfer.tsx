'use client';

import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react';
import {Download,Upload} from 'lucide-react';
import {can,canExportTeam} from '@/lib/access-types';
import type {Bootstrap,Candidate} from '@/lib/types';
import ExcelImport from './excel-import';
import ReportCenter,{type ReportFilters} from './report-center';

type TransferMode='import'|'export';
type Props={data:Bootstrap;onChanged:()=>Promise<void>;onOpen:(candidate:Candidate)=>void;onReview:()=>void;initialMode?:TransferMode;reportFilters?:ReportFilters};

export default function DataTransfer({data,onChanged,onOpen,onReview,initialMode,reportFilters}:Props) {
  const importAllowed=can(data.user,'import')&&can(data.user,'viewAll'),exportAllowed=can(data.user,'export');
  const exportDescription=canExportTeam(data.user)?'Подготовьте Excel за нужный период по всей команде или по одному рекрутеру.':'Выгрузите свои карточки за нужный период.';
  const description=[importAllowed&&'Загрузите список кандидатов из Excel.',exportAllowed&&exportDescription].filter(Boolean).join(' ');
  const allowed=(mode:TransferMode)=>mode==='import'?importAllowed:exportAllowed;
  const fallback:TransferMode=importAllowed?'import':'export';
  const pick=(mode:TransferMode|undefined)=>mode&&allowed(mode)?mode:fallback;
  const [selection,setSelection]=useState(()=>({userId:data.user.id,mode:pick(initialMode)}));
  const selected=selection.userId===data.user.id&&allowed(selection.mode)?selection.mode:pick(initialMode);
  const id=useId(),buttons=useRef<Partial<Record<TransferMode,HTMLButtonElement|null>>>({});
  const modes=[...(importAllowed?[{id:'import' as const,label:'Импорт кандидатов',description:'Загрузить Excel',icon:Upload}]:[]),...(exportAllowed?[{id:'export' as const,label:'Выгрузка и отчёты',description:'Скачать Excel',icon:Download}]:[])];

  useEffect(()=>{
    setSelection(previous=>{
      const previousMode=previous.userId===data.user.id?previous.mode:undefined;
      const next=pick(initialMode||previousMode);
      return previous.userId===data.user.id&&previous.mode===next?previous:{userId:data.user.id,mode:next};
    });
  },[data.user.id,initialMode,importAllowed,exportAllowed]);

  function select(mode:TransferMode){setSelection({userId:data.user.id,mode});}
  function keyboard(event:KeyboardEvent<HTMLButtonElement>,mode:TransferMode){
    let index=modes.findIndex(item=>item.id===mode);
    if(event.key==='ArrowRight')index=(index+1)%modes.length;
    else if(event.key==='ArrowLeft')index=(index+modes.length-1)%modes.length;
    else if(event.key==='Home')index=0;
    else if(event.key==='End')index=modes.length-1;
    else return;
    event.preventDefault();const next=modes[index].id;select(next);buttons.current[next]?.focus();
  }

  if(!modes.length)return <p className="hr-transfer-unavailable">Для этого аккаунта импорт и выгрузка Excel недоступны.</p>;
  return <section className="hr-data-transfer" aria-label="Импорт и экспорт Excel">
    <header className="hr-transfer-heading"><div><span>РАБОТА С ДАННЫМИ</span><h2>{data.user.role==='recruiter'?'Загрузить / Выгрузить':'Импорт/Экспорт'}</h2>
      <p>{description}</p></div></header>
    <div className="hr-transfer-switch" role="tablist" aria-label="Операция с Excel">
      {modes.map(item=><button key={item.id} ref={node=>{buttons.current[item.id]=node;}} type="button" role="tab" id={id+'-'+item.id} aria-selected={selected===item.id} aria-controls={id+'-panel'} tabIndex={selected===item.id?0:-1} className={selected===item.id?'selected':''} onClick={()=>select(item.id)} onKeyDown={event=>keyboard(event,item.id)}><span className="hr-transfer-mode-icon"><item.icon size={19}/></span><span><strong>{item.label}</strong><small>{item.description}</small></span></button>)}
    </div>
    <div id={id+'-panel'} role="tabpanel" aria-labelledby={id+'-'+selected} className="hr-transfer-panel">
      {selected==='import'&&importAllowed&&<ExcelImport key={data.user.id} user={data.user} users={data.users} onChanged={onChanged} canUpdate={can(data.user,'editAll')} onReviewNeeded={onReview}/>}
      {selected==='export'&&exportAllowed&&<ReportCenter key={data.user.id} data={data} onOpen={onOpen} initialFilters={reportFilters}/>}
    </div>
  </section>;
}
