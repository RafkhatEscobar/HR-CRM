import {can} from '@/lib/access-types';
import { errorResponse, requireUser } from '@/lib/auth';
import { buildWorkbook } from '@/lib/export';
import { ApiError } from '@/lib/store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  try {
    const user = requireUser(request);
    if (!can(user,'import')||!can(user,'viewAll')) throw new ApiError('Импорт доступен руководителю и администратору', 403);
    return new Response(Buffer.from(buildWorkbook([])), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="HR-Import-Template.xlsx"', 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
