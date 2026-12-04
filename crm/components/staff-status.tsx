'use client';

import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {appPath} from '@/lib/base-path';
import type {StaffStatus, StaffStatusData} from '@/lib/staff-status-types';
import type {User} from '@/lib/types';
import styles from './staff-status.module.css';

type Change =
  | {action: 'select'; statusId: string | null}
  | {action: 'save'; id?: string; version?: number; name: string; color: string}
  | {action: 'archive' | 'restore'; id: string; version: number};

async function requestStatus(change?: Change, signal?: AbortSignal): Promise<StaffStatusData> {
  const timeout = AbortSignal.timeout(10000);
  const response = await fetch(appPath('/api/staff-status'), {
    method: change ? 'POST' : 'GET',
    headers: change ? {'Content-Type': 'application/json'} : undefined,
    body: change ? JSON.stringify(change) : undefined,
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Не удалось обновить статусы.');
  return body;
}

function useStaffStatus() {
  const [data, setData] = useState<StaffStatusData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [changeError, setChangeError] = useState('');
  const [busy, setBusy] = useState(false);
  const reading = useRef<AbortController | null>(null);
  const saving = useRef(false);

  const refresh = useCallback(async () => {
    if (reading.current || saving.current) return;
    const controller = new AbortController();
    reading.current = controller;
    try {
      const next = await requestStatus(undefined, controller.signal);
      if (controller.signal.aborted) return;
      setData(next);
      setLoadError('');
    } catch (error) {
      if (!controller.signal.aborted) setLoadError((error as Error).message);
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(refreshVisible, 15000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      reading.current?.abort();
      reading.current = null;
    };
  }, [refresh]);

  async function changeStatus(change: Change) {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setChangeError('');
    reading.current?.abort();
    reading.current = null;
    try {
      setData(await requestStatus(change));
      setLoadError('');
      return true;
    } catch (error) {
      setChangeError((error as Error).message);
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return {data, loadError, changeError, busy, changeStatus, refresh};
}

function StatusDot({color}: {color?: string}) {
  return <span className={styles.dot} style={color ? {backgroundColor: color} : undefined} aria-hidden="true"/>;
}

function StatusBadge({status}: {status?: StaffStatus}) {
  return <span className={styles.badge}><StatusDot color={status?.color}/>{status?.name ?? 'Без статуса'}</span>;
}

export function StaffStatusPicker() {
  const {data, loadError, changeError, busy, changeStatus} = useStaffStatus();
  const current = data?.statuses.find(status => status.id === data.mine?.statusId);
  const options = data?.statuses.filter(status => status.active || status.id === current?.id) ?? [];
  const error = changeError || loadError;

  return <div className={styles.picker}>
    <label className={styles.pickerLabel}>
      <span>Мой статус</span>
      <span className={styles.pickerControl}>
        <StatusDot color={current?.color}/>
        <select value={current?.id ?? ''} disabled={!data?.canSelect || busy || !options.length}
          title={current?.name ?? 'Мой статус'}
          onChange={event => void changeStatus({action: 'select', statusId: event.target.value || null})}>
          <option value="">{!data && !loadError ? 'Загрузка…' : 'Без статуса'}</option>
          {options.map(status => <option key={status.id} value={status.id} disabled={!status.active}>{status.name}</option>)}
        </select>
      </span>
    </label>
    {error && <small role="alert" className={styles.pickerError}>{error}</small>}
  </div>;
}

type Draft = Pick<StaffStatus, 'name' | 'color'> & Partial<Pick<StaffStatus, 'id' | 'version'>>;
const emptyDraft: Draft = {name: '', color: '#2563eb'};
const dateLabel = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'short', timeStyle: 'short'});

export function StaffStatusPanel({user}: {user: User}) {
  const {data, loadError, changeError, busy, changeStatus, refresh} = useStaffStatus();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const statuses = new Map(data?.statuses.map(status => [status.id, status]));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await changeStatus({action: 'save', ...draft})) setDraft(emptyDraft);
  }

  return <div className={styles.panelStack}>
    <section className="panel" aria-labelledby="staff-current-title">
      <div className="panel-heading">
        <div>
          <h2 id="staff-current-title">Текущие статусы рекрутеров</h2>
          <p>Статусы, которые рекрутеры выбрали в поле «Мой статус». Список обновляется автоматически.</p>
        </div>
        {loadError && <button type="button" className="button secondary" onClick={() => void refresh()}>Обновить</button>}
      </div>
      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {data?.canViewStaff && data.staff.length > 0 ? <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead><tr><th scope="col">Рекрутер</th><th scope="col">Статус</th><th scope="col">Изменён</th></tr></thead>
          <tbody>{data.staff.map(person => <tr key={person.id}>
            <th scope="row">{person.name}</th>
            <td><StatusBadge status={person.statusId ? statuses.get(person.statusId) : undefined}/></td>
            <td>{person.updatedAt ? dateLabel.format(new Date(person.updatedAt)) : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div> : !loadError && <p className={styles.empty}>{data ? 'Нет активных рекрутеров.' : 'Загружаем статусы…'}</p>}
    </section>

    {data?.canManage && (user.role === 'admin' || user.role === 'manager') && <section className="panel" aria-labelledby="staff-status-dictionary">
      <div className="panel-heading"><div>
        <h2 id="staff-status-dictionary">Справочник статусов</h2>
        <p>Добавьте название и цвет, которые будут видны рекрутерам и руководителям.</p>
      </div></div>
      <form className={styles.editor} onSubmit={save}>
        <label className="field">
          Название
          <input required disabled={busy} maxLength={60} value={draft.name} onChange={event => setDraft({...draft, name: event.target.value})} placeholder="Например, «На обзвоне»"/>
        </label>
        <label className="field">
          Цвет
          <input type="color" disabled={busy} value={draft.color} onChange={event => setDraft({...draft, color: event.target.value})}/>
        </label>
        <button className="button primary" disabled={busy}>{draft.id ? 'Сохранить' : 'Добавить статус'}</button>
        {draft.id && <button type="button" className="button secondary" disabled={busy} onClick={() => setDraft(emptyDraft)}>Отмена</button>}
      </form>
      {changeError && <p role="alert" className={styles.error}>{changeError}</p>}
      {data.statuses.length > 0 ? <ul className={styles.dictionary}>{data.statuses.map(status => <li key={status.id}>
        <div className={styles.dictionaryStatus}>
          <StatusBadge status={status}/>
          {!status.active && <small>В архиве</small>}
        </div>
        <div className={styles.dictionaryActions}>
          <button type="button" className="button secondary" disabled={busy}
            onClick={() => setDraft({id: status.id, version: status.version, name: status.name, color: status.color})}>Изменить</button>
          <button type="button" className="button secondary" disabled={busy} onClick={async () => {
            if (await changeStatus({action: status.active ? 'archive' : 'restore', id: status.id, version: status.version}) && draft.id === status.id) {
              setDraft(emptyDraft);
            }
          }}>{status.active ? 'В архив' : 'Восстановить'}</button>
        </div>
      </li>)}</ul> : <p className={styles.empty}>Статусов пока нет.</p>}
    </section>}
  </div>;
}
