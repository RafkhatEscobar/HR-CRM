import {ensureBackupSchedule} from '@/lib/backups';
import { assertOrigin, bodyObject, cookieHeader, currentUser, errorResponse, login, logout } from '@/lib/auth';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  try { ensureBackupSchedule();return Response.json({ user: currentUser(request) }, { headers: { 'Cache-Control': 'no-store' } }); } catch (error) { return errorResponse(error); }
}
export async function POST(request: Request) {
  try { assertOrigin(request); const result = login(await bodyObject(request), request); logout(request); return Response.json({ user: result.user }, { headers: { 'Set-Cookie': cookieHeader(result.token, request), 'Cache-Control': 'no-store' } }); } catch (error) { return errorResponse(error); }
}
export function DELETE(request: Request) {
  try { assertOrigin(request); logout(request); return Response.json({ ok: true }, { headers: { 'Set-Cookie': cookieHeader('', request, true), 'Cache-Control': 'no-store' } }); } catch (error) { return errorResponse(error); }
}
