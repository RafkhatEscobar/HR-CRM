import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { ApiError, dictionaries, getCandidate, getDb } from './store';
import { TEAM_SCREENS, type TeamActivityData, type TeamActivityGroup, type TeamActivityPerson, type TeamScreen, type TeamView } from './team-activity-types';
import type { Role, User } from './types';

const DAY_PREFIX = 'team-activity:day:';
const VIEW_PREFIX = 'team-activity:view:';
const FIRST_OBSERVATION = 'team-activity:first-observation';
const LIVE_TTL_MS = 45_000;
const DEVICE_TTL_MS = 86_400_000;
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit' });
const screens = new Set<string>(TEAM_SCREENS);
const inputFields = new Set(['deviceId', 'view', 'viewId', 'sequence']);
const viewFields = new Set(['screen', 'candidateId', 'city', 'direction', 'company']);
const idPattern = /^[a-z0-9_-]{1,100}$/i;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

type DeviceActivity = {
  userId: string; view: TeamView | null; updatedAt: number; lastSeen: number | null; sequence: number | null;
};
type ActivityState = { devices: Map<string, DeviceActivity>; pruneAt: number; clearedDay: string };
const globalActivity = globalThis as typeof globalThis & { hrTeamActivity?: ActivityState };
const activity = globalActivity.hrTeamActivity ??= { devices: new Map(), pruneAt: 0, clearedDay: '' };

function shiftDay(day: string, offset: number) {
  const noon = new Date(`${day}T12:00:00Z`);
  noon.setUTCDate(noon.getUTCDate() + offset);
  return noon.toISOString().slice(0, 10);
}

function pruneDevices(now: number) {
  if (now < activity.pruneAt) return;
  activity.pruneAt = now + 60_000;
  for (const [key, device] of activity.devices) {
    if (device.updatedAt <= now - DEVICE_TTL_MS) activity.devices.delete(key);
  }
}

function clearOldHistory(db: DatabaseSync, today: string, now: number) {
  if (activity.clearedDay === today) return;
  db.prepare('DELETE FROM settings WHERE key >= ? AND key < ?').run(DAY_PREFIX, `${DAY_PREFIX}${shiftDay(today, -1)}:`);
  // Keep deduplication IDs through the seven-day lifetime of an authenticated session.
  db.prepare('DELETE FROM settings WHERE key GLOB ? AND value < ?').run(`${VIEW_PREFIX}*`, shiftDay(today, -8));
  db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)').run(FIRST_OBSERVATION, new Date(now).toISOString());
  activity.clearedDay = today;
}

function validView(actor: User, value: unknown): {view: TeamView | null; countable: boolean} {
  if (value === null) return { view: null, countable: false };
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError('Укажите раздел CRM');
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => !viewFields.has(key))) throw new ApiError('Недопустимые данные активности');
  if (typeof input.screen !== 'string' || !screens.has(input.screen)) throw new ApiError('Неизвестный раздел CRM');
  const screen = input.screen as TeamScreen;
  for (const key of ['city', 'direction', 'company'] as const) {
    if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key].length > 300)) throw new ApiError('Проверьте параметры раздела');
  }
  const candidateId = input.candidateId;
  let dimensions = input;
  if (candidateId !== undefined) {
    if (screen !== 'candidate' || typeof candidateId !== 'string' || !candidateId || candidateId.length > 120 || /[\p{Cc}]/u.test(candidateId)) throw new ApiError('Некорректный идентификатор карточки');
    const candidate = getCandidate(actor, candidateId);
    if (candidate.deletedAt) throw new ApiError('Карточка недоступна', 404);
    dimensions = { city: candidate.city, direction: candidate.direction, company: candidate.company };
  }
  const view: TeamView = { screen };
  if (dimensions.city || dimensions.direction || dimensions.company) {
    const dict = dictionaries();
    for (const [field, values] of [['city', dict.cities], ['direction', dict.directions], ['company', dict.companies]] as const) {
      const selected = dimensions[field];
      if (typeof selected === 'string' && selected) {
        if (values.includes(selected)) view[field] = selected;
        else if (candidateId === undefined) throw new ApiError('Выберите параметры раздела из справочников');
      }
    }
  }
  return { view, countable: screen === 'candidate' && candidateId !== undefined || screen === 'vacancies' && Boolean(view.city || view.direction) };
}

function recordView(db: DatabaseSync, actor: User, view: TeamView, id: string, today: string) {
  const dedupeKey = VIEW_PREFIX + actor.id + ':' + id.toLowerCase();
  if (db.prepare('SELECT 1 FROM settings WHERE key=?').get(dedupeKey)) return;
  const group = { staffId: actor.id, screen: view.screen, city: view.city || '', direction: view.direction || '', company: view.company || '', count: 1 };
  const scope = createHash('sha256').update(JSON.stringify([group.screen, group.city, group.direction, group.company])).digest('hex');
  const key = `${DAY_PREFIX}${today}:${actor.id}:${scope}`;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)').run(dedupeKey, today).changes) {
      db.prepare(`INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET
        value=json_set(settings.value,'$.count',json_extract(settings.value,'$.count')+1)`).run(key, JSON.stringify(group));
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function recordTeamActivity(actor: User, input: Record<string, unknown>, now = Date.now()) {
  if (Object.keys(input).some(key => !inputFields.has(key))) throw new ApiError('Недопустимые данные активности');
  const { deviceId, viewId, sequence } = input;
  if (typeof deviceId !== 'string' || !idPattern.test(deviceId)) throw new ApiError('Некорректный идентификатор вкладки');
  if (viewId !== undefined && (typeof viewId !== 'string' || !uuidPattern.test(viewId))) throw new ApiError('Некорректный идентификатор просмотра');
  if (sequence !== undefined && (typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 0)) throw new ApiError('Некорректный номер обновления');
  const { view, countable } = validView(actor, input.view);
  pruneDevices(now);
  const deviceKey = actor.id + ':' + deviceId;
  const previous = activity.devices.get(deviceKey);
  if (view) {
    const today = dateFormatter.format(now);
    const db = getDb();
    clearOldHistory(db, today, now);
    if (countable && typeof viewId === 'string') recordView(db, actor, view, viewId, today);
  }
  if (typeof sequence === 'number' && previous?.sequence != null && sequence <= previous.sequence) return;
  activity.devices.set(deviceKey, {
    userId: actor.id, view, updatedAt: now, lastSeen: view ? now : previous?.lastSeen ?? null, sequence: typeof sequence === 'number' ? sequence : null,
  });
}

export function teamActivityData(actor: User, now = Date.now()): TeamActivityData {
  if (actor.role !== 'admin' && actor.role !== 'manager' && actor.role !== 'director') throw new ApiError('Активность команды доступна руководителям', 403);
  pruneDevices(now);
  const db = getDb();
  const today = dateFormatter.format(now), yesterday = shiftDay(today, -1);
  const first = db.prepare('SELECT value FROM settings WHERE key=?').get(FIRST_OBSERVATION) as { value: string } | undefined;
  const active = new Map<string, DeviceActivity>();
  const lastSeen = new Map<string, number>();
  for (const device of activity.devices.values()) {
    if (device.lastSeen !== null && device.lastSeen > now - DEVICE_TTL_MS) lastSeen.set(device.userId, Math.max(device.lastSeen, lastSeen.get(device.userId) ?? 0));
    if (device.view && device.updatedAt > now - LIVE_TTL_MS && device.updatedAt > (active.get(device.userId)?.updatedAt ?? 0)) active.set(device.userId, device);
  }
  const users = db.prepare('SELECT id,name,role FROM users WHERE active=1 AND deleted_at IS NULL').all() as Pick<TeamActivityPerson, 'id' | 'name' | 'role'>[];
  const staff = users.map(user => {
    const seenAt = lastSeen.get(user.id);
    return { ...user, current: active.get(user.id)?.view ?? null, lastSeen: seenAt === undefined ? null : new Date(seenAt).toISOString() };
  }).sort((left, right) => left.name.localeCompare(right.name, 'ru'));
  const groupQuery = db.prepare(`SELECT s.value,u.name AS staffName,u.role AS staffRole FROM settings s
    JOIN users u ON u.id=json_extract(s.value,'$.staffId') WHERE s.key GLOB ?`);
  const days = [today, yesterday].map(date => {
    const rows = groupQuery.all(`${DAY_PREFIX}${date}:*`) as { value: string; staffName: string; staffRole: Role }[];
    const groups = rows.map(({ value, staffName, staffRole }) => ({ ...JSON.parse(value), staffName, staffRole }) as TeamActivityGroup);
    return { date, total: groups.reduce((total, group) => total + group.count, 0), groups };
  });
  return { today, yesterday, trackedFrom: first?.value ?? null, staff, days };
}
