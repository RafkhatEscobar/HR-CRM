import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { recruitmentPlans, saveRecruitmentPlan } from '@/lib/recruitment-plans';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export function GET(request: Request) {
  try {
    const month = new URL(request.url).searchParams.get('month');
    return Response.json(recruitmentPlans(requireUser(request), month), { headers });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const actor = requireUser(request);
    return Response.json({ plan: saveRecruitmentPlan(actor, await bodyObject(request)) }, { headers });
  } catch (error) { return errorResponse(error); }
}
