import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { dictionaryState, editDictionary } from '@/lib/management';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(request:Request){try{requireUser(request);return Response.json(dictionaryState(),{headers:{'Cache-Control':'no-store'}});}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{assertOrigin(request);return Response.json(editDictionary(requireUser(request),await bodyObject(request)));}catch(error){return errorResponse(error);}}
