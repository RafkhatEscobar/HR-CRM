import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { pollAction, polls } from '@/lib/management';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(request:Request){try{return Response.json({polls:polls(requireUser(request))},{headers:{'Cache-Control':'no-store'}});}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{assertOrigin(request);return Response.json({id:pollAction(requireUser(request),await bodyObject(request))});}catch(error){return errorResponse(error);}}
