import { errorResponse, requireUser } from '@/lib/auth';
import { breakAudioFile } from '@/lib/break-store';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
async function respond(request: Request, context: { params: Promise<{ id: string }> }, head = false) {
  try {
    const actor = requireUser(request), { id } = await context.params, { audio: meta, file } = breakAudioFile(actor, id);
    const headers: Record<string, string> = { 'Content-Type': meta.mime, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(meta.name)}`, 'Cache-Control': 'private, no-cache', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', ETag: `"hr-break-${id}"` };
    if (request.headers.get('if-none-match') === headers.ETag && !request.headers.has('range')) return new Response(null, { status: 304, headers });
    const size = meta.size;
    const range = request.headers.get('range');
    if (range) {
      const match = range.match(/^bytes=(\d*)-(\d*)$/);
      if (!match || !match[1] && !match[2]) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
      const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      headers['Content-Length'] = String(end - start + 1);
      const stream = head ? null : Readable.toWeb(createReadStream(file, { start, end, signal: request.signal })) as ReadableStream<Uint8Array>;
      return new Response(stream, { status: 206, headers });
    }
    headers['Content-Length'] = String(size);
    const stream = head ? null : Readable.toWeb(createReadStream(file, { signal: request.signal })) as ReadableStream<Uint8Array>;
    return new Response(stream, { headers });
  } catch (error) { return errorResponse(error); }
}
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) { return respond(request, context); }
export async function HEAD(request: Request, context: { params: Promise<{ id: string }> }) { return respond(request, context, true); }
