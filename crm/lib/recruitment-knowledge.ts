import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { requirePermission } from './access';
import { can } from './access-types';
import { knowledgeSchema } from './knowledge';
import { SCRIPT_STAGES, type BonusRecord, type BonusSummary, type DirectoryRecord, type KnowledgeData, type KnowledgeEntry, type ScriptQuestion, type ScriptRecord, type ScriptStage } from './recruitment-knowledge-model';
import { ApiError, dictionaries, getDb, listCandidates, listUsers, validDate } from './store';
import { candidateStage, type User } from './types';

const RECORD_PREFIX = 'recruitment-knowledge:';
type KnowledgeRow = { key: string; value: string };

function entryFromRow(row: KnowledgeRow): KnowledgeEntry {
  const saved = JSON.parse(row.value);
  return { ...saved.data, id: row.key.slice(RECORD_PREFIX.length), version: saved.version };
}

function knowledgeEntries(db: DatabaseSync) {
  const rows = db.prepare("SELECT key,value FROM settings WHERE key GLOB ? ORDER BY json_extract(value,'$.updatedAt') DESC,key").all(RECORD_PREFIX + '*') as KnowledgeRow[];
  return rows.map(entryFromRow);
}

export function recruitmentKnowledge(): KnowledgeData {
  const db = knowledgeSchema();
  const posts = db.prepare('SELECT title,body FROM hr_posts ORDER BY updated_at DESC').all() as KnowledgeData['posts'];
  const { cities, directions } = dictionaries();
  return { entries: knowledgeEntries(db), posts, references: { cities, directions } };
}

function field(input: Record<string, unknown>, key: string, label: string, max: number, required = false) {
  const value = input[key];
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new ApiError(`Проверьте поле «${label}»`);
  return value.trim();
}

function scriptQuestions(input: unknown, previous: ScriptQuestion[]) {
  if (!Array.isArray(input) || input.length > 20 || input.some(value => typeof value !== 'string' || value.length > 400)) {
    throw new ApiError('Укажите до 20 вопросов, до 400 символов каждый');
  }
  const unique = [...new Set((input as string[]).map(text => text.trim()).filter(Boolean))];
  return unique.map(text => previous.find(question => question.text === text) || { id: randomUUID(), text });
}

function entryContent(input: Record<string, unknown>, current?: KnowledgeEntry): DirectoryRecord | ScriptRecord | BonusRecord {
  const dict = dictionaries();
  const direction = field(input, 'direction', 'Направление', 300, input.kind !== 'script');
  if (direction && !dict.directions.includes(direction) && direction !== current?.direction) throw new ApiError('Выберите направление из справочника');
  if (input.kind === 'directory') {
    const city = field(input, 'city', 'Город', 300);
    const company = field(input, 'company', 'ТОО', 300);
    if (city && !dict.cities.includes(city) && city !== (current?.kind === 'directory' && current.city)) throw new ApiError('Выберите город из справочника');
    if (company && !dict.companies.includes(company) && company !== (current?.kind === 'directory' && current.company)) throw new ApiError('Выберите ТОО из справочника');
    const phone = field(input, 'phone', 'Телефон директора', 40);
    if (phone && (!/^\+?[\d ()-]{5,40}(?:\s*(?:доб\.?|ext\.?)\s*\d{1,8})?$/iu.test(phone) || phone.replace(/\D/g, '').length < 5)) throw new ApiError('Проверьте телефон директора');
    return {
      kind: input.kind, direction, city, company, phone,
      branch: field(input, 'branch', 'Представительство', 300),
      address: field(input, 'address', 'Адрес', 500),
      director: field(input, 'director', 'Ф.И.О. директора', 300),
      salary: field(input, 'salary', 'Заработная плата', 1000),
      notes: field(input, 'notes', 'Информация о направлении', 5000),
    };
  }
  if (input.kind === 'script') {
    const stage = field(input, 'stage', 'Этап', 30);
    if (!Object.hasOwn(SCRIPT_STAGES, stage) || (input.format !== 'script' && input.format !== 'text')) throw new ApiError('Выберите тип материала и этап');
    const questions = input.format === 'script' ? scriptQuestions(input.questions, current?.kind === 'script' ? current.questions : []) : [];
    const text = field(input, 'text', 'Текст', 10000);
    if (!text && !questions.length) throw new ApiError('Добавьте текст или вопросы скрипта');
    return { kind: input.kind, format: input.format, title: field(input, 'title', 'Заголовок', 200, true), direction, stage: stage as ScriptStage, text, questions };
  }
  if (input.kind === 'bonus') {
    const effectiveFrom = field(input, 'effectiveFrom', 'Дата начала действия', 10, true);
    const rate = input.rate;
    if (!validDate(effectiveFrom) || typeof rate !== 'number' || !Number.isSafeInteger(rate) || rate < 0 || rate > 1000000000) throw new ApiError('Укажите дату и ставку от 0 до 10 000 000 ₸');
    return { kind: input.kind, direction, effectiveFrom, rate };
  }
  throw new ApiError('Неизвестный тип записи');
}

export function changeRecruitmentKnowledge(actor: User, input: Record<string, unknown>) {
  requirePermission(actor, 'knowledge');
  const id = field(input, 'id', 'Код записи', 80);
  const action = input.action;
  if (action !== 'save' && action !== 'delete') throw new ApiError('Неизвестное действие');
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const key = RECORD_PREFIX + (id || randomUUID());
    const row = id ? db.prepare('SELECT key,value FROM settings WHERE key=?').get(key) as KnowledgeRow | undefined : undefined;
    const current = row ? entryFromRow(row) : undefined;
    if ((id || action === 'delete') && !current) throw new ApiError('Запись не найдена', 404);
    if (input.version !== (current?.version ?? 0)) throw new ApiError('Запись уже изменена. Обновите страницу.', 409);
    if (action === 'delete') {
      db.prepare('DELETE FROM settings WHERE key=?').run(key);
    } else {
      if (current && input.kind !== current.kind) throw new ApiError('Тип записи уже задан');
      const entry = entryContent(input, current);
      if (entry.kind === 'bonus') {
        const collision = knowledgeEntries(db).some(item => item.kind === 'bonus' && item.id !== id && item.direction === entry.direction && item.effectiveFrom === entry.effectiveFrom);
        if (collision) throw new ApiError('Ставка для этого направления на указанную дату уже есть', 409);
      }
      const record = { version: (current?.version ?? 0) + 1, data: entry, updatedBy: actor.id, updatedAt: new Date().toISOString() };
      db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(record));
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return recruitmentKnowledge();
}

export function renameKnowledgeReference(db: DatabaseSync, actor: User, field: 'direction' | 'city' | 'company', previous: string, next: string) {
  if (field === 'direction') {
    const bonus = knowledgeEntries(db).filter(entry => entry.kind === 'bonus');
    const nextDates = new Set(bonus.filter(entry => entry.direction === next).map(entry => entry.effectiveFrom));
    if (bonus.some(entry => entry.direction === previous && nextDates.has(entry.effectiveFrom))) throw new ApiError('Ставки бонуса совпадают по дате. Сначала проверьте правила в базе знаний.', 409);
  }
  const path = '$.data.' + field;
  db.prepare(`UPDATE settings SET value=json_set(value,?,?, '$.version',json_extract(value,'$.version')+1,'$.updatedBy',?,'$.updatedAt',?)
    WHERE key GLOB ? AND json_extract(value,?)=?`).run(path, next, actor.id, new Date().toISOString(), RECORD_PREFIX + '*', path, previous);
}

export function bonusSummary(actor: User, month: string, recruiterId: string): BonusSummary {
  if (!validDate(month + '-01')) throw new ApiError('Выберите месяц');
  const viewAll = can(actor, 'viewAll');
  if (!viewAll && recruiterId && recruiterId !== actor.id) throw new ApiError('Доступны только ваши приёмы', 403);
  const candidates = listCandidates(actor);
  const recruiters = new Map(listUsers(actor).filter(user => user.role === 'recruiter' || user.id === actor.id).map(user => [user.id, user.name]));
  for (const candidate of candidates) recruiters.set(candidate.recruiterId, candidate.recruiterName);
  if (recruiterId && !recruiters.has(recruiterId)) throw new ApiError('Рекрутер не найден', 404);
  const rules = knowledgeEntries(getDb()).filter(entry => entry.kind === 'bonus')
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom));
  const groups = new Map<string, BonusSummary['groups'][number]>();
  for (const candidate of candidates) {
    const hireDate = candidate.hireDate || candidate.callDate;
    if (recruiterId && candidate.recruiterId !== recruiterId || !candidate.hired || candidateStage(candidate) !== 'Принят' || !hireDate.startsWith(month + '-')) continue;
    const direction = candidate.direction || 'Без направления';
    const rate = rules.find(rule => rule.direction === direction && rule.effectiveFrom <= hireDate)?.rate ?? null;
    const key = JSON.stringify([direction, rate]);
    const group = groups.get(key) || { direction, rate, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  const rows = [...groups.values()].sort((left, right) => left.direction.localeCompare(right.direction, 'ru') || (left.rate ?? -1) - (right.rate ?? -1));
  return {
    recruiters: [...recruiters].map(([id, name]) => ({ id, name })).sort((left, right) => left.name.localeCompare(right.name, 'ru')),
    groups: rows,
    total: rows.reduce((total, group) => total + (group.rate ?? 0) * group.count, 0),
  };
}
