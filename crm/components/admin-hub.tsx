'use client';

import {useEffect,type ReactNode} from 'react';
import {Activity,ArrowLeftRight,ChartNoAxesCombined,ClipboardList,Coffee,Gauge,MapPin,Settings2,Users} from 'lucide-react';
import {can} from '@/lib/access-types';
import type {Bootstrap,Candidate} from '@/lib/types';
import AuditLog from './audit-log';
import AdminBreakSchedules from './admin-break-schedules';
import CrmActivity from './crm-activity';
import DataTransfer from './data-transfer';
import {DictionaryManager,WorkloadPanel} from './management-workspace';
import {StaffStatusPanel} from './staff-status';
import type {ReportFilters} from './report-center';

export type AdminTab='accounts'|'cities'|'references'|'workload'|'activity'|'breaks'|'staff-status'|'audit'|'transfer'|'import'|'reports';
export default function AdminHub({data,tab,onTab,onChanged,onOpen,onReview,accounts,vacancies,reportFilters}:{data:Bootstrap;tab:AdminTab;onTab:(tab:AdminTab)=>void;onChanged:()=>Promise<void>;onOpen:(candidate:Candidate)=>void;onReview:()=>void;accounts:ReactNode;vacancies:ReactNode;reportFilters?:ReportFilters}) {
  const transferAllowed=can(data.user,'export')||(can(data.user,'import')&&can(data.user,'viewAll'));
  const canViewAll=can(data.user,'viewAll');
  const tabs=[
    ...(data.user.role==='admin'||canViewAll?[{id:'accounts' as const,label:data.user.role==='admin'?'Аккаунты':'Команда',icon:Settings2}]:[]),
    {id:'references' as const,label:'Справочники',icon:ClipboardList},
    ...(canViewAll?[{id:'workload' as const,label:'Нагруженность',icon:Gauge}]:[]),
    {id:'cities' as const,label:'Вакансии по городам',icon:MapPin},
    ...(canViewAll?[{id:'activity' as const,label:'Добавления в CRM',icon:ChartNoAxesCombined}]:[]),
    {id:'staff-status' as const,label:'Статусы команды',icon:Users},
    {id:'breaks' as const,label:'Перерывы',icon:Coffee},
    {id:'audit' as const,label:'Журнал действий',icon:Activity},
    ...(transferAllowed?[{id:'transfer' as const,label:'Импорт/Экспорт',icon:ArrowLeftRight}]:[]),
  ];
  // Keep old in-app links working without bringing back separate menu entries.
  const requested=tab==='import'||tab==='reports'?'transfer':tab;
  const selected=tabs.find(item=>item.id===requested)?.id||tabs[0].id;
  useEffect(()=>{if(selected!==requested)onTab(selected);},[selected,requested,onTab]);
  return <div className="hr-admin-hub"><nav className="hr-admin-tabs" aria-label="Разделы админ-панели">{tabs.map(item=><button type="button" key={item.id} aria-current={selected===item.id?'page':undefined} className={selected===item.id?'selected':''} onClick={()=>onTab(item.id)}><item.icon size={17}/>{item.label}</button>)}</nav>
    {selected==='accounts'&&accounts}
    {selected==='references'&&<DictionaryManager user={data.user} onChanged={onChanged}/>}
    {selected==='workload'&&<WorkloadPanel/>}
    {selected==='cities'&&vacancies}
    {selected==='activity'&&<CrmActivity/>}
    {selected==='staff-status'&&<StaffStatusPanel user={data.user}/>}
    {selected==='breaks'&&<AdminBreakSchedules role={data.user.role}/>}
    {selected==='audit'&&<AuditLog user={data.user} onChanged={onChanged} onOpen={onOpen}/>}
    {selected==='transfer'&&<DataTransfer key={data.user.id} data={data} onChanged={onChanged} onOpen={onOpen} onReview={onReview} initialMode={tab==='import'?'import':tab==='reports'?'export':undefined} reportFilters={reportFilters}/>}
  </div>;
}
