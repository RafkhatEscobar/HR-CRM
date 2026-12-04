import { assertOrigin, errorResponse, requireUser } from '@/lib/auth';
import { ApiError } from '@/lib/store';
import { storeBreakAudio } from '@/lib/break-store';
export const runtime = 'nodejs';
async function audioForm(request: Request): Promise<FormData> {
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError('Выберите аудиозапись');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      length += item.value.byteLength;
      if (length > 25 * 1024 * 1024) { await reader.cancel().catch(() => {}); throw new ApiError('Выберите аудиозапись до 24 МБ', 413); }
      chunks.push(item.value);
    }
  } finally { reader.releaseLock(); }
  try { return await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': request.headers.get('content-type') || '' } }).formData(); }
  catch { throw new ApiError('Передайте аудиозапись через форму загрузки'); }
}
export async function POST(request: Request) {
  try {
    assertOrigin(request); const actor = requireUser(request);
    if (Number(request.headers.get('content-length') || 0) > 25 * 1024 * 1024) throw new ApiError('Выберите аудиозапись до 24 МБ', 413);
    const file = (await audioForm(request)).get('file');
    if (!(file instanceof File) || file.size > 24 * 1024 * 1024) throw new ApiError('Выберите аудиозапись до 24 МБ', 413);
    return Response.json({ audio: storeBreakAudio(actor, file.name, Buffer.from(await file.arrayBuffer())) }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
