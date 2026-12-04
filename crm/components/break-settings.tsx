'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { BellRing, Check, Clock3, LoaderCircle, Play, Upload, Volume2, X } from 'lucide-react';
import { appPath } from '@/lib/base-path';
import type { BreakAudio, BreakSlot, BreakSound, BreakState } from '@/lib/break-types';
import type { User } from '@/lib/types';
import {BreakScheduleFields, BreakScheduleList, validateBreakSlots} from './break-schedule-fields';
import BreakDesktopControl from './break-desktop-control';

const BASE = appPath('/api/breaks');
const LIMIT = 24 * 1024 * 1024;
const BUILTINS = [
  { value: 'builtin:soft', label: 'Мягкий сигнал' },
  { value: 'builtin:chime', label: 'Перезвон' },
  { value: 'builtin:bell', label: 'Колокольчик' },
];
const NOTIFICATION_STATUS = {
  default: ['Требуется разрешение браузера', 'Разрешите уведомления для сайта CRM, затем отправьте тест.'],
  granted: ['Уведомления разрешены в браузере', 'Проверьте появление баннера или записи в центре уведомлений Windows.'],
  denied: ['Уведомления заблокированы браузером', 'В настройках сайта в браузере разрешите уведомления и обновите страницу CRM.'],
  unsupported: ['Системные уведомления недоступны', 'Откройте CRM в браузере с поддержкой уведомлений по HTTPS или на локальном адресе.'],
} as const;

function encodeSound(sound: BreakSound): string {
  return sound.kind === 'builtin' ? `builtin:${sound.key}` : `upload:${sound.id}`;
}

function decodeSound(value: string): BreakSound | null {
  if (value.startsWith('upload:') && value.length > 7) return { kind: 'upload', id: value.slice(7) };
  if (value === 'builtin:soft' || value === 'builtin:chime' || value === 'builtin:bell') return { kind: 'builtin', key: value.slice(8) as 'soft' | 'chime' | 'bell' };
  return null;
}

function copySlots(slots: BreakSlot[]): BreakSlot[] {
  return slots.map(slot => ({ ...slot, days: [...slot.days] }));
}

/** Checks decoding locally before uploading a user-selected audio file. */
export function verifyBreakAudio(file: File, signal?: AbortSignal): Promise<void> {
  if (!file.size) return Promise.reject(new Error('Выбран пустой файл.'));
  if (file.size > LIMIT) return Promise.reject(new Error('Выберите аудиофайл размером до 24 МБ.'));
  if (signal?.aborted) return Promise.reject(new DOMException('Отменено', 'AbortError'));
  return new Promise((resolve, reject) => {
    const player = new Audio();
    const url = URL.createObjectURL(file);
    let finished = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      player.removeEventListener('canplay', ready);
      player.removeEventListener('error', failed);
      player.pause();
      player.removeAttribute('src');
      player.load();
      URL.revokeObjectURL(url);
      error ? reject(error) : resolve();
    };
    const ready = () => finish();
    const failed = () => finish(new Error('Браузер не может воспроизвести этот файл. Попробуйте MP3, WAV, OGG или другой поддерживаемый аудиоформат.'));
    const abort = () => finish(new DOMException('Отменено', 'AbortError'));
    timer = setTimeout(() => finish(new Error('Не удалось проверить аудио за 15 секунд. Попробуйте другой файл.')), 15000);
    signal?.addEventListener('abort', abort, { once: true });
    player.addEventListener('canplay', ready, { once: true });
    player.addEventListener('error', failed, { once: true });
    player.preload = 'auto';
    player.src = url;
    player.load();
  });
}

export type BreakSettingsProps = {
  user: User;
  data: BreakState;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onPreview: (sound: BreakSound, volume: number) => Promise<void>;
  onEnableSound: () => Promise<void>;
  soundReady: boolean;
  onRequestNotifications: () => Promise<void>;
  onTestNotification: () => Promise<void>;
  notificationPermission: NotificationPermission | 'unsupported';
};

export default function BreakSettings({ user, data, onClose, onUpdated, onPreview, onEnableSound, soundReady, onRequestNotifications, onTestNotification, notificationPermission }: BreakSettingsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(new Set<AbortController>());
  const mounted = useRef(true);
  const personalDirty = useRef(false), scheduleDirty = useRef(false);
  const id = useId();
  const [sound, setSound] = useState(data.preferences.source === 'global' ? 'inherit' : encodeSound(data.preferences.sound));
  const [enabled, setEnabled] = useState(data.preferences.enabled);
  const [volume, setVolume] = useState(data.preferences.volume);
  const [slots, setSlots] = useState(() => copySlots(data.schedule.slots));
  const [version, setVersion] = useState(data.schedule.version);
  const [target, setTarget] = useState('all');
  const [adminSound, setAdminSound] = useState('');
  const [confirmAll, setConfirmAll] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [extraAudio, setExtraAudio] = useState<BreakAudio[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [notificationTest, setNotificationTest] = useState<{text: string; failed: boolean} | null>(null);
  const [notificationTitle, notificationHelp] = NOTIFICATION_STATUS[notificationPermission];
  const preferencesKey = JSON.stringify(data.preferences);
  const library = [...data.audio, ...extraAudio.filter(audio => !data.audio.some(item => item.id === audio.id))];
  const personalSound = decodeSound(sound) || data.globalSound;

  useEffect(() => {
    mounted.current = true;
    const before = document.activeElement as HTMLElement | null;
    const current = dialog.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    current?.showModal();
    current?.querySelector<HTMLElement>('[data-bs-focus]')?.focus();
    return () => {
      mounted.current = false;
      for (const controller of pending.current) controller.abort();
      pending.current.clear();
      current?.close();
      document.body.style.overflow = previousOverflow;
      if (before?.isConnected) before.focus();
    };
  }, []);

  useEffect(() => {
    if (personalDirty.current) return;
    setSound(data.preferences.source === 'global' ? 'inherit' : encodeSound(data.preferences.sound));
    setEnabled(data.preferences.enabled);
    setVolume(data.preferences.volume);
  }, [preferencesKey]);

  useEffect(() => {
    if (scheduleDirty.current) return;
    setSlots(copySlots(data.schedule.slots));
    setVersion(data.schedule.version);
  }, [data.schedule.version]);

  async function request(body: Record<string, unknown>): Promise<BreakState> {
    const controller = new AbortController();
    pending.current.add(controller);
    try {
      const response = await fetch(BASE, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Не удалось сохранить настройки.');
      return result as BreakState;
    } finally { pending.current.delete(controller); }
  }

  async function perform(kind: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(kind); setError(''); setStatus('');
    try { await action(); }
    catch (failure) { if (mounted.current && !(failure instanceof DOMException && failure.name === 'AbortError')) setError(failure instanceof Error ? failure.message : 'Не удалось выполнить действие.'); }
    finally { if (mounted.current) setBusy(null); }
  }

  async function testNotification() {
    await perform('notification-test', async () => {
      setNotificationTest(null);
      try {
        await onTestNotification();
        if (mounted.current) setNotificationTest({text: 'Браузер отправил тест. Если его нет в центре уведомлений, проверьте разрешение для браузера в разделе «Система → Уведомления» параметров Windows.', failed: false});
      } catch (failure) {
        if (mounted.current) setNotificationTest({text: failure instanceof Error ? failure.message : 'Не удалось отправить тестовое уведомление.', failed: true});
      }
    });
  }

  function soundOptions(inherit: boolean) {
    return <>{inherit && <option value="inherit">Общий звук команды</option>}{BUILTINS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}{library.map(audio => <option key={audio.id} value={`upload:${audio.id}`}>{audio.name}</option>)}</>;
  }

  async function savePersonal(event: FormEvent) {
    event.preventDefault();
    await perform('personal', async () => {
      await request({ action: 'personal-sound', sound: sound === 'inherit' ? null : decodeSound(sound), enabled, volume });
      await onUpdated();
      personalDirty.current = false;
      if (mounted.current) setStatus('Ваши настройки звука сохранены.');
    });
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) { setError('Выберите аудиофайл.'); return; }
    const formElement = event.currentTarget;
    await perform('upload', async () => {
      const controller = new AbortController();
      pending.current.add(controller);
      try {
        await verifyBreakAudio(file, controller.signal);
        const form = new FormData(); form.append('file', file);
        const response = await fetch(`${BASE}/audio`, { method: 'POST', credentials: 'same-origin', body: form, signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Не удалось загрузить аудио.');
        const audio = result.audio as BreakAudio;
        await onUpdated();
        if (mounted.current) {
          setExtraAudio(current => [...current.filter(item => item.id !== audio.id), audio]);
          setSound(`upload:${audio.id}`); personalDirty.current = true;
          setFile(null); formElement.reset();
          setStatus('Аудио загружено и выбрано. Нажмите «Сохранить мой звук», чтобы использовать его для перерывов.');
        }
      } finally { pending.current.delete(controller); }
    });
  }

  async function saveSchedule(event: FormEvent) {
    event.preventDefault();
    const invalid = validateBreakSlots(slots);
    if (invalid) { setError(invalid); setStatus(''); return; }
    await perform('schedule', async () => {
      const result = await request({ action: 'schedule', version, slots });
      await onUpdated();
      scheduleDirty.current = false;
      if (mounted.current) { setSlots(copySlots(result.schedule.slots)); setVersion(result.schedule.version); setStatus('Общее расписание перерывов обновлено.'); }
    });
  }

  async function saveAdmin(event: FormEvent) {
    event.preventDefault();
    if (target === 'all' && !confirmAll) { setError('Подтвердите замену персонального выбора звука для всей команды.'); return; }
    const selected = decodeSound(adminSound);
    if (!selected && !(target !== 'all' && adminSound === 'inherit')) { setError('Выберите звук для назначения.'); return; }
    await perform('admin', async () => {
      const result = await request(target === 'all' ? { action: 'admin-all-sound', sound: selected } : { action: 'admin-user-sound', userId: target, sound: adminSound === 'inherit' ? null : selected });
      await onUpdated();
      if (mounted.current) {
        if (target === 'all' || target === user.id) { personalDirty.current = false; setSound(result.preferences.source === 'global' ? 'inherit' : encodeSound(result.preferences.sound)); setEnabled(result.preferences.enabled); setVolume(result.preferences.volume); }
        setConfirmAll(false); setStatus(target === 'all' ? 'Звук применён ко всей команде. Персональные назначения звука заменены.' : 'Звук сотрудника обновлён.');
      }
    });
  }

  const settingError = error && <div className="error-message bs-error" role="alert">{error}</div>;
  return <dialog ref={dialog} className="bs-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} onCancel={event => { event.preventDefault(); onClose(); }} onMouseDown={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose(); } }}>
    <header className="bs-header"><div><p className="bs-kicker"><Clock3 size={15} aria-hidden="true"/> Перерывы команды</p><h2 id={`${id}-title`}>Расписание и уведомления</h2><p id={`${id}-description`}>Начало и окончание каждого перерыва. Время платформы: UTC+5.</p></div><button type="button" className="icon-button" aria-label="Закрыть настройки перерывов" data-bs-focus onClick={onClose}><X size={20}/></button></header>
    <fieldset className="bs-content" disabled={!!busy} aria-busy={!!busy} aria-label="Параметры перерывов">
      {settingError}{status && <p className="bs-success" role="status"><Check size={17} aria-hidden="true"/>{status}</p>}
      <section className="bs-section" aria-labelledby={`${id}-sound-title`}><div className="bs-section-heading"><Volume2 size={20} aria-hidden="true"/><div><h3 id={`${id}-sound-title`}>Мой звук перерывов</h3><p>{user.name}. Уведомления о перерывах настраиваются отдельно от звука чата.</p></div></div>
        <div className="bs-browser-options"><div><strong>{soundReady ? 'Звук в этом браузере разрешён' : 'Разрешите звук в этом браузере'}</strong><p>Оставьте платформу открытой. Для воспроизведения нужен первый клик по кнопке включения звука.</p></div><button type="button" className="button secondary" disabled={!!busy || soundReady} onClick={() => void perform('enable', async () => { await onEnableSound(); if (mounted.current) setStatus('Звук в этом браузере включён.'); })}><Volume2 size={16}/>{soundReady ? 'Звук разрешён' : 'Включить звук'}</button></div>
        <form onSubmit={savePersonal} className="bs-form"><div className="bs-fields"><label className="bs-field" htmlFor={`${id}-personal-sound`}>Звук уведомления<select id={`${id}-personal-sound`} value={sound} onChange={event => { personalDirty.current = true; setSound(event.target.value); }}>{soundOptions(true)}</select></label><label className="bs-field" htmlFor={`${id}-volume`}>Громкость: {Math.round(volume * 100)}%<input id={`${id}-volume`} type="range" min="0" max="100" step="5" value={Math.round(volume * 100)} onChange={event => { personalDirty.current = true; setVolume(Number(event.target.value) / 100); }}/></label></div><label className="bs-checkbox"><input type="checkbox" checked={enabled} onChange={event => { personalDirty.current = true; setEnabled(event.target.checked); }}/>Воспроизводить звук в начале и конце перерывов</label><div className="bs-actions"><button type="button" className="button secondary" disabled={!!busy} onClick={() => void perform('preview', () => onPreview(personalSound, volume))}><Play size={15}/>Прослушать</button><button className="button primary" disabled={!!busy}>{busy === 'personal' ? <LoaderCircle size={16} className="spin"/> : <Check size={16}/>}Сохранить мой звук</button></div></form>
        <form onSubmit={upload} className="bs-upload"><label className="bs-field" htmlFor={`${id}-upload`}>Своя аудиозапись<input id={`${id}-upload`} type="file" accept="audio/*,.mp3,.wav,.wave,.ogg,.oga,.opus,.m4a,.aac,.flac,.webm,.aif,.aiff,.amr,.wma,.3gp,.mp4" required onChange={event => setFile(event.target.files?.[0] || null)}/><small>До 24 МБ. Перед загрузкой проверим воспроизведение в вашем браузере. В уведомлении звучат первые 10 секунд.</small></label><button className="button secondary" disabled={!!busy || !file}>{busy === 'upload' ? <LoaderCircle size={16} className="spin"/> : <Upload size={16}/>}Загрузить аудио</button></form>
      </section>

      <section className="bs-section" aria-labelledby={`${id}-notification-title`}>
        <div className="bs-section-heading"><BellRing size={20} aria-hidden="true"/><div>
          <h3 id={`${id}-notification-title`}>Уведомления Windows</h3>
          <p>Браузер показывает начало и окончание перерыва, пока воронка открыта или свёрнута.</p>
        </div></div>
        <div className="bs-form">
          <div className="bs-browser-options bs-desktop">
            <div><strong>{notificationTitle}</strong><p>{notificationHelp}</p></div>
            {notificationPermission === 'default' && <button type="button" className="button secondary" disabled={!!busy} onClick={() => void perform('notifications', onRequestNotifications)}>
              {busy === 'notifications' ? <LoaderCircle size={16} className="spin"/> : <BellRing size={16}/>}Разрешить уведомления
            </button>}
            {notificationPermission === 'granted' && <button type="button" className="button secondary" disabled={!!busy} onClick={() => void testNotification()}>
              {busy === 'notification-test' ? <LoaderCircle size={16} className="spin"/> : <BellRing size={16}/>}Проверить уведомление
            </button>}
          </div>
          {notificationPermission === 'granted' && notificationTest && (notificationTest.failed
            ? <p className="error-message bs-error" role="alert">{notificationTest.text}</p>
            : <p className="bs-success" role="status"><Check size={17} aria-hidden="true"/>{notificationTest.text}</p>)}
          <BreakDesktopControl key={user.id}/>
        </div>
      </section>

      <section className="bs-section" aria-labelledby={`${id}-schedule-title`}><div className="bs-section-heading"><Clock3 size={20} aria-hidden="true"/><div><h3 id={`${id}-schedule-title`}>{data.canManageSchedule ? 'Общее расписание перерывов' : 'Моё расписание перерывов'}</h3><p>Уведомление приходит при начале и при окончании. Часовой пояс: Кызылорда, UTC+5.</p></div></div>
        {data.canManageSchedule ? <form className="bs-form" onSubmit={saveSchedule}>
          {data.schedule.version !== version && <div className="bs-conflict" role="status"><p>Расписание изменено другим руководителем. Загрузите актуальную версию перед сохранением.</p><button type="button" className="button secondary" disabled={!!busy} onClick={() => { scheduleDirty.current = false; setSlots(copySlots(data.schedule.slots)); setVersion(data.schedule.version); setError(''); }}>Загрузить актуальное расписание</button></div>}
          <BreakScheduleFields slots={slots} disabled={!!busy} onChange={next => { scheduleDirty.current = true; setSlots(next); }} actions={<button className="button primary" disabled={!!busy || data.schedule.version !== version}>{busy === 'schedule' ? <LoaderCircle size={16} className="spin"/> : <Check size={16}/>}Сохранить расписание</button>}/>
          <p className="bs-help">До шести перерывов. Общее расписание действует для сотрудников без индивидуальной настройки.</p>
        </form> : <><BreakScheduleList slots={data.schedule.slots}/><p className="bs-help">{data.scheduleSource === 'individual' ? 'Для вас действует индивидуальное расписание.' : 'Для вас действует общее расписание команды.'}</p></>}
      </section>

      {data.canManageSounds && <section className="bs-section" aria-labelledby={`${id}-admin-title`}><div className="bs-section-heading"><Volume2 size={20} aria-hidden="true"/><div><h3 id={`${id}-admin-title`}>Назначить звук сотрудникам</h3><p>Доступно администратору. Каждый сотрудник затем сможет изменить свой звук самостоятельно.</p></div></div><form onSubmit={saveAdmin} className="bs-form"><div className="bs-fields"><label className="bs-field" htmlFor={`${id}-target`}>Кому назначить<select id={`${id}-target`} required value={target} onChange={event => { const next = event.target.value; setTarget(next); setConfirmAll(false); const person = data.users.find(item => item.id === next); setAdminSound(next === 'all' ? '' : person?.source === 'global' ? 'inherit' : person ? encodeSound(person.sound) : ''); }}><option value="all">Всей команде одновременно</option>{data.users.map(person => <option key={person.id} value={person.id}>{person.name}{person.active ? '' : ' · доступ отключён'}</option>)}</select></label><label className="bs-field" htmlFor={`${id}-admin-sound`}>Звук для назначения<select id={`${id}-admin-sound`} required value={adminSound} onChange={event => setAdminSound(event.target.value)}><option value="">Выберите звук</option>{soundOptions(target !== 'all')}</select></label></div>{target === 'all' && <label className="bs-checkbox bs-confirm"><input type="checkbox" required checked={confirmAll} onChange={event => setConfirmAll(event.target.checked)}/>Заменить персональный выбор звука у всех сотрудников выбранным звуком</label>}<div className="bs-actions"><button type="button" className="button secondary" disabled={!!busy || !adminSound} onClick={() => void perform('admin-preview', () => onPreview(decodeSound(adminSound) || data.globalSound, volume))}><Play size={15}/>Прослушать</button><button className="button primary" disabled={!!busy}>{busy === 'admin' ? <LoaderCircle size={16} className="spin"/> : <Check size={16}/>} {target === 'all' ? 'Применить всей команде' : 'Применить сотруднику'}</button></div></form></section>}
    </fieldset>
  </dialog>;
}
