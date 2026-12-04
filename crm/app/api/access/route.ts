import {assertOrigin,bodyObject,errorResponse,requireUser} from '@/lib/auth';
import {accessData,saveAccess} from '@/lib/access';
export const runtime='nodejs';export const dynamic='force-dynamic';
export function GET(request:Request){try{return Response.json(accessData(requireUser(request)),{headers:{'Cache-Control':'no-store'}});}catch(e){return errorResponse(e);}}
export async function POST(request:Request){try{assertOrigin(request);return Response.json({user:saveAccess(requireUser(request),await bodyObject(request))});}catch(e){return errorResponse(e);}}
