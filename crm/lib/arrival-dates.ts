import type {Candidate} from './types';

type Attendance = Pick<Candidate, 'arrivalDates' | 'attended'>;

export function isArrivalDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01' || value > '2200-12-31') return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function candidateArrivalDates(candidate: Pick<Attendance, 'arrivalDates'>): string[] {
  return Array.isArray(candidate.arrivalDates) ? [...new Set(candidate.arrivalDates.filter(isArrivalDate))].sort() : [];
}

export function hasUndatedArrival(candidate: Attendance): boolean {
  return candidate.attended === true && candidateArrivalDates(candidate).length === 0;
}
