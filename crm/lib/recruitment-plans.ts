import { can } from './access-types';
import type { DatabaseSync } from 'node:sqlite';
import { ApiError, dictionaries, findUser, getDb, validDate } from './store';
import { planMetrics, type PlanTargets, type RecruitmentPlan, type RecruitmentPlansData } from './recruitment-plan-types';
import type { User } from './types';

type PlanRow = {
  month: string;
  recruiter_id: string;
  recruiter_name: string;
  direction: string;
  interviews: number;
  hires: number;
  expected_hires: number;
  version: number;
  updated_at: string;
  updated_by: string;
};

function plansDb() {
  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS hr_recruitment_plans (
    month TEXT NOT NULL,
    recruiter_id TEXT NOT NULL REFERENCES users(id),
    direction TEXT NOT NULL,
    interviews INTEGER NOT NULL CHECK(interviews>=0),
    hires INTEGER NOT NULL CHECK(hires>=0),
    expected_hires INTEGER NOT NULL CHECK(expected_hires>=0),
    version INTEGER NOT NULL CHECK(version>=1),
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL REFERENCES users(id),
    PRIMARY KEY(month,recruiter_id,direction)
  )`);
  return db;
}

function monthValue(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value) || !validDate(`${value}-01`)) {
    throw new ApiError('Выберите корректный месяц плана');
  }
  return value;
}

function canViewTeam(actor: User): boolean {
  return actor.role !== 'recruiter' && can(actor, 'viewAll');
}

function fromRow(row: PlanRow): RecruitmentPlan {
  return {
    month: row.month, recruiterId: row.recruiter_id, recruiterName: row.recruiter_name,
    direction: row.direction,
    targets: { interviews: row.interviews, hires: row.hires, expectedHires: row.expected_hires },
    version: row.version, updatedAt: row.updated_at, updatedBy: row.updated_by,
  };
}

export function renameRecruitmentPlanDirection(db: DatabaseSync, previous: string, next: string): void {
  if (previous === next || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_recruitment_plans'").get()) return;
  const collision = db.prepare(`SELECT 1 FROM hr_recruitment_plans previous
    JOIN hr_recruitment_plans next ON previous.month=next.month AND previous.recruiter_id=next.recruiter_id
    WHERE previous.direction=? AND next.direction=? LIMIT 1`).get(previous, next);
  if (collision) throw new ApiError('Для нового названия направления уже существует план на этот месяц. Сначала согласуйте планы.', 409);
  db.prepare('UPDATE hr_recruitment_plans SET direction=?,version=version+1,updated_at=? WHERE direction=?')
    .run(next, new Date().toISOString(), previous);
}

export function recruitmentPlans(actor: User, month: unknown): RecruitmentPlansData {
  const selectedMonth = monthValue(month);
  const team = canViewTeam(actor);
  const query = `SELECT p.*,u.name AS recruiter_name FROM hr_recruitment_plans p
    JOIN users u ON u.id=p.recruiter_id WHERE p.month=?`;
  const db = plansDb();
  const rows = team
    ? db.prepare(`${query} ORDER BY u.name COLLATE NOCASE,p.direction`).all(selectedMonth)
    : db.prepare(`${query} AND p.recruiter_id=? ORDER BY p.direction`).all(selectedMonth, actor.id);
  const hasOverallPlans = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_plans'").get();
  const overallQuery = `SELECT p.recruiter_id AS recruiterId,u.name AS recruiterName,p.target
    FROM hr_plans p JOIN users u ON u.id=p.recruiter_id WHERE p.month=?`;
  const overallHirePlans = hasOverallPlans
    ? team ? db.prepare(`${overallQuery} ORDER BY u.name COLLATE NOCASE`).all(selectedMonth)
      : db.prepare(`${overallQuery} AND p.recruiter_id=?`).all(selectedMonth, actor.id)
    : [];
  return {
    month: selectedMonth, plans: (rows as PlanRow[]).map(fromRow), canEdit: team,
    overallHirePlans: overallHirePlans as RecruitmentPlansData['overallHirePlans'],
  };
}

export function saveRecruitmentPlan(actor: User, input: Record<string, unknown>): RecruitmentPlan {
  if (!canViewTeam(actor)) throw new ApiError('Планы задаёт руководитель с доступом к команде', 403);
  const month = monthValue(input.month);
  if (typeof input.recruiterId !== 'string' || !input.recruiterId || input.recruiterId.length > 100) {
    throw new ApiError('Выберите рекрутера');
  }
  const recruiterId = input.recruiterId;
  if (typeof input.direction !== 'string' || !input.direction.trim() || input.direction.length > 300) {
    throw new ApiError('Выберите направление');
  }
  const direction = input.direction.trim();
  if (!Number.isSafeInteger(input.version) || Number(input.version) < 0) throw new ApiError('Обновите версию плана', 409);
  const targets = input.targets;
  if (!targets || typeof targets !== 'object' || Array.isArray(targets)) throw new ApiError('Укажите показатели плана');
  for (const [key, label] of planMetrics) {
    const value = (targets as Record<string, unknown>)[key];
    if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > 1000000) {
      throw new ApiError(`План «${label}» должен быть целым числом от 0 до 1 000 000`);
    }
  }

  const inputTargets = targets as PlanTargets;
  const values: PlanTargets = {
    interviews: inputTargets.interviews, hires: inputTargets.hires, expectedHires: inputTargets.expectedHires,
  };
  const db = plansDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const recruiter = findUser(recruiterId);
    if (!recruiter || recruiter.role !== 'recruiter') throw new ApiError('Рекрутер не найден', 404);
    const current = db.prepare(`SELECT version FROM hr_recruitment_plans
      WHERE month=? AND recruiter_id=? AND direction=?`).get(month, recruiterId, direction) as { version: number } | undefined;
    if ((current?.version || 0) !== input.version) throw new ApiError('План уже изменили. Обновите данные и повторите сохранение.', 409);
    if (!current && !recruiter.active) throw new ApiError('Для нового плана выберите активного рекрутера');
    if (!current && !dictionaries().directions.includes(direction)) throw new ApiError('Выберите направление из справочника');
    const updatedAt = new Date().toISOString();
    const version = Number(input.version) + 1;
    db.prepare(`INSERT INTO hr_recruitment_plans
      (month,recruiter_id,direction,interviews,hires,expected_hires,version,updated_at,updated_by)
      VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(month,recruiter_id,direction) DO UPDATE SET
        interviews=excluded.interviews,hires=excluded.hires,expected_hires=excluded.expected_hires,
        version=excluded.version,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
      .run(month, recruiterId, direction, values.interviews, values.hires, values.expectedHires, version, updatedAt, actor.id);
    db.exec('COMMIT');
    return { month, recruiterId, recruiterName: recruiter.name, direction, targets: values, version, updatedAt, updatedBy: actor.id };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
