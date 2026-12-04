import {assertOrigin, bodyObject, errorResponse, requireUser} from '@/lib/auth';
import {recruiterBreakSchedules, updateRecruiterBreakSchedule} from '@/lib/break-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = {'Cache-Control': 'no-store'};

export function GET(request: Request) {
  try { return Response.json(recruiterBreakSchedules(requireUser(request)), {headers}); }
  catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    return Response.json(updateRecruiterBreakSchedule(requireUser(request), await bodyObject(request)), {headers});
  } catch (error) { return errorResponse(error); }
}
