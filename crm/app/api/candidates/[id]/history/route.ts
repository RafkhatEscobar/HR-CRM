import { errorResponse, requireUser } from '@/lib/auth';
import { historyFor } from '@/lib/store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try { const user = requireUser(request); const { id } = await context.params; return Response.json({ history: historyFor(user, id) }, { headers: { 'Cache-Control': 'no-store' } }); } catch (error) { return errorResponse(error); }
}
