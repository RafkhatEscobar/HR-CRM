import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { ApiError, getDb } from './store';
import type { StaffSelection, StaffStatus, StaffStatusData } from './staff-status-types';
import type { User } from './types';

const DEFINITION_PREFIX = 'staff-status:definition:';
const SELECTION_PREFIX = 'staff-status:selection:';
const validId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

function permissions(actor: User) {
  const canManage = actor.role === 'admin' || actor.role === 'manager';
  return { canManage, canSelect: actor.role === 'recruiter', canViewStaff: canManage || actor.role === 'director' };
}

function getValue<T>(db: DatabaseSync, key: string): T | null {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as T : null;
}

function saveValue(db: DatabaseSync, key: string, value: StaffStatus | StaffSelection) {
  db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
}

function definitions(db: DatabaseSync) {
  const rows = db.prepare('SELECT value FROM settings WHERE key GLOB ?').all(DEFINITION_PREFIX + '*') as { value: string }[];
  return rows.map(row => JSON.parse(row.value) as StaffStatus);
}

function readStaffStatus(db: DatabaseSync, actor: User): StaffStatusData {
  const access = permissions(actor);
  const mine = access.canSelect ? getValue<StaffSelection>(db, SELECTION_PREFIX + actor.id) : null;
  const staffRows = access.canViewStaff ? db.prepare(`SELECT u.id,u.name,s.value AS selection FROM users u
    LEFT JOIN settings s ON s.key=? || u.id WHERE u.role='recruiter' AND u.active=1 AND u.deleted_at IS NULL`).all(SELECTION_PREFIX) as { id: string; name: string; selection: string | null }[] : [];
  const statuses = definitions(db).filter(status => access.canViewStaff || status.active || status.id === mine?.statusId)
    .sort((left, right) => Number(right.active) - Number(left.active) || left.name.localeCompare(right.name, 'ru'));
  const staff = staffRows.map(({ id, name, selection }) => {
    const selected = selection ? JSON.parse(selection) as StaffSelection : null;
    return { id, name, statusId: selected?.statusId ?? null, updatedAt: selected?.updatedAt ?? null };
  }).sort((left, right) => left.name.localeCompare(right.name, 'ru'));
  return { ...access, statuses, mine, staff };
}

export function staffStatusData(actor: User): StaffStatusData {
  return readStaffStatus(getDb(), actor);
}

function selectStatus(db: DatabaseSync, actor: User, statusId: unknown) {
  if (!permissions(actor).canSelect) throw new ApiError('Выбирать рабочий статус может рекрутер', 403);
  const key = SELECTION_PREFIX + actor.id;
  if (statusId === null) {
    db.prepare('DELETE FROM settings WHERE key=?').run(key);
    return;
  }
  if (!validId(statusId)) throw new ApiError('Выберите рабочий статус');
  const current = getValue<StaffSelection>(db, key);
  if (current?.statusId === statusId) return;
  const status = getValue<StaffStatus>(db, DEFINITION_PREFIX + statusId);
  if (!status?.active) throw new ApiError('Этот статус больше недоступен. Выберите другой.', 409);
  saveValue(db, key, { statusId, updatedAt: new Date().toISOString() });
}

function editStatus(db: DatabaseSync, actor: User, action: 'save' | 'archive' | 'restore', input: Record<string, unknown>) {
  if (!permissions(actor).canManage) throw new ApiError('Управление статусами доступно администратору и руководителю отдела рекрутинга', 403);
  const id = input.id;
  const isNew = action === 'save' && (id === undefined || id === '');
  if (!isNew && !validId(id)) throw new ApiError('Выберите рабочий статус');
  const key = DEFINITION_PREFIX + (isNew ? randomUUID() : id);
  const current = isNew ? null : getValue<StaffStatus>(db, key);
  if (!isNew && !current) throw new ApiError('Статус не найден', 404);
  if (current ? input.version !== current.version : input.version !== undefined && input.version !== 0) {
    throw new ApiError('Статус уже изменён. Обновите список.', 409);
  }
  if (action !== 'save' && current) {
    const active = action === 'restore';
    if (current.active !== active) saveValue(db, key, { ...current, active, version: current.version + 1 });
    return;
  }
  const name = typeof input.name === 'string' ? input.name.trim().normalize('NFC') : '';
  const color = typeof input.color === 'string' ? input.color.trim().toLowerCase() : '';
  if (!name || name.length > 60 || /[\p{Cc}\u2028\u2029]/u.test(name)) throw new ApiError('Укажите название статуса до 60 символов');
  if (!/^#[0-9a-f]{6}$/.test(color)) throw new ApiError('Выберите цвет статуса в формате #RRGGBB');
  if (definitions(db).some(status => status.id !== current?.id && status.name.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'))) {
    throw new ApiError('Статус с таким названием уже существует', 409);
  }
  saveValue(db, key, { id: key.slice(DEFINITION_PREFIX.length), name, color, active: current?.active ?? true, version: (current?.version ?? 0) + 1 });
}

export function changeStaffStatus(actor: User, input: Record<string, unknown>): StaffStatusData {
  const action = input.action;
  if (action !== 'select' && action !== 'save' && action !== 'archive' && action !== 'restore') throw new ApiError('Неизвестное действие');
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    if (action === 'select') selectStatus(db, actor, input.statusId);
    else editStatus(db, actor, action, input);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return readStaffStatus(db, actor);
}
