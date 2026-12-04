'use client';

import { useState } from 'react';
import { CalendarDays, Check, Phone, PhoneOff, Plus, X } from 'lucide-react';
import { localToday, type Candidate } from '@/lib/types';

type Outcome = 'contact' | 'no-contact' | 'interview' | 'expected-hire' | 'declined';
const choices = [
  { id: 'contact', label: 'Связались', icon: Phone },
  { id: 'no-contact', label: 'Нет контакта', icon: PhoneOff },
  { id: 'interview', label: 'Собеседование', icon: CalendarDays },
  { id: 'expected-hire', label: 'Ожидается приём', icon: CalendarDays },
  { id: 'declined', label: 'Отказ', icon: X },
] as const;
const unreachable = /авт.?ответ|трубку не берет|телефон отключ|недозвон|не дозвон|не отвечает|нет контакта|недоступ/i;

export function GuidedOutcome({ results, value, onChange }: {
  results: string[];
  value: string;
  onChange: (fields: Partial<Candidate>) => void;
}) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const selectOutcome = (next: Outcome) => {
    setOutcome(next);
    const result = next === 'interview' ? results.find(item => /^(собеседование|интервью)$/i.test(item)) || 'Собеседование'
      : next === 'expected-hire' ? 'Ожидается приём' : next === 'declined' ? 'Отказ' : '';
    onChange({ contact: next !== 'no-contact', result, workflowStage: '', interviewAt: '', invited: next === 'interview',
      internshipRejected: next === 'declined', refusalReason: '', hired: false, hireDate: '', expectedHireDate: '' });
  };

  return <div className="crm-guided-outcome">
    <div role="group" aria-label="Исход контакта" className="crm-outcome-options">
      {choices.map(choice => <button key={choice.id} type="button" className="button secondary" aria-pressed={outcome === choice.id} onClick={() => {
        if (outcome !== choice.id) selectOutcome(choice.id);
      }}><choice.icon size={16}/>{choice.label}</button>)}
    </div>
    {outcome === 'interview' || outcome === 'expected-hire' || outcome === 'declined' ? <p className="muted"><Check size={15}/> {value}</p> :
      <label className="field">Результат разговора <span className="required">*</span>
        <select required value={value} onChange={e => {
          const result = e.target.value;
          const contact = result && unreachable.test(result) ? false : outcome !== 'no-contact';
          if (result && !outcome) setOutcome(contact ? 'contact' : 'no-contact');
          onChange({ result, contact, workflowStage: '' });
        }}>
          <option value="">Выберите результат</option>
          {outcome === 'no-contact' ? <>
            <optgroup label="Без контакта">{results.filter(result => unreachable.test(result)).map(result => <option key={result}>{result}</option>)}</optgroup>
            <optgroup label="Другие результаты">{results.filter(result => !unreachable.test(result)).map(result => <option key={result}>{result}</option>)}</optgroup>
          </> : results.map(result => <option key={result}>{result}</option>)}
        </select>
      </label>}
  </div>;
}

export function ArrivalDatesEditor({ dates, onChange }: { dates: string[]; onChange: (dates: string[]) => void }) {
  const distinctDates = new Set(dates.filter(Boolean));
  const duplicate = dates.filter(Boolean).length !== distinctDates.size;
  return <fieldset className="crm-arrival-editor">
    <legend>Фактические приходы · {distinctDates.size}</legend>
    <p className="muted">Укажите даты состоявшихся визитов. Для повторного визита добавьте ещё одну дату.</p>
    {dates.map((date, index) => <div key={index} className="crm-arrival-input">
      <label className="field">Дата прихода {index + 1}<input type="date" required value={date} min="1900-01-01" max={localToday()}
        onChange={e => onChange(dates.map((item, position) => position === index ? e.target.value : item))}/></label>
      <button type="button" className="icon-button" aria-label={`Удалить дату прихода ${index + 1}`} onClick={() => onChange(dates.filter((_, position) => position !== index))}><X size={16}/></button>
    </div>)}
    {duplicate && <p className="muted">Одинаковые даты считаются одним приходом.</p>}
    <button type="button" className="button secondary" disabled={dates.length >= 100 || dates.includes('')} onClick={() => onChange([...dates, ''])}><Plus size={16}/>Добавить дату прихода</button>
  </fieldset>;
}
