import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { deleteCandidate, updateCandidate } from '@/lib/store';
export const runtime = 'nodejs';
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try { assertOrigin(request); const user = requireUser(request); const { id } = await context.params; return Response.json({ candidate: updateCandidate(user, id, await bodyObject(request)) }); } catch (error) { return errorResponse(error); }
}
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try { assertOrigin(request); const user = requireUser(request); const { id } = await context.params; return Response.json({ candidate: deleteCandidate(user, id, await bodyObject(request)) }); } catch (error) { return errorResponse(error); }
}
