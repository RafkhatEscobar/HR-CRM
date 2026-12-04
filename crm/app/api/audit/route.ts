import { errorResponse, requireUser } from '@/lib/auth';
import { auditFor } from '@/lib/store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  try { return Response.json({ entries: auditFor(requireUser(request)) }, { headers: { 'Cache-Control': 'no-store' } }); } catch (error) { return errorResponse(error); }
}
