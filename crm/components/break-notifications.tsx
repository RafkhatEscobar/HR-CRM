'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock3, Coffee, Settings2, Volume2, X } from 'lucide-react';
import { appPath, BASE_PATH } from '@/lib/base-path';
import { activeBreaksAt, breakEventsOnDate, nextBreakEvent, type BreakEvent, type BreakSound, type BreakState } from '@/lib/break-types';
import type { User } from '@/lib/types';
import BreakSettings from './break-settings';

const BASE = appPath('/api/breaks');
const NOTIFICATION_ICON = appPath('/icons/icon-192.png');
const DUE_WINDOW = 120000;
type Permission = NotificationPermission | 'unsupported';
type Notice = { event: BreakEvent; receivedAt: number };
type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

class BreakRequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function request<T>(body?: unknown, signal?: AbortSignal, endpoint = BASE): Promise<T> {
  const response = await fetch(endpoint, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin', cache: 'no-store', signal,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new BreakRequestError(data.error || 'Не удалось загрузить перерывы.', response.status);
  return data as T;
}

export function dueBreakEvents(data: Pick<BreakState, 'schedule'>, now: number): BreakEvent[] {
  const updatedAt = Date.parse(data.schedule.updatedAt) || 0;
  return [...breakEventsOnDate(data.schedule, now - 86400000), ...breakEventsOnDate(data.schedule, now)]
    .filter(event => event.at >= updatedAt && now >= event.at && now - event.at <= DUE_WINDOW)
    .sort((a, b) => a.at - b.at);
}

export function breakCountdown(endAt: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((endAt - now) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function audioError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return 'Браузер заблокировал звук. Нажмите «Включить звук».';
  return 'Не удалось воспроизвести звук. Проверьте громкость или выберите файл другого формата в настройках перерывов.';
}

export default function BreakCenter({ user }: { user: User }) {
  const [data, setData] = useState<BreakState | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [loadError, setLoadError] = useState('');
  const [soundProblem, setSoundProblem] = useState('');
  const [desktopProblem, setDesktopProblem] = useState('');
  const [soundReady, setSoundReady] = useState(false);
  const [permission, setPermission] = useState<Permission>('unsupported');
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dismissedCurrent, setDismissedCurrent] = useState<number | null>(null);
  const dataRef = useRef<BreakState | null>(null);
  const offset = useRef(0);
  const generation = useRef(0);
  const live = useRef(false);
  const running = useRef(false);
  const refreshSequence = useRef(0);
  const refreshController = useRef<AbortController | null>(null);
  const context = useRef<AudioContext | null>(null);
  const media = useRef<HTMLAudioElement | null>(null);
  const mediaUnlocked = useRef(false);
  const mediaTimer = useRef<number | null>(null);
  const oscillators = useRef(new Set<OscillatorNode>());
  const audioReady = useRef(false);
  const handled = useRef(new Map<string, number>());
  const retries = useRef(new Map<string, number>());
  const claiming = useRef(new Set<string>());
  const requests = useRef(new Set<AbortController>());
  const notifications = useRef(new Set<Notification>());
  const consent = useRef(false);
  const lastSoundAt = useRef<number | null>(null);

  const stopAudio = useCallback(() => {
    if (mediaTimer.current !== null) window.clearTimeout(mediaTimer.current);
    mediaTimer.current = null;
    if (media.current) { media.current.pause(); try { media.current.currentTime = 0; } catch { /* Metadata can still be loading. */ } media.current.onerror = null; }
    for (const node of oscillators.current) { try { node.stop(); node.disconnect(); } catch { /* Already stopped. */ } }
    oscillators.current.clear();
  }, []);

  const getContext = useCallback(() => {
    const AudioConstructor = window.AudioContext || (window as AudioWindow).webkitAudioContext;
    if (!AudioConstructor) throw new Error('В этом браузере нет поддержки звуковых напоминаний.');
    context.current ??= new AudioConstructor();
    return context.current;
  }, []);

  const playSound = useCallback(async (sound: BreakSound, volume: number) => {
    const token = generation.current;
    stopAudio();
    const gainValue = Math.min(1, Math.max(0, volume));
    try {
      if (sound.kind === 'upload') {
        media.current ??= new Audio();
        const player = media.current;
        const src = `${BASE}/audio/${encodeURIComponent(sound.id)}`;
        if (player.getAttribute('src') !== src) { player.src = src; player.preload = 'auto'; }
        player.volume = gainValue;
        player.muted = false;
        player.onerror = () => {
          if (!live.current || token !== generation.current) return;
          player.pause();
          setSoundProblem('Браузер не смог воспроизвести выбранную запись. Выберите другой формат аудио.');
          audioReady.current = false; setSoundReady(false);
        };
        await player.play();
        if (!live.current || token !== generation.current) { player.pause(); return; }
        mediaUnlocked.current = true;
        mediaTimer.current = window.setTimeout(() => { player.pause(); player.currentTime = 0; }, 10000);
      } else {
        const ctx = getContext();
        await ctx.resume();
        if (!live.current || token !== generation.current) return;
        if (ctx.state !== 'running') throw new DOMException('Audio is suspended', 'NotAllowedError');
        const notes = sound.key === 'bell' ? [[0, 880, .7], [.08, 1320, .65]]
          : sound.key === 'chime' ? [[0, 587, .25], [.17, 740, .3], [.35, 880, .45]]
            : [[0, 620, .2], [.23, 830, .24]];
        for (const [delay, frequency, duration] of notes) {
          const node = ctx.createOscillator(), gain = ctx.createGain();
          node.type = 'sine';
          node.frequency.value = frequency;
          node.connect(gain); gain.connect(ctx.destination);
          const start = ctx.currentTime + delay;
          gain.gain.setValueAtTime(.0001, start);
          gain.gain.exponentialRampToValueAtTime(Math.max(.0001, .1 * gainValue), start + .015);
          gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
          oscillators.current.add(node);
          node.onended = () => { oscillators.current.delete(node); node.disconnect(); gain.disconnect(); };
          node.start(start); node.stop(start + duration + .03);
        }
      }
      if (live.current && token === generation.current) {
        setSoundProblem(''); audioReady.current = true; setSoundReady(true);
      }
    } catch (error) {
      if (!live.current || token !== generation.current) return;
      const message = soundErrorMessage(error);
      setSoundProblem(message); audioReady.current = false; setSoundReady(false);
      throw new Error(message);
    }
  }, [getContext, stopAudio]);

  const enableSound = useCallback(async () => {
    const state = dataRef.current;
    if (!state) return;
    const token = generation.current;
    await playSound(state.preferences.sound, state.preferences.volume);
    if (!live.current || token !== generation.current) return;
    consent.current = true;
    try { localStorage.setItem(`hr-break-audio-${user.id}`, '1'); } catch { /* Browser storage can be disabled. */ }
  }, [playSound, user.id]);

  const refresh = useCallback(async (force = false) => {
    if (!live.current || running.current && !force) return;
    if (force) refreshController.current?.abort();
    running.current = true;
    const token = generation.current, sequence = ++refreshSequence.current, controller = new AbortController(), sentAt = Date.now();
    refreshController.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
    requests.current.add(controller);
    try {
      const next = await request<BreakState>(undefined, controller.signal);
      if (!live.current || token !== generation.current || sequence !== refreshSequence.current || next.userId !== user.id) return;
      offset.current = next.serverNow - Math.round((sentAt + Date.now()) / 2);
      dataRef.current = next; setData(next); setNow(Date.now() + offset.current); setLoadError('');
    } catch (error) {
      if (!live.current || token !== generation.current || sequence !== refreshSequence.current || controller.signal.aborted && !timedOut) return;
      if (error instanceof BreakRequestError && error.status === 401) { dataRef.current = null; setData(null); setOpen(false); }
      else setLoadError(timedOut ? 'Сервер не ответил. Нажмите «Повторить», чтобы загрузить перерывы.' : error instanceof Error ? error.message : 'Не удалось обновить расписание перерывов.');
    } finally { window.clearTimeout(timeout); requests.current.delete(controller); if (token === generation.current && sequence === refreshSequence.current) { running.current = false; refreshController.current = null; } }
  }, [user.id]);

  const requestNotifications = useCallback(async () => {
    if (!('Notification' in window) || !window.isSecureContext) { setPermission('unsupported'); setDesktopProblem('Системные уведомления доступны в поддерживаемом браузере по HTTPS или на localhost.'); return; }
    try {
      const result = await Notification.requestPermission();
      if (!live.current) return;
      setPermission(result);
      setDesktopProblem(result === 'denied' ? 'Системные уведомления заблокированы. Разрешение можно изменить в настройках сайта в браузере.' : '');
    } catch {
      const message = 'Браузер не разрешил системные уведомления. Напоминания внутри платформы продолжают работать.';
      if (live.current) setDesktopProblem(message);
      throw new Error(message);
    }
  }, []);

  const displayDesktop = useCallback(async (title: string, options: NotificationOptions) => {
    if (!('Notification' in window) || Notification.permission !== 'granted') {
      throw new Error('Разрешите системные уведомления в настройках сайта в браузере.');
    }
    const token = generation.current;
    const current = () => live.current && token === generation.current;
    const toastOptions: NotificationOptions = { ...options, icon: NOTIFICATION_ICON, silent: true, data: { url: BASE_PATH } };
    try {
      const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration(appPath('/')) : undefined;
      if (!current()) return;
      if (registration?.active) {
        await registration.showNotification(title, toastOptions);
        return;
      }
    } catch { /* The current page can still create a toast if the service worker is unavailable. */ }
    if (!current()) return;

    let notification: Notification;
    try { notification = new Notification(title, toastOptions); }
    catch { throw new Error('Браузер не смог показать системное уведомление. Проверьте разрешения сайта и уведомления Windows.'); }
    notifications.current.add(notification);
    if (notifications.current.size > 20) {
      const oldest = notifications.current.values().next().value;
      oldest?.close();
      if (oldest) notifications.current.delete(oldest);
    }
    notification.onclick = () => { window.focus(); notification.close(); notifications.current.delete(notification); };
    notification.onclose = () => notifications.current.delete(notification);
  }, []);

  const showDesktop = useCallback(async (event: BreakEvent) => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const token = generation.current;
    const current = () => live.current && token === generation.current;
    const controller = new AbortController();
    requests.current.add(controller);
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    let claimed: BreakEvent | null;
    try {
      const result = await request<{ event: BreakEvent | null }>({ action: 'claim', eventId: event.id }, controller.signal, `${BASE}/desktop`);
      if (!current() || controller.signal.aborted) return;
      claimed = result.event;
    } catch (error) {
      if (current() && !(error instanceof BreakRequestError && (error.status === 401 || error.status === 409))) {
        setDesktopProblem('Не удалось подтвердить системное уведомление. Напоминание доступно внутри платформы.');
      }
      return;
    } finally {
      window.clearTimeout(timeout);
      requests.current.delete(controller);
    }
    if (!claimed) { setDesktopProblem(''); return; }

    const title = claimed.phase === 'start' ? 'Воронка HR: начался перерыв' : 'Воронка HR: перерыв завершён';
    const options: NotificationOptions = {
      body: claimed.phase === 'start' ? `${claimed.title}, ${claimed.start}–${claimed.end} (UTC+5).` : `${claimed.title} завершён в ${claimed.end}. Можно возвращаться к работе.`,
      tag: `hr-break-${claimed.id}`,
    };
    try {
      await displayDesktop(title, options);
      if (current()) setDesktopProblem('');
    } catch { if (current()) setDesktopProblem('Системное уведомление не показано. Напоминание доступно внутри платформы.'); }
  }, [displayDesktop]);

  const testNotification = useCallback(() => displayDesktop('Воронка HR: проверка уведомлений', {
    body: 'Проверка системных напоминаний о перерывах.', tag: 'hr-break-test',
  }), [displayDesktop]);

  useEffect(() => {
    live.current = true;
    generation.current++;
    dataRef.current = null; setData(null); setNotices([]); setOpen(false); setDismissedCurrent(null);
    setLoadError(''); setSoundProblem(''); setDesktopProblem(''); setSoundReady(false); audioReady.current = false;
    handled.current.clear(); retries.current.clear(); claiming.current.clear(); running.current = false; lastSoundAt.current = null; mediaUnlocked.current = false;
    try { consent.current = localStorage.getItem(`hr-break-audio-${user.id}`) === '1'; } catch { consent.current = false; }
    setPermission('Notification' in window ? Notification.permission : 'unsupported');
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    const clock = window.setInterval(() => setNow(Date.now() + offset.current), 1000);
    const visible = () => { if (document.visibilityState === 'visible') { setNow(Date.now() + offset.current); if ('Notification' in window) setPermission(Notification.permission); void refresh(); } };
    const unlock = () => {
      if (!consent.current || audioReady.current) return;
      if (!dataRef.current || dataRef.current.preferences.sound.kind === 'upload') return;
      try {
        const ctx = getContext(), token = generation.current;
        void ctx.resume().then(() => { if (live.current && token === generation.current && ctx.state === 'running') { audioReady.current = true; setSoundReady(true); } }).catch(() => {});
      } catch { /* The explicit sound button provides the supported-browser message. */ }
    };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      live.current = false; generation.current++;
      window.clearInterval(timer); window.clearInterval(clock);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock);
      for (const controller of requests.current) controller.abort();
      requests.current.clear();
      stopAudio();
      const ctx = context.current; context.current = null;
      if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
      media.current = null;
      for (const notification of notifications.current) notification.close();
      notifications.current.clear();
    };
  }, [user.id, getContext, refresh, stopAudio]);

  useEffect(() => {
    if (permission !== 'granted' || typeof EventSource === 'undefined') return;
    const token = generation.current;
    let stream: EventSource;
    try { stream = new EventSource(`${BASE}/stream`); }
    catch { return; }
    stream.onmessage = event => {
      if (!live.current || token !== generation.current) return;
      let serverNow: unknown;
      try { serverNow = (JSON.parse(event.data) as {now?: unknown})?.now; }
      catch { return; }
      if (typeof serverNow !== 'number' || !Number.isFinite(serverNow) || serverNow <= 0) return;
      setNow(Math.max(serverNow, Date.now() + offset.current));
      void refresh();
    };
    return () => { stream.onmessage = null; stream.close(); };
  }, [permission, user.id, refresh]);

  useEffect(() => {
    if (!data) return;
    if (!data.preferences.enabled || data.preferences.volume === 0) { stopAudio(); setSoundProblem(''); }
    if (data.preferences.sound.kind === 'upload' && !mediaUnlocked.current) { audioReady.current = false; setSoundReady(false); }
    if (media.current) media.current.volume = data.preferences.volume;
  }, [data?.preferences.enabled, data?.preferences.volume, data?.preferences.sound.kind, stopAudio]);

  useEffect(() => {
    if (!data || data.userId !== user.id) return;
    const token = generation.current;
    for (const [id, timestamp] of handled.current) if (timestamp < now - DUE_WINDOW - 60000) handled.current.delete(id);
    for (const [id, timestamp] of retries.current) if (timestamp < now - DUE_WINDOW) retries.current.delete(id);
    for (const event of dueBreakEvents(data, now)) {
      if (handled.current.has(event.id) || claiming.current.has(event.id) || (retries.current.get(event.id) || 0) > now) continue;
      claiming.current.add(event.id);
      const controller = new AbortController(); requests.current.add(controller);
      let timedOut = false;
      const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 10000);
      void request<{ event: BreakEvent | null }>({ action: 'claim', eventId: event.id }, controller.signal).then(result => {
        if (!live.current || token !== generation.current) return;
        handled.current.set(event.id, Date.now() + offset.current); retries.current.delete(event.id);
        if (!result.event) return;
        const delivered = result.event;
        setNotices(previous => [...previous.filter(item => item.event.id !== delivered.id), { event: delivered, receivedAt: Date.now() }].slice(-12));
        setDismissedCurrent(null);
        void showDesktop(result.event);
        const preferences = dataRef.current?.preferences;
        if (preferences?.enabled && preferences.volume > 0 && lastSoundAt.current !== delivered.at) {
          lastSoundAt.current = delivered.at;
          if (audioReady.current) void playSound(preferences.sound, preferences.volume).catch(() => {});
          else setSoundProblem('Чтобы слышать перерывы, нажмите «Включить звук».');
        }
      }).catch(error => {
        if (!live.current || token !== generation.current || controller.signal.aborted && !timedOut) return;
        retries.current.set(event.id, Date.now() + offset.current + (error instanceof BreakRequestError && error.status === 400 ? 2000 : 10000));
        if (error instanceof BreakRequestError && [400, 409].includes(error.status)) void refresh(true);
        else if (!(error instanceof BreakRequestError && error.status === 401)) setLoadError('Не удалось проверить напоминание о перерыве. Повторим автоматически.');
      }).finally(() => { window.clearTimeout(timeout); requests.current.delete(controller); if (token === generation.current) claiming.current.delete(event.id); });
    }
  }, [data, now, playSound, refresh, showDesktop, user.id]);

  const current = data ? activeBreaksAt(data.schedule, now)[0] : undefined;
  const next = data ? nextBreakEvent(data.schedule, now) : null;
  const updatedAt = data ? Date.parse(data.schedule.updatedAt) || 0 : 0;
  const visibleNotices = notices.filter(item => item.event.at >= updatedAt && (item.event.phase === 'end' ? item.receivedAt + 45000 > Date.now() : item.event.endAt > now));
  const visibleEvent = visibleNotices.at(-1)?.event;
  const showCurrent = current && dismissedCurrent !== current.startAt;
  const card = visibleEvent || showCurrent ? <aside className={`bk-notice ${!current && visibleEvent?.phase === 'end' ? 'bk-notice-ended' : ''}`} aria-label="Напоминание о перерыве">
    <div className="bk-notice-head"><span className="bk-notice-icon" aria-hidden="true"><Coffee size={22}/></span><div><small>Перерывы · UTC+5</small><h2>{visibleNotices.length > 1 ? 'Уведомления о перерывах' : visibleEvent?.phase === 'end' ? 'Перерыв завершён' : visibleEvent ? 'Начался перерыв' : 'Сейчас перерыв'}</h2></div><button type="button" className="icon-button" aria-label="Закрыть напоминание" onClick={() => { setNotices([]); if (current) setDismissedCurrent(current.startAt); }}><X size={18}/></button></div>
    {visibleNotices.length > 1 ? <ul className="bk-notice-list">{visibleNotices.map(({ event }) => <li key={event.id} role="status"><strong>{event.phase === 'end' ? `Завершён в ${event.end}` : `Начался в ${event.start}`}</strong><span>{event.title} · {event.start}–{event.end}</span></li>)}</ul> : <p role="status">{visibleEvent?.phase === 'end' ? `${visibleEvent.title} завершён в ${visibleEvent.end}. Можно возвращаться к работе.` : `${current?.title || visibleEvent?.title} · ${current?.start || visibleEvent?.start}–${current?.end || visibleEvent?.end}`}</p>}
    {(current || visibleEvent?.phase === 'start') && <div className="bk-countdown" aria-live="off"><strong>{breakCountdown(current?.endAt || visibleEvent!.endAt, now)}</strong><span>до окончания перерыва</span></div>}
    {soundProblem && <p className="bk-audio-warning" role="status">{soundProblem}</p>}
    {desktopProblem && <p className="bk-audio-warning">{desktopProblem}</p>}
    <div className="bk-notice-actions">{data?.preferences.enabled && !soundReady && <button type="button" className="button secondary" onClick={() => void enableSound().catch(() => {})}><Volume2 size={15}/>Включить звук</button>}<button type="button" className="bk-settings-link" onClick={() => setOpen(true)}><Settings2 size={14}/>Настройки</button></div>
  </aside> : null;

  return <>
    <button type="button" className={`bk-trigger ${current ? 'bk-trigger-active' : ''}`} disabled={!data && !loadError} onClick={() => { if (data) setOpen(true); else void refresh(true); }} aria-label={current ? `Перерывы: сейчас ${current.start}–${current.end}` : 'Перерывы и звуки уведомлений'} title={loadError || (current ? `Перерыв до ${current.end}` : next ? `Следующее напоминание: ${next.time}, UTC+5` : 'Расписание и звуки перерывов')}><Clock3 size={18}/><span className="bk-trigger-label">{!data && loadError ? 'Повторить' : current ? `До ${current.end}` : 'Перерывы'}</span>{current && <span className="bk-status-dot" aria-hidden="true"/>}</button>
    {loadError && <span className="bk-screen-reader" role="status">{loadError}</span>}
    {card && typeof document !== 'undefined' && createPortal(card, document.body)}
    {open && data && <BreakSettings data={data} user={user} onClose={() => setOpen(false)} onUpdated={() => refresh(true)} onPreview={playSound} onEnableSound={enableSound} soundReady={soundReady} onRequestNotifications={requestNotifications} onTestNotification={testNotification} notificationPermission={permission}/>}
  </>;
}

function soundErrorMessage(error: unknown): string {
  return error instanceof Error && !(error instanceof DOMException) && error.message.startsWith('В этом браузере') ? error.message : audioError(error);
}
