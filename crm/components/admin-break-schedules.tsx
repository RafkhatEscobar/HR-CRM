'use client';

import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {Check, Coffee, LoaderCircle, RotateCcw} from 'lucide-react';
import {appPath} from '@/lib/base-path';
import {activeBreaksAt, type BreakSchedule, type BreakScheduleAdminState, type BreakSlot, type RecruiterBreakSchedule} from '@/lib/break-types';
import type {Role} from '@/lib/types';
import {BreakScheduleFields, BreakScheduleList, validateBreakSlots} from './break-schedule-fields';

const schedulesUrl = appPath('/api/breaks/schedules');
type SaveRequest = {userId: string; revision: number; teamVersion: number; slots: BreakSlot[] | null};

function RecruiterSchedule({person, team, now, canEdit, busy, onSave}: {
  person: RecruiterBreakSchedule; team: BreakSchedule; now: number; canEdit: boolean; busy: boolean;
  onSave: (slots: BreakSlot[] | null) => void;
}) {
  const savedSlots = person.customSlots ?? team.slots;
  const [slots, setSlots] = useState(savedSlots);
  const [error, setError] = useState('');
  const current = activeBreaksAt({...team, slots: savedSlots}, now)[0];

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = validateBreakSlots(slots);
    setError(message);
    if (!message) onSave(slots);
  }

  return <section className="bs-section">
    <div className="bs-section-heading"><Coffee size={20} aria-hidden="true"/><div>
      <h3>{person.name}</h3>
      <p>{person.customSlots ? 'Действует индивидуальное расписание.' : 'Действует общее расписание команды.'}</p>
      <p>{current ? `По расписанию сейчас перерыв «${current.title}» с ${current.start} до ${current.end}.` : 'По расписанию сейчас перерыва нет.'}</p>
    </div></div>
    {canEdit ? <form className="bs-form" onSubmit={save}>
      {error && <p className="error-message bs-error" role="alert">{error}</p>}
      <BreakScheduleFields slots={slots} disabled={busy} onChange={setSlots} actions={<div className="bs-actions">
        {person.customSlots && <button type="button" className="button secondary" disabled={busy} onClick={() => {setError(''); onSave(null);}}>Вернуть общее расписание</button>}
        <button type="submit" className="button primary" disabled={busy}><Check size={16}/>Сохранить индивидуальное расписание</button>
      </div>}/>
    </form> : <BreakScheduleList slots={savedSlots}/>}
  </section>;
}

export default function AdminBreakSchedules({role}: {role: Role}) {
  const [data, setData] = useState<BreakScheduleAdminState | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const offset = useRef(0);
  const pending = useRef<AbortController | null>(null);

  const request = useCallback(async (body?: SaveRequest) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setBusy(true); setError(''); setStatus('');
    try {
      const response = await fetch(schedulesUrl, {
        credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        ...(body && {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}),
      });
      const next = await response.json();
      if (!response.ok) throw new Error(next.error || 'Не удалось загрузить расписание перерывов.');
      if (pending.current !== controller) return;
      offset.current = next.serverNow - Date.now();
      setNow(next.serverNow); setData(next);
      if (body) setStatus(body.slots ? 'Индивидуальное расписание сохранено.' : 'Для рекрутера восстановлено общее расписание.');
    } catch (failure) {
      if (pending.current !== controller) return;
      setError(controller.signal.aborted ? 'Сервер не ответил. Обновите данные перед повтором.' : failure instanceof Error ? failure.message : 'Не удалось открыть расписание перерывов.');
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) {pending.current = null; setBusy(false);}
    }
  }, []);

  useEffect(() => {
    void request();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [request, role]);

  useEffect(() => {
    const updateClock = () => {if (document.visibilityState === 'visible') setNow(Date.now() + offset.current);};
    const timer = window.setInterval(updateClock, 15000);
    document.addEventListener('visibilitychange', updateClock);
    return () => {window.clearInterval(timer); document.removeEventListener('visibilitychange', updateClock);};
  }, []);

  const selected = data?.recruiters.find(person => person.userId === selectedId) ?? data?.recruiters[0];
  return <section className="panel" aria-busy={busy}>
    <div className="panel-heading"><div><h2><Coffee size={20}/> Перерывы</h2><p>Графики действующих рекрутеров по времени Кызылорды (UTC+5).</p></div>
      <button type="button" className="button secondary" onClick={() => void request()} disabled={busy}>{busy ? <LoaderCircle size={16} className="spin"/> : <RotateCcw size={16}/>}Обновить</button>
    </div>
    <div className="bs-content">
      {error && <p className="error-message bs-error" role="alert">{error}</p>}
      {status && <p className="bs-success" role="status"><Check size={17} aria-hidden="true"/>{status}</p>}
      {!data && busy && <p className="bs-help" role="status">Загружаем расписание…</p>}
      {data && <>
        <section className="bs-section bs-form">
          <details className="bs-help"><summary>Общее расписание команды</summary><BreakScheduleList slots={data.teamSchedule.slots}/></details>
          {selected ? <label className="bs-field">Рекрутер
            <select value={selected.userId} disabled={busy} onChange={event => {setSelectedId(event.target.value); setStatus(''); setError('');}}>
              {data.recruiters.map(person => <option key={person.userId} value={person.userId}>{person.name}{person.customSlots ? ' · индивидуальный график' : ''}</option>)}
            </select>
          </label> : <p className="bs-help">В CRM нет действующих аккаунтов рекрутеров.</p>}
          {!data.canEdit && <p className="bs-help">Для вашей роли доступен просмотр расписаний.</p>}
        </section>
        {selected && <RecruiterSchedule key={`${selected.userId}:${selected.revision}:${selected.customSlots ? 'custom' : data.teamSchedule.version}`} person={selected} team={data.teamSchedule}
          now={now} canEdit={data.canEdit && role !== 'director'} busy={busy} onSave={slots => void request({userId: selected.userId, revision: selected.revision, teamVersion: data.teamSchedule.version, slots})}/>}
      </>}
    </div>
  </section>;
}
