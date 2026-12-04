import { assertOrigin, errorResponse, requireUser } from '@/lib/auth';
import { ApiError } from '@/lib/store';
import { storeMedia } from '@/lib/team-store';
export const runtime='nodejs';
export async function POST(request:Request){try{assertOrigin(request);const actor=requireUser(request);if(Number(request.headers.get('content-length')||0)>25*1024*1024)throw new ApiError('Файл больше 24 МБ',413);const form=await request.formData(),file=form.get('file');if(!(file instanceof File)||file.size>24*1024*1024)throw new ApiError('Выберите файл до 24 МБ',413);return Response.json({media:storeMedia(actor,file.name,Buffer.from(await file.arrayBuffer()))},{status:201});}catch(error){return errorResponse(error);}}
