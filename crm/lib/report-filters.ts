import { cohortMetrics, recruitmentMetrics, reportEntries, reportTotals, type Metric } from './recruitment-report';
import { candidateStage, hasCandidateIssues, type Candidate } from './types';

export const reportFilterFields = ['recruiterId', 'city', 'direction', 'result', 'stage'] as const;
export type ReportFilterField = typeof reportFilterFields[number];
export type ReportFilterSelections = Record<ReportFilterField, string[]>;
export const reportMetricChoices = [...recruitmentMetrics, ...cohortMetrics];

export function reportSelection(params: URLSearchParams, key: ReportFilterField): string[] {
  return [...new Set(params.getAll(key).map(value => value.trim()).filter(Boolean))];
}

export function matchesReportSelections(candidate: Candidate, selections: ReportFilterSelections): boolean {
  return reportFilterFields.every(key => !selections[key].length
    || selections[key].includes(key === 'stage' ? candidateStage(candidate) : candidate[key]));
}

export function isReportMetric(value: string): value is Metric {
  return reportMetricChoices.some(([key]) => key === value);
}

export function reportSummaryRows(candidates: Candidate[], group: 'day' | 'month', range: { from: string; to: string }) {
  const selectedRange = { from: range.from || '1900-01-01', to: range.to || '2200-12-31' };
  const groups = new Map<string, { period: string; recruiterId: string; recruiterName: string; rows: Candidate[] }>();
  for (const candidate of candidates) {
    const period = candidate.callDate ? group === 'month' ? candidate.callDate.slice(0, 7) : candidate.callDate : 'Без даты';
    const key = JSON.stringify([period, candidate.recruiterId]);
    const item = groups.get(key) || { period, recruiterId: candidate.recruiterId, recruiterName: candidate.recruiterName, rows: [] };
    item.rows.push(candidate);
    groups.set(key, item);
  }
  return [...groups.values()].sort((a, b) => b.period.localeCompare(a.period) || a.recruiterName.localeCompare(b.recruiterName, 'ru')).map(item => {
    const totals = reportTotals(reportEntries(item.rows, selectedRange), selectedRange);
    totals.incomplete = item.rows.filter(hasCandidateIssues).length;
    return { period: item.period, recruiterId: item.recruiterId, recruiterName: item.recruiterName, totals };
  });
}
