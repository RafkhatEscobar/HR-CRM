'use client';

import {useEffect, useRef} from 'react';
import {appPath} from '@/lib/base-path';
import {clientUuid} from '@/lib/client-uuid';
import type {TeamViewInput} from '@/lib/team-activity-types';

export type TeamView = TeamViewInput;

const HEARTBEAT_MS = 15_000;
const IDLE_MS = 120_000;
const API = appPath('/api/team-activity');

function viewPayload(view: TeamView | null): TeamView | null {
  if (!view) return null;
  if (view.screen === 'candidate') {
    return view.candidateId ? {screen: 'candidate', candidateId: view.candidateId} : {screen: 'candidate'};
  }
  const {screen, city, direction, company} = view;
  return {screen, ...(city ? {city} : {}), ...(direction ? {direction} : {}), ...(company ? {company} : {})};
}

function countsView(view: TeamView): boolean {
  return (view.screen === 'candidate' && Boolean(view.candidateId)) ||
    (view.screen === 'vacancies' && Boolean(view.city || view.direction));
}

type ViewTracker = {setView: (payload: string) => void};

export function useTeamActivity(userId: string | undefined | null, view: TeamView | null) {
  const tracker = useRef<ViewTracker | null>(null);
  const encoded = JSON.stringify(viewPayload(view));

  useEffect(() => {
    if (!userId) return;
    const deviceId = clientUuid();
    let sequence = 0;
    let payload = 'null';
    let viewKey: string | null = null;
    let viewId: string | undefined;
    let published = false;
    let paused = false;
    let stopped = false;
    let lastInteraction = Date.now();

    function send(view: TeamView | null) {
      const body = JSON.stringify({deviceId, view, ...(view && viewId ? {viewId} : {}), sequence: ++sequence});
      void fetch(API, {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body,
        cache: 'no-store', credentials: 'same-origin', keepalive: view === null,
      }).catch(() => {});
    }

    function clear() {
      if (!published) return;
      published = false;
      send(null);
    }

    function publish(heartbeat = false) {
      if (stopped || paused || document.visibilityState !== 'visible' || Date.now() - lastInteraction >= IDLE_MS || payload === 'null') {
        clear();
        return;
      }
      if (published && viewKey === payload && !heartbeat) return;
      const current = JSON.parse(payload) as TeamView;
      if (viewKey !== payload) {
        viewKey = payload;
        viewId = countsView(current) ? clientUuid() : undefined;
      }
      published = true;
      send(current);
    }

    const currentTracker = {
      setView(next: string) {
        if (payload === next) return;
        payload = next;
        queueMicrotask(() => {
          if (!stopped && payload === next) publish();
        });
      },
    };
    tracker.current = currentTracker;
    const interval = window.setInterval(() => publish(true), HEARTBEAT_MS);
    const visibility = () => publish();
    const pageHide = () => { paused = true; clear(); };
    const pageShow = () => { paused = false; publish(); };
    const active = (event: Event) => {
      if (!event.isTrusted) return;
      const now = Date.now();
      const wasIdle = now - lastInteraction >= IDLE_MS;
      lastInteraction = now;
      if (wasIdle) publish();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pageHide);
    window.addEventListener('pageshow', pageShow);
    window.addEventListener('pointerdown', active);
    window.addEventListener('keydown', active);

    return () => {
      stopped = true;
      if (tracker.current === currentTracker) tracker.current = null;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', pageShow);
      window.removeEventListener('pointerdown', active);
      window.removeEventListener('keydown', active);
      clear();
    };
  }, [userId]);

  useEffect(() => tracker.current?.setView(encoded), [userId, encoded]);
}
