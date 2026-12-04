'use client';

import {useEffect, useId, useRef, useState} from 'react';
import {Minus, Plus, RotateCcw, Type, X} from 'lucide-react';

const FONTS = [
  {id:'golos', label:'Golos Text · основной', css:''},
  {id:'system', label:'Системный шрифт', css:'system-ui, sans-serif'},
  {id:'arial', label:'Arial', css:'Arial, var(--font-golos), sans-serif'},
  {id:'segoe', label:'Segoe UI', css:'"Segoe UI", var(--font-golos), sans-serif'},
  {id:'tahoma', label:'Tahoma', css:'Tahoma, var(--font-golos), sans-serif'},
  {id:'verdana', label:'Verdana', css:'Verdana, var(--font-golos), sans-serif'},
] as const;
type FontId = typeof FONTS[number]['id'];
type Preferences = {version:1; font:FontId; size:number};
const DEFAULTS:Preferences = {version:1, font:'golos', size:100};
const storageKey = (userId:string) => 'voronkahr:font:v1:'+encodeURIComponent(userId);

function parsePreferences(value:string|null):Preferences {
  try {
    const input = JSON.parse(value || 'null') as Partial<Preferences>|null;
    if(input?.version===1 && FONTS.some(font=>font.id===input.font)
      && typeof input.size==='number' && Number.isInteger(input.size)
      && input.size>=85 && input.size<=125 && input.size%5===0) {
      return {version:1,font:input.font as FontId,size:input.size};
    }
  } catch {}
  return {...DEFAULTS};
}

function applyPreferences(value:Preferences) {
  const root=document.documentElement;
  const font=FONTS.find(font=>font.id===value.font)!;
  if(font.css)root.style.setProperty('--font',font.css);
  else root.style.removeProperty('--font');
  if(value.size===100) {
    root.style.removeProperty('--hr-font-scale');
    root.removeAttribute('data-hr-font-scale');
  } else {
    root.style.setProperty('--hr-font-scale',String(value.size/100));
    root.setAttribute('data-hr-font-scale',String(value.size));
  }
}

export default function FontSettings({userId}:{userId:string}) {
  const [value,setValue]=useState<Preferences>({...DEFAULTS});
  const [open,setOpen]=useState(false),[saveError,setSaveError]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
  const id=useId(),titleId=id+'-title',panelId=id+'-panel';

  useEffect(()=>{
    const root=document.documentElement;
    const previous={font:root.style.getPropertyValue('--font'),scale:root.style.getPropertyValue('--hr-font-scale'),attribute:root.getAttribute('data-hr-font-scale')};
    let initial={...DEFAULTS};
    try{initial=parsePreferences(window.localStorage.getItem(storageKey(userId)));}catch{}
    setValue(initial);setSaveError(false);setOpen(false);applyPreferences(initial);
    const sync=(event:StorageEvent)=>{
      if(event.key!==storageKey(userId) && event.key!==null)return;
      const next=parsePreferences(event.newValue);setValue(next);applyPreferences(next);setSaveError(false);
    };
    window.addEventListener('storage',sync);
    return ()=>{
      window.removeEventListener('storage',sync);
      if(previous.font)root.style.setProperty('--font',previous.font);else root.style.removeProperty('--font');
      if(previous.scale)root.style.setProperty('--hr-font-scale',previous.scale);else root.style.removeProperty('--hr-font-scale');
      if(previous.attribute!==null)root.setAttribute('data-hr-font-scale',previous.attribute);else root.removeAttribute('data-hr-font-scale');
    };
  },[userId]);

  useEffect(()=>{
    if(!open)return;
    panel.current?.querySelector<HTMLSelectElement>('select')?.focus();
    const outside=(event:PointerEvent)=>{
      const target=event.target as Node|null;
      if(target && !panel.current?.contains(target) && !trigger.current?.contains(target))setOpen(false);
    };
    const escape=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true);};
  },[open]);

  function update(next:Preferences,reset=false) {
    setValue(next);applyPreferences(next);
    try {
      if(reset)window.localStorage.removeItem(storageKey(userId));
      else window.localStorage.setItem(storageKey(userId),JSON.stringify(next));
      setSaveError(false);
    } catch {setSaveError(true);}
  }
  function close(){setOpen(false);trigger.current?.focus();}

  return <div className="hr-font-settings">
    <button ref={trigger} type="button" className="icon-button hr-font-trigger" aria-label="Настроить шрифт сайта" title="Шрифт и размер текста" aria-haspopup="dialog" aria-expanded={open} aria-controls={panelId} onClick={()=>setOpen(!open)}><Type size={19}/></button>
    {open&&<div ref={panel} id={panelId} className="hr-font-panel" role="dialog" aria-labelledby={titleId} onBlur={event=>{if(event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && event.relatedTarget!==trigger.current)setOpen(false);}}>
      <div className="hr-font-heading"><div><span>ЛИЧНЫЕ НАСТРОЙКИ</span><h2 id={titleId}>Шрифт сайта</h2></div><button type="button" className="icon-button" aria-label="Закрыть настройки шрифта" onClick={close}><X size={18}/></button></div>
      <label className="hr-font-field">Шрифт<select value={value.font} onChange={event=>update({...value,font:event.target.value as FontId})}>{FONTS.map(font=><option key={font.id} value={font.id}>{font.label}</option>)}</select></label>
      <div className="hr-font-size"><span id={id+'-size-label'}>Размер текста</span><div role="group" aria-labelledby={id+'-size-label'}><button type="button" aria-label="Уменьшить размер текста" disabled={value.size===85} onClick={()=>update({...value,size:Math.max(85,value.size-5)})}><Minus size={16}/><span>А</span></button><output aria-live="polite" aria-label="Текущий размер текста">{value.size}%</output><button type="button" aria-label="Увеличить размер текста" disabled={value.size===125} onClick={()=>update({...value,size:Math.min(125,value.size+5)})}><span>А</span><Plus size={16}/></button></div></div>
      <p className="hr-font-preview">Воронка HR<br/><strong>Текст должен быть удобным для вас.</strong></p>
      <p className="hr-font-help">Выбор сохраняется для вашего аккаунта в этом браузере. Дополнительные шрифты используются, если установлены на устройстве.</p>
      {saveError&&<p className="hr-font-error" role="status">Выбор применён, но браузер не разрешает сохранить его.</p>}
      <button type="button" className="hr-font-reset" onClick={()=>update({...DEFAULTS},true)}><RotateCcw size={15}/>Вернуть основной шрифт и 100%</button>
    </div>}
  </div>;
}
