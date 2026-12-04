'use client';

import {useCallback, useEffect, useId, useRef, useState} from 'react';
import {Activity, CalendarDays, LoaderCircle, RefreshCw} from 'lucide-react';
import {appPath} from '@/lib/base-path';
import type {TeamActivityData} from '@/lib/team-activity-types';
import {ROLE_LABELS, type User} from '@/lib/types';
import styles from './team-activity-panel.module.css';

const endpoint = appPath('/api/team-activity');
const timeZone = 'Asia/Qyzylorda';
const dayFormat = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'medium', timeZone: 'UTC'});
const dateTimeFormat = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'short', timeStyle: 'short', timeZone});
const timeFormat = new Intl.DateTimeFormat('ru-RU', {timeStyle: 'medium', timeZone});
const dayKeyFormat = new Intl.DateTimeFormat('en-CA', {year: 'numeric', month: '2-digit', day: '2-digit', timeZone});
const countFormat = new Intl.NumberFormat('ru-RU');
type DayChoice = 'today' | 'yesterday';
type Person = TeamActivityData['staff'][number];
type Screen = NonNullable<Person['current']>['screen'];
type Groups = TeamActivityData['days'][number]['groups'];
type DaySummary = {choice: DayChoice; label: string; date: string; groups: Groups; total: number; covered: boolean; byStaff: Map<string, number>};

const screenLabels: Record<Screen, string> = {
  workspace: 'Рабочее пространство', candidates: 'Мои кандидаты', candidate: 'Карточка кандидата',
  analytics: 'Аналитика подбора', knowledge: 'База знаний', team: 'Команда и аккаунты', vacancies: 'Вакансии',
  chat: 'Сообщения', profiles: 'Профили команды', settings: 'Админ-панель', favorites: 'Избранные',
  reports: 'Отчёты', workload: 'Нагруженность рекрутеров', references: 'Справочники', transfer: 'Импорт/Экспорт',
  interviews: 'Собеседования', archive: 'Архив кандидатов', ranking: 'Топ рекрутеров', reserve: 'Резерв кандидатов',
  'my-team': 'Моя команда', other: 'Другой раздел CRM',
};

function dayLabel(date: string): string {
  return dayFormat.format(new Date(`${date}T12:00:00Z`));
}

function Timestamp({value}: {value: string | null}) {
  return value ? <time dateTime={value}>{dateTimeFormat.format(new Date(value))}</time> : <span>—</span>;
}

function summarizeDays(data: TeamActivityData): DaySummary[] {
  const started = data.trackedFrom ? dayKeyFormat.format(new Date(data.trackedFrom)) : null;
  return ([['today', 'Сегодня'], ['yesterday', 'Вчера']] as const).map(([choice, label]) => {
    const date = data[choice];
    const report = data.days.find(item => item.date === date);
    const groups = report?.groups ?? [];
    const byStaff = new Map<string, number>();
    for (const group of groups) byStaff.set(group.staffId, (byStaff.get(group.staffId) ?? 0) + group.count);
    return {choice, label, date, groups, total: report?.total ?? 0, covered: groups.length > 0 || Boolean(started && date >= started), byStaff};
  });
}

function ActiveStaff({staff, days, titleId}: {staff: Person[]; days: DaySummary[]; titleId: string}) {
  if (!staff.length) return <p className={styles.empty}>В CRM нет действующих аккаунтов сотрудников.</p>;
  return <div className="table-scroll"><table className={styles.activity} aria-labelledby={titleId}>
    <thead><tr>{['Сотрудник', 'Сегодня', 'Вчера', 'Раздел сейчас', 'Направление', 'Город', 'ТОО', 'Последняя отметка'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody>{staff.map(person => <tr key={person.id}>
      <th scope="row">{person.name}<small className={styles.role}>{ROLE_LABELS[person.role]}</small></th>
      {days.map(day => <td className={styles.count} key={day.choice}>{day.covered ? countFormat.format(day.byStaff.get(person.id) ?? 0) : '—'}</td>)}
      <td>{person.current ? <span className={styles.screen}>{screenLabels[person.current.screen]}</span> : 'Нет свежих данных'}</td>
      <td>{person.current?.direction || '—'}</td>
      <td>{person.current?.city || '—'}</td>
      <td>{person.current?.company || '—'}</td>
      <td><Timestamp value={person.lastSeen}/></td>
    </tr>)}</tbody>
  </table></div>;
}

function ActivityHistory({days, trackedFrom, titleId}: {days: DaySummary[]; trackedFrom: string | null; titleId: string}) {
  const [day, setDay] = useState<DayChoice>('today');
  const detailsId = useId();
  const selected = days.find(item => item.choice === day) ?? days[0];
  const date = selected.date;
  const groups = [...selected.groups]
    .sort((a, b) => b.count - a.count || a.staffName.localeCompare(b.staffName, 'ru'));
  return <section className="panel" aria-labelledby={titleId}>
    <div className="panel-heading"><div>
      <h2 id={titleId}><CalendarDays size={20}/> Активность за два дня</h2>
      <p>Зафиксированные открытия сохранённых карточек и выбор города или направления в разделе вакансий.</p>
    </div></div>
    <div className={styles.dayGrid} role="group" aria-label="День для разбивки">
      {days.map(({choice, label, date, total, covered}) => <button type="button" className={styles.dayButton} key={choice} aria-controls={detailsId} aria-pressed={day === choice}
        aria-label={`${label}, ${dayLabel(date)}. ${covered ? `Записей ${countFormat.format(total)}` : 'Данных нет'}`} onClick={() => setDay(choice)}>
        <span>{label}</span><strong className={styles.count}>{covered ? countFormat.format(total) : '—'}</strong>
        <small>{dayLabel(date)}{!covered && ' · данных нет'}</small>
      </button>)}
    </div>
    <div id={detailsId}>
      <h3 className={styles.sectionLabel}>Разбивка за {dayLabel(date)}</h3>
      {groups.length ? <div className="table-scroll"><table className={styles.activity} aria-label={`Активность за ${dayLabel(date)}`}>
        <thead><tr>{['Сотрудник', 'Действие', 'Направление', 'Город', 'ТОО', 'Количество'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{groups.map(group => <tr key={JSON.stringify([group.staffId, group.screen, group.city, group.direction, group.company])}>
          <th scope="row">{group.staffName}<small className={styles.role}>{ROLE_LABELS[group.staffRole]}</small></th>
          <td>{group.screen === 'candidate' ? 'Открытие карточки' : 'Выбор в вакансиях'}</td>
          <td>{group.direction || '—'}</td><td>{group.city || '—'}</td><td>{group.company || '—'}</td>
          <td className={styles.count}>{countFormat.format(group.count)}</td>
        </tr>)}</tbody>
      </table></div> : <p className={styles.empty}>За этот день нет записей об открытиях карточек или выборе в вакансиях.</p>}
    </div>
    {trackedFrom && <p className={styles.note}>Первая запись наблюдения — <Timestamp value={trackedFrom}/>.</p>}
  </section>;
}

export default function TeamActivityPanel({user}: {user: User}) {
  const allowed = user.role === 'admin' || user.role === 'manager' || user.role === 'director';
  const [data, setData] = useState<TeamActivityData | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const pending = useRef<AbortController | null>(null);
  const currentTitle = useId();
  const historyTitle = useId();

  const refresh = useCallback(async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    setBusy(true);
    try {
      const response = await fetch(endpoint, {credentials: 'same-origin', cache: 'no-store', signal: controller.signal});
      if (pending.current !== controller) return;
      if (response.status === 401 || response.status === 403) {
        setData(null);
        setUpdated(null);
      }
      const result = await response.json().catch(() => null);
      if (pending.current !== controller) return;
      if (!response.ok || !result) throw new Error(result?.error || 'Не удалось загрузить данные команды.');
      setData(result);
      setUpdated(new Date());
      setError('');
    } catch (failure) {
      if (pending.current !== controller) return;
      setError(controller.signal.aborted ? 'Сервер не ответил вовремя.' : failure instanceof Error ? failure.message : 'Не удалось загрузить данные команды.');
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) {pending.current = null; setBusy(false);}
    }
  }, []);

  useEffect(() => {
    if (!allowed) return;
    setData(null); setUpdated(null); setError('');
    const refreshVisible = () => {if (document.visibilityState === 'visible') void refresh();};
    void refresh();
    const timer = window.setInterval(refreshVisible, 15000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      pending.current?.abort();
      pending.current = null;
    };
  }, [allowed, user.id, refresh]);

  if (!allowed) return null;
  const days = data ? summarizeDays(data) : null;
  return <div className={styles.stack}>
    <section className="panel" aria-labelledby={currentTitle}>
      <div className="panel-heading"><div>
        <h2 id={currentTitle}><Activity size={20}/> Сейчас в CRM</h2>
        <p>Разделы в активных вкладках CRM и известные направления, города и ТОО. Счётчики показывают зафиксированные открытия карточек и действия в вакансиях.</p>
      </div><div className={styles.headingActions}>
        {updated && <span className={styles.updated}>Данные на <time dateTime={updated.toISOString()}>{timeFormat.format(updated)}</time></span>}
        <button className="button secondary" type="button" disabled={busy} onClick={() => void refresh()}>{busy ? <LoaderCircle size={16} className="spin"/> : <RefreshCw size={16}/>}Обновить</button>
      </div></div>
      {error && <p className={`error-message ${styles.error}`} role="alert">{error}{data && ' Показаны последние полученные данные.'}</p>}
      {data && days ? <ActiveStaff staff={data.staff} days={days} titleId={currentTitle}/> : busy && <p className={styles.empty} role="status">Загружаем данные команды…</p>}
    </section>
    {data && days && <ActivityHistory days={days} trackedFrom={data.trackedFrom} titleId={historyTitle}/>}
  </div>;
}
