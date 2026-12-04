import { isArrivalDate } from './arrival-dates';

const plurals = new Intl.PluralRules('ru-RU');
const dayUnits = new Map([['one', 'день'], ['few', 'дня']]);

export function daysSinceHire(hireDate: string | undefined, today: string): number | null {
  if (!isArrivalDate(hireDate) || !isArrivalDate(today) || hireDate > today) return null;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${hireDate}T00:00:00Z`)) / 86400000);
}

export function hireTenureLabel(hireDate: string | undefined, today: string): string {
  const days = daysSinceHire(hireDate, today);
  if (days === null) return isArrivalDate(hireDate) && hireDate > today ? 'Приём запланирован' : 'Дата приёма не указана';
  const unit = dayUnits.get(plurals.select(days)) || 'дней';
  return `Работает уже ${days.toLocaleString('ru-RU')} ${unit}`;
}
