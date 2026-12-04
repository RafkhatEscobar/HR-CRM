import {errorResponse,requireUser} from '@/lib/auth';
import {recommendations} from '@/lib/recommendations';
export const runtime='nodejs';export const dynamic='force-dynamic';
export function GET(request:Request){try{const user=requireUser(request),params=new URL(request.url).searchParams;return Response.json({recommendations:recommendations(user,params.get('city')||'',params.get('direction')||'')},{headers:{'Cache-Control':'no-store'}});}catch(e){return errorResponse(e);}}
