'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Star, Trash2, Archive, BookOpen, Flame, HeartHandshake, MessageCircle, Trophy, UserRound, Activity, ArrowDown, ArrowDownLeft, ArrowRight, ArrowUpRight, BarChart3, Bell, BriefcaseBusiness, CalendarDays, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, Clock3, Download, Eye, EyeOff, FileSpreadsheet, Filter, LayoutDashboard, LayoutGrid, List, LoaderCircle, LogOut, MapPin, MoreHorizontal, Phone, Plus, Search, Settings2, ShieldCheck, SlidersHorizontal, Target, Upload, UserCheck, Users, X } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import AppInstall from './app-install';
import BreakCenter from './break-notifications';
import {StaffStatusPicker} from './staff-status';
import FontSettings from './font-settings';
import LiveClock from './live-clock';
import CandidateSearch from './candidate-search';
import HhArchive from './hh-archive';
import CandidateAttention from './candidate-attention';
import CandidateContactActions from './candidate-contact-actions';
import AdminHub,{type AdminTab} from './admin-hub';
import DataTransfer from './data-transfer';
import TeamActivityPanel from './team-activity-panel';
import {useTeamActivity,type TeamView} from './use-team-activity';
import { GuidedOutcome, ArrivalDatesEditor } from './candidate-outcomes';
import { CandidateAssistant, RecruitmentKnowledge } from './recruitment-knowledge';
import RecruitmentAnalytics, { TopRecruiters } from './recruitment-analytics';
import type { ReportFilters } from './report-center';
import { candidateArrivalDates, hasUndatedArrival } from '@/lib/arrival-dates';
import { hireTenureLabel } from '@/lib/hire-tenure';
import { HH_CANDIDATE_HANDOFF, clearHhCandidateContact, readHhCandidateContact, type HhCandidateContact } from '@/lib/hh-candidate-handoff';
import {candidateMatchesQuery} from '@/lib/candidate-search';
import {can} from '@/lib/access-types';
import {BASE_PATH as BASE} from '@/lib/base-path';
import {useWork,WorkOverview,NotificationCenter,CandidateWork,DuplicateWarning,BulkDialog,AccessDialog,BackupPanel} from './workspace-productivity';
import FavoritesPanel, {FavoriteDialog,FavoriteStar} from './favorites';
import AuditLog from './audit-log';
import ExcelImport from './excel-import';
import AnalyticsOverview, {CandidateDetails,hasHire} from './analytics-overview';
import {PollsPanel,DeleteRecruiterDialog} from './management-workspace';
import TeamWorkspace, { TeamStatus, useTeamWorkspace, type ChatTarget } from './team-workspace';
import { candidateStage, hasCandidateIssues, isReserve, localToday, ROLE_LABELS, type Bootstrap, type Favorite, type Candidate, type Dictionaries, type HistoryEntry, type Role, type User } from '@/lib/types';

const activityScreens: Record<string,TeamView['screen']> = {
  overview:'workspace', candidates:'candidates', useful:'knowledge', analytics:'analytics',
  'my-team':'my-team', profiles:'profiles', chat:'chat', favorites:'favorites', transfer:'transfer',
  archive:'archive', reserve:'reserve',
  interviews:'interviews', ranking:'ranking', funnel:'candidates', audit:'settings',
};
const adminActivityScreens: Partial<Record<AdminTab,TeamView['screen']>> = {
  accounts:'team', cities:'vacancies', references:'references', workload:'workload',
  transfer:'transfer', reports:'reports', import:'transfer',
};
const COLORS: Record<string,string> = {'Новый':'#94a3b8','Нет контакта':'#a5b4cb','В работе':'#60a5fa','Собеседование':'#6366f1','Обучение':'#93c5fd','Ожидается приём':'#d99b21','Принят':'#2563eb','Отказ':'#db7c82'};
const STAGES = Object.keys(COLORS);
const fmt = (n:number) => n.toLocaleString('ru-RU');
const dateLabel = (s:string) => s ? new Date(`${s.slice(0,10)}T12:00:00`).toLocaleDateString('ru-RU',{day:'2-digit',month:'short',year:'numeric'}) : 'Не указана';
const initials = (s:string) => s.split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();
const pct = (n:number,d:number) => d ? Math.round(n/d*100) : 0;
async function api<T>(path:string, options?:RequestInit): Promise<T> { const response=await fetch(`${BASE}/api${path}`,{...options,headers:options?.body instanceof FormData ? options.headers : {'Content-Type':'application/json',...options?.headers}}); const contentType=response.headers.get('content-type')||''; if(!contentType.includes('application/json')) throw new Error(`Сервер CRM вернул неверный ответ (${response.status}) для /api${path}. Обновите страницу; если ошибка повторяется, проверьте сборку CRM.`); const data=await response.json(); if(!response.ok) throw new Error(data.error || 'Не удалось выполнить запрос'); return data; }

function Modal({title,subtitle,children,onClose,wide=false}:{title:string;subtitle?:string;children:ReactNode;onClose:()=>void;wide?:boolean}) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{ const before=document.activeElement as HTMLElement|null; const first=ref.current?.querySelector<HTMLElement>('input,select,textarea,button'); first?.focus(); const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose(); if(e.key==='Tab'){const list=Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')||[]); const a=list[0],b=list[list.length-1]; if(e.shiftKey&&document.activeElement===a){e.preventDefault();b?.focus();}else if(!e.shiftKey&&document.activeElement===b){e.preventDefault();a?.focus();}}}; document.addEventListener('keydown',onKey); const overflow=document.body.style.overflow; document.body.style.overflow='hidden';return()=>{document.removeEventListener('keydown',onKey);document.body.style.overflow=overflow;before?.focus();};},[onClose]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`modal ${wide?'wide':''}`}><div className="modal-heading"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div><button className="icon-button" onClick={onClose} aria-label="Закрыть"><X size={20}/></button></div>{children}</div></div>;
}
function Badge({candidate}:{candidate:Candidate}){if(hasCandidateIssues(candidate))return <span className="hr-urgent-mark">Срочно исправить</span>;const s=candidateStage(candidate);return <span className="badge" style={{'--badge-color':COLORS[s]||COLORS['В работе']} as React.CSSProperties}><i/>{s}</span>;}
function Empty({title='Пока нет кандидатов',text='Добавьте кандидата или измените фильтры.',action}:{title?:string;text?:string;action?:ReactNode}){return <div className="empty"><div className="empty-icon"><Users size={27}/></div><h3>{title}</h3><p>{text}</p>{action}</div>;}
function SelectField({label,values,value,onChange,required=false}:{label:string;values:string[];value:string;onChange:(s:string)=>void;required?:boolean}) {return <label className="field">{label}{required&&<span className="required"> *</span>}<select required={required} value={value} onChange={e=>onChange(e.target.value)}><option value="">Выберите из списка</option>{value&&!values.includes(value)&&<option value={value}>{value}</option>}{values.map(v=><option key={v}>{v}</option>)}</select></label>;}

function CandidateForm({candidate,initialContact,data,onClose,onSaved,onDelete,onDiscussion,onDuplicateOpen}:{candidate:Candidate|null;initialContact?:HhCandidateContact;data:Bootstrap;onClose:()=>void;onSaved:()=>Promise<void>;onDelete:(c:Candidate)=>void;onDiscussion:(peer:string)=>void;onDuplicateOpen:(id:string)=>void}) {
  const [form,setForm]=useState<Partial<Candidate>>(()=>{
    if(candidate) return candidate;
    const {candidateDefaults: previous, dictionaries}=data;
    const available=(value: string|undefined, choices: string[])=>value && choices.includes(value) ? value : '';
    return {
      recruiterId:data.user.id, recruiterName:data.user.name,
      name:initialContact?.name||'', phone:initialContact?.phone||'',
      city:available(previous?.city,dictionaries.cities),
      company:available(previous?.company,dictionaries.companies),
      direction:available(previous?.direction,dictionaries.directions),
      source:available(previous?.source,dictionaries.sources),
      callDate:previous?.callDate||localToday(),
      contact:true, result:'', interviewAt:'', refusalReason:'', comment:'',
      invited:false, attended:false, questionnaire:false, training:false, internshipRejected:false, hired:false, hireDate:'', expectedHireDate:'',
    };
  });
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[history,setHistory]=useState<HistoryEntry[]>([]);
  const change=(key:keyof Candidate,value:unknown)=>setForm(f=>({
    ...f, [key]:value,
    ...(['result','hired','training','internshipRejected','invited','attended'].includes(key)?{
      workflowStage:'',
      ...(f.workflowStage&&key!=='result'?{result:data.dictionaries.results.find(v=>v.toLocaleLowerCase('ru')==='иное')||data.dictionaries.results[0]}:{}),
    }:{}),
    ...(key==='result'&&value==='Ожидается приём'?{workflowStage:'Ожидается приём',hired:false,internshipRejected:false,refusalReason:''}:{}),
    ...(key==='refusalReason'&&value==='Резерв'?{internshipRejected:true,hired:false}:{}),
    ...(key==='internshipRejected'?(value?{hired:false,training:false}:{refusalReason:''}):{}),
    ...(key==='hired'&&value?{internshipRejected:false,refusalReason:''}:{}),
  }));
  const setArrivals=(dates:string[])=>setForm(current=>({
    ...current, arrivalDates:dates,
    attended:dates.length>0 || Boolean(candidate?.attended && !candidate.arrivalDates?.length && current.attended),
  }));
  const markAttended=(attended:boolean)=>{
    change('attended',attended);
    if(attended&&!form.arrivalDates?.length)setArrivals(['']);
  };
  function pasteContact(event:React.ClipboardEvent<HTMLInputElement>){
    const [rawName,rawPhone,...extra]=event.clipboardData.getData('text').trim().split('\t');
    if(!rawName||!rawPhone||extra.length)return;
    const name=rawName.trim(),phone=rawPhone.trim();
    if(!name||name.length>200||/[\r\n]/.test(name)||!/^([+\d ()-]+)$/.test(phone)||!/^\d{10,15}$/.test(phone.replace(/\D/g,'')))return;
    event.preventDefault();
    setForm(current=>({...current,name,phone}));
  }
  const interview=form.workflowStage?form.workflowStage==='Собеседование':/собесед|интервью/i.test(form.result||'');
  const refusal=form.workflowStage?form.workflowStage==='Отказ':/отказ/i.test(form.result||'')||form.internshipRejected;
  const pendingHire = form.workflowStage ? form.workflowStage === 'Ожидается приём' : form.result === 'Ожидается приём';
  useEffect(()=>{if(candidate)api<{history:HistoryEntry[]}>(`/candidates/${candidate.id}/history`).then(d=>setHistory(d.history)).catch(()=>{});},[candidate]);
  async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{await api(candidate?`/candidates/${candidate.id}`:'/candidates',{method:candidate?'PATCH':'POST',body:JSON.stringify(form)});await onSaved();onClose();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <Modal title={candidate?'Карточка кандидата':'Новый кандидат'} subtitle={candidate?'Обновите результат и следующий шаг':'Несколько деталей — и кандидат в вашей воронке'} onClose={onClose} wide><form onSubmit={submit} className="candidate-form">{candidate&&<CandidateAttention candidate={candidate}/>}<div className="form-section-label"><span>01</span> Основная информация</div><div className="form-grid"><label className="field">Ф.И.О. кандидата <span className="required">*</span><input required autoComplete="off" maxLength={200} value={form.name} onPaste={candidate?undefined:pasteContact} onChange={e=>change('name',e.target.value)} placeholder="Фамилия Имя Отчество"/>{!candidate&&<small>Можно вставить Ф.И.О. и телефон из расширения HH.</small>}</label><div className="field"><label className="field">Номер телефона <span className="required">*</span><input required type="tel" data-hr-validation="phone" maxLength={30} value={form.phone} onChange={e=>change('phone',e.target.value)} placeholder="+7 (___) ___-__-__"/></label><CandidateContactActions phone={form.phone||''}/></div><SelectField required label="Город" values={data.dictionaries.cities} value={form.city||''} onChange={v=>change('city',v)}/><SelectField required label="Наименование ТОО" values={data.dictionaries.companies} value={form.company||''} onChange={v=>change('company',v)}/><SelectField required label="Направление" values={data.dictionaries.directions} value={form.direction||''} onChange={v=>change('direction',v)}/><SelectField required label="Источник резюме" values={data.dictionaries.sources} value={form.source||''} onChange={v=>change('source',v)}/><label className="field">Специалист по подбору<input value={form.recruiterName||data.user.name} readOnly className="readonly"/><small>Заполняется автоматически</small></label><label className="field">Дата обзвона <span className="required">*</span><input required type="date" value={form.callDate||''} onChange={e=>change('callDate',e.target.value)}/></label></div><DuplicateWarning phone={form.phone||''} currentId={candidate?.id} onOpen={onDuplicateOpen} onChat={onDiscussion}/><div className="form-section-label"><span>02</span> Результат контакта {candidate&&<button type="button" className={`reject-action ${form.internshipRejected?"is-rejected":""}`} onClick={()=>change("internshipRejected",!form.internshipRejected)}>{form.internshipRejected?"Отменить отказ":"Отказ"}</button>}</div>{!candidate&&<GuidedOutcome results={data.dictionaries.results} value={form.result||''} onChange={fields=>setForm(current=>({...current,...fields}))}/>}<div className="form-grid">{candidate&&<><div className="field">Контакт установлен<div className="segmented contact-choice">{[true,false].map(v=><button type="button" key={String(v)} className={form.contact===v?'selected':''} onClick={()=>change('contact',v)}>{v?<><Check size={15}/> Да</>:<><X size={15}/> Нет</>}</button>)}</div></div><SelectField required label="Результат разговора" values={data.dictionaries.results} value={form.result||''} onChange={v=>change('result',v)}/></>}{interview&&<label className="field full conditional">Дата и время собеседования <span className="required">*</span><input required type="datetime-local" value={form.interviewAt||''} onChange={e=>change('interviewAt',e.target.value)}/></label>}{pendingHire&&<label className="field full conditional">Ожидаемая дата приёма <span className="required">*</span><input required type="date" value={form.expectedHireDate||''} onChange={e=>change('expectedHireDate',e.target.value)}/><small>Дата используется в аналитике ожидаемых приёмов за месяц.</small></label>}{refusal&&<div className="field full conditional"><label>Причина отказа <span className="required">*</span><select required value={form.refusalReason==='Резерв'?'Резерв':data.dictionaries.refusalReasons.includes(form.refusalReason||'')?form.refusalReason:'Другая причина'} onChange={e=>change('refusalReason',e.target.value==='Другая причина'?'':e.target.value)}><option value="">Выберите причину</option>{data.dictionaries.refusalReasons.map(r=><option key={r}>{r}</option>)}<option>Другая причина</option></select></label>{form.refusalReason!=='Резерв'&&<textarea aria-label="Описание причины отказа" required rows={2} maxLength={1000} value={form.refusalReason||''} onChange={e=>change('refusalReason',e.target.value)} placeholder="Укажите причину отказа"/>}{form.refusalReason==='Резерв'&&<small>Кандидат останется в «Отказах» с причиной «Резерв».</small>}</div>}</div><details className="stages-details" open={!!(form.hired||form.training||form.attended||form.invited||form.result==='Принят')}><summary>Дальнейшие этапы подбора <ChevronDown size={16}/></summary><div className="stage-checks">{([['invited','Пригласили на собеседование'],['attended','Пришёл на собеседование'],['questionnaire','Заполнил анкету'],['training','Вышел на обучение'],['internshipRejected','Отказ от стажировки'],['hired','Принят в штат']] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={!!form[key]} disabled={key==='attended'&&Boolean(form.arrivalDates?.length)} onChange={e=>key==='attended'?markAttended(e.target.checked):change(key,e.target.checked)}/>{label}</label>)}</div>{(form.attended||form.arrivalDates?.length)?<ArrivalDatesEditor dates={form.arrivalDates||[]} onChange={setArrivals}/>:null}{(form.hired||form.result==='Принят')&&<label className="field">Дата приёма <span className="required">*</span><input required type="date" value={form.hireDate||''} onChange={e=>change('hireDate',e.target.value)}/></label>}</details><label className="field">Комментарии рекрутера<textarea rows={3} maxLength={5000} value={form.comment||''} onChange={e=>change('comment',e.target.value)} placeholder="Договорённости, впечатления и следующий шаг…"/></label><CandidateAssistant candidate={form} readOnly={Boolean(candidate&&candidate.recruiterId!==data.user.id&&!can(data.user,'editAll'))} onChecksChange={checks=>change('scriptChecks',checks)}/>{error&&<div role="alert" className="error-message">{error}</div>}{candidate&&<CandidateWork candidate={candidate} data={data} onChanged={onSaved} onDiscussion={onDiscussion}/>}{false&&history.length>0&&<details className="history"><summary>История изменений · {history.length}</summary>{history.map(h=><div key={h.id}><span>{h.action}</span><small>{h.actorName} · {new Date(h.createdAt).toLocaleString('ru-RU')}</small></div>)}</details>}<div className="form-footer">{candidate&&can(data.user,'delete')?<button type="button" className="button danger" onClick={()=>onDelete(candidate)}>Удалить кандидата</button>:<span><ShieldCheck size={14}/> Данные сохраняются в вашей базе</span>}<div><button type="button" className="button secondary" onClick={onClose}>Отмена</button><button disabled={busy||!!candidate&&candidate.recruiterId!==data.user.id&&!can(data.user,'editAll')} className="button primary">{busy?<LoaderCircle size={16} className="spin"/>:<Check size={16}/>} {candidate?'Сохранить изменения':'Добавить кандидата'}</button></div></div></form></Modal>;
}

function UserForm({user,users,onClose,onSaved}:{user:User|null;users:User[];onClose:()=>void;onSaved:()=>Promise<void>}){
  const [form,setForm]=useState({name:user?.name||'',login:user?.login||'',password:'',role:user?.role||'recruiter',active:user?.active??true,managerId:user?.managerId||''}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [showPassword,setShowPassword]=useState(false);
  const chief=user?.id==='admin';
  async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{await api(user?`/users/${user.id}`:'/users',{method:user?'PATCH':'POST',body:JSON.stringify({...form,managerId:form.role==='recruiter'&&form.managerId?form.managerId:null})});await onSaved();onClose();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <Modal title={user?'Настройки аккаунта':'Создать аккаунт'} subtitle="Логин, пароль, роль и доступ к платформе" onClose={onClose}><form onSubmit={submit} className="user-form"><label className="field">Ф.И.О.<input required readOnly={chief} className={chief?'readonly':''} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label className="field">Логин<input required={form.active} readOnly={chief} className={chief?'readonly':''} autoComplete="off" value={form.login} onChange={e=>setForm({...form,login:e.target.value})}/></label>{<><label className="field">{user?'Новый пароль':'Пароль'}<input id="account-password" type={showPassword?'text':'password'} minLength={6} required={!user&&form.active} autoComplete="new-password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/><small>{user?'Оставьте пустым, чтобы сохранить текущий пароль. ':''}Минимум 6 символов.</small></label><button type="button" className="text-button" aria-controls="account-password" aria-pressed={showPassword} onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff size={15}/>:<Eye size={15}/>} {showPassword?'Скрыть пароль':'Показать пароль'}</button></>}<label className="field">Роль<select disabled={chief} value={form.role} onChange={e=>setForm({...form,role:e.target.value as Role,managerId:''})}>{Object.entries(ROLE_LABELS).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select><small>{form.role==='admin'?'Все воронки, отчёты и управление аккаунтами.':form.role==='director'?'Все воронки, отчёты и временные назначения ответственных.':form.role==='manager'?'Воронки и отчёты всех рекрутеров.':'Работа со своими кандидатами и отчётами.'}</small></label>{form.role==='recruiter'&&<label className="field">Руководитель<select value={form.managerId} onChange={e=>setForm({...form,managerId:e.target.value})}><option value="">Не назначен</option>{users.filter(u=>u.role==='manager'&&u.active&&u.id!==user?.id).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}<label className="checkbox-label"><input type="checkbox" disabled={chief} checked={form.active} onChange={e=>setForm({...form,active:e.target.checked})}/> Доступ к платформе активен</label>{chief&&<p className="muted">Задайте пароль основного администратора перед открытием доступа коллегам.</p>}{error&&<div className="error-message" role="alert">{error}</div>}<div className="form-footer"><button type="button" className="button secondary" onClick={onClose}>Отмена</button><button disabled={busy} className="button primary">{busy?<LoaderCircle size={16} className="spin"/>:<Check size={16}/>} {user?'Сохранить изменения':'Создать аккаунт'}</button></div></form></Modal>;
}

function Login({onLogin}:{onLogin:()=>Promise<void>}){
 const [login,setLogin]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const localSetup=typeof window!=='undefined'&&window.location.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(window.location.hostname);
 async function enter(){setBusy(true);setError('');try{await api('/session',{method:'POST',body:JSON.stringify({login,password})});await onLogin();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <div className="login-page"><div className="login-art"><div className="brand"><span>Воронка <span className="brand-light">HR</span><small>ПЛАТФОРМА РЕКРУТИНГА</small></span></div><div className="login-story"><div className="eyebrow"><span/> ЛЮДИ. ПРОЦЕССЫ. РЕЗУЛЬТАТ.</div><h1>Сильная команда<br/>начинается<br/><em>с одного контакта.</em></h1><p>Все кандидаты, встречи и результаты подбора в одном рабочем пространстве.</p><div className="login-flow">{[<Users key="1"/>,<Phone key="2"/>,<CalendarDays key="3"/>,<UserCheck key="4"/>].map((x,i)=><div key={i}><span>{x}</span>{i<3&&<i/>}</div>)}</div></div><div className="login-art-footer"><ShieldCheck size={16}/> Ваше пространство для работы с людьми</div></div><div className="login-side"><div className="login-card"><span className="login-welcome">ДОБРО ПОЖАЛОВАТЬ</span><h2>Рады вас видеть</h2><p>Войдите в свою учётную запись</p><form onSubmit={e=>{e.preventDefault();void enter();}}><label className="field">Логин<input required value={login} onChange={e=>setLogin(e.target.value)} placeholder="Введите логин" autoComplete="username"/></label><label className="field">Пароль<input required={!localSetup||login.trim().toLowerCase()!=="администратор рафхат"} type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Введите пароль" autoComplete="current-password"/></label>{error&&<div className="error-message" role="alert">{error}</div>}<button className="button primary" disabled={busy}>{busy?<LoaderCircle className="spin" size={18}/>:<>Войти в платформу <ArrowRight size={17}/></>}</button></form></div><footer>Воронка HR <span>© {new Date().getFullYear()}</span></footer></div></div>;
}

type CandidateModal = Candidate | {kind:'hh-draft';contact:HhCandidateContact} | null | false;
type PendingHhContact = {contact:HhCandidateContact; userId:string; needsAction:boolean};

export default function HRPlatform(){
 const [data,setData]=useState<Bootstrap|null>(null),[loading,setLoading]=useState(true),[fatal,setFatal]=useState('');
 const [view,setView]=useState('overview'),[query,setQuery]=useState(''),[period,setPeriod]=useState('all'),[from,setFrom]=useState(''),[to,setTo]=useState(''),[recruiter,setRecruiter]=useState(''),[city,setCity]=useState(''),[result,setResult]=useState(''),[stage,setStage]=useState(''),[page,setPage]=useState(1),[candidateModal,setCandidateModal]=useState<CandidateModal>(false),[userModal,setUserModal]=useState<User|null|false>(false),[toast,setToast]=useState(''),[busy,setBusy]=useState(false),[mobile,setMobile]=useState(false),[deleting,setDeleting]=useState<Candidate|null>(null),[deleteReason,setDeleteReason]=useState(''),[deleteError,setDeleteError]=useState('');
 const [pendingHhContact,setPendingHhContact]=useState<PendingHhContact|null>(null);
 const [userToDelete,setUserToDelete]=useState<User|null>(null),[allFields,setAllFields]=useState(false),[favoriteCandidate,setFavoriteCandidate]=useState<Candidate|null>(null);
 const [adminTab,setAdminTab]=useState<AdminTab>('transfer'),[reviewOnly,setReviewOnly]=useState(false);
 const [candidateTab,setCandidateTab]=useState<'all'|'hires'|'arrivals'>('all');
 const [today,setToday]=useState(localToday);
 const [reportFilters,setReportFilters]=useState<ReportFilters|undefined>(undefined);
 
 const [chatTarget,setChatTarget]=useState<ChatTarget>({peer:'general'});
 const workspace=useTeamWorkspace(data?.user||null,candidateModal!==false);
 const work=useWork(data?.user||null);
 const [selected,setSelected]=useState<string[]>([]),[bulk,setBulk]=useState<{rows:Candidate[];stage?:string}|null>(null),[accessUser,setAccessUser]=useState<User|null>(null);
 const userId=data?.user.id;
 const hasManagement=Boolean(data&&data.user.role!=='recruiter');
 const [vacancyActivity,setVacancyActivity]=useState<TeamView|null>(null);
 const hhBlocked=candidateModal!==false||userModal!==false||Boolean(deleting||allFields||favoriteCandidate||bulk||accessUser||userToDelete);
 const hhDraft=candidateModal&&'kind' in candidateModal?candidateModal.contact:undefined;
 const existingCandidate=candidateModal&&'id' in candidateModal?candidateModal:null;
 const activityScreen=view==='team'?adminActivityScreens[adminTab]??'settings':activityScreens[view]??'other';
 const filteredCity=['candidates','archive','reserve'].includes(activityScreen)?city:'';
 const sectionActivity:TeamView=activityScreen==='vacancies'&&vacancyActivity
   ? vacancyActivity
   : {screen:activityScreen,...(filteredCity?{city:filteredCity}:{})};
 useTeamActivity(userId,candidateModal!==false
   ? {screen:'candidate',candidateId:existingCandidate?.id}
   : sectionActivity);
 const openHhDraft=useCallback((contact:HhCandidateContact)=>{
   clearHhCandidateContact(contact.id);
   setPendingHhContact(current=>current?.contact.id===contact.id?null:current);
   setCandidateModal({kind:'hh-draft',contact});
 },[]);
 useEffect(()=>{
   if(!userId)return;
   const receive=()=>{
     const contact=readHhCandidateContact();
     if(contact)setPendingHhContact(current=>current?.contact.id===contact.id?current:{contact,userId,needsAction:hhBlocked});
   };
   receive();
   window.addEventListener(HH_CANDIDATE_HANDOFF,receive);
   return()=>window.removeEventListener(HH_CANDIDATE_HANDOFF,receive);
 },[userId,hhBlocked]);
 useEffect(()=>{
   if(!pendingHhContact)return;
   if(pendingHhContact.userId!==userId){
     clearHhCandidateContact(pendingHhContact.contact.id);
     setPendingHhContact(current=>current===pendingHhContact?null:current);
   }else if(!pendingHhContact.needsAction){
     if(hhBlocked)setPendingHhContact(current=>current===pendingHhContact?{...current,needsAction:true}:current);
     else openHhDraft(pendingHhContact.contact);
   }
 },[pendingHhContact,userId,hhBlocked,openHhDraft]);
 const closeDelete=useCallback(()=>{setDeleting(null);setDeleteReason('');setDeleteError('');},[]);
 const closeCandidate=useCallback(()=>setCandidateModal(false),[]),closeUser=useCallback(()=>setUserModal(false),[]);
 const load=useCallback(async()=>{try{const session=await api<{user:User|null}>('/session');if(!session.user){setData(null);return;}const next=await api<Bootstrap>('/data');setData(next);setFatal('');}catch(e){setFatal((e as Error).message);}finally{setLoading(false);}},[]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{reset();setView('overview');setAdminTab('transfer');setCandidateTab('all');setReportFilters(undefined);setCandidateModal(current=>current&&'kind' in current?false:current);},[data?.user.id]);
 useEffect(()=>{
   if(!data)return;
   const update=()=>{setToday(localToday());if(document.visibilityState==='visible')void load();};
   const timer=setInterval(update,15000);
   document.addEventListener('visibilitychange',update);
   return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update);};
 },[Boolean(data),load]);
 useEffect(()=>{if(toast){const t=setTimeout(()=>setToast(''),5000);return()=>clearTimeout(t);}},[toast]);
 useEffect(()=>setPage(1),[query,period,from,to,recruiter,city,result,stage,view,reviewOnly,candidateTab]);
 useEffect(()=>{setSelected([]);},[view,query,period,from,to,recruiter,city,result,stage,candidateTab]);
 const range=useMemo(()=>{if(period==='today')return [today,today];if(period==='month')return [`${today.slice(0,7)}-01`,today];if(period==='year')return [`${today.slice(0,4)}-01-01`,today];if(period==='30'){const d=new Date(`${today}T12:00:00+05:00`);d.setDate(d.getDate()-29);return [new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Qyzylorda'}).format(d),today];}if(period==='custom')return [from,to];return ['',''];},[period,from,to,today]);
 const activeCandidateTab=view==='candidates'?candidateTab:'all';
 const filtered=useMemo(()=>(data?.candidates||[]).filter(candidate=>{
   const inPeriod=(date:string)=>Boolean(date)&&(!range[0]||date>=range[0])&&(!range[1]||date<=range[1]);
   if(activeCandidateTab==='hires'){
     if(candidate.recruiterId!==data?.user.id||!hasHire(candidate))return false;
     if((range[0]||range[1])&&!inPeriod(candidate.hireDate||''))return false;
   }else{
     if(recruiter&&candidate.recruiterId!==recruiter)return false;
     if(activeCandidateTab==='arrivals'){
       const dates=candidateArrivalDates(candidate);
       if(!dates.some(inPeriod)&&!(!range[0]&&!range[1]&&hasUndatedArrival(candidate)))return false;
     }else if((range[0]||range[1])&&!inPeriod(candidate.callDate))return false;
   }
   return (!city||candidate.city===city)&&(!result||candidate.result===result)&&
     (!stage||candidateStage(candidate)===stage)&&(!query.trim()||candidateMatchesQuery(candidate,query));
 }),[data,range,recruiter,city,result,stage,query,activeCandidateTab]);
 function navigate(v:string){
   if(v!=='reports')setReportFilters(undefined);
   if(['reports','import','audit','transfer'].includes(v)){
     setAdminTab(v as AdminTab);
     if(hasManagement)v='team';
     else if(v!=='audit')v='transfer';
   }else if(v==='team'){
     setAdminTab(data?.user.role==='admin'?'accounts':'transfer');
     if(!hasManagement)v='transfer';
   }
   setReviewOnly(false);
   if(v==='favorites')reset();
   setView(v);setMobile(false);setPage(1);
   if(['archive','reserve','candidates'].includes(v)){setPeriod('all');setFrom('');setTo('');setStage('');setResult('');}
 }
 function openChat(target:ChatTarget){setChatTarget(target);navigate('chat');}
 async function openCandidate(id:string){try{let candidate=data?.candidates.find(c=>c.id===id);if(!candidate){const next=await api<Bootstrap>('/data');setData(next);candidate=next.candidates.find(c=>c.id===id);}if(candidate)setCandidateModal(candidate);else setToast('Нет доступа к карточке или кандидат удалён');}catch(e){setToast((e as Error).message);}}
 function reset(){setReviewOnly(false);setQuery('');setCity('');setRecruiter('');setResult('');setStage('');setPeriod('all');setFrom('');setTo('');}
 
 function showReview(){reset();navigate('candidates');setCandidateTab('all');setReviewOnly(true);}
 function openReportExport(filters:ReportFilters){setReportFilters(filters);navigate('reports');}


 const favoriteRecords=(data?.favorites||[]).filter(f=>Date.parse(f.expiresAt)>Date.now());
 async function savePersonalFavorite(days:number,note:string){if(!favoriteCandidate||!data)return;const id=favoriteCandidate.id,actor=data.user.id;const response=await api<{favorite:Favorite}>('/favorites',{method:'POST',body:JSON.stringify({candidateId:id,days,note})});setData(current=>current?.user.id===actor?{...current,favorites:[response.favorite,...current.favorites.filter(f=>f.candidateId!==id)]}:current);}
 async function removePersonalFavorite(){if(!favoriteCandidate||!data)return;const id=favoriteCandidate.id,actor=data.user.id;await api('/favorites',{method:'DELETE',body:JSON.stringify({candidateId:id})});setData(current=>current?.user.id===actor?{...current,favorites:current.favorites.filter(f=>f.candidateId!==id)}:current);setToast('Личная отметка удалена. Кандидат сохранён.');}
 if(loading)return <div className="loading-screen"><strong className="loading-brand">Воронка HR</strong><LoaderCircle className="spin" size={22}/><p>Открываем рабочее пространство…</p></div>;
 if(!data)return <>{fatal&&<div className="fatal-banner">{fatal}<button onClick={()=>void load()}>Повторить</button></div>}<Login onLogin={load}/></>;
 const isAdmin=data.user.role==='admin',isLeader=can(data.user,'viewAll');
 const isRecruitmentLead=hasManagement&&isLeader;
 const title:Record<string,string>={'hh-archive':'База кандидатов HH',favorites:'Избранные',workload:'Нагруженность рекрутеров',reserve:'Резерв кандидатов',archive:'Архив кандидатов',ranking:'Топ рекрутеров',profiles:'Профили команды',chat:'Сообщения',useful:'База знаний',overview:'Рабочее пространство',candidates:'Мои кандидаты',analytics:'Аналитика подбора',funnel:'Воронка подбора',interviews:'Собеседования',reports:'Отчёты',audit:'Журнал действий',import:'Импорт Excel',team:'Админ-панель','my-team':'Моя команда',transfer:'Загрузить / Выгрузить'};
 const description:Record<string,string>={'hh-archive':'Резюме, контакты и архив выгрузок из HH.',favorites:'Кандидаты в вашем личном фокусе — со сроком хранения до года.',workload:'Распределение нагрузки, планы и фактические приёмы.',reserve:'Кандидаты с причиной отказа «Резерв» за все месяцы.',archive:'Прошлые месяцы: поиск, полные карточки и история.',ranking:'Приёмы, достижения и результаты команды.',profiles:'Коллеги, активность и зоны ответственности.',chat:'Общий чат и личные разговоры с коллегами.',useful:'Направления, контакты, условия работы и скрипты рекрутера.',overview:'Задачи, календарь и карточки в работе.',candidates:'Карточки кандидатов, приёмы в штат и фактические приходы.',analytics:'Отчёты за день, неделю, месяц и год по доступным воронкам.',funnel:'От первого звонка до выхода в штат.',interviews:'Встречи с будущими коллегами под контролем.',reports:'Результаты подбора в цифрах и готовых отчётах.',audit:'Прозрачная история работы с каждым кандидатом.',import:'Проверяйте и добавляйте кандидатов из Excel в общую воронку.',team:'Аккаунты, действия, импорт Excel и отчёты — с доступом по вашей роли.','my-team':'Что сотрудники смотрят сейчас и сколько просмотров было сегодня и вчера.',transfer:'Операции с Excel, доступные вашему аккаунту.'};
 const nav=[
   {id:'overview',label:'Рабочее пространство',icon:LayoutDashboard},
   {id:'candidates',label:'Мои кандидаты',icon:Users},
   {id:'hh-archive',label:'База кандидатов HH',icon:Archive},
   {id:'useful',label:'База знаний',icon:BookOpen},
   {id:'analytics',label:'Аналитика подбора',icon:BarChart3},
   ...(hasManagement?[{id:'my-team',label:'Моя команда',icon:Users}]:[]),
   ...(isRecruitmentLead?[{id:'ranking',label:'Топ рекрутеров',icon:Trophy}]:[]),
 ];
 const reviewCount=data.candidates.filter(hasCandidateIssues).length;
 const orderDate=(candidate:Candidate)=>activeCandidateTab==='hires'?candidate.hireDate||'':
   activeCandidateTab==='arrivals'?candidateArrivalDates(candidate).filter(date=>(!range[0]||date>=range[0])&&(!range[1]||date<=range[1])).at(-1)||'':candidate.callDate||'';
 const records=filtered.filter(candidate=>!reviewOnly||hasCandidateIssues(candidate)).sort((a,b)=>
   Number(hasCandidateIssues(b))-Number(hasCandidateIssues(a))||orderDate(b).localeCompare(orderDate(a))||b.createdAt.localeCompare(a.createdAt));
 const candidateTable=(rows:Candidate[],compact=false)=><div className="table-scroll"><table className="candidate-table"><thead><tr>{!compact&&<th><input type="checkbox" aria-label="Выбрать кандидатов на странице" checked={rows.length>0&&rows.every(c=>selected.includes(c.id))} onChange={e=>setSelected(old=>e.target.checked?[...new Set([...old,...rows.map(c=>c.id)])].slice(0,100):old.filter(id=>!rows.some(c=>c.id===id)))}/></th>}<th>Кандидат</th><th>Направление / город</th><th>Статус</th><th>Рекрутер</th><th>{activeCandidateTab==='hires'?'Дата приёма':'Дата обзвона'}</th>{activeCandidateTab==='hires'&&<th>Дней с приёма</th>}{activeCandidateTab!=='hires'&&<th>Приходы</th>}<th aria-label="Действия"/></tr></thead><tbody>{rows.map(c=><tr key={c.id} className={hasCandidateIssues(c)?"hr-needs-review":undefined} onClick={()=>setCandidateModal(c)} tabIndex={0} onKeyDown={e=>{if(e.key==='Enter'&&e.target===e.currentTarget)setCandidateModal(c);}}>{!compact&&<td onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={`Выбрать ${c.name}`} checked={selected.includes(c.id)} disabled={!selected.includes(c.id)&&selected.length>=100} onChange={e=>setSelected(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id))}/></td>}<td><div className="person-cell"><span className={`avatar avatar-${c.name.length%4}`}>{initials(c.name)||'?'}</span><div><strong>{c.name||'Без имени'}</strong><a onClick={e=>e.stopPropagation()} href={`tel:${c.phone}`}>{c.phone||'Телефон не указан'}</a><CandidateContactActions phone={c.phone}/></div></div></td><td><strong className="direction-text">{c.direction||'Не указано'}</strong><small className="cell-sub">{c.city||'Город не указан'}</small></td><td><Badge candidate={c}/>{isReserve(c)&&<small className="tw-reserve-mark">Кадровый резерв</small>}</td><td><div className="recruiter-cell"><button className="icon-button tw-short-action" title="Спросить ответственного о кандидате" aria-label={`Написать рекрутеру: ${c.recruiterName}`} onClick={e=>{e.stopPropagation();if(c.recruiterId===data.user.id){navigate('chat');return;}openChat({peer:c.recruiterId,candidate:c});}}><MessageCircle size={15}/></button><span className="tiny-avatar">{initials(c.recruiterName)}</span><span>{c.recruiterName}</span></div></td><td className="muted nowrap">{dateLabel(activeCandidateTab==='hires'?c.hireDate||'':c.callDate)}</td>{activeCandidateTab==='hires'&&<td className="nowrap">{hireTenureLabel(c.hireDate,today)}</td>}{activeCandidateTab!=='hires'&&<td className="crm-arrival-cell">
   <strong>{candidateArrivalDates(c).length}</strong>
   {candidateArrivalDates(c).length>0&&<small title={candidateArrivalDates(c).map(dateLabel).join(', ')}>Последний · {dateLabel(candidateArrivalDates(c).at(-1)!)}</small>}
   {hasUndatedArrival(c)&&<small>Есть отметка без даты</small>}
 </td>}<td><FavoriteStar candidate={c} favorite={favoriteRecords.find(f=>f.candidateId===c.id)} onClick={()=>setFavoriteCandidate(c)}/><button className="icon-button" aria-label={`Открыть карточку ${c.name}`} onClick={e=>{e.stopPropagation();setCandidateModal(c);}}><MoreHorizontal size={19}/></button></td></tr>)}</tbody></table>{!rows.length&&<Empty action={!compact&&<button className="button primary" onClick={()=>setCandidateModal(null)}><Plus size={16}/>Добавить кандидата</button>}/>}</div>;


 const vacanciesPanel=workspace.team
   ? <TeamWorkspace view="vacancies" user={data.user} team={workspace.team} dict={data.dictionaries}
       refresh={workspace.refresh} chatTarget={chatTarget} onChat={openChat} onCandidate={id=>void openCandidate(id)}
       onVacancyActivity={setVacancyActivity}/>
   : <p className="muted">{workspace.error||'Загружаем вакансии по городам…'}</p>;

 return <div className="app-shell">{mobile&&<div className="sidebar-shade" onClick={()=>setMobile(false)}/>}<aside className={`sidebar ${mobile?'open':''}`}><div className="sidebar-menu"><a className="brand" href={BASE} onClick={e=>{e.preventDefault();navigate('overview');}}><span>Воронка <span className="brand-light">HR</span><small>ПЛАТФОРМА РЕКРУТИНГА</small></span></a><div className="nav-label">РАБОЧИЙ СТОЛ</div><nav>{nav.map(n=><button key={n.id} className={view===n.id?'active':''} onClick={()=>navigate(n.id)}><n.icon size={19}/><span>{n.label}</span>{n.id==='candidates'&&<b>{fmt(data.candidates.length)}</b>}{n.id==='favorites'&&favoriteRecords.length>0&&<b key={favoriteRecords.length} className="fv-nav-count">{fmt(favoriteRecords.length)}</b>}{view===n.id&&<i/>}</button>)}</nav><div className="nav-label administration">УПРАВЛЕНИЕ</div>
 <nav>
   {hasManagement?<button className={view==='team'?'active':''} onClick={()=>navigate('team')}><Settings2 size={19}/><span>Админ-панель</span>{view==='team'&&<i/>}</button>:
     <button className={view==='transfer'?'active':''} onClick={()=>navigate('transfer')}><Download size={19}/><span>Загрузить / Выгрузить</span>{view==='transfer'&&<i/>}</button>
   }
 </nav></div><div className="sidebar-bottom"><AppInstall/><div className="sidebar-profile"><span className="avatar profile-avatar">{initials(data.user.name)}</span><div><strong>{data.user.name}</strong><small>{ROLE_LABELS[data.user.role]}</small></div><button title="Выйти из аккаунта" aria-label="Выйти из аккаунта" onClick={async()=>{await api('/session',{method:'DELETE'});setData(null);reset();}}><LogOut size={17}/></button></div></div></aside><div className="main-shell"><header className="topbar"><div className="breadcrumb"><button className="mobile-menu icon-button" aria-label="Открыть меню" onClick={()=>setMobile(!mobile)}><List size={22}/></button><span>Рабочее пространство</span><ChevronRight size={14}/><strong>{title[view]}</strong><button type="button" className="hr-top-favorites" title="Избранные" aria-label={`Открыть избранные. Сохранено ${favoriteRecords.length}`} aria-current={view==='favorites'?'page':undefined} onClick={()=>navigate('favorites')}><Star size={19} fill={view==='favorites'?'currentColor':'none'}/>{favoriteRecords.length>0&&<span key={favoriteRecords.length} className="hr-top-favorites-count" aria-hidden="true">{favoriteRecords.length>99?'99+':favoriteRecords.length}</span>}</button></div><div className="topbar-right"><CandidateSearch key={'search:'+data.user.id} candidates={data.candidates} userId={data.user.id} onOpen={setCandidateModal}/><FontSettings key={'font:'+data.user.id} userId={data.user.id}/><BreakCenter user={data.user}/>{data.user.role==='recruiter'&&<StaffStatusPicker key={data.user.id}/>}<NotificationCenter data={work.data} refresh={work.refresh} onOpen={id=>void openCandidate(id)} onNavigate={navigate} onChat={peer=>openChat({peer})}/><TeamStatus team={workspace.team} unread={workspace.unread.length} sound={workspace.sound} toggleSound={workspace.toggleSound} onProfiles={()=>navigate('profiles')} onChat={()=>navigate('chat')}/><LiveClock/><span className="topbar-divider"/><span className="access-chip"><ShieldCheck size={14}/>{isLeader?'Вся команда':'Моя воронка'}</span><button type="button" className="avatar top-avatar" title="Профили команды" aria-label="Открыть профили команды" onClick={()=>navigate('profiles')}>{initials(data.user.name)}</button></div></header><main key={view} className="hr-view-transition"><div className="page-heading"><div><div className="eyebrow page-eyebrow"><span/> РЕКРУТИНГ В ФОКУСЕ</div><h1>{title[view]}<span className="heading-dot">.</span></h1><p>{description[view]}</p></div><div className="heading-actions"><button className="button primary" onClick={()=>setCandidateModal(null)}><Plus size={18}/>Добавить кандидата</button></div></div>{fatal&&<div className="error-message">{fatal}</div>}{reviewCount>0&&['overview','candidates'].includes(view)&&<div className="hr-review-banner"><div><strong>Срочно исправить: {reviewCount}</strong><span>Карточки сохранены, но в них не хватает корректных данных.</span></div><button type="button" className="button" onClick={showReview}>Открыть карточки</button></div>}{view==='candidates'&&<nav className="hr-admin-tabs crm-candidate-tabs" aria-label="Разделы кандидатов">
   {([['all','Все кандидаты'],['hires','Мои приёмы'],['arrivals','Приходы']] as const).map(([id,label])=><button key={id} type="button" aria-current={candidateTab===id?'page':undefined} className={candidateTab===id?'selected':''} onClick={()=>{
     setCandidateTab(id);setReviewOnly(false);setSelected([]);
   }}>{label}</button>)}
 </nav>}
 {['overview','candidates'].includes(view)&&<><div className="filter-toolbar"><div className="filter-left"><div className="filter-select period-select"><CalendarDays size={15}/><select aria-label={activeCandidateTab==='hires'?'Период приёма':activeCandidateTab==='arrivals'?'Период прихода':'Период обзвона'} value={period} onChange={e=>setPeriod(e.target.value)}><option value="all">За всё время</option><option value="today">Сегодня</option><option value="month">Этот месяц</option><option value="year">Этот год</option><option value="30">Последние 30 дней</option><option value="custom">Выбрать период</option></select><ChevronDown size={13}/></div>{isLeader&&activeCandidateTab!=='hires'&&<div className="filter-select"><Users size={15}/><select aria-label="Рекрутер" value={recruiter} onChange={e=>setRecruiter(e.target.value)}><option value="">Все рекрутеры</option>{data.users.filter(u=>data.candidates.some(c=>c.recruiterId===u.id)||u.role==='recruiter').map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select><ChevronDown size={13}/></div>}<div className="filter-select"><MapPin size={15}/><select aria-label="Город" value={city} onChange={e=>setCity(e.target.value)}><option value="">Все города</option>{data.dictionaries.cities.map(c=><option key={c}>{c}</option>)}</select><ChevronDown size={13}/></div></div><div className="search-box"><Search size={16}/><input placeholder="Имя, фрагмент номера, город…" aria-label="Фильтр списка кандидатов" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button aria-label="Очистить поиск" onClick={()=>setQuery('')}><X size={14}/></button>}</div></div>{period==='custom'&&<div className="custom-range"><label>С <input type="date" aria-label="Начало периода" value={from} onChange={e=>setFrom(e.target.value)}/></label><ArrowRight size={14}/><label>По <input type="date" aria-label="Конец периода" value={to} onChange={e=>setTo(e.target.value)}/></label>{from&&to&&from>to&&<span className="text-error">Дата начала позже даты окончания</span>}</div>}{(stage||result||city||activeCandidateTab!=='hires'&&recruiter||query||period!=='all')&&<div className="active-filters"><span><Filter size={13}/> Найдено: {fmt(filtered.length)}</span>{stage&&<button onClick={()=>setStage('')}>{stage}<X size={12}/></button>}{result&&<button onClick={()=>setResult('')}>{result}<X size={12}/></button>}<button className="reset-filter" onClick={reset}>Сбросить фильтры</button></div>}</>}
 {view==='favorites'&&<FavoritesPanel favorites={favoriteRecords} candidates={filtered} query={query} onQuery={setQuery} onSettings={setFavoriteCandidate} onOpen={setCandidateModal} onCandidates={()=>navigate('candidates')}/>}
 {view==='overview'&&<><PollsPanel user={data.user}/><WorkOverview work={work} candidates={data.candidates} users={data.users} user={data.user} refresh={load} onOpen={setCandidateModal} city={city} recruiter={recruiter} from={range[0]} to={range[1]}/><AnalyticsOverview boardOnly candidates={filtered} from={range[0]} to={range[1]} onOpen={setCandidateModal} canMove={c=>c.recruiterId===data.user.id||can(data.user,'editAll')} onMove={(c,stage)=>setBulk({rows:[c],stage})}/></>}
 {view==='candidates'&&<section className="panel candidates-panel"><div className="panel-heading"><div><h2>{reviewOnly?'Срочно исправить':candidateTab==='hires'?'Мои приёмы в штат':candidateTab==='arrivals'?'Фактические приходы':'Все кандидаты'} <span className="count-pill">{records.length}</span></h2><p>{candidateTab==='hires'?'Только ваши приёмы, по дате оформления.':candidateTab==='arrivals'?'Фильтр использует фактическую дату прихода. Отметки без даты видны за всё время.':'Фильтр использует дату обзвона. Нажмите на строку, чтобы открыть карточку.'}</p></div><div className="panel-actions"><button className="button secondary" onClick={()=>setAllFields(true)}>Все поля Excel</button></div></div><div className="candidate-filter-row">{candidateTab==='all'&&<label className="hr-review-filter"><input type="checkbox" checked={reviewOnly} onChange={e=>{if(e.target.checked)showReview();else setReviewOnly(false);}}/>Срочно исправить · {reviewCount}</label>}<div className="filter-select"><SlidersHorizontal size={14}/><select aria-label="Результат разговора" value={result} onChange={e=>setResult(e.target.value)}><option value="">Все результаты разговора</option>{data.dictionaries.results.map(r=><option key={r}>{r}</option>)}</select></div><span>{records.length} записей</span></div>{selected.some(id=>data.candidates.some(c=>c.id===id))&&<div className="wp-bulk-bar"><strong>Выбрано: {selected.filter(id=>data.candidates.some(c=>c.id===id)).length}</strong><button className="button primary" onClick={()=>setBulk({rows:data.candidates.filter(c=>selected.includes(c.id))})}>Действия с выбранными</button><button className="text-button" onClick={()=>setSelected([])}>Снять выделение</button></div>}{candidateTable(records.slice((page-1)*12,page*12))}<div className="pagination"><span>Показано {records.length?(page-1)*12+1:0}–{Math.min(page*12,records.length)} из {records.length}</span><div><button className="icon-button" disabled={page===1} onClick={()=>setPage(page-1)} aria-label="Предыдущая страница"><ChevronLeft size={17}/></button><span>{page} / {Math.max(1,Math.ceil(records.length/12))}</span><button className="icon-button" disabled={page*12>=records.length} onClick={()=>setPage(page+1)} aria-label="Следующая страница"><ChevronRight size={17}/></button></div></div></section>}

 {view==='hh-archive'&&<HhArchive/>}
 {view==='analytics'&&<RecruitmentAnalytics data={data} onOpen={setCandidateModal} onExport={can(data.user,'export')?openReportExport:undefined}/>}
 {view==='ranking'&&isRecruitmentLead&&<TopRecruiters data={data} onOpen={setCandidateModal}/>}
 {view==='useful'&&<RecruitmentKnowledge user={data.user} dictionaries={data.dictionaries} materials={workspace.team?<TeamWorkspace view="useful" user={data.user} team={workspace.team} dict={data.dictionaries} refresh={workspace.refresh} chatTarget={chatTarget} onChat={openChat} onCandidate={id=>void openCandidate(id)}/>:undefined}/>}
 {['profiles','chat'].includes(view)&&(workspace.team?<TeamWorkspace view={view} user={data.user} team={workspace.team} dict={data.dictionaries} refresh={workspace.refresh} chatTarget={chatTarget} onChat={openChat} onCandidate={id=>void openCandidate(id)}/>:<div className="panel tw-empty">{workspace.error||'Загружаем пространство команды…'}<button className="button secondary" onClick={()=>void workspace.refresh().catch(e=>setToast(e.message))}>Обновить</button></div>)}
 {view==='my-team'&&hasManagement&&<TeamActivityPanel key={data.user.id} user={data.user}/>}
 {view==='transfer'&&!hasManagement&&<DataTransfer key={data.user.id} data={data} onChanged={load} onOpen={setCandidateModal} onReview={showReview}
   initialMode={adminTab==='import'?'import':adminTab==='reports'?'export':undefined} reportFilters={reportFilters}/>}
 {view==='audit'&&!hasManagement&&<AuditLog user={data.user} onChanged={load} onOpen={setCandidateModal}/>}
 {view==='team'&&hasManagement&&<AdminHub key={data.user.id} data={data} tab={adminTab} onTab={setAdminTab} onChanged={load} onOpen={setCandidateModal} onReview={showReview} reportFilters={reportFilters} vacancies={vacanciesPanel} accounts={<><><section className="panel"><div className="panel-heading"><div><h2>{isAdmin?'Учётные записи':'Сотрудники'} <span className="count-pill">{data.users.length}</span></h2><p>{isAdmin?'Логины, пароли, роли и доступ сотрудников':'Результаты работы вашей команды за всё время'}</p></div>{isAdmin&&<button className="button primary" onClick={()=>setUserModal(null)}><Plus size={17}/>Создать аккаунт</button>}</div><div className="table-scroll"><table><thead><tr>{['Сотрудник',...(isAdmin?['Логин']:[]),'Роль',...(isAdmin?['Руководитель']:[]),'Кандидаты','Приняты в штат','Статус',...(isAdmin?['Действия']:[])].map((s,i)=><th key={i}>{s}</th>)}</tr></thead><tbody>{data.users.map(u=>{const rows=data.candidates.filter(c=>c.recruiterId===u.id);return <tr key={u.id}><td><div className="person-cell"><span className="avatar">{initials(u.name)}</span><div><strong>{u.name}</strong>{!isAdmin&&<small>{u.login||'Логин ещё не задан'}</small>}</div></div></td>{isAdmin&&<td>{u.login||'Не задан'}</td>}<td><span className="role-label">{ROLE_LABELS[u.role]}</span></td>{isAdmin&&<td>{u.role==='recruiter'?(data.users.find(m=>m.id===u.managerId)?.name||'Не назначен'):'—'}</td>}<td>{rows.length}</td><td>{rows.filter(c=>candidateStage(c)==='Принят').length}</td><td><span className={`access-state ${u.active?'enabled':''}`}><i/>{u.active?'Активен':'Отключён'}</span></td>{isAdmin&&<td><button className="button secondary" aria-label={`Изменить доступ: ${u.name}`} onClick={()=>setUserModal(u)}><Settings2 size={15}/>Изменить доступ</button>{u.id!=='admin'&&<button className="button secondary" onClick={()=>setAccessUser(u)}><ShieldCheck size={15}/>Права</button>}{u.role==='recruiter'&&<button className="icon-button text-error" title="Удалить аккаунт рекрутера" aria-label={`Удалить аккаунт ${u.name}`} onClick={()=>setUserToDelete(u)}><Trash2 size={16}/></button>}</td>}</tr>;})}</tbody></table></div></section></>{isAdmin&&<BackupPanel onRestored={()=>{setData(null);setView('overview');void load();}}/>}</>}/> }
 <footer className="main-footer"><span>Воронка HR <i/> Люди в центре каждого решения</span><span><ShieldCheck size={13}/> {isLeader?'Доступ ко всей команде':'Доступ к своей воронке'}</span></footer></main></div>{candidateModal!==false&&<CandidateForm key={existingCandidate?.id||hhDraft?.id||'new'} candidate={existingCandidate} initialContact={hhDraft} data={data} onClose={closeCandidate} onDelete={c=>{setCandidateModal(false);setDeleting(c);}} onDiscussion={peer=>{setCandidateModal(false);openChat({peer});}} onDuplicateOpen={id=>void openCandidate(id)} onSaved={async()=>{await load();setToast(existingCandidate?'Изменения сохранены':'Кандидат добавлен в воронку');}}/>}{userModal!==false&&<UserForm user={userModal} users={data.users} onClose={closeUser} onSaved={async()=>{await load();setToast(userModal?'Настройки аккаунта сохранены':'Аккаунт создан');}}/>}{deleting&&<Modal title="Удалить кандидата?" subtitle={deleting.name} onClose={closeDelete}><form className="import-form" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await api(`/candidates/${deleting.id}`,{method:'DELETE',body:JSON.stringify({version:deleting.version,reason:deleteReason})});await load();closeDelete();setToast('Кандидат перемещён в корзину. Событие записано в журнал.');}catch(e){setDeleteError((e as Error).message);}finally{setBusy(false);}}}><p className="muted">Кандидат будет перемещён в корзину и исключён из отчётов. Восстановить его можно в разделе «Журнал действий → Корзина».</p><label className="field" style={{marginTop:18}}>Причина удаления (необязательно)<textarea maxLength={1000} rows={3} value={deleteReason} onChange={e=>setDeleteReason(e.target.value)}/></label>{deleteError&&<div className="error-message" role="alert">{deleteError}</div>}<div className="form-footer"><button type="button" className="button secondary" onClick={closeDelete}>Отмена</button><button className="button danger-solid" disabled={busy}>{busy?<LoaderCircle size={15} className="spin"/>:<X size={15}/>}Удалить кандидата</button></div></form></Modal>}{workspace.notice&&view!=='chat'&&<div className="tw-message-notice" role="status"><MessageCircle size={23}/><button onClick={()=>{openChat({peer:workspace.notice!.channel==='general'?'general':workspace.notice!.senderId});workspace.setNotice(null);}}><strong>{workspace.team?.profiles.find(p=>p.id===workspace.notice!.senderId)?.name||'Новое сообщение'}</strong><small>{workspace.notice.body||'Вложение или стикер'}</small></button><button className="icon-button" aria-label="Скрыть" onClick={()=>workspace.setNotice(null)}><X size={15}/></button></div>}{bulk&&<BulkDialog candidates={bulk.rows} user={data.user} users={data.users} initialStage={bulk.stage} close={()=>setBulk(null)} onSaved={async()=>{await load();await work.refresh();await workspace.refresh();setSelected([]);setToast('Массовое действие сохранено');}}/>}{accessUser&&<AccessDialog user={accessUser} close={()=>setAccessUser(null)} onSaved={load}/>}{userToDelete&&<DeleteRecruiterDialog user={userToDelete} onClose={()=>setUserToDelete(null)} onDeleted={async()=>{await load();await workspace.refresh();setToast('Аккаунт удалён. Кандидаты и история сохранены.');}}/>}{favoriteCandidate&&<FavoriteDialog key={favoriteCandidate.id} candidate={favoriteCandidate} favorite={favoriteRecords.find(f=>f.candidateId===favoriteCandidate.id)} onClose={()=>setFavoriteCandidate(null)} onSave={savePersonalFavorite} onRemove={removePersonalFavorite}/>}{allFields&&<CandidateDetails title="Все данные кандидатов" rows={records} close={()=>setAllFields(false)} onOpen={c=>{setAllFields(false);setCandidateModal(c);}}/>}{pendingHhContact?.needsAction&&pendingHhContact.userId===userId?<div className="toast"><Users size={18}/><span role="status">{hhBlocked?'Контакт из HH ожидает переноса. Завершите работу с открытым окном.':'Контакт из HH готов к переносу.'}</span>{!hhBlocked&&<button type="button" onClick={()=>openHhDraft(pendingHhContact.contact)}>Открыть новую карточку</button>}<button type="button" aria-label="Отклонить перенос контакта из HH" onClick={()=>{clearHhCandidateContact(pendingHhContact.contact.id);setPendingHhContact(null);}}><X size={16}/></button></div>:toast&&<div role="status" className="toast"><CheckCheck size={18}/>{toast}<button onClick={()=>setToast('')} aria-label="Скрыть уведомление"><X size={16}/></button></div>}</div>;
}
