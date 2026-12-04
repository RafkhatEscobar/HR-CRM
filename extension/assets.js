'use strict';
// Reads only explicitly available download links; never presses paid controls.
async function hhAssets(input){
 const result={assetsChecked:true};
 const address=new URL(location.href);
 if(address.protocol!=='https:'||!address.hostname.match(/^(?:[a-z0-9-]+\.)*hh\.kz$/i)||address.pathname!==`/resume/${input.id}`)return result;
 function encode(bytes){let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(text);}
 async function download(url,maxBytes){
  const response=await fetch(url,{credentials:new URL(url).origin===location.origin?'same-origin':'omit',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Файл недоступен');
  if(Number(response.headers.get('content-length')||0)>maxBytes)throw Error('Файл слишком большой');
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes)throw Error('Файл слишком большой');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}return {bytes,type:response.headers.get('content-type')||'',url:response.url};
 }
 const photo=document.querySelector('img[data-qa="resume-photo-image"], [data-qa="resume-photo"] img, [data-qa="resume-personal-photo"] img, [data-qa*="resume-photo"] img');
 if(photo){try{const url=new URL(photo.currentSrc||photo.src,location.href);if(url.protocol==='https:'){const file=await download(url.href,2000000);const type=file.bytes[0]===0xff&&file.bytes[1]===0xd8?'jpeg':file.bytes[0]===0x89&&file.bytes[1]===0x50?'png':null;if(type)result.photo=`data:image/${type};base64,${encode(file.bytes)}`;}}catch{}}
 const pdf=[...document.querySelectorAll('a[href]')].map(a=>({url:new URL(a.href,location.href),qa:a.getAttribute('data-qa')||''})).find(({url,qa})=>url.origin===location.origin&&(url.pathname.includes('/resume_converter/')||/\.pdf$/i.test(url.pathname)||/pdf/i.test(qa))&&(/\.pdf(?:$|[/?])/i.test(url.pathname)||url.searchParams.get('type')==='pdf'||url.searchParams.get('format')==='pdf'||/pdf/i.test(qa)));
 if(pdf){try{const file=await download(pdf.url.href,12000000);if(new URL(file.url).origin!==location.origin||String.fromCharCode(...file.bytes.subarray(0,5))!=='%PDF-')throw Error('HH не вернул PDF');result.pdfBase64=encode(file.bytes);result.pdfOrigin='hh';}catch(error){result.pdfError=error.message;}}
 return result;
}
