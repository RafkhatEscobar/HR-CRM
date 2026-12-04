import type { Role } from './types';

export const TEAM_SCREENS = [
  'workspace', 'candidates', 'candidate', 'analytics', 'knowledge', 'team', 'vacancies',
  'chat', 'profiles', 'settings', 'favorites', 'reports', 'workload', 'references',
  'transfer', 'interviews', 'archive', 'ranking', 'reserve', 'my-team', 'other',
] as const;

export type TeamScreen = typeof TEAM_SCREENS[number];
export type TeamView = { screen: TeamScreen; city?: string; direction?: string; company?: string };
export type TeamViewInput = TeamView & { candidateId?: string };

export type TeamActivityPerson = {
  id: string; name: string; role: Role; current: TeamView | null; lastSeen: string | null;
};
export type TeamActivityGroup = {
  staffId: string; staffName: string; staffRole: Role; screen: 'candidate' | 'vacancies';
  city: string; direction: string; company: string; count: number;
};
export type TeamActivityDay = { date: string; total: number; groups: TeamActivityGroup[] };
export type TeamActivityData = {
  today: string; yesterday: string; trackedFrom: string | null; staff: TeamActivityPerson[]; days: TeamActivityDay[];
};
