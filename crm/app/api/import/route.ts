import {can} from '@/lib/access-types';
import { assertOrigin, errorResponse, requireUser } from '@/lib/auth';
import { importWorkbook } from '@/lib/import';
import { ApiError } from '@/lib/store';
export const runtime = 'nodejs';
export const maxDuration = 120;
export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const user = requireUser(request);
    if (!can(user,'import')||!can(user,'viewAll')) throw new ApiError('Импорт доступен руководителю и администратору', 403);
    const size = Number(request.headers.get('content-length') || 0);
    if (size > 65 * 1024 * 1024) throw new ApiError('Максимальный размер книги — 64 МБ', 413);
    const form = await request.formData();
    const mode = form.get('mode') ?? 'import';
    if (mode !== 'preview' && mode !== 'import') throw new ApiError('Допустимые режимы: проверка или импорт');
    const file = form.get('file');
    if (!(file instanceof File) || !/\.xlsx$/i.test(file.name)) throw new ApiError('Выберите файл Excel в формате .xlsx');
    if (file.size > 64 * 1024 * 1024) throw new ApiError('Максимальный размер книги — 64 МБ', 413);
    const field=(name:string)=>{const value=form.get(name);if(value===null)return '';if(typeof value!=='string')throw new ApiError(`Параметр «${name}» должен быть строкой`);return value;};
    let months:string[]=[];
    const monthValues=form.getAll('months');
    if(monthValues.length){
      if(monthValues.some(value=>typeof value!=='string'))throw new ApiError('Укажите корректные месяцы импорта');
      try{months=monthValues.length===1&&String(monthValues[0]).trim().startsWith('[')?JSON.parse(String(monthValues[0])):monthValues.flatMap(value=>String(value).split(',')).map(value=>value.trim()).filter(Boolean);}catch{throw new ApiError('Укажите корректные месяцы импорта');}
    }
    return Response.json(importWorkbook(user, new Uint8Array(await file.arrayBuffer()), { dryRun: mode === 'preview',from:field('from'),to:field('to'),recruiterId:field('recruiterId'),months }), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
