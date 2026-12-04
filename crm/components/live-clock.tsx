'use client';

import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';

const timeZone = 'Asia/Qyzylorda';
const dateFormat = new Intl.DateTimeFormat('ru-RU', { timeZone, day: 'numeric', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('ru-RU', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export function formatHeaderClock(value: Date) {
  return { date: dateFormat.format(value), time: timeFormat.format(value) };
}

export default function LiveClock() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    let timer: number;
    const update = () => {
      window.clearTimeout(timer);
      setNow(new Date());
      timer = window.setTimeout(update, 1000 - Date.now() % 1000);
    };
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
    };
  }, []);

  const label = now ? formatHeaderClock(now) : null;
  return <div className="hr-live-clock" title="Время Казахстана · UTC+5">
    <CalendarDays size={15} aria-hidden="true" />
    <time dateTime={now?.toISOString()} aria-live="off">
      <span className="hr-clock-date">{label?.date || 'Дата и время'}</span>
      <span className="hr-clock-time">{label?.time || '—:—:—'}<small>UTC+5</small></span>
    </time>
  </div>;
}
