import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { breakState, updateBreaks } from '@/lib/break-store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  try { return Response.json(breakState(requireUser(request)), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (error) { return errorResponse(error); }
}
export async function POST(request: Request) {
  try { assertOrigin(request); return Response.json(updateBreaks(requireUser(request), await bodyObject(request)), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (error) { return errorResponse(error); }
}
