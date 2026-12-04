export type BreakSound = { kind: 'builtin'; key: 'soft' | 'chime' | 'bell' } | { kind: 'upload'; id: string };
export type BreakSlot = { id: string; title: string; start: string; end: string; days: number[]; enabled: boolean };
export type BreakSchedule = { timeZone: 'Asia/Qyzylorda'; slots: BreakSlot[]; version: number; updatedAt: string };
export type RecruiterBreakSchedule = {
  userId: string; name: string; revision: number; customSlots: BreakSlot[] | null;
};
export type BreakScheduleAdminState = {
  serverNow: number; canEdit: boolean; teamSchedule: BreakSchedule; recruiters: RecruiterBreakSchedule[];
};
export type BreakAudio = { id: string; ownerId: string; name: string; mime: string; size: number; createdAt: string };
export type BreakEvent = {
  id: string; breakId: string; title: string; phase: 'start' | 'end';
  date: string; time: string; start: string; end: string; at: number; endAt: number;
};
export type ActiveBreak = { breakId: string; title: string; start: string; end: string; startAt: number; endAt: number };
export type BreakPreferences = { sound: BreakSound; source: 'personal' | 'global'; enabled: boolean; volume: number };
export type BreakUser = { id: string; name: string; active: boolean; sound: BreakSound; source: 'personal' | 'global' };
export type BreakState = {
  serverNow: number; userId: string; schedule: BreakSchedule; scheduleSource: 'team' | 'individual'; globalSound: BreakSound;
  canManageSchedule: boolean; canManageSounds: boolean;
  preferences: BreakPreferences; audio: BreakAudio[]; users: BreakUser[];
  todayEvents: BreakEvent[]; due: BreakEvent[]; current: ActiveBreak[]; next: BreakEvent | null;
};

const BREAK_OFFSET_MS = 5 * 60 * 60 * 1000;
export function breakEventsOnDate(schedule: BreakSchedule, nowMs: number): BreakEvent[] {
  const date = new Date(nowMs + BREAK_OFFSET_MS);
  const day = date.getUTCDay() || 7;
  const label = date.toISOString().slice(0, 10);
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - BREAK_OFFSET_MS;
  const at = (time: string) => midnight + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * 60000;
  return schedule.slots.filter(slot => slot.enabled && slot.days.includes(day)).flatMap(slot => {
    const common = { breakId: slot.id, title: slot.title, date: label, start: slot.start, end: slot.end, endAt: at(slot.end) };
    return (['start', 'end'] as const).map(phase => ({ ...common, phase, time: phase === 'start' ? slot.start : slot.end,
      at: at(phase === 'start' ? slot.start : slot.end), id: `${label}:${slot.id}:${phase}:${phase === 'start' ? slot.start : slot.end}` }));
  }).sort((a, b) => a.at - b.at || a.phase.localeCompare(b.phase));
}

export function activeBreaksAt(schedule: BreakSchedule, nowMs: number): ActiveBreak[] {
  return breakEventsOnDate(schedule, nowMs).filter(event => event.phase === 'start' && event.at <= nowMs && event.endAt > nowMs)
    .map(event => ({ breakId: event.breakId, title: event.title, start: event.start, end: event.end, startAt: event.at, endAt: event.endAt }));
}

export function nextBreakEvent(schedule: BreakSchedule, nowMs: number): BreakEvent | null {
  for (let day = 0; day < 8; day++) {
    const event = breakEventsOnDate(schedule, nowMs + day * 86400000).find(item => item.at > nowMs);
    if (event) return event;
  }
  return null;
}

// GET /api/breaks -> BreakState, no-store, authenticated.
// POST /api/breaks -> BreakState, except claim -> {event: BreakEvent | null}.
// {action:'schedule', version:number, slots:BreakSlot[]} (admin/director/manager)
// GET /api/breaks/schedules -> BreakScheduleAdminState (admin/director/manager).
// POST /api/breaks/schedules -> BreakScheduleAdminState (admin/manager).
// {userId:string, revision:number, teamVersion:number, slots:BreakSlot[]|null} (null restores the team schedule)
// {action:'personal-sound', sound:BreakSound|null, enabled?:boolean, volume?:number}
// {action:'admin-all-sound', sound:BreakSound} (admin; clears personal sound overrides)
// {action:'admin-user-sound', userId:string, sound:BreakSound|null} (admin)
// {action:'claim', eventId:string} (atomic, due events only; duplicate -> null)
// POST /api/breaks/audio multipart file -> {audio:BreakAudio}.
// GET /api/breaks/audio/{id} -> private authorized audio, supports Range.
