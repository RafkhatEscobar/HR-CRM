import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { bonusSummary, changeRecruitmentKnowledge, recruitmentKnowledge } from '@/lib/recruitment-knowledge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  try {
    const actor = requireUser(request);
    const params = new URL(request.url).searchParams;
    const month = params.get('month');
    const result = month === null ? recruitmentKnowledge() : bonusSummary(actor, month, params.get('recruiterId') || '');
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    return Response.json(changeRecruitmentKnowledge(requireUser(request), await bodyObject(request)), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
