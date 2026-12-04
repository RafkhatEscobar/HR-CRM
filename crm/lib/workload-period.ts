import { candidateStage, type Candidate } from './types';

export type WorkloadPeriodMode = 'day' | 'week' | 'month' | 'year' | 'custom';
export type WorkloadRange = { from: string; to: string };
export type WorkloadRangeResult = WorkloadRange & { error: string };
const DAY = 86400000;
const kazakhstanDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit' });

export function validWorkloadDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01' || value > '2200-12-31') return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function validWorkloadMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && validWorkloadDay(value + '-01');
}

export function monthWorkloadRange(month: string): WorkloadRange {
  const [year, number] = month.split('-').map(Number);
  return { from: month + '-01', to: new Date(Date.UTC(year, number, 0, 12)).toISOString().slice(0, 10) };
}

export function validateWorkloadRange(from: string, to: string): string {
  if (!validWorkloadDay(from) || !validWorkloadDay(to)) return 'Укажите корректные даты начала и окончания (1900–2200).';
  return from > to ? 'Дата начала должна быть раньше даты окончания.' : '';
}

export function workloadPeriodRange(mode: WorkloadPeriodMode, anchor: string, custom: WorkloadRange): WorkloadRangeResult {
  const bad = (error: string) => ({ from: '', to: '', error });
  if (mode === 'custom') {
    const error = validateWorkloadRange(custom.from, custom.to);
    return error ? bad(error) : { ...custom, error: '' };
  }
  if (!validWorkloadDay(anchor)) return bad('Выберите корректную дату периода.');
  let range: WorkloadRange = { from: anchor, to: anchor };
  if (mode === 'month') range = monthWorkloadRange(anchor.slice(0, 7));
  if (mode === 'year') range = { from: anchor.slice(0, 4) + '-01-01', to: anchor.slice(0, 4) + '-12-31' };
  if (mode === 'week') {
    const date = new Date(anchor + 'T12:00:00Z'), monday = date.valueOf() - ((date.getUTCDay() + 6) % 7) * DAY;
    range = { from: new Date(monday).toISOString().slice(0, 10), to: new Date(monday + 6 * DAY).toISOString().slice(0, 10) };
  }
  const error = validateWorkloadRange(range.from, range.to);
  return error ? bad(error) : { ...range, error: '' };
}

export function shiftWorkloadAnchor(mode: WorkloadPeriodMode, anchor: string, direction: number): string {
  if (!validWorkloadDay(anchor) || mode === 'custom') return anchor;
  const date = new Date(anchor + 'T12:00:00Z');
  if (mode === 'year') date.setUTCFullYear(date.getUTCFullYear() + direction, 0, 1);
  else if (mode === 'month') date.setUTCMonth(date.getUTCMonth() + direction, 1);
  else date.setUTCDate(date.getUTCDate() + direction * (mode === 'week' ? 7 : 1));
  const result = date.toISOString().slice(0, 10);
  return validWorkloadDay(result) ? result : anchor;
}

export function workloadPeriodLabel(range: WorkloadRange): string {
  const format = (value: string) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value + 'T12:00:00Z'));
  return range.from === range.to ? format(range.from) : `${format(range.from)} — ${format(range.to)}`;
}

export function inWorkloadRange(value: string | undefined, range: WorkloadRange): boolean {
  let day = (value || '').slice(0, 10);
  if (!validWorkloadDay(day)) return false;
  // Offset-bearing appointments are instants; naive datetime-local values are
  // already Kazakhstan wall time and must not depend on the server's timezone.
  if (value && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    const instant = new Date(value);
    if (!Number.isFinite(instant.valueOf())) return false;
    day = kazakhstanDay.format(instant);
  }
  return validWorkloadDay(day) && day >= range.from && day <= range.to;
}

// Keep full precision until presentation: a weekly/daily plan is an orientation,
// rather than a new quota written into the monthly plans table.
export function workloadPeriodTarget(plans: { month: string; target: number }[], range: WorkloadRange): number {
  return plans.reduce((total, plan) => {
    if (!validWorkloadMonth(plan.month)) return total;
    const month = monthWorkloadRange(plan.month), from = month.from > range.from ? month.from : range.from, to = month.to < range.to ? month.to : range.to;
    if (from > to) return total;
    const days = Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / DAY) + 1;
    return total + plan.target * days / Number(month.to.slice(-2));
  }, 0);
}

export function workloadPeriodMetrics(rows: Candidate[], range: WorkloadRange) {
  const called = rows.filter(candidate => inWorkloadRange(candidate.callDate, range));
  const open = (candidate: Candidate) => !['Отказ', 'Принят'].includes(candidateStage(candidate));
  return {
    calls: called.length,
    contact: called.filter(candidate => candidate.contact).length,
    inProgress: called.filter(open).length,
    interviews: rows.filter(candidate => inWorkloadRange(candidate.interviewAt, range) && open(candidate)).length,
    hires: rows.filter(candidate => candidate.hired && candidateStage(candidate) === 'Принят' && inWorkloadRange(candidate.hireDate || candidate.callDate, range)).length,
  };
}
