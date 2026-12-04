import {notify} from './work-store';
import {can,defaults,type Permission} from './access-types';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { hashSync } from 'bcryptjs';
import { candidateStage, localToday, type AuditEntry, type Candidate, type CandidateDefaults, type Dictionaries, type HistoryEntry, type Role, type User } from './types';

export class ApiError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
type UserRow = { id: string; name: string; login: string | null; role: Role; active: number; manager_id: string | null; created_at: string; password_hash: string | null; deleted_at?:string|null };
type CandidateRow = { data: string; recruiter_name?: string };
const globals = globalThis as unknown as { hrDatabase?: DatabaseSync; hrSchemaVersion?: number };
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATABASE_PATH = process.env.HR_DB_PATH ? path.resolve(process.env.HR_DB_PATH) : path.join(DATA_DIR, 'hr.sqlite');
const CANDIDATE_DEFAULTS_PREFIX = 'candidate-defaults:';
const emptyDictionaries: Dictionaries = { cities: [], companies: [], directions: [], sources: [], results: [], refusalReasons: [] };

function readJson<T>(name: string, fallback: T): T {
  const file = path.join(DATA_DIR, name);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as T : fallback;
}
function mapUser(row: UserRow): User {
  const stored=getDb().prepare('SELECT value FROM settings WHERE key=?').get('permissions:'+row.id) as {value:string}|undefined;
  return { permissions:stored?JSON.parse(stored.value) as Permission[]:defaults(row.role),id: row.id, name: row.name, login: row.login || '', role: row.role, active: Boolean(row.active), managerId: row.manager_id, createdAt: row.created_at };
}
function transact<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; }
}
export function getDb(): DatabaseSync {
  if (!globals.hrDatabase) {
    mkdirSync(path.dirname(DATABASE_PATH), { recursive: true });
    const db = new DatabaseSync(DATABASE_PATH);
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, login TEXT UNIQUE COLLATE NOCASE, password_hash TEXT, role TEXT NOT NULL CHECK(role IN ('admin','manager','recruiter')), active INTEGER NOT NULL DEFAULT 1, manager_id TEXT REFERENCES users(id), created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS candidates (id TEXT PRIMARY KEY, recruiter_id TEXT NOT NULL REFERENCES users(id), call_date TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS candidates_owner_date ON candidates(recruiter_id,call_date);
      CREATE INDEX IF NOT EXISTS candidates_date ON candidates(call_date);
      CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, candidate_id TEXT NOT NULL REFERENCES candidates(id), actor_name TEXT NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS history_candidate ON history(candidate_id,id);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, blocked_until INTEGER NOT NULL, updated_at INTEGER NOT NULL);`);
    const userSchema = (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get() as {sql:string}).sql;
    if (!userSchema.includes("'director'")) {
      // Rebuild only the CHECK constraint, preserving IDs, credentials and child references.
      db.exec('PRAGMA foreign_keys=OFF');
      try {
        transact(db,()=>{
          db.exec(`CREATE TABLE users_roles_v4 (id TEXT PRIMARY KEY, name TEXT NOT NULL, login TEXT UNIQUE COLLATE NOCASE, password_hash TEXT, role TEXT NOT NULL CHECK(role IN ('admin','director','manager','recruiter')), active INTEGER NOT NULL DEFAULT 1, manager_id TEXT REFERENCES users(id), created_at TEXT NOT NULL);
            INSERT INTO users_roles_v4 SELECT id,name,login,password_hash,role,active,manager_id,created_at FROM users;
            DROP TABLE users;
            ALTER TABLE users_roles_v4 RENAME TO users;`);
          if(db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Role migration failed foreign-key verification');
        });
      } finally { db.exec('PRAGMA foreign_keys=ON'); }
    }
    db.prepare('INSERT OR IGNORE INTO users (id,name,login,role,active,created_at) VALUES (?,?,?,?,?,?)').run('admin', 'Администратор Рафхат', 'Администратор Рафхат', 'admin', 1, new Date().toISOString());
    globals.hrDatabase = db;
  }
  const db = globals.hrDatabase;
  if (globals.hrSchemaVersion !== 3) {
    const columns = new Set((db.prepare('PRAGMA table_info(history)').all() as { name: string }[]).map(column => column.name));
    transact(db, () => {
      const userColumns=new Set((db.prepare('PRAGMA table_info(users)').all() as {name:string}[]).map(c=>c.name));
      if(!userColumns.has('deleted_at'))db.exec('ALTER TABLE users ADD COLUMN deleted_at TEXT');
      if (!columns.has('event_type')) db.exec("ALTER TABLE history ADD COLUMN event_type TEXT NOT NULL DEFAULT 'update'");
      if (!columns.has('candidate_name')) db.exec("ALTER TABLE history ADD COLUMN candidate_name TEXT NOT NULL DEFAULT ''");
      if (!columns.has('changes')) db.exec("ALTER TABLE history ADD COLUMN changes TEXT NOT NULL DEFAULT '[]'");
      if (!columns.has('event_type')) db.exec("UPDATE history SET event_type=CASE WHEN action LIKE 'Создал%' THEN 'create' WHEN action LIKE 'Импорт%' OR action LIKE 'Добавлен%' THEN 'import' ELSE 'update' END");
      if (!columns.has('candidate_name')) db.exec("UPDATE history SET candidate_name=COALESCE((SELECT json_extract(data,'$.name') FROM candidates WHERE candidates.id=history.candidate_id),'')");
    });
    globals.hrSchemaVersion = 3;
  }
  // An absent source file must not permanently mark an empty database as imported.
  if (!db.prepare("SELECT key FROM settings WHERE key='source-imported'").get() && existsSync(path.join(DATA_DIR, 'candidates.json'))) {
    const raw = readJson<unknown>('candidates.json', []);
    const records = (Array.isArray(raw) ? raw : (raw as { candidates?: unknown[] }).candidates || []) as Array<Partial<Candidate> & { recruiter?: string }>;
    const now = new Date().toISOString();
    transact(db, () => {
      const userByName = db.prepare('SELECT * FROM users WHERE name=?');
      const insertUser = db.prepare('INSERT INTO users (id,name,login,role,active,created_at) VALUES (?,?,NULL,\'recruiter\',0,?)');
      const insertCandidate = db.prepare('INSERT OR IGNORE INTO candidates (id,recruiter_id,call_date,data) VALUES (?,?,?,?)');
      let count = 0;
      for (const record of records) {
        if (!record.name || !record.callDate) continue;
        const recruiterName = String(record.recruiterName || record.recruiter || 'Специалист из исходного файла').trim();
        let recruiter = userByName.get(recruiterName) as UserRow | undefined;
        if (!recruiter) { const id = `imported-${randomUUID()}`; insertUser.run(id, recruiterName, now); recruiter = userByName.get(recruiterName) as UserRow; }
        const candidate: Candidate = { ...record, id: record.id || randomUUID(), recruiterId: recruiter.id, recruiterName, name: String(record.name), phone: String(record.phone || ''), city: String(record.city || ''), company: String(record.company || ''), direction: String(record.direction || ''), source: String(record.source || ''), callDate: String(record.callDate), contact: Boolean(record.contact), result: String(record.result || ''), interviewAt: String(record.interviewAt || ''), refusalReason: String(record.refusalReason || ''), comment: String(record.comment || ''), createdAt: record.createdAt || now, updatedAt: record.updatedAt || now, version: 1 };
        const inserted = Number(insertCandidate.run(candidate.id, candidate.recruiterId, candidate.callDate, JSON.stringify(candidate)).changes);
        count += inserted;
        if (inserted) appendHistory(db, candidate, 'Импорт исходных данных', 'import', 'Добавлен(а) из исходной книги кандидатов');
      }
      db.prepare('INSERT INTO settings (key,value) VALUES (?,?)').run('source-imported', JSON.stringify({ count, at: now }));
    });
  }
  return db;
}
export function dictionaries(): Dictionaries {
  const stored=getDb().prepare("SELECT value FROM settings WHERE key='dictionary-data'").get() as {value:string}|undefined;
  const source = stored ? JSON.parse(stored.value).values as Dictionaries : readJson<Partial<Dictionaries>>('dictionaries.json', {});
  const result = { ...emptyDictionaries };
  for (const key of Object.keys(result) as (keyof Dictionaries)[]) result[key] = [...new Set((source[key] || []).map(String).map(s => s.trim()).filter(Boolean))];
  result.refusalReasons = [...new Set([...result.refusalReasons, 'Резерв'])];
  result.results = [...new Set([...result.results, 'Ожидается приём'])];
  return result;
}
export function metadata() {
  const db = getDb();
  const seed = db.prepare("SELECT value FROM settings WHERE key='source-imported'").get() as { value: string } | undefined;
  const source = readJson<Record<string, unknown>>('metadata.json', {});
  return { ...source, imported: seed ? JSON.parse(seed.value).count as number : 0 };
}
export function findUser(id: string): User | undefined {
  const row = getDb().prepare('SELECT * FROM users WHERE id=? AND deleted_at IS NULL').get(id) as UserRow | undefined;
  return row ? mapUser(row) : undefined;
}
export function userForLogin(login: string): UserRow | undefined { return getDb().prepare('SELECT * FROM users WHERE login=? COLLATE NOCASE AND deleted_at IS NULL').get(login) as UserRow | undefined; }
export function publicUser(row: UserRow) { return mapUser(row); }
export function listUsers(actor: User): User[] {
  const rows = actor.role!=='admin'&&!can(actor,'viewAll') ? getDb().prepare('SELECT * FROM users WHERE id=? AND deleted_at IS NULL').all(actor.id) : getDb().prepare("SELECT * FROM users WHERE deleted_at IS NULL ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'director' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END,name COLLATE NOCASE").all();
  return (rows as UserRow[]).map(mapUser);
}
function candidateFromRow(row: CandidateRow): Candidate { const candidate = JSON.parse(row.data) as Candidate; return { ...candidate, recruiterName: row.recruiter_name || candidate.recruiterName }; }
export function listCandidates(actor: User, includeDeleted = false): Candidate[] {
  const query = 'SELECT c.data,u.name AS recruiter_name FROM candidates c JOIN users u ON u.id=c.recruiter_id';
  const rows = !can(actor,'viewAll') ? getDb().prepare(`${query} WHERE c.recruiter_id=? ORDER BY c.call_date DESC,c.rowid DESC`).all(actor.id) : getDb().prepare(`${query} ORDER BY c.call_date DESC,c.rowid DESC`).all();
  return (rows as CandidateRow[]).map(candidateFromRow).filter(candidate => includeDeleted || !candidate.deletedAt);
}
export function listTrash(actor: User): Candidate[] { return listCandidates(actor, true).filter(candidate => Boolean(candidate.deletedAt)).sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || '')); }
export function getCandidate(actor: User, id: string): Candidate {
  const row = getDb().prepare('SELECT c.data,u.name AS recruiter_name FROM candidates c JOIN users u ON u.id=c.recruiter_id WHERE c.id=?').get(id) as CandidateRow | undefined;
  if (!row) throw new ApiError('Кандидат не найден', 404);
  const candidate = candidateFromRow(row);
  if (!can(actor,'viewAll') && candidate.recruiterId !== actor.id) throw new ApiError('Нет доступа к этому кандидату', 403);
  return candidate;
}
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value && value >= '1900-01-01' && value <= '2200-12-31';
}
function candidateDefaultFields(input: Partial<Record<keyof CandidateDefaults, unknown>>): CandidateDefaults {
  const text = (value: unknown) => typeof value === 'string' ? value : '';
  const callDate = text(input.callDate);
  return { city: text(input.city), company: text(input.company), direction: text(input.direction), source: text(input.source), callDate: validDate(callDate) ? callDate : '' };
}
export function candidateDefaults(actor: User): CandidateDefaults | null {
  const db = getDb();
  const saved = db.prepare('SELECT value FROM settings WHERE key=?').get(CANDIDATE_DEFAULTS_PREFIX + actor.id) as { value: string } | undefined;
  if (saved) return candidateDefaultFields(JSON.parse(saved.value));
  const legacy = db.prepare(`SELECT json_extract(c.data,'$.city') AS city, json_extract(c.data,'$.company') AS company,
    json_extract(c.data,'$.direction') AS direction, json_extract(c.data,'$.source') AS source, c.call_date AS callDate
    FROM candidates c JOIN history h ON h.candidate_id=c.id
    WHERE c.recruiter_id=? AND h.event_type='create' AND h.actor_name=? AND COALESCE(json_extract(c.data,'$.deletedAt'),'')=''
    ORDER BY h.id DESC LIMIT 1`).get(actor.id, actor.name);
  return legacy ? candidateDefaultFields(legacy) : null;
}
function textField(input: Record<string, unknown>, field: string, label: string, required = true, max = 300): string {
  const value = input[field];
  if (value !== undefined && typeof value !== 'string') throw new ApiError(`Поле «${label}» должно быть текстом`);
  const text = (value as string | undefined || '').trim();
  if (required && !text) throw new ApiError(`Заполните поле «${label}»`);
  if (text.length > max) throw new ApiError(`Поле «${label}»: не более ${max} символов`);
  return text;
}
export function validateCandidate(input: Record<string, unknown>, existing?:Candidate) {
  const dict = dictionaries();
  const name = textField(input, 'name', 'Ф.И.О. кандидата');
  const phone = textField(input, 'phone', 'Номер телефона', true, 40);
  if (!/^[+\d\s()\-]+$/.test(phone) || !/^\d{10,15}$/.test(phone.replace(/\D/g, ''))) throw new ApiError('Укажите телефон из 10–15 цифр');
  const city = textField(input, 'city', 'Город');
  const company = textField(input, 'company', 'Наименование ТОО');
  const direction = textField(input, 'direction', 'Направление');
  const source = textField(input, 'source', 'Источник резюме');
  const result = textField(input, 'result', 'Результат разговора');
  const canonicalStages=['Новый','Нет контакта','В работе','Собеседование','Обучение','Ожидается приём','Принят','Отказ'];
  const workflowStage=textField(input,'workflowStage','Этап воронки',false,40)||(canonicalStages.includes(result)?result:'');
  if(workflowStage&&!canonicalStages.includes(workflowStage))throw new ApiError('Неизвестный этап');
  for (const [value, allowed, label, key] of [[city, dict.cities, 'Город','city'], [company, dict.companies, 'Наименование ТОО','company'], [direction, dict.directions, 'Направление','direction'], [source, dict.sources, 'Источник резюме','source'], [result, dict.results, 'Результат разговора','result']] as [string, string[], string,keyof Candidate][]) {
    if (!allowed.includes(value)&&existing?.[key]!==value&&!(key==='result'&&canonicalStages.includes(value))) throw new ApiError(`Выберите значение «${label}» из справочника`);
  }
  const callDate = textField(input, 'callDate', 'Дата обзвона');
  if (!validDate(callDate)) throw new ApiError('Укажите корректную дату обзвона');
  if (typeof input.contact !== 'boolean') throw new ApiError('Укажите, состоялся ли контакт: Да или Нет');
  const interviewAt = textField(input, 'interviewAt', 'Дата и время собеседования', false, 40);
  if (interviewAt && (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:[+-](?:0\d|1[0-4]):[0-5]\d|Z)?$/.test(interviewAt) || !validDate(interviewAt.slice(0, 10)) || !Number.isFinite(Date.parse(interviewAt)))) throw new ApiError('Укажите корректные дату и время собеседования');
  if ((workflowStage?workflowStage==='Собеседование':/собеседован|интервью/i.test(result)) && !interviewAt) throw new ApiError('Для собеседования укажите дату и время');
  const refusalReason = textField(input, 'refusalReason', 'Причина отказа', false, 1000);
  if ((workflowStage?workflowStage==='Отказ':/отказ/i.test(result)) && !refusalReason) throw new ApiError('Укажите причину отказа');
  const comment = textField(input, 'comment', 'Комментарии', false, 5000);
  const flags: Record<string, boolean | undefined> = {};
  for (const field of ['invited', 'attended', 'questionnaire', 'training', 'internshipRejected', 'hired']) {
    if (input[field] != null && typeof input[field] !== 'boolean') throw new ApiError('Значения этапов воронки должны быть Да или Нет');
    flags[field] = input[field] == null ? undefined : input[field] === true;
  }
  if(workflowStage){flags.invited=flags.invited===true||workflowStage==='Собеседование';flags.training=flags.training===true||workflowStage==='Обучение';flags.internshipRejected=workflowStage==='Отказ';flags.hired=workflowStage==='Принят';}
  if (flags.internshipRejected && !refusalReason) throw new ApiError('Укажите причину отказа от стажировки');
  if(workflowStage&&workflowStage!=='Отказ'&&refusalReason.toLowerCase()==='резерв')throw new ApiError('Резерв относится к этапу «Отказ»');
  if (refusalReason.toLowerCase() === 'резерв') { flags.internshipRejected = true; flags.hired = false; }
  const hireDate = textField(input, 'hireDate', 'Дата трудоустройства', false, 10);
  if (hireDate && !validDate(hireDate)) throw new ApiError('Укажите корректную дату трудоустройства');
  if (flags.hired && !hireDate) throw new ApiError('Укажите дату приёма в штат');
  const expectedHireDate = textField(input, 'expectedHireDate', 'Ожидаемая дата приёма', false, 10);
  if (expectedHireDate && !validDate(expectedHireDate)) throw new ApiError('Укажите корректную ожидаемую дату приёма');
  const pendingHire = workflowStage === 'Ожидается приём';
  const legacyUndatedPending = existing && candidateStage(existing) === 'Ожидается приём' && !existing.expectedHireDate;
  if (pendingHire && !expectedHireDate && !legacyUndatedPending) throw new ApiError('Укажите ожидаемую дату приёма');
  let arrivalDates: string[] | undefined;
  if (input.arrivalDates !== undefined) {
    const dates = input.arrivalDates;
    const today = localToday();
    if (!Array.isArray(dates) || dates.length > 100 || dates.some(date => typeof date !== 'string' || !validDate(date) || date > today)) {
      throw new ApiError('Укажите корректные даты фактических приходов. Дата прихода не может быть позже сегодняшней.');
    }
    arrivalDates = [...new Set<string>(dates)].sort();
    if (arrivalDates.length) flags.attended = true;
  }
  let scriptChecks: Record<string, boolean> | undefined;
  if (input.scriptChecks !== undefined) {
    const checks = input.scriptChecks;
    if (!checks || typeof checks !== 'object' || Array.isArray(checks)) throw new ApiError('Проверьте отметки по скрипту');
    const entries = Object.entries(checks);
    if (entries.length > 100 || entries.some(([key, value]) => !/^[a-zA-Z0-9_:-]{1,100}$/.test(key) || typeof value !== 'boolean')) {
      throw new ApiError('Проверьте отметки по скрипту');
    }
    scriptChecks = Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
  }
  return { workflowStage,name, phone, city, company, direction, source, callDate, contact: input.contact, result, interviewAt, refusalReason, comment, ...flags, arrivalDates, scriptChecks, hireDate, expectedHireDate };
}
export function createCandidate(actor: User, input: Record<string, unknown>): Candidate {
  const fields = validateCandidate(input);
  const ownerId = !can(actor,'editAll') ? actor.id : textField(input, 'recruiterId', 'Специалист', false) || actor.id;
  const owner = findUser(ownerId);
  if (!owner) throw new ApiError('Специалист не найден');
  const now = new Date().toISOString();
  const candidate: Candidate = { ...fields, id: randomUUID(), recruiterId: owner.id, recruiterName: owner.name, createdAt: now, updatedAt: now, version: 1 };
  const db = getDb();
  transact(db, () => {
    db.prepare('INSERT INTO candidates (id,recruiter_id,call_date,data) VALUES (?,?,?,?)').run(candidate.id, candidate.recruiterId, candidate.callDate, JSON.stringify(candidate));
    appendHistory(db, candidate, actor.name, 'create', 'Создал(а) карточку кандидата');
    db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(CANDIDATE_DEFAULTS_PREFIX + actor.id, JSON.stringify(candidateDefaultFields(candidate)));
    if(candidate.recruiterId!==actor.id)notify(candidate.recruiterId,'Новый кандидат',actor.name+': '+candidate.name,candidate.id);
  });
  return candidate;
}
export function updateCandidate(actor: User, id: string, input: Record<string, unknown>): Candidate {
  const db = getDb();
  return transact(db, () => {
    const current = getCandidate(actor, id);
    if(current.recruiterId!==actor.id&&!can(actor,'editAll'))throw new ApiError('Нет права изменять чужую карточку',403);
    if (current.deletedAt) throw new ApiError('Кандидат в корзине. Сначала восстановите карточку.', 409);
    if (!Number.isInteger(input.version) || input.version !== current.version) throw new ApiError('Карточку уже изменили. Обновите данные и повторите сохранение.', 409);
    if (input.recruiterId !== undefined && input.recruiterId !== current.recruiterId) throw new ApiError('Специалиста в существующей карточке изменить нельзя');
    const resetsStage=(input.workflowStage===undefined||input.workflowStage==='')&&['result','hired','training','internshipRejected','invited','attended'].some(key=>input[key]!==undefined&&input[key]!==current[key as keyof Candidate]);
    const neutral=dictionaries().results.find(v=>v.toLocaleLowerCase('ru')==='иное')||dictionaries().results.find(v=>!/собесед|интервью|отказ|принят|обучен/i.test(v))||current.result;
    const fields = validateCandidate({ ...current, ...input,...(resetsStage?{workflowStage:'',...(current.workflowStage&&(input.result===undefined||input.result===current.result)?{result:neutral}:{})}:{}) },current);
    const candidate: Candidate = { ...current, ...fields, importIssues: undefined, updatedAt: new Date().toISOString(), version: current.version + 1 };
    db.prepare('UPDATE candidates SET call_date=?,data=? WHERE id=?').run(candidate.callDate, JSON.stringify(candidate), id);
    const labels: Record<string, string> = { name: 'Ф.И.О.', phone: 'телефон', city: 'город', company: 'ТОО', direction: 'направление', source: 'источник', callDate: 'дата обзвона', contact: 'контакт', result: 'результат', interviewAt: 'собеседование', refusalReason: 'причина отказа', comment: 'комментарий', invited: 'приглашение', attended: 'посещение', arrivalDates: 'даты приходов', scriptChecks: 'отметки по скрипту', questionnaire: 'анкета', training: 'обучение', internshipRejected: 'отказ от стажировки', hired: 'принят в штат', hireDate: 'дата приема', expectedHireDate: 'ожидаемая дата приёма' };
    const changed = Object.keys(fields).filter(key => candidateFieldChanged(key as keyof Candidate, current, candidate)).map(key => labels[key] || key);
    const action = changed.length ? `Изменил(а): ${changed.join(', ')}${current.result !== candidate.result ? `. Результат: «${current.result}» → «${candidate.result}»` : ''}` : 'Сохранил(а) карточку без изменений';
    appendHistory(db, candidate, actor.name, 'update', action, current);
    if(changed.length&&candidate.recruiterId!==actor.id)notify(candidate.recruiterId,'Изменена карточка',actor.name+': '+candidate.name,candidate.id);
    return candidate;
  });
}
export function historyFor(actor: User, id: string): HistoryEntry[] {
  getCandidate(actor, id);
  return (getDb().prepare('SELECT id,candidate_id AS candidateId,actor_name AS actorName,action,created_at AS createdAt,candidate_name AS candidateName,event_type AS eventType,changes FROM history WHERE candidate_id=? ORDER BY id DESC').all(id) as (Omit<AuditEntry, 'changes'> & { changes: string })[]).map(row => ({ ...row, changes: JSON.parse(row.changes) }));
}
const auditedFields: (keyof Candidate)[] = ['workflowStage','recruiterId', 'recruiterName', 'name', 'phone', 'city', 'company', 'direction', 'source', 'callDate', 'contact', 'result', 'interviewAt', 'refusalReason', 'comment', 'invited', 'attended', 'arrivalDates', 'scriptChecks', 'questionnaire', 'training', 'internshipRejected', 'hired', 'hireDate', 'expectedHireDate', 'deletedAt', 'deleteReason'];
function candidateFieldChanged(field: keyof Candidate, before: Candidate | undefined, after: Candidate): boolean {
  return JSON.stringify(before?.[field] ?? null) !== JSON.stringify(after[field] ?? null);
}
export function appendHistory(db: DatabaseSync, candidate: Candidate, actorName: string, eventType: AuditEntry['eventType'], action: string, before?: Candidate): void {
  const changes = auditedFields.filter(field => candidateFieldChanged(field, before, candidate)).map(field => ({ field, before: before?.[field] ?? null, after: candidate[field] ?? null }));
  db.prepare('INSERT INTO history (candidate_id,actor_name,action,created_at,candidate_name,event_type,changes) VALUES (?,?,?,?,?,?,?)').run(candidate.id, actorName, action, candidate.updatedAt, candidate.name, eventType, JSON.stringify(changes));
}
export function auditFor(actor: User): AuditEntry[] {
  const sql = 'SELECT h.id,h.candidate_id AS candidateId,h.actor_name AS actorName,h.action,h.created_at AS createdAt,h.candidate_name AS candidateName,h.event_type AS eventType,h.changes FROM history h JOIN candidates c ON c.id=h.candidate_id';
  const rows = !can(actor,'viewAll') ? getDb().prepare(`${sql} WHERE c.recruiter_id=? ORDER BY h.id DESC LIMIT 500`).all(actor.id) : getDb().prepare(`${sql} ORDER BY h.id DESC LIMIT 500`).all();
  return (rows as (Omit<AuditEntry, 'changes'> & { changes: string })[]).map(row => ({ ...row, changes: JSON.parse(row.changes) }));
}
export function deleteCandidate(actor: User, id: string, input: Record<string, unknown>): Candidate {
  if(!can(actor,'delete'))throw new ApiError('Удаление кандидатов запрещено',403);
  const db = getDb();
  return transact(db, () => {
    const current = getCandidate(actor, id);
    if(current.recruiterId!==actor.id&&!can(actor,'editAll'))throw new ApiError('Нет права изменять чужую карточку',403);
    if (!Number.isInteger(input.version) || input.version !== current.version) throw new ApiError('Карточку уже изменили. Обновите данные и повторите удаление.', 409);
    if (current.deletedAt) throw new ApiError('Кандидат уже находится в корзине', 409);
    const reason = textField(input, 'reason', 'Причина удаления', false, 1000);
    const now = new Date().toISOString();
    const candidate = { ...current, deletedAt: now, deleteReason: reason, updatedAt: now, version: current.version + 1 };
    db.prepare('UPDATE candidates SET data=? WHERE id=?').run(JSON.stringify(candidate), id);
    appendHistory(db, candidate, actor.name, 'delete', `Переместил(а) кандидата в корзину${reason ? `. Причина: ${reason}` : ''}`, current);
    return candidate;
  });
}
export function restoreCandidate(actor: User, id: string, input: Record<string, unknown>): Candidate {
  if(!can(actor,'delete'))throw new ApiError('Восстановление кандидатов запрещено',403);
  const db = getDb();
  return transact(db, () => {
    const current = getCandidate(actor, id);
    if(current.recruiterId!==actor.id&&!can(actor,'editAll'))throw new ApiError('Нет права изменять чужую карточку',403);
    if (!Number.isInteger(input.version) || input.version !== current.version) throw new ApiError('Карточку уже изменили. Обновите данные и повторите восстановление.', 409);
    if (!current.deletedAt) throw new ApiError('Карточка уже восстановлена', 409);
    const candidate = { ...current, deletedAt: '', deleteReason: '', updatedAt: new Date().toISOString(), version: current.version + 1 };
    db.prepare('UPDATE candidates SET data=? WHERE id=?').run(JSON.stringify(candidate), id);
    appendHistory(db, candidate, actor.name, 'restore', 'Восстановил(а) кандидата из корзины', current);
    return candidate;
  });
}
export function saveUser(actor: User, input: Record<string, unknown>, id?: string): User {
  if (actor.role !== 'admin') throw new ApiError('Управлять аккаунтами может только администратор', 403);
  const db = getDb();
  const existing = id ? findUser(id) : undefined;
  if (id && !existing) throw new ApiError('Пользователь не найден', 404);
  const merged = { ...existing, ...input };
  const name = textField(merged, 'name', 'Ф.И.О. пользователя');
  const login = textField(merged, 'login', 'Логин', false, 100);
  const role = merged.role as Role;
  if (!['admin', 'director', 'manager', 'recruiter'].includes(role)) throw new ApiError('Укажите корректную роль');
  if (typeof merged.active !== 'boolean' && merged.active !== undefined) throw new ApiError('Укажите корректный статус аккаунта');
  const active = merged.active === undefined ? true : merged.active;
  if (active && !login) throw new ApiError('Для активного аккаунта укажите логин');
  const managerId = merged.managerId === null || merged.managerId === undefined || merged.managerId === '' ? null : textField(merged, 'managerId', 'Руководитель');
  if (managerId) { const manager = findUser(managerId); if (!manager || manager.role !== 'manager' || manager.id === id || !manager.active) throw new ApiError('Выберите действующего руководителя отдела рекрутинга'); }
  if (input.password !== undefined && typeof input.password !== 'string') throw new ApiError('Пароль должен быть текстом');
  const password = input.password as string | undefined || '';
  if (password && (password.trim().length < 6 || Buffer.byteLength(password, 'utf8') > 72)) throw new ApiError('Пароль: от 6 символов и не более 72 байт');
  const oldRow = id ? db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined : undefined;
  if (id === 'admin' && (name !== 'Администратор Рафхат' || login !== 'Администратор Рафхат' || role !== 'admin' || !active)) throw new ApiError('Основной аккаунт администратора должен оставаться активным с исходным именем и логином');
  if (active && id !== 'admin' && !password && !oldRow?.password_hash) throw new ApiError('Задайте пароль для входа пользователя (от 6 символов)');
  const duplicate = login ? userForLogin(login) : undefined;
  if (duplicate && duplicate.id !== id) throw new ApiError('Такой логин уже используется', 409);
  const userId = id || randomUUID();
  const passwordHash = password ? hashSync(password, 12) : oldRow?.password_hash || null;
  const createdAt = existing?.createdAt || new Date().toISOString();
  transact(db, () => {
    db.prepare('INSERT INTO users (id,name,login,password_hash,role,active,manager_id,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,login=excluded.login,password_hash=excluded.password_hash,role=excluded.role,active=excluded.active,manager_id=excluded.manager_id').run(userId, name, login || null, passwordHash, role, active ? 1 : 0, managerId, createdAt);
    if (id && (password || !active || existing?.role !== role)) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    if (id && (role !== 'manager' || !active)) db.prepare('UPDATE users SET manager_id=NULL WHERE manager_id=?').run(id);
  });
  return findUser(userId)!;
}

export function normalizedPhone(value:string){const digits=value.replace(/\D/g,'');return digits.length===11&&digits.startsWith('8')?'7'+digits.slice(1):digits;}
