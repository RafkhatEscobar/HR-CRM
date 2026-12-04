import {acknowledgePost} from '@/lib/knowledge';
import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { ApiError } from '@/lib/store';
import { deletePost, deleteVacancy, heartbeat, reactPost, saveCityAvatar, savePost, saveProfile, saveTopic, saveVacancy, teamData } from '@/lib/team-store';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(request:Request){try{return Response.json(teamData(requireUser(request)),{headers:{'Cache-Control':'no-store'}});}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{assertOrigin(request);const actor=requireUser(request),input=await bodyObject(request);switch(input.action){
  case 'presence':heartbeat(actor,input);break;
  case 'profile':saveProfile(actor,input);break;
  case 'vacancy':return Response.json({vacancy:saveVacancy(actor,input)});
  case 'deleteVacancy':deleteVacancy(actor,input);break;
  case 'cityAvatar':saveCityAvatar(actor,input);break;
  case 'topic':return Response.json({id:saveTopic(actor,input)});
  case 'post':return Response.json({id:savePost(actor,input)});
  case 'deletePost':deletePost(actor,input);break;
  case 'acknowledge':acknowledgePost(actor,input);break;
  case 'reaction':reactPost(actor,input);break;
  default:throw new ApiError('Неизвестное действие');
}return Response.json({ok:true});}catch(error){return errorResponse(error);}}
