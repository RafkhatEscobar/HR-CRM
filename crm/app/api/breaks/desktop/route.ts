import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { desktopBreakStatus, revokeDesktopBreaks } from '@/lib/break-desktop';
import { claimDesktopBreak } from '@/lib/break-store';
import { ApiError } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export function GET(request: Request) {
  try { return Response.json(desktopBreakStatus(request, requireUser(request)), { headers }); }
  catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    assertOrigin(request);
    const actor = requireUser(request);
    const input = await bodyObject(request);
    if (input.action === 'claim') return Response.json({ event: claimDesktopBreak(actor, input.eventId) }, { headers });
    if (input.action === 'revoke') { revokeDesktopBreaks(request, actor); return Response.json({ ok: true }, { headers }); }
    throw new ApiError('Неизвестное действие фонового помощника');
  } catch (error) { return errorResponse(error); }
}
