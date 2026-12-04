import {assertOrigin,bodyObject,errorResponse,requireUser} from '@/lib/auth';
import {backupStatus,createBackup,downloadBackup,restoreBackup} from '@/lib/backups';
import {ApiError} from '@/lib/store';
export const runtime='nodejs';export const dynamic='force-dynamic';
export function GET(request:Request){try{const actor=requireUser(request),id=new URL(request.url).searchParams.get('download');if(id)return new Response(downloadBackup(actor,id),{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+id+'"','Cache-Control':'no-store'}});return Response.json(backupStatus(actor),{headers:{'Cache-Control':'no-store'}});}catch(e){return errorResponse(e);}}
export async function POST(request:Request){try{assertOrigin(request);const actor=requireUser(request),input=await bodyObject(request);if(input.action==='create')return Response.json({id:await createBackup(actor)});if(input.action==='restore')return Response.json(await restoreBackup(actor,String(input.id||''),input.confirmation));throw new ApiError('Неизвестное действие');}catch(e){return errorResponse(e);}}
