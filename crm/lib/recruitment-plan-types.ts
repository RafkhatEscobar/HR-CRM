export const planMetrics = [
  ['interviews', 'Собеседования'],
  ['hires', 'Приёмы'],
  ['expectedHires', 'Ожидается приём'],
] as const;

export type PlanMetric = typeof planMetrics[number][0];
export type PlanTargets = Record<PlanMetric, number>;
export type RecruitmentPlan = {
  month: string;
  recruiterId: string;
  recruiterName: string;
  direction: string;
  targets: PlanTargets;
  version: number;
  updatedAt: string;
  updatedBy: string;
};
export type RecruitmentPlansData = {
  month: string;
  plans: RecruitmentPlan[];
  overallHirePlans: { recruiterId: string; recruiterName: string; target: number }[];
  canEdit: boolean;
};
