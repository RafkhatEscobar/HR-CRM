export const BASE_PATH = process.env.NEXT_PUBLIC_HR_BASE_PATH || '/voronkahr';

export function appPath(path: '' | `/${string}` = ''): string {
  return `${BASE_PATH}${path}`;
}

export const API_BASE = appPath('/api');
