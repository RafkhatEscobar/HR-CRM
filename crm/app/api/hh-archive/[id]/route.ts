import {requireUser,errorResponse} from '@/lib/auth';
import {getHhRecord} from '@/lib/hh-archive';
import {ensureHhPdf} from '@/lib/hh-pdf';
import {resumeHtml} from '@/lib/hh-resume-view';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{
 const user=requireUser(request),{id}=await params,record=getHhRecord(user.id,id),url=new URL(request.url);
 if(url.searchParams.get('view')==='html')return new Response(resumeHtml(record),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"}});
 const pdf=await ensureHhPdf(user.id,id);
 return new Response(new Uint8Array(pdf.file),{headers:{'Content-Type':'application/pdf','Content-Length':String(pdf.file.length),'Content-Disposition':`${url.searchParams.get('download')==='1'?'attachment':'inline'}; filename="resume-${id}.pdf"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-HH-PDF-Source':pdf.source}});
}catch(error){return errorResponse(error);}}
