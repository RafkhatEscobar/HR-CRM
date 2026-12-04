import { errorResponse, requireUser } from '@/lib/auth';
import { readMedia } from '@/lib/team-store';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
 try{const actor=requireUser(request),{id}=await context.params,metadata=readMedia(actor,id,true),etag=`"hr-${id}"`;const headers:Record<string,string>={'Content-Type':metadata.mime,'Cache-Control':'private, no-cache','ETag':etag,'Vary':'Cookie','X-Content-Type-Options':'nosniff','Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(metadata.name)}`,'Accept-Ranges':'bytes'};
 if(request.headers.get('if-none-match')===etag&&!request.headers.has('range'))return new Response(null,{status:304,headers});
 const media=readMedia(actor,id),bytes=Buffer.from(media.bytes),range=request.headers.get('range');if(range){const match=range.match(/^bytes=(\d*)-(\d*)$/);let start=0,end=bytes.length-1;if(!match)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${bytes.length}`}});if(!match[1])start=Math.max(0,bytes.length-Number(match[2]));else{start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}if(start>end||start>=bytes.length)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${bytes.length}`}});headers['Content-Range']=`bytes ${start}-${end}/${bytes.length}`;headers['Content-Length']=String(end-start+1);return new Response(bytes.subarray(start,end+1),{status:206,headers});}headers['Content-Length']=String(bytes.length);return new Response(bytes,{headers});}catch(error){return errorResponse(error);}
}
