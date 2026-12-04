import {chatAction} from '@/lib/chat-actions';
import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { chatSummary, markRead, messages, sendMessage } from '@/lib/team-store';
import { ApiError } from '@/lib/store';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(request:Request){try{const actor=requireUser(request),params=new URL(request.url).searchParams;const after=Number(params.get('after')||0),before=Number(params.get('before')||0);if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(before)||before<0)throw new ApiError('Некорректный номер сообщения');return Response.json(params.get('summary')==='1'?{unread:chatSummary(actor)}:{messages:messages(actor,params.get('peer')||'general',after,before,(params.get('search')||'').slice(0,200),params.get('pinned')==='1')},{headers:{'Cache-Control':'no-store'}});}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{assertOrigin(request);const actor=requireUser(request),input=await bodyObject(request);if(['edit','react','pin'].includes(String(input.action))){return Response.json({message:chatAction(actor,input)});}if(input.action==='read'){markRead(actor,input);return Response.json({ok:true});}return Response.json({id:sendMessage(actor,input)},{status:201});}catch(error){return errorResponse(error);}}
