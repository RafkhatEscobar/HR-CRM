import { nextBreakEvent, type BreakSchedule } from './break-types';

type ScheduleListener = (userId?: string) => void;
const state = globalThis as typeof globalThis & { hrBreakScheduleListeners?: Set<ScheduleListener> };
const listeners = state.hrBreakScheduleListeners ??= new Set();
const HEARTBEAT_MS = 20_000;
const encoder = new TextEncoder();

export function notifyBreakScheduleChanged(userId?: string): void {
  for (const listener of listeners) listener(userId);
}

export function breakEventStream(signal: AbortSignal, userId: string, readSchedule: () => BreakSchedule | null) {
  let cancel: (() => void) | undefined;
  let flush: (() => void) | undefined;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let stopped = false;
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let wake: ReturnType<typeof setTimeout> | undefined;
      let wakeAt: number | null = null;
      let scheduleVersion = '';
      let pendingTime = '';

      function dispose(close: boolean) {
        if (stopped) return;
        stopped = true;
        clearInterval(heartbeat);
        clearTimeout(wake);
        listeners.delete(changed);
        signal.removeEventListener('abort', aborted);
        if (close) controller.close();
      }

      function aborted() { dispose(true); }
      function changed(target?: string) { if (!target || target === userId) refresh('changed'); }

      flush = () => {
        if (stopped || !pendingTime || (controller.desiredSize ?? 0) <= 0) return;
        const message = pendingTime;
        pendingTime = '';
        controller.enqueue(encoder.encode(message));
      };

      function refresh(reason: 'initial' | 'changed' | 'heartbeat' | 'due') {
        if (stopped) return;
        try {
          const schedule = readSchedule();
          if (!schedule) { dispose(true); return; }
          const now = Date.now();
          const version = `${schedule.version}:${schedule.updatedAt}`;
          const due = wakeAt !== null && wakeAt <= now;
          const sendTime = reason === 'initial' || due || version !== scheduleVersion;
          scheduleVersion = version;
          if (sendTime) {
            pendingTime = `${reason === 'initial' ? 'retry: 3000\n' : ''}data: ${JSON.stringify({ now })}\n\n`;
            flush?.();
          } else if (reason === 'heartbeat' && !pendingTime && (controller.desiredSize ?? 0) > 0) controller.enqueue(encoder.encode(': heartbeat\n\n'));
          clearTimeout(wake);
          wakeAt = nextBreakEvent(schedule, now)?.at ?? null;
          if (wakeAt !== null) wake = setTimeout(() => refresh('due'), Math.max(0, wakeAt - Date.now()));
        } catch (error) {
          console.error('[hr-break-stream]', error);
          dispose(true);
        }
      }

      cancel = () => dispose(false);
      if (signal.aborted) { aborted(); return; }
      listeners.add(changed);
      signal.addEventListener('abort', aborted, { once: true });
      heartbeat = setInterval(() => refresh('heartbeat'), HEARTBEAT_MS);
      refresh('initial');
    },
    pull() { flush?.(); },
    cancel() { cancel?.(); },
  });
}
