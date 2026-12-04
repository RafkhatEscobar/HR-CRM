import type { User, Role } from './types';
export const PERMISSIONS = {
  viewAll:'Просмотр кандидатов всей команды', editAll:'Изменение чужих кандидатов и назначение ответственного',
  delete:'Удаление и восстановление кандидатов', export:'Выгрузка Excel', import:'Импорт Excel',
  dictionaries:'Изменение справочников', vacancies:'Управление вакансиями', knowledge:'Публикация материалов базы знаний',
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const permissionKeys=Object.keys(PERMISSIONS) as Permission[];
export function defaults(role:Role):Permission[]{return permissionKeys.filter(key=>role!=='recruiter'||key==='delete'||key==='export');}
export function can(user:User,key:Permission){return user.id==='admin'||(user.permissions??defaults(user.role)).includes(key);}
export function canExportTeam(user: User) { return user.role !== 'recruiter' && can(user, 'viewAll') && can(user, 'export'); }
