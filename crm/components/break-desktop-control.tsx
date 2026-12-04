'use client';

import { useEffect, useState } from 'react';
import { BellRing, LoaderCircle } from 'lucide-react';
import { appPath } from '@/lib/base-path';

const BASE = appPath('/api/breaks/desktop');
type DesktopState = { available: boolean; active: boolean };

async function requestDesktop(path: string, options?: RequestInit): Promise<DesktopState> {
  const response = await fetch(BASE + path, { cache: 'no-store', ...options });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Не удалось изменить фоновые уведомления.');
  return result;
}

export default function BreakDesktopControl() {
  const [state, setState] = useState<DesktopState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void requestDesktop('', { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setState(result);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Не удалось проверить фоновый помощник.');
    });
    return () => controller.abort();
  }, []);

  async function toggle() {
    if (!state?.available || busy) return;
    setBusy(true);
    setError('');
    try {
      if (state.active) {
        await requestDesktop('', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'revoke' }),
        });
        setState({ available: true, active: false });
      } else {
        setState(await requestDesktop('/enable', { method: 'POST' }));
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось изменить фоновые уведомления.');
    } finally {
      setBusy(false);
    }
  }

  if (!state?.available && !error) return null;
  return <>
    {state?.available && <div className="bs-browser-options">
      <div>
        <strong>При закрытой воронке {state.active ? '· включено' : ''}</strong>
        <p>Помощник Windows показывает начало перерыва, пока запущен локальный сервер. После перезапуска Windows или повторного входа в воронку включите его снова.</p>
      </div>
      <button type="button" className="button secondary" disabled={busy} onClick={() => void toggle()}>
        {busy ? <LoaderCircle size={16} className="spin" aria-hidden="true"/> : <BellRing size={16} aria-hidden="true"/>}
        {state.active ? 'Выключить фоновые уведомления' : 'Включить фоновые уведомления'}
      </button>
    </div>}
    {error && <p className="error-message bs-error" role="alert">{error}</p>}
  </>;
}
