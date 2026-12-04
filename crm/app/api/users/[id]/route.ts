import { assertOrigin, bodyObject, errorResponse, requireAdmin } from '@/lib/auth';
import { saveUser } from '@/lib/store';
import { deleteRecruiter } from '@/lib/management';
export const runtime = 'nodejs';
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try { assertOrigin(request); const actor = requireAdmin(request); const { id } = await context.params; return Response.json({ user: saveUser(actor, await bodyObject(request), id) }); } catch (error) { return errorResponse(error); }
}
export async function DELETE(request:Request,context:{params:Promise<{id:string}>}){try{assertOrigin(request);const actor=requireAdmin(request),{id}=await context.params;deleteRecruiter(actor,id);return Response.json({ok:true});}catch(error){return errorResponse(error);}}
