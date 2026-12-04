import { errorResponse, requireUser } from '@/lib/auth';
import { candidateDefaults, dictionaries, listCandidates, listUsers, metadata } from '@/lib/store';
import { listFavorites } from '@/lib/favorites';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  try { const user = requireUser(request),candidates=listCandidates(user); return Response.json({ user, users: listUsers(user), candidates, candidateDefaults:candidateDefaults(user), favorites:listFavorites(user,candidates), dictionaries: dictionaries(), metadata: metadata() }, { headers: { 'Cache-Control': 'no-store' } }); } catch (error) { return errorResponse(error); }
}
