import { errorResponse, requireUser } from '@/lib/auth';
import { can } from '@/lib/access-types';
import { ApiError, getDb } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  try {
    const user = requireUser(request);
    if (user.role === 'recruiter' || !can(user, 'viewAll')) throw new ApiError('Отчёт доступен руководителям', 403);

    const month = new URL(request.url).searchParams.get('month') || '';
    if (!/^(?:19\d{2}|20\d{2}|21\d{2}|2200)-(?:0[1-9]|1[0-2])$/.test(month)) throw new ApiError('Выберите месяц');

    const db = getDb();
    const additions = db.prepare(`
      SELECT date(created_at, '+5 hours') AS day, actor_name AS actor, event_type AS kind, count(*) AS total
      FROM history
      WHERE event_type IN ('create', 'import') AND strftime('%Y-%m', created_at, '+5 hours') = ?
      GROUP BY day, actor, kind
      ORDER BY day DESC, actor, kind
    `).all(month);
    const hasManagementLog = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'hr_management_log'").get();
    const dictionaryAdds = hasManagementLog ? db.prepare(`
      SELECT id, date(created_at, '+5 hours') AS day, actor_name AS actor, action
      FROM hr_management_log
      WHERE action LIKE 'Справочник %: add «%' AND strftime('%Y-%m', created_at, '+5 hours') = ?
      ORDER BY id DESC
    `).all(month) : [];

    return Response.json({ additions, dictionaryAdds }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
