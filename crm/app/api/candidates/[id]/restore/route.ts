import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { restoreCandidate } from '@/lib/store';
export const runtime = 'nodejs';
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try { assertOrigin(request); const user = requireUser(request); const { id } = await context.params; return Response.json({ candidate: restoreCandidate(user, id, await bodyObject(request)) }); } catch (error) { return errorResponse(error); }
}
