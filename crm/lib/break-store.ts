import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { notifyBreakScheduleChanged } from './break-stream';
import { ApiError, getDb } from './store';
import type { User } from './types';
import { activeBreaksAt, breakEventsOnDate, nextBreakEvent, type BreakAudio, type BreakEvent, type BreakPreferences, type BreakSchedule, type BreakScheduleAdminState, type BreakSlot, type BreakSound, type BreakState } from './break-types';

const AUDIO_LIMIT = 24 * 1024 * 1024;
const DUE_WINDOW_MS = 120_000;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
type AudioRow = { id: string; owner_id: string; name: string; mime: string; size: number; created_at: string };
type PreferenceRow = { sound: string | null; enabled: number; volume: number };
type RecruiterScheduleOverride = { revision: number; slots: BreakSlot[] | null; updatedAt: string };
const overridePrefix = 'recruiter-schedule:';
const defaultSound: BreakSound = { kind: 'builtin', key: 'chime' };
const initialized = new WeakSet<ReturnType<typeof getDb>>();
const defaultSchedule: BreakSchedule = { timeZone: 'Asia/Qyzylorda', version: 1, updatedAt: new Date(0).toISOString(), slots: [
  { id: 'morning', title: 'Утренний перерыв', start: '11:00', end: '11:15', days: [1, 2, 3, 4, 5, 6, 7], enabled: true },
  { id: 'afternoon', title: 'Дневной перерыв', start: '16:00', end: '16:15', days: [1, 2, 3, 4, 5, 6, 7], enabled: true },
] };

export function breakDb() {
  const db = getDb();
  if (initialized.has(db)) return db;
  db.exec(`
    CREATE TABLE IF NOT EXISTS hr_break_config(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS hr_break_preferences(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,sound TEXT,enabled INTEGER NOT NULL DEFAULT 1,volume REAL NOT NULL DEFAULT 0.7,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS hr_break_audio(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS hr_break_deliveries(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,event_id TEXT NOT NULL,claimed_at INTEGER NOT NULL,PRIMARY KEY(user_id,event_id));
    CREATE INDEX IF NOT EXISTS hr_break_delivery_time ON hr_break_deliveries(claimed_at);
  `);
  db.prepare('INSERT OR IGNORE INTO hr_break_config(key,value) VALUES(?,?)').run('schedule', JSON.stringify(defaultSchedule));
  db.prepare('INSERT OR IGNORE INTO hr_break_config(key,value) VALUES(?,?)').run('global-sound', JSON.stringify(defaultSound));
  initialized.add(db);
  return db;
}

function config<T>(key: string): T {
  const row = breakDb().prepare('SELECT value FROM hr_break_config WHERE key=?').get(key) as { value: string };
  return JSON.parse(row.value) as T;
}
function recruiterOverride(userId: string): RecruiterScheduleOverride | null {
  const row = breakDb().prepare('SELECT value FROM hr_break_config WHERE key=?').get(overridePrefix + userId) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as RecruiterScheduleOverride : null;
}
export function effectiveSchedule(actor: User): {schedule: BreakSchedule; scheduleSource: BreakState['scheduleSource']} {
  const team = config<BreakSchedule>('schedule');
  const custom = actor.role === 'recruiter' ? recruiterOverride(actor.id) : null;
  if (custom?.slots) {
    return {schedule: {...team, slots: custom.slots, version: custom.revision, updatedAt: custom.updatedAt}, scheduleSource: 'individual'};
  }
  const updatedAt = custom && custom.updatedAt > team.updatedAt ? custom.updatedAt : team.updatedAt;
  return {schedule: {...team, updatedAt}, scheduleSource: 'team'};
}
function preference(userId: string): BreakPreferences {
  const row = breakDb().prepare('SELECT sound,enabled,volume FROM hr_break_preferences WHERE user_id=?').get(userId) as PreferenceRow | undefined;
  return { sound: row?.sound ? JSON.parse(row.sound) as BreakSound : config<BreakSound>('global-sound'), source: row?.sound ? 'personal' : 'global', enabled: row ? Boolean(row.enabled) : true, volume: row?.volume ?? 0.7 };
}
const audioValue = (row: AudioRow): BreakAudio => ({ id: row.id, ownerId: row.owner_id, name: row.name, mime: row.mime, size: row.size, createdAt: row.created_at });
function soundAudioId(sound: BreakSound): string | null { return sound.kind === 'upload' ? sound.id : null; }
function canReadAudio(actor: User, audio: AudioRow): boolean {
  return actor.role === 'admin' || audio.owner_id === actor.id || soundAudioId(config<BreakSound>('global-sound')) === audio.id || soundAudioId(preference(actor.id).sound) === audio.id;
}
function audioRow(id: unknown): AudioRow {
  if (typeof id !== 'string' || !UUID.test(id)) throw new ApiError('Аудиозапись не найдена', 404);
  const row = breakDb().prepare('SELECT * FROM hr_break_audio WHERE id=?').get(id) as AudioRow | undefined;
  if (!row) throw new ApiError('Аудиозапись не найдена', 404);
  return row;
}
function parseSound(actor: User, value: unknown): BreakSound {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError('Выберите звук уведомления');
  const sound = value as Record<string, unknown>;
  if (sound.kind === 'builtin' && ['soft', 'chime', 'bell'].includes(String(sound.key))) return { kind: 'builtin', key: sound.key as 'soft' | 'chime' | 'bell' };
  if (sound.kind === 'upload') {
    const row = audioRow(sound.id);
    if (!canReadAudio(actor, row)) throw new ApiError('Нет доступа к этой аудиозаписи', 403);
    return { kind: 'upload', id: row.id };
  }
  throw new ApiError('Выберите доступный звук уведомления');
}
function manager(actor: User) { if (!['admin', 'director', 'manager'].includes(actor.role)) throw new ApiError('Расписание меняет руководитель отдела рекрутинга, директор или администратор', 403); }
function admin(actor: User) { if (actor.role !== 'admin') throw new ApiError('Настройка звуков других сотрудников доступна администратору', 403); }
function userExists(id: unknown): string {
  if (typeof id !== 'string' || id.length > 100 || !breakDb().prepare('SELECT id FROM users WHERE id=? AND active=1 AND deleted_at IS NULL').get(id)) throw new ApiError('Выберите действующего сотрудника');
  return id;
}
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
function validSlots(input: unknown): BreakSlot[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 6) throw new ApiError('Укажите от 1 до 6 перерывов');
  const ids = new Set<string>();
  const slots = input.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError('Проверьте расписание перерывов');
    const item = value as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id : '';
    if (!/^[A-Za-z0-9_-]{1,50}$/.test(id) || ids.has(id)) throw new ApiError('У каждого перерыва должен быть уникальный идентификатор');
    ids.add(id);
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title || title.length > 80) throw new ApiError('Название перерыва: от 1 до 80 символов');
    if (typeof item.start !== 'string' || typeof item.end !== 'string' || !timePattern.test(item.start) || !timePattern.test(item.end) || item.end <= item.start) throw new ApiError('Конец перерыва должен быть позже начала в пределах одного дня');
    if (typeof item.enabled !== 'boolean' || !Array.isArray(item.days) || !item.days.length || item.days.some(day => !Number.isInteger(day) || day < 1 || day > 7) || new Set(item.days).size !== item.days.length) throw new ApiError('Выберите дни недели для каждого перерыва');
    return { id, title, start: item.start, end: item.end, days: [...item.days].sort((a, b) => a - b) as number[], enabled: item.enabled };
  });
  for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
    const a = slots[i], b = slots[j];
    if (a.enabled && b.enabled && a.days.some(day => b.days.includes(day)) && a.start < b.end && b.start < a.end) throw new ApiError('Перерывы в один день не должны пересекаться');
  }
  return slots;
}

export function recruiterBreakSchedules(actor: User, now = Date.now()): BreakScheduleAdminState {
  manager(actor);
  const db = breakDb();
  const rows = db.prepare(`SELECT u.id, u.name, c.value FROM users u
    LEFT JOIN hr_break_config c ON c.key = ? || u.id
    WHERE u.role='recruiter' AND u.active=1 AND u.deleted_at IS NULL ORDER BY u.name`).all(overridePrefix) as {id: string; name: string; value: string | null}[];
  const recruiters = rows.map(row => {
    const override = row.value ? JSON.parse(row.value) as RecruiterScheduleOverride : null;
    return {userId: row.id, name: row.name, revision: override?.revision ?? 0, customSlots: override?.slots ?? null};
  }).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return {serverNow: now, canEdit: actor.role !== 'director', teamSchedule: config<BreakSchedule>('schedule'), recruiters};
}

export function updateRecruiterBreakSchedule(actor: User, input: Record<string, unknown>, now = Date.now()): BreakScheduleAdminState {
  if (actor.role !== 'admin' && actor.role !== 'manager') throw new ApiError('Индивидуальное расписание меняет администратор или руководитель отдела рекрутинга', 403);
  const {userId, revision, teamVersion} = input;
  if (typeof userId !== 'string' || !userId || userId.length > 100) throw new ApiError('Выберите действующего рекрутера');
  const slots = input.slots === null ? null : validSlots(input.slots);
  const db = breakDb();
  let changed = false;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare("SELECT 1 FROM users WHERE id=? AND role='recruiter' AND active=1 AND deleted_at IS NULL").get(userId)) {
      throw new ApiError('Рекрутер недоступен для настройки расписания', 404);
    }
    const previous = recruiterOverride(userId);
    const previousRevision = previous?.revision ?? 0;
    if (revision !== previousRevision || (slots && !previous?.slots && teamVersion !== config<BreakSchedule>('schedule').version)) {
      throw new ApiError('Расписание изменилось. Загрузите актуальные данные перед сохранением.', 409);
    }
    if (slots || previous?.slots) {
      const next: RecruiterScheduleOverride = {revision: previousRevision + 1, slots, updatedAt: new Date(now).toISOString()};
      db.prepare('INSERT INTO hr_break_config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
        .run(overridePrefix + userId, JSON.stringify(next));
      changed = true;
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  if (changed) notifyBreakScheduleChanged(userId);
  return recruiterBreakSchedules(actor, now);
}

export function breakState(actor: User, now = Date.now()): BreakState {
  const db = breakDb(), {schedule, scheduleSource} = effectiveSchedule(actor), prefs = preference(actor.id);
  const globalAudio = soundAudioId(config<BreakSound>('global-sound')) || '';
  const rows = (actor.role === 'admin' ? db.prepare('SELECT * FROM hr_break_audio ORDER BY created_at DESC').all()
    : db.prepare('SELECT * FROM hr_break_audio WHERE owner_id=? OR id=? OR id=? ORDER BY created_at DESC').all(actor.id, globalAudio, soundAudioId(prefs.sound) || '')) as AudioRow[];
  const todayEvents = breakEventsOnDate(schedule, now);
  const recentEvents = [...breakEventsOnDate(schedule, now - 86400000), ...todayEvents];
  const claimed = new Set((db.prepare('SELECT event_id FROM hr_break_deliveries WHERE user_id=? AND claimed_at>=?').all(actor.id, now - 86400000) as { event_id: string }[]).map(row => row.event_id));
  return { serverNow: now, userId: actor.id, schedule, scheduleSource, globalSound: config<BreakSound>('global-sound'), preferences: prefs, canManageSchedule: ['admin', 'director', 'manager'].includes(actor.role), canManageSounds: actor.role === 'admin',
    audio: rows.map(audioValue),
    users: actor.role === 'admin' ? (db.prepare('SELECT id,name,active FROM users WHERE active=1 AND deleted_at IS NULL ORDER BY name').all() as { id: string; name: string; active: number }[]).map(row => { const setting = preference(row.id); return { id: row.id, name: row.name, active: Boolean(row.active), sound: setting.sound, source: setting.source }; }) : [],
    todayEvents, due: recentEvents.filter(event => isDue(event, schedule, now) && !claimed.has(event.id)),
    current: activeBreaksAt(schedule, now), next: nextBreakEvent(schedule, now) };
}

function isDue(event: BreakEvent, schedule: BreakSchedule, now: number) {
  return event.at <= now && now - event.at <= DUE_WINDOW_MS && event.at >= Date.parse(schedule.updatedAt);
}

function claimDelivery(actor: User, eventId: string, now: number) {
  const db = breakDb();
  db.prepare('DELETE FROM hr_break_deliveries WHERE claimed_at<?').run(now - 60 * 86400000);
  return Boolean(db.prepare('INSERT OR IGNORE INTO hr_break_deliveries(user_id,event_id,claimed_at) VALUES(?,?,?)').run(actor.id, eventId, now).changes);
}

function currentDueEvents(actor: User, now: number) {
  const {schedule} = effectiveSchedule(actor);
  return [...breakEventsOnDate(schedule, now - 86400000), ...breakEventsOnDate(schedule, now)].filter(event => isDue(event, schedule, now));
}

export function claimDesktopBreak(actor: User, eventId: unknown, now = Date.now()): BreakEvent | null {
  if (typeof eventId !== 'string' || eventId.length > 180) throw new ApiError('Некорректное уведомление о перерыве');
  const event = currentDueEvents(actor, now).find(item => item.id === eventId);
  if (!event) throw new ApiError('Это уведомление уже неактуально', 409);
  return claimDelivery(actor, `desktop:${event.id}`, now) ? event : null;
}

export function claimNextDesktopBreakStart(actor: User, now = Date.now()): BreakEvent | null {
  for (const event of currentDueEvents(actor, now)) {
    if (event.phase === 'start' && claimDelivery(actor, `desktop:${event.id}`, now)) return event;
  }
  return null;
}

export function updateBreaks(actor: User, input: Record<string, unknown>, now = Date.now()): BreakState | { event: BreakEvent | null } {
  const db = breakDb();
  if (input.action === 'claim') {
    if (typeof input.eventId !== 'string' || input.eventId.length > 180) throw new ApiError('Некорректное уведомление о перерыве');
    const event = currentDueEvents(actor, now).find(item => item.id === input.eventId);
    if (!event) throw new ApiError('Это уведомление уже неактуально', 409);
    return { event: claimDelivery(actor, event.id, now) ? event : null };
  }
  if (input.action === 'schedule') {
    manager(actor);
    const slots = validSlots(input.slots);
    db.exec('BEGIN IMMEDIATE');
    try {
      const previous = config<BreakSchedule>('schedule');
      if (input.version !== previous.version) throw new ApiError('Расписание уже изменено. Обновите страницу и повторите.', 409);
      const schedule: BreakSchedule = { timeZone: 'Asia/Qyzylorda', slots, version: previous.version + 1, updatedAt: new Date(now).toISOString() };
      db.prepare('UPDATE hr_break_config SET value=? WHERE key=?').run(JSON.stringify(schedule), 'schedule');
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    notifyBreakScheduleChanged();
  } else if (input.action === 'personal-sound') {
    const current = preference(actor.id);
    const existing = db.prepare('SELECT sound FROM hr_break_preferences WHERE user_id=?').get(actor.id) as { sound: string | null } | undefined;
    const sound = input.sound === undefined ? existing?.sound ?? null : input.sound === null ? null : JSON.stringify(parseSound(actor, input.sound));
    if (input.enabled !== undefined && typeof input.enabled !== 'boolean') throw new ApiError('Проверьте настройку звука');
    if (input.volume !== undefined && (typeof input.volume !== 'number' || !Number.isFinite(input.volume) || input.volume < 0 || input.volume > 1)) throw new ApiError('Громкость должна быть от 0 до 100%');
    db.prepare('INSERT INTO hr_break_preferences(user_id,sound,enabled,volume,updated_by,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET sound=excluded.sound,enabled=excluded.enabled,volume=excluded.volume,updated_by=excluded.updated_by,updated_at=excluded.updated_at')
      .run(actor.id, sound, input.enabled === undefined ? Number(current.enabled) : Number(input.enabled), input.volume === undefined ? current.volume : input.volume, actor.id, new Date(now).toISOString());
  } else if (input.action === 'admin-all-sound') {
    admin(actor); const sound = parseSound(actor, input.sound);
    db.exec('BEGIN IMMEDIATE');
    try { db.prepare('UPDATE hr_break_config SET value=? WHERE key=?').run(JSON.stringify(sound), 'global-sound'); db.prepare('UPDATE hr_break_preferences SET sound=NULL,updated_by=?,updated_at=?').run(actor.id, new Date(now).toISOString()); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  } else if (input.action === 'admin-user-sound') {
    admin(actor); const target = userExists(input.userId), previous = preference(target);
    const sound = input.sound === null ? null : JSON.stringify(parseSound(actor, input.sound));
    db.prepare('INSERT INTO hr_break_preferences(user_id,sound,enabled,volume,updated_by,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET sound=excluded.sound,updated_by=excluded.updated_by,updated_at=excluded.updated_at')
      .run(target, sound, Number(previous.enabled), previous.volume, actor.id, new Date(now).toISOString());
  } else throw new ApiError('Неизвестное действие с перерывами');
  return breakState(actor, now);
}

function storageDirectory(): string {
  const database = process.env.HR_DB_PATH ? path.resolve(process.env.HR_DB_PATH) : path.resolve('data/hr.sqlite');
  const parent = fs.realpathSync(path.dirname(database)), folder = path.join(parent, 'break-audio');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (fs.lstatSync(folder).isSymbolicLink() || !fs.statSync(folder).isDirectory()) throw new ApiError('Каталог аудио недоступен', 500);
  return folder;
}
export function audioMime(bytes: Buffer): string {
  const head = bytes.subarray(0, 40), ascii = head.toString('latin1');
  if (['RIFF', 'RF64'].includes(ascii.slice(0, 4)) && ascii.slice(8, 12) === 'WAVE') return 'audio/wav';
  if (ascii.startsWith('fLaC')) return 'audio/flac';
  if (ascii.startsWith('OggS')) return 'audio/ogg';
  if (ascii.startsWith('ID3')) return 'audio/mpeg';
  if (head[0] === 255 && (head[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (head[0] === 255 && (head[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (ascii.slice(4, 8) === 'ftyp') return 'audio/mp4';
  if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'audio/webm';
  if (ascii.startsWith('FORM') && ['AIFF', 'AIFC'].includes(ascii.slice(8, 12))) return 'audio/aiff';
  if (ascii.startsWith('#!AMR')) return 'audio/amr';
  if (head.subarray(0, 16).equals(Buffer.from([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0, 0xaa, 0, 0x62, 0xce, 0x6c]))) return 'audio/x-ms-wma';
  if (ascii.startsWith('caff')) return 'audio/x-caf';
  if (ascii.startsWith('MThd')) return 'audio/midi';
  if (ascii.startsWith('.snd')) return 'audio/basic';
  if (ascii.startsWith('MAC ')) return 'audio/x-ape';
  throw new ApiError('Не удалось распознать аудиозапись. Выберите аудиофайл, например MP3, WAV, OGG, M4A или FLAC.');
}
export function storeBreakAudio(actor: User, name: string, bytes: Buffer): BreakAudio {
  if (!bytes.length || bytes.length > AUDIO_LIMIT) throw new ApiError('Выберите аудиозапись до 24 МБ', 413);
  const db = breakDb(), mime = audioMime(bytes), id = randomUUID(), folder = storageDirectory(), filename = path.join(folder, id + '.audio');
  const safeName = path.basename(name).replace(/[\\/\x00-\x1f\x7f]/g, '_').slice(0, 180).trim() || 'Аудиозапись';
  const audio: BreakAudio = { id, ownerId: actor.id, name: safeName, mime, size: bytes.length, createdAt: new Date().toISOString() };
  fs.writeFileSync(filename, bytes, { flag: 'wx', mode: 0o600 });
  try { db.prepare('INSERT INTO hr_break_audio(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)').run(id, actor.id, audio.name, mime, bytes.length, audio.createdAt); }
  catch (error) { fs.unlinkSync(filename); throw error; }
  return audio;
}
export function readBreakAudio(actor: User, id: string, metadataOnly = false): BreakAudio & { bytes?: Buffer } {
  const { audio, file } = breakAudioFile(actor, id);
  return { ...audio, ...(metadataOnly ? {} : { bytes: fs.readFileSync(file) }) };
}
export function breakAudioFile(actor: User, id: string): { audio: BreakAudio; file: string } {
  const row = audioRow(id);
  if (!canReadAudio(actor, row)) throw new ApiError('Аудиозапись не найдена', 404);
  const file = path.join(storageDirectory(), row.id + '.audio');
  if (!fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink() || !fs.statSync(file).isFile() || fs.statSync(file).size !== row.size) throw new ApiError('Аудиозапись не найдена', 404);
  return { audio: audioValue(row), file };
}
