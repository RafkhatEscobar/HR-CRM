import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { changeStaffStatus, staffStatusData } from '@/lib/staff-status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };

export function GET(request: Request) {
  try { return Response.json(staffStatusData(requireUser(request)), { headers }); }
  catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const actor = requireUser(request);
    return Response.json(changeStaffStatus(actor, await bodyObject(request)), { headers });
  } catch (error) { return errorResponse(error); }
}
