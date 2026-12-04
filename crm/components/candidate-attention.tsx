'use client';

import {AlertCircle} from 'lucide-react';
import {hasCandidateIssues,type Candidate} from '@/lib/types';

const LABELS:Record<string,string>={A:'Рекрутер',B:'Город',C:'ТОО',D:'Направление',E:'Источник',F:'Ф.И.О. кандидата',G:'Телефон',H:'Дата обзвона',I:'Контакт',J:'Результат разговора',K:'Дата собеседования',L:'Время собеседования',M:'Приглашён',N:'Пришёл',O:'Анкета',P:'Обучение',Q:'Отказ от стажировки',R:'Принят',S:'Дата приёма',T:'Причина отказа',U:'Комментарий'};

export default function CandidateAttention({candidate}:{candidate:Candidate}) {
  if(!hasCandidateIssues(candidate))return null;
  return <aside className="hr-attention" aria-label="Карточку нужно исправить">
    <div className="hr-attention-title"><AlertCircle size={21}/><div><strong>Срочно исправить карточку</strong><p>Строка из Excel сохранена. Заполните обязательные поля и сохраните карточку — отметка снимется.</p></div></div>
    <ul>{candidate.importIssues?.map((issue,index)=><li key={index}>{issue}</li>)}</ul>
    {candidate.importSource&&<p className="hr-attention-source">Источник: {candidate.importSource.sheet}, строка {candidate.importSource.row}</p>}
    {candidate.importOriginal&&<details><summary>Исходные значения из Excel</summary><dl>{Object.entries(candidate.importOriginal).filter(([,value])=>value.trim()).map(([column,value])=><div key={column}><dt>{LABELS[column]||column}</dt><dd>{value}</dd></div>)}</dl></details>}
  </aside>;
}
