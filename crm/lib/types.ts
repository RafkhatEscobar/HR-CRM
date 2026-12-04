export type Role = 'admin' | 'director' | 'manager' | 'recruiter';
export type User = { permissions?:import('./access-types').Permission[]; id: string; name: string; login: string; role: Role; active: boolean; managerId: string | null; createdAt: string };
export type Candidate = { importIssues?:string[]; importOriginal?:Record<string,string>; importSource?:{sheet:string;row:number}; workflowStage?:string; id: string; recruiterId: string; recruiterName: string; name: string; phone: string; city: string; company: string; direction: string; source: string; callDate: string; contact: boolean; result: string; interviewAt: string; interviewTime?:string; refusalReason: string; comment: string; invited?: boolean; attended?: boolean; arrivalDates?: string[]; scriptChecks?: Record<string, boolean>; questionnaire?: boolean; training?: boolean; internshipRejected?: boolean; hired?: boolean; hireDate?: string; expectedHireDate?: string; createdAt: string; updatedAt: string; version: number; deletedAt?: string; deleteReason?: string };
export type Dictionaries = { cities: string[]; companies: string[]; directions: string[]; sources: string[]; results: string[]; refusalReasons: string[] };
export type HistoryEntry = { id: number; candidateId: string; actorName: string; action: string; createdAt: string };
export type AuditEntry = HistoryEntry & {candidateName:string;eventType:'create'|'update'|'delete'|'restore'|'import';changes?:{field:string;before:unknown;after:unknown}[]};
export type Favorite = { candidateId:string;addedAt:string;updatedAt:string;expiresAt:string;note:string };
export type CandidateDefaults = Pick<Candidate, 'city' | 'company' | 'direction' | 'source' | 'callDate'>;
export type Bootstrap = { user: User; users: User[]; dictionaries: Dictionaries; candidates: Candidate[]; candidateDefaults: CandidateDefaults | null; favorites:Favorite[]; metadata: { imported: number; skipped?: number; dateMin?: string; dateMax?: string; [key: string]: unknown } };
export const ROLE_LABELS: Record<Role,string> = { admin: 'Администратор', director: 'Исполнительный директор', manager: 'Руководитель отдела рекрутинга', recruiter: 'Рекрутер' };
export const STAGES = ['Новый', 'Нет контакта', 'В работе', 'Собеседование', 'Ожидается приём', 'Принят', 'Отказ'] as const;
export function stageFor(result: string, contact = true): string {
  const r = result.toLowerCase();
  if (/ожидается при[её]м/.test(r)) return 'Ожидается приём';
  if (/отказ|не подходит|не прош[её]л|не яв|передумал/.test(r)) return 'Отказ';
  if (/стажиров|обучен/.test(r)) return 'Обучение';
  if (/принят|трудоустр|выход|оформлен|нанят|работает/.test(r)) return 'Принят';
  if (/собесед|интервью/.test(r)) return 'Собеседование';
  if (/не дозвон|недозвон|нет контакт|не отвечает|не доступ|недоступ|занят|отключ/.test(r) || !contact) return 'Нет контакта';
  if (!result || /новый|новая/.test(r)) return 'Новый';
  return 'В работе';
}
export function hasCandidateIssues(c: Pick<Candidate,'importIssues'>): boolean { return Boolean(c.importIssues?.length); }
export function candidateStage(c: Candidate): string { if(hasCandidateIssues(c))return 'Новый'; if(c.workflowStage)return c.workflowStage; if(c.internshipRejected || /отказ/i.test(c.result)) return 'Отказ'; if(stageFor(c.result,c.contact)==='Ожидается приём')return 'Ожидается приём'; if(c.hired) return 'Принят'; if(c.training) return 'Обучение'; if(c.attended || c.invited || c.interviewAt) return 'Собеседование'; return stageFor(c.result,c.contact); }
export function localToday(): string { return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Qyzylorda',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
export function isReserve(c: Candidate): boolean { return candidateStage(c)==='Отказ' && c.refusalReason.trim().toLowerCase()==='резерв'; }
