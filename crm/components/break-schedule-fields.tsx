'use client';

import {useId, type ReactNode} from 'react';
import {Plus, Trash2} from 'lucide-react';
import type {BreakSlot} from '@/lib/break-types';

const days = [
  {id: 1, short: 'Пн', name: 'Понедельник'}, {id: 2, short: 'Вт', name: 'Вторник'},
  {id: 3, short: 'Ср', name: 'Среда'}, {id: 4, short: 'Чт', name: 'Четверг'},
  {id: 5, short: 'Пт', name: 'Пятница'}, {id: 6, short: 'Сб', name: 'Суббота'},
  {id: 7, short: 'Вс', name: 'Воскресенье'},
];

function daysLabel(selected: number[]): string {
  return selected.length === 7 ? 'Каждый день' : days.filter(day => selected.includes(day.id)).map(day => day.short).join(', ');
}

export function validateBreakSlots(slots: BreakSlot[]): string {
  for (const slot of slots) {
    if (!slot.title.trim()) return 'Укажите название каждого перерыва.';
    if (!/^\d{2}:\d{2}$/.test(slot.start) || !/^\d{2}:\d{2}$/.test(slot.end) || slot.start >= slot.end) return `В перерыве «${slot.title}» окончание должно быть позже начала.`;
    if (!slot.days.length) return `Выберите дни для перерыва «${slot.title}».`;
  }
  for (let index = 0; index < slots.length; index++) {
    for (let other = index + 1; other < slots.length; other++) {
      const a = slots[index], b = slots[other];
      if (a.enabled && b.enabled && a.days.some(day => b.days.includes(day)) && a.start < b.end && b.start < a.end) return `Перерывы «${a.title}» и «${b.title}» пересекаются. Измените время или дни.`;
    }
  }
  return '';
}

export function BreakScheduleList({slots}: {slots: BreakSlot[]}) {
  return <ul className="bs-schedule-list">{slots.map(slot => <li key={slot.id}>
    <div><strong>{slot.title}</strong><span>{daysLabel(slot.days)}{!slot.enabled && ' · отключён'}</span></div>
    <time>{slot.start} – {slot.end}</time>
  </li>)}</ul>;
}

export function BreakScheduleFields({slots, onChange, disabled, actions}: {
  slots: BreakSlot[]; onChange: (slots: BreakSlot[]) => void; disabled?: boolean; actions: ReactNode;
}) {
  const id = useId();
  const updateSlot = (slotId: string, patch: Partial<BreakSlot>) => onChange(slots.map(slot => slot.id === slotId ? {...slot, ...patch} : slot));

  function addSlot() {
    const slotId = Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16)).join('-');
    onChange([...slots, {id: slotId, title: 'Новый перерыв', start: '12:00', end: '12:15', days: days.map(day => day.id), enabled: true}]);
  }

  return <>
    <div className="bs-slots">{slots.map((slot, index) => <fieldset className="bs-slot" key={slot.id} disabled={disabled}>
      <legend>Перерыв {index + 1}</legend>
      <div className="bs-slot-fields">
        <label className="bs-field" htmlFor={`${id}-name-${slot.id}`}>Название
          <input id={`${id}-name-${slot.id}`} required maxLength={80} value={slot.title} onChange={event => updateSlot(slot.id, {title: event.target.value})}/>
        </label>
        <label className="bs-field" htmlFor={`${id}-start-${slot.id}`}>Начало
          <input id={`${id}-start-${slot.id}`} required type="time" step="60" value={slot.start} onChange={event => updateSlot(slot.id, {start: event.target.value})}/>
        </label>
        <label className="bs-field" htmlFor={`${id}-end-${slot.id}`}>Окончание
          <input id={`${id}-end-${slot.id}`} required type="time" step="60" value={slot.end} onChange={event => updateSlot(slot.id, {end: event.target.value})}/>
        </label>
        <button type="button" className="icon-button bs-delete" disabled={slots.length <= 1} aria-label={`Удалить перерыв ${index + 1}`} onClick={() => onChange(slots.filter(item => item.id !== slot.id))}><Trash2 size={17}/></button>
      </div>
      <div className="bs-slot-bottom">
        <label className="bs-checkbox"><input type="checkbox" checked={slot.enabled} onChange={event => updateSlot(slot.id, {enabled: event.target.checked})}/>Перерыв включён</label>
        <fieldset className="bs-days"><legend>Дни недели</legend>{days.map(day => <label key={day.id} title={day.name}>
          <input type="checkbox" aria-label={`${day.name}, перерыв ${index + 1}`} checked={slot.days.includes(day.id)} onChange={event => updateSlot(slot.id, {days: event.target.checked ? [...slot.days, day.id].sort((a, b) => a - b) : slot.days.filter(value => value !== day.id)})}/>{day.short}
        </label>)}</fieldset>
      </div>
    </fieldset>)}</div>
    <div className="bs-actions bs-spread">
      <button type="button" className="button secondary" disabled={disabled || slots.length >= 6} onClick={addSlot}><Plus size={16}/>Добавить перерыв</button>
      {actions}
    </div>
  </>;
}
