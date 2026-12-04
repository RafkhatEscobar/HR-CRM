import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { createCandidate } from '@/lib/store';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try { assertOrigin(request); const user = requireUser(request); const candidate = createCandidate(user, await bodyObject(request)); return Response.json({ candidate }, { status: 201 }); } catch (error) { return errorResponse(error); }
}
