'use client';

import {useEffect,useId,useMemo,useRef,useState,type KeyboardEvent} from 'react';
import {ArrowRight,ChevronLeft,ChevronRight,Search,X} from 'lucide-react';
import {candidateQueryTokens,candidateSearchHighlight,candidateSearchTextMatches,getCandidateSearchText,normalizeCandidateQuery} from '@/lib/candidate-search';
import type {Candidate} from '@/lib/types';

const PAGE_SIZE=20;
const dateLabel=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('.'):(value||'Без даты');
type SearchState={owner:string;query:string;mode:'closed'|'dropdown'|'dialog';active:number;page:number};
const empty=(owner:string):SearchState=>({owner,query:'',mode:'closed',active:0,page:0});

function Highlight({value,query,phone=false}:{value:string;query:string;phone?:boolean}){
  return <>{candidateSearchHighlight(value,query,phone).map((part,index)=>part.match?<mark key={index}>{part.text}</mark>:<span key={index}>{part.text}</span>)}</>;
}

function matchedDetail(candidate:Candidate,query:string):string {
  const imported=candidate as Candidate&{importIssues?:string[];importOriginal?:Record<string,string>};
  const fields=[candidate.company,candidate.direction,candidate.source,candidate.result,candidate.refusalReason,candidate.comment,...(imported.importIssues?.length?Object.values(imported.importOriginal||{}):[])];
  const tokens=candidateQueryTokens(query);
  const matched=fields.find(value=>value&&tokens.some(token=>normalizeCandidateQuery(value).includes(token)));
  if(!matched)return [candidate.city,candidate.direction].filter(Boolean).join(' · ')||'Город и направление не указаны';
  const token=tokens.find(token=>normalizeCandidateQuery(matched).includes(token))||'',start=Math.max(0,normalizeCandidateQuery(matched).indexOf(token)-28);
  return (start?'…':'')+matched.slice(start,start+150)+(matched.length>start+150?'…':'');
}

export default function CandidateSearch({candidates,onOpen,userId}:{candidates:Candidate[];onOpen:(candidate:Candidate)=>void;userId:string}){
  const [stored,setStored]=useState<SearchState>(()=>empty(userId));
  const state=stored.owner===userId?stored:empty(userId),{query,mode,page,active}=state;
  const shell=useRef<HTMLDivElement>(null),inlineInput=useRef<HTMLInputElement>(null),dialogInput=useRef<HTMLInputElement>(null),dialog=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),restoreFocus=useRef(true),quietFocus=useRef(false);
  const id=useId(),listId=id+'-results',titleId=id+'-title';
  const index=useMemo(()=>candidates.filter(candidate=>!candidate.deletedAt).map(candidate=>({candidate,text:getCandidateSearchText(candidate)})),[candidates]);
  const matches=useMemo(()=>{
    if(!query.trim())return [];
    const needle=normalizeCandidateQuery(query);
    return index.filter(row=>candidateSearchTextMatches(row.text,query)).sort((a,b)=>Number(normalizeCandidateQuery(b.candidate.name||'').startsWith(needle))-Number(normalizeCandidateQuery(a.candidate.name||'').startsWith(needle))||(b.candidate.callDate||'').localeCompare(a.candidate.callDate||'')).map(row=>row.candidate);
  },[index,query]);
  const totalPages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE)),safePage=Math.min(page,totalPages-1);
  const visible=mode==='dialog'?matches.slice(safePage*PAGE_SIZE,(safePage+1)*PAGE_SIZE):matches.slice(0,8);
  const selected=Math.min(active,Math.max(0,visible.length-1)),isOpen=mode!=='closed';
  const write=(changes:Partial<SearchState>)=>setStored(previous=>({...((previous.owner===userId)?previous:empty(userId)),...changes,owner:userId}));

  function close(focus=true){restoreFocus.current=focus;write({mode:'closed'});if(focus){if(mode==='dialog')trigger.current?.focus();else inlineInput.current?.focus();}}
  function openDialog(){restoreFocus.current=true;write({mode:'dialog',active:0,page:0});}
  function choose(candidate:Candidate){close(false);onOpen(candidate);}
  function change(value:string){write({query:value.slice(0,200),mode:mode==='dialog'?'dialog':'dropdown',active:0,page:0});}
  function keyDown(event:KeyboardEvent<HTMLInputElement>){
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();write({mode:mode==='dialog'?'dialog':'dropdown',active:visible.length?(selected+(event.key==='ArrowDown'?1:-1)+visible.length)%visible.length:0});
    }else if(event.key==='Enter'&&visible.length){event.preventDefault();choose(visible[selected]);}
    else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
  }

  useEffect(()=>{setStored(empty(userId));},[userId]);
  useEffect(()=>{
    const shortcut=(event:globalThis.KeyboardEvent)=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();openDialog();}};
    document.addEventListener('keydown',shortcut);return()=>document.removeEventListener('keydown',shortcut);
  },[userId]);
  useEffect(()=>{
    if(!isOpen)return;
    const outside=(event:PointerEvent)=>{if(mode==='dropdown'&&!shell.current?.contains(event.target as Node))write({mode:'closed'});};
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
  },[mode,userId]);
  useEffect(()=>{
    if(mode!=='dialog')return;
    const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';dialogInput.current?.focus();
    const trap=(event:globalThis.KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return;}
      if(event.key!=='Tab')return;
      const nodes=[...dialog.current?.querySelectorAll<HTMLElement>('input,button:not(:disabled),a[href]')||[]].filter(node=>node.tabIndex!==-1);
      if(event.shiftKey&&document.activeElement===nodes[0]){event.preventDefault();nodes.at(-1)?.focus();}
      else if(!event.shiftKey&&document.activeElement===nodes.at(-1)){event.preventDefault();nodes[0]?.focus();}
    };
    document.addEventListener('keydown',trap,true);
    return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',trap,true);if(restoreFocus.current&&previous?.isConnected){quietFocus.current=true;previous.focus();quietFocus.current=false;}};
  },[mode,userId]);
  useEffect(()=>{if(isOpen)document.getElementById(listId+'-'+selected)?.scrollIntoView?.({block:'nearest'});},[selected,query,safePage,isOpen,listId]);

  const input=(full:boolean)=><div className="cs-input-wrap"><Search size={18}/><input ref={full?dialogInput:inlineInput} value={query} onChange={event=>change(event.target.value)} onFocus={()=>{if(!full&&!quietFocus.current)write({mode:'dropdown'});}} onKeyDown={keyDown} type="search" maxLength={200} autoComplete="off" spellCheck={false} role="combobox" aria-label={full?'Поиск по всем данным кандидатов':'Поиск кандидатов'} aria-autocomplete="list" aria-expanded={isOpen} aria-controls={isOpen?listId:undefined} aria-activedescendant={isOpen&&visible.length?listId+'-'+selected:undefined} placeholder={full?'Имя, часть телефона, город, комментарий…':'Имя или часть телефона…'}/>{query&&<button type="button" className="cs-clear" aria-label="Очистить поиск" onClick={()=>{change('');(full?dialogInput:inlineInput).current?.focus();}}><X size={16}/></button>}</div>;
  const results=<>
    <div className="cs-result-summary" role="status" aria-live="polite">{query.trim()?`Найдено: ${matches.length.toLocaleString('ru-RU')}`:'Поиск по всем доступным кандидатам за все месяцы'}</div>
    {!visible.length&&<div id={listId} role="listbox" aria-label="Найденные кандидаты"/>}
    {!query.trim()?<div className="cs-empty"><Search size={27}/><strong>Начните с имени или любой части номера</strong><p>Например: 50, 5072, Алматы или фамилия рекрутера.</p></div>:!matches.length?<div className="cs-empty"><Search size={27}/><strong>Ничего не найдено</strong><p>Проверьте написание или введите более короткий фрагмент.</p></div>:<div id={listId} className="cs-result-list" role="listbox" aria-label="Найденные кандидаты">{visible.map((candidate,position)=>{
      const issues=(candidate as Candidate&{importIssues?:string[]}).importIssues;
      return <button key={candidate.id} id={listId+'-'+position} type="button" role="option" aria-selected={selected===position} tabIndex={-1} className={`cs-result ${selected===position?'is-selected':''}`} onPointerMove={()=>write({active:position})} onClick={()=>choose(candidate)} aria-label={`Открыть карточку: ${candidate.name||'Без имени'}, ${candidate.phone||'без телефона'}, ${candidate.recruiterName}, ${dateLabel(candidate.callDate)}`}>
        <span className="cs-person"><span className="cs-result-name"><Highlight value={candidate.name||'Без имени'} query={query}/>{!!issues?.length&&<small className="cs-incomplete">Срочно исправить</small>}</span><span className="cs-result-phone"><Highlight value={candidate.phone||'Телефон не указан'} query={query} phone/></span><span className="cs-result-detail"><Highlight value={matchedDetail(candidate,query)} query={query}/></span><span className="cs-result-owner">{candidate.recruiterName||'Рекрутер не указан'} · {dateLabel(candidate.callDate)}</span></span><ArrowRight size={17}/>
      </button>;
    })}</div>}
    {mode==='dropdown'&&matches.length>8&&<button type="button" className="cs-show-all" onClick={openDialog}>Все результаты · {matches.length.toLocaleString('ru-RU')} <ArrowRight size={16}/></button>}
    {mode==='dialog'&&matches.length>PAGE_SIZE&&<div className="cs-pagination"><button type="button" aria-label="Предыдущая страница поиска" disabled={safePage===0} onClick={()=>write({page:safePage-1,active:0})}><ChevronLeft size={17}/></button><span>Страница {safePage+1} из {totalPages}</span><button type="button" aria-label="Следующая страница поиска" disabled={safePage>=totalPages-1} onClick={()=>write({page:safePage+1,active:0})}><ChevronRight size={17}/></button></div>}
    <p className="cs-footnote">Показываются карточки, доступные вашему аккаунту. Нажмите Enter, чтобы открыть выбранную.</p>
  </>;

  return <div className="cs-search" ref={shell}>
    <div className="cs-inline">{input(false)}</div>
    <button ref={trigger} type="button" className="icon-button cs-trigger" title="Поиск кандидатов · Ctrl+K" aria-label="Открыть поиск кандидатов" onClick={openDialog}><Search size={19}/><span>Поиск</span></button>
    {mode==='dropdown'&&<div className="cs-dropdown">{results}</div>}
    {mode==='dialog'&&<div className="cs-backdrop" onPointerDown={event=>{if(event.target===event.currentTarget)close();}}><div ref={dialog} className="cs-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}><header><div><span>БЫСТРЫЙ ПОИСК</span><h2 id={titleId}>Найти кандидата</h2></div><button type="button" className="icon-button" aria-label="Закрыть поиск кандидатов" onClick={()=>close()}><X size={20}/></button></header>{input(true)}{results}</div></div>}
  </div>;
}
