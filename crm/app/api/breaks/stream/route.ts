import { currentUser, errorResponse, requireUser } from '@/lib/auth';
import { effectiveSchedule } from '@/lib/break-store';
import { breakEventStream } from '@/lib/break-stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  try {
    const user = requireUser(request);
    const stream = breakEventStream(request.signal, user.id, () => {
      const actor = currentUser(request);
      return actor?.id === user.id ? effectiveSchedule(actor).schedule : null;
    });
    return new Response(stream, { headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    } });
  } catch (error) { return errorResponse(error); }
}
