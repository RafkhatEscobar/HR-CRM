import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { recordTeamActivity, teamActivityData } from '@/lib/team-activity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };

export function GET(request: Request) {
  try { return Response.json(teamActivityData(requireUser(request)), { headers }); }
  catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const actor = requireUser(request);
    recordTeamActivity(actor, await bodyObject(request));
    return new Response(null, { status: 204, headers });
  } catch (error) { return errorResponse(error); }
}
