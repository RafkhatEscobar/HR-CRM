import { bodyObject, errorResponse } from '@/lib/auth';
import { assertNativeDesktopRequest, pairDesktopBreaks, pollDesktopBreaks, revokeDesktopDevice } from '@/lib/break-desktop';
import { ApiError } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  try {
    assertNativeDesktopRequest(request);
    const input = await bodyObject(request);
    if (input.action === 'pair' && Object.keys(input).length === 2) return Response.json(pairDesktopBreaks(input.code), { headers });
    if (input.action === 'poll' && Object.keys(input).length === 1) return Response.json(pollDesktopBreaks(request), { headers });
    if (input.action === 'revoke' && Object.keys(input).length === 1) { revokeDesktopDevice(request); return Response.json({ ok: true }, { headers }); }
    throw new ApiError('Неизвестное действие фонового помощника');
  } catch (error) { return errorResponse(error); }
}
