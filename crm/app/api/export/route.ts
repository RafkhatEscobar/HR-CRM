import { errorResponse, requireUser } from '@/lib/auth';
import { buildWorkbook, filteredCandidates, selectedReportMetrics } from '@/lib/export';
import { ApiError } from '@/lib/store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  try {
    const user = requireUser(request);
    const params = new URL(request.url).searchParams;
    const group = params.get('group') || 'day';
    if (group !== 'day' && group !== 'month') throw new ApiError('Группировка отчёта: day или month');
    const metrics = selectedReportMetrics(params);
    const workbook = buildWorkbook(filteredCandidates(user, params), group, metrics, { from: params.get('from') || '', to: params.get('to') || '' });
    return new Response(Buffer.from(workbook), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="HR-funnel-${group}.xlsx"; filename*=UTF-8''${encodeURIComponent(`Воронка-HR-${group === 'day' ? 'день' : 'месяц'}.xlsx`)}`, 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
