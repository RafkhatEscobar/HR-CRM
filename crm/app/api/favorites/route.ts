import { assertOrigin, bodyObject, errorResponse, requireUser } from '@/lib/auth';
import { listFavorites, removeFavorite, saveFavorite } from '@/lib/favorites';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(request:Request){try{return Response.json({favorites:listFavorites(requireUser(request))},{headers:{'Cache-Control':'no-store'}});}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{assertOrigin(request);return Response.json({favorite:saveFavorite(requireUser(request),await bodyObject(request))});}catch(error){return errorResponse(error);}}
export async function DELETE(request:Request){try{assertOrigin(request);removeFavorite(requireUser(request),await bodyObject(request));return Response.json({ok:true});}catch(error){return errorResponse(error);}}
