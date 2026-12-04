import { assertOrigin, bodyObject, errorResponse, requireAdmin, requireUser } from '@/lib/auth';
import { listUsers, saveUser } from '@/lib/store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  try { const user = requireUser(request); return Response.json({ users: listUsers(user) }, { headers: { 'Cache-Control': 'no-store' } }); } catch (error) { return errorResponse(error); }
}
export async function POST(request: Request) {
  try { assertOrigin(request); const actor = requireAdmin(request); return Response.json({ user: saveUser(actor, await bodyObject(request)) }, { status: 201 }); } catch (error) { return errorResponse(error); }
}
