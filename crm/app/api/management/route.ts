import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { managementData, savePlan } from '@/lib/management';
import { localToday } from '@/lib/types';
import { ApiError } from '@/lib/store';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(request:Request){try{
 const actor=requireUser(request),params=new URL(request.url).searchParams;
 const hasFrom=params.has('from'),hasTo=params.has('to');
 if(hasFrom!==hasTo)throw new ApiError('Укажите обе даты периода.');
 const range=hasFrom?{from:params.get('from')||'',to:params.get('to')||''}:undefined;
 return Response.json(managementData(actor,params.get('month')||localToday().slice(0,7),range),{headers:{'Cache-Control':'no-store'}});
}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{assertOrigin(request);savePlan(requireUser(request),await bodyObject(request));return Response.json({ok:true});}catch(error){return errorResponse(error);}}
