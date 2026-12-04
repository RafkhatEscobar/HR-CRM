import {candidateArrivalDates, isArrivalDate} from './arrival-dates';
import {candidateStage, hasCandidateIssues, isReserve, type Bootstrap, type Candidate} from './types';

type Range = {from: string; to: string};
const interviewDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit',
});

export type RecruitmentEntry = {
  candidate: Candidate;
  called: boolean;
  arrived: string[];
  hasDatedArrival: boolean;
  hired: boolean;
  interview: boolean;
  expectedHire: boolean;
  undatedArrival: boolean;
};

export const recruitmentMetrics = [
  ['interviews', 'Собеседования'],
  ['hires', 'Приёмы'],
  ['expectedHires', 'Ожидается приём'],
  ['processed', 'Карточки с обзвоном'],
  ['contact', 'Установлен контакт'],
  ['arrivals', 'Приходы'],
  ['arrivedCandidates', 'Кандидатов пришло'],
  ['earlierArrivals', 'Приходы из раннего обзвона'],
] as const;

export const cohortMetrics = [
  ['invited', 'Приглашены'],
  ['scheduled', 'Назначено собеседование'],
  ['attended', 'Пришли хотя бы раз'],
  ['questionnaire', 'Заполнили анкету'],
  ['training', 'Вышли на обучение'],
  ['internshipRejected', 'Отказ от стажировки'],
  ['hiredFromCohort', 'Приняты из этой выборки'],
  ['rejected', 'Отказы'],
  ['reserve', 'В резерве'],
  ['incomplete', 'Нужно исправить'],
] as const;

export type Metric = typeof recruitmentMetrics[number][0] | typeof cohortMetrics[number][0];

export function hasHire(candidate: Candidate): boolean {
  return candidate.hired === true && candidateStage(candidate) === 'Принят';
}

export function interviewDate(candidate: Candidate): string {
  const value = candidate.interviewAt;
  if (!value || hasCandidateIssues(candidate) || !isArrivalDate(value.slice(0, 10))) return '';
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    const date = value.slice(0, 10);
    return isArrivalDate(date) ? date : '';
  }
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) return '';
  return interviewDay.format(date);
}

function inRange(value: string, {from, to}: Range): boolean {
  return value >= from && value <= to;
}

export function reportEntries(candidates: Candidate[], range: Range): RecruitmentEntry[] {
  return candidates.flatMap(candidate => {
    if (candidate.deletedAt) return [];
    const called = isArrivalDate(candidate.callDate) && inRange(candidate.callDate, range);
    const dates = candidateArrivalDates(candidate);
    const arrived = dates.filter(date => inRange(date, range));
    const hired = hasHire(candidate) && isArrivalDate(candidate.hireDate) && inRange(candidate.hireDate, range);
    const scheduledDate = interviewDate(candidate);
    const interview = Boolean(scheduledDate && inRange(scheduledDate, range));
    const expectedHire = candidateStage(candidate) === 'Ожидается приём'
      && isArrivalDate(candidate.expectedHireDate) && inRange(candidate.expectedHireDate, range);
    const undatedArrival = called && candidate.attended === true && dates.length === 0;
    return called || arrived.length || hired || interview || expectedHire
      ? [{candidate, called, arrived, hasDatedArrival: dates.length > 0, hired, interview, expectedHire, undatedArrival}] : [];
  });
}

export function reportTotals(entries: RecruitmentEntry[], {from}: Range): Record<Metric, number> {
  const totals = {
    processed: 0, contact: 0, arrivals: 0, arrivedCandidates: 0, earlierArrivals: 0, hires: 0, interviews: 0, expectedHires: 0,
    invited: 0, scheduled: 0, attended: 0, questionnaire: 0, training: 0, internshipRejected: 0,
    hiredFromCohort: 0, rejected: 0, reserve: 0, incomplete: 0,
  };
  for (const {candidate, called, arrived, hasDatedArrival, hired, interview, expectedHire} of entries) {
    totals.arrivals += arrived.length;
    totals.arrivedCandidates += Number(arrived.length > 0);
    if (arrived.length && isArrivalDate(candidate.callDate) && candidate.callDate < from) totals.earlierArrivals += arrived.length;
    totals.hires += Number(hired);
    totals.interviews += Number(interview);
    totals.expectedHires += Number(expectedHire);
    if (!called) continue;
    totals.processed++;
    totals.contact += Number(candidate.contact);
    totals.invited += Number(Boolean(candidate.invited || candidate.interviewAt));
    totals.scheduled += Number(Boolean(candidate.interviewAt));
    totals.attended += Number(Boolean(candidate.attended || hasDatedArrival));
    totals.questionnaire += Number(Boolean(candidate.questionnaire));
    totals.training += Number(Boolean(candidate.training));
    totals.internshipRejected += Number(Boolean(candidate.internshipRejected));
    totals.hiredFromCohort += Number(hasHire(candidate));
    totals.rejected += Number(candidateStage(candidate) === 'Отказ');
    totals.reserve += Number(isReserve(candidate));
    totals.incomplete += Number(hasCandidateIssues(candidate));
  }
  return totals;
}

export function groupByRecruiter<T>(rows: T[], candidateFor: (row: T) => Candidate) {
  const groups = new Map<string, {id: string; name: string; rows: T[]}>();
  for (const row of rows) {
    const candidate = candidateFor(row);
    let group = groups.get(candidate.recruiterId);
    if (!group) {
      group = {id: candidate.recruiterId, name: candidate.recruiterName, rows: []};
      groups.set(group.id, group);
    }
    group.rows.push(row);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

export function reportRecruiters({user, users, candidates}: Pick<Bootstrap, 'user' | 'users' | 'candidates'>): [string, string][] {
  const names = new Map(users.filter(person => person.role === 'recruiter' || person.id === user.id).map(person => [person.id, person.name]));
  for (const candidate of candidates) names.set(candidate.recruiterId, candidate.recruiterName);
  return [...names].sort((a, b) => a[1].localeCompare(b[1], 'ru'));
}

export function calendarWeek(day: string): string[] {
  if (!isArrivalDate(day)) return [];
  const cursor = new Date(`${day}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() - ((cursor.getUTCDay() + 6) % 7));
  return Array.from({length: 7}, () => {
    const date = cursor.toISOString().slice(0, 10);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    return date;
  });
}

export function monthRange(month: string): Range {
  const [year, number] = month.split('-').map(Number);
  return {from: `${month}-01`, to: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10)};
}

export function availableReportYears(candidates: Candidate[], currentYear: string): string[] {
  const years = new Set([currentYear]);
  for (const candidate of candidates) {
    for (const date of [candidate.callDate, candidate.hireDate, interviewDate(candidate), candidate.expectedHireDate, ...candidateArrivalDates(candidate)]) {
      if (isArrivalDate(date)) years.add(date.slice(0, 4));
    }
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}
