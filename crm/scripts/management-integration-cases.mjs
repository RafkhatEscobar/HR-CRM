import assert from 'node:assert/strict';
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate';
export async function testManagement({request,login,check,admin,a,manager,dict,password,suffix,origin,workbook,input}){
 const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Qyzylorda'}).format(new Date()).slice(0,7);
 await check(async()=>{
  assert.equal((await request('/management',{cookie:a.cookie})).response.status,403);
  assert.equal((await request('/dictionaries',{method:'POST',cookie:a.cookie,body:{}})).response.status,403);
  let state=(await request('/dictionaries',{cookie:manager.cookie})).data;
  const old=`QA-город-${suffix}`,renamed=`QA-переименован-${suffix}`;
  let r=await request('/dictionaries',{method:'POST',cookie:manager.cookie,body:{operation:'add',key:'cities',value:old,version:state.version}});assert.equal(r.response.status,200,JSON.stringify(r.data));state=r.data;
  assert(state.values.cities.includes(old));assert.equal((await request('/dictionaries',{method:'POST',cookie:manager.cookie,body:{operation:'add',key:'cities',value:'stale',version:state.version-1}})).response.status,409);
  r=await request('/dictionaries',{method:'POST',cookie:manager.cookie,body:{operation:'rename',key:'cities',previous:old,value:renamed,version:state.version}});assert.equal(r.response.status,200);state=r.data;assert(state.values.cities.includes(renamed));
  r=await request('/dictionaries',{method:'POST',cookie:manager.cookie,body:{operation:'delete',key:'cities',previous:renamed,version:state.version}});assert.equal(r.response.status,200);assert(!r.data.values.cities.includes(renamed));
 });
 await check(async()=>{
  assert.equal((await request('/management',{method:'POST',cookie:a.cookie,body:{recruiterId:a.user.id,month,target:10,version:0}})).response.status,403);
  let r=await request('/management',{method:'POST',cookie:manager.cookie,body:{recruiterId:a.user.id,month,target:10,version:0}});assert.equal(r.response.status,200,JSON.stringify(r.data));
  const data=(await request('/management?month='+month,{cookie:manager.cookie})).data;const row=data.workload.find(r=>r.id===a.user.id);assert.equal(row.target,10);assert(row.inProgress>=1);assert(data.plans.some(p=>p.recruiterId===a.user.id&&p.target===10));
  assert.equal((await request('/team',{cookie:a.cookie})).data.profiles.find(p=>p.id===a.user.id).monthTarget,10);
  assert.equal((await request('/management',{method:'POST',cookie:manager.cookie,body:{recruiterId:a.user.id,month,target:20,version:0}})).response.status,409);
 });
 let poll;
 await check(async()=>{
  const files=unzipSync(workbook);let xml=strFromU8(files['xl/worksheets/sheet1.xml']);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Qyzylorda'}).format(new Date()),serial=(Date.parse(today+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000;
  for(const [column,value] of [['N',1],['O',1],['P',1],['R',1],['S',serial]])xml=xml.replace(new RegExp(`<c r="${column}3"[^>]*?(?:/>|>[\\s\\S]*?</c>)`),`<c r="${column}3" s="20"><v>${value}</v></c>`);
  xml=xml.replace(/<c r="J3"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/,'<c r="J3" s="20" t="inlineStr"><is><t>Принят</t></is></c>');
  xml=xml.replace(/<c r="U3"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/,'<c r="U3" s="20" t="inlineStr"><is><t>Полные данные после импорта</t></is></c>');files['xl/worksheets/sheet1.xml']=strToU8(xml);const bytes=zipSync(files);
  const form=(mode,update)=>{const result=new FormData();result.append('file',new File([bytes],'complete.xlsx'));result.append('mode',mode);result.append('updateExisting',String(update));return result;};
  const plain=await request('/import',{method:'POST',cookie:manager.cookie,body:form('preview',false)});assert.equal(plain.data.skipped,0);assert.equal(plain.data.ready,1);
  const preview=await request('/import',{method:'POST',cookie:manager.cookie,body:form('preview',true)});assert.equal(preview.response.status,200,JSON.stringify(preview.data));assert.equal(preview.data.toUpdate,0);assert.equal(preview.data.ready,1);
  const row=preview.data.preview[0];for(const field of ['contact','invited','attended','questionnaire','training','hired'])assert.equal(row[field],true,field);assert.equal(row.hireDate,today);assert(row.interviewAt.includes('T'));assert.equal(row.comment,'Полные данные после импорта');
  const before=(await request('/data',{cookie:a.cookie})).data.candidates;
  const commit=await request('/import',{method:'POST',cookie:manager.cookie,body:form('import',true)});assert.equal(commit.response.status,200,JSON.stringify(commit.data));assert.equal(commit.data.updated,0);assert.equal(commit.data.imported,1);
  const after=(await request('/data',{cookie:a.cookie})).data.candidates;
  const actual=after.find(c=>!before.some(previous=>previous.id===c.id));assert(actual);assert.equal(actual.hired,true);assert.equal(actual.hireDate,today);assert.equal(actual.comment,row.comment);
  for(const previous of before)assert.deepEqual(after.find(c=>c.id===previous.id),previous,'The compatibility updateExisting flag must not overwrite an existing candidate');
  const repeat=await request('/import',{method:'POST',cookie:manager.cookie,body:form('preview',true)});assert.equal(repeat.data.ready,1);assert.equal(repeat.data.skipped,0);
 });
 await check(async()=>{
  assert.equal((await request('/polls',{method:'POST',cookie:a.cookie,body:{action:'create'}})).response.status,403);
  const r=await request('/polls',{method:'POST',cookie:manager.cookie,body:{action:'create',title:'Тест дедлайна',description:'Один ответ',options:['Да','Нет'],deadline:new Date(Date.now()+3600000).toISOString()}});assert.equal(r.response.status,200,JSON.stringify(r.data));poll=r.data.id;
  let vote=await request('/polls',{method:'POST',cookie:a.cookie,body:{action:'vote',id:poll,option:0}});assert.equal(vote.response.status,200);
  vote=await request('/polls',{method:'POST',cookie:a.cookie,body:{action:'vote',id:poll,option:1}});assert.equal(vote.response.status,200);
  const item=(await request('/polls',{cookie:a.cookie})).data.polls.find(p=>p.id===poll);assert.equal(item.total,1);assert.deepEqual(item.counts,[0,1]);assert.equal(item.myVote,1);assert(!item.respondents);
  const leader=(await request('/polls',{cookie:manager.cookie})).data.polls.find(p=>p.id===poll);assert.equal(leader.respondents.length,1);
  assert.equal((await request('/polls',{method:'POST',cookie:a.cookie,body:{action:'close',id:poll}})).response.status,403);
  assert.equal((await request('/polls',{method:'POST',cookie:manager.cookie,body:{action:'close',id:poll}})).response.status,200);
  assert.equal((await request('/polls',{method:'POST',cookie:a.cookie,body:{action:'vote',id:poll,option:0}})).response.status,409);
 });
 await check(async()=>{
  assert.equal((await request('/polls',{method:'POST',cookie:manager.cookie,body:{action:'create',title:'Просрочено',options:['Да','Нет'],deadline:'2020-01-01T00:00:00Z'}})).response.status,400);
  const r=await request('/polls',{method:'POST',cookie:manager.cookie,body:{action:'create',title:'Очень короткий срок',options:['Да','Нет'],deadline:new Date(Date.now()+1300).toISOString()}});assert.equal(r.response.status,200);
  await new Promise(resolve=>setTimeout(resolve,1400));assert.equal((await request('/polls',{method:'POST',cookie:a.cookie,body:{action:'vote',id:r.data.id,option:0}})).response.status,409,'Deadline enforced by server');
  assert.equal((await request('/polls',{method:'POST',cookie:manager.cookie,body:{action:'delete',id:poll}})).response.status,200);
 });
 await check(async()=>{
  const form=new FormData();form.append('file',new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5l8AAAAASUVORK5CYII=','base64')],'avatar.png',{type:'image/png'}));
  const r=await request('/media',{method:'POST',cookie:admin.cookie,body:form});assert.equal(r.response.status,201);const media=r.data.media;
  assert.equal((await request('/team',{method:'POST',cookie:admin.cookie,body:{action:'cityAvatar',city:dict.cities[0],mediaId:media.id}})).response.status,200);
  let response=await request('/media/'+media.id,{cookie:a.cookie,raw:true});assert.equal(response.status,200);const etag=response.headers.get('etag');assert(etag);assert.match(response.headers.get('vary'),/(?:^|,\s*)Cookie(?:,|$)/i);
  response=await fetch(origin+'/voronkahr/api/media/'+media.id,{headers:{Cookie:a.cookie,'If-None-Match':etag}});assert.equal(response.status,304);
  assert.equal((await fetch(origin+'/voronkahr/api/media/'+media.id,{headers:{'If-None-Match':etag}})).status,401,'Cached images still require authentication');
 });
 await check(async()=>{
  const account=await request('/users',{method:'POST',cookie:admin.cookie,body:{name:'Удаляемый '+suffix,login:'delete-'+suffix,password,role:'recruiter',active:true}});assert.equal(account.response.status,201);const user=account.data.user,session=await login(user.login,password);const created=await request('/candidates',{method:'POST',cookie:session.cookie,body:{...input,name:'История удалённого '+suffix}});assert.equal(created.response.status,201);const preservedId=created.data.candidate.id;const exportResponse=await request('/export',{cookie:session.cookie,raw:true});const historical=unzipSync(new Uint8Array(await exportResponse.arrayBuffer()));const historicalXml=strFromU8(historical['xl/worksheets/sheet1.xml']).replace(/<c r="U3"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/,'<c r="U3" s="20" t="inlineStr"><is><t>Историческое обновление</t></is></c>');historical['xl/worksheets/sheet1.xml']=strToU8(historicalXml);
  assert.equal((await request('/users/'+user.id,{method:'DELETE',cookie:manager.cookie})).response.status,403);
  assert.equal((await request('/users/'+user.id,{method:'DELETE',cookie:admin.cookie})).response.status,200);
  const beforeHistorical=(await request('/data',{cookie:manager.cookie})).data.candidates;
  const preserved=beforeHistorical.find(c=>c.id===preservedId);assert(preserved);assert.equal(preserved.recruiterName,user.name);
  const updateForm=new FormData();updateForm.append('file',new File([zipSync(historical)],'historical.xlsx'));updateForm.append('mode','import');updateForm.append('updateExisting','true');
  const historicalUpdate=await request('/import',{method:'POST',cookie:manager.cookie,body:updateForm});assert.equal(historicalUpdate.response.status,200,JSON.stringify(historicalUpdate.data));assert.equal(historicalUpdate.data.updated,0);assert.equal(historicalUpdate.data.imported,1);
  const afterHistorical=(await request('/data',{cookie:manager.cookie})).data.candidates;
  const refreshed=afterHistorical.find(c=>c.id===preservedId);assert.deepEqual(refreshed,preserved,'Append import must leave a deleted employee’s historical candidate unchanged');
  const importedCopy=afterHistorical.find(c=>!beforeHistorical.some(previous=>previous.id===c.id));assert(importedCopy&&importedCopy.id!==preservedId);assert.equal(importedCopy.comment,'Историческое обновление');
  const importedOwner=(await request('/users',{cookie:admin.cookie})).data.users.find(u=>u.id===importedCopy.recruiterId);assert(importedOwner&&!importedOwner.active,'A new specialist from a historical file must not receive active access');
  assert.equal((await request('/candidates/'+preservedId+'/history',{cookie:manager.cookie})).response.status,200);
  assert.equal((await request('/data',{cookie:session.cookie})).response.status,401);assert(!(await request('/users',{cookie:admin.cookie})).data.users.some(u=>u.id===user.id));assert(!(await request('/team',{cookie:admin.cookie})).data.profiles.some(p=>p.id===user.id));
  assert.equal((await request('/users/admin',{method:'DELETE',cookie:admin.cookie})).response.status,400);
  const inactive=await request('/users',{method:'POST',cookie:admin.cookie,body:{name:'Неактивный '+suffix,role:'recruiter',active:false}});assert.equal(inactive.response.status,201);assert.equal((await request('/users/'+inactive.data.user.id,{method:'DELETE',cookie:admin.cookie})).response.status,200);
 });
 await check(async()=>{
  const files=unzipSync(workbook),sheet=strFromU8(files['xl/worksheets/sheet1.xml']);
  const original=sheet.match(/<row r="3"[^>]*>[\s\S]*?<\/row>/)[0];
  const rows=[17,20].map((day,index)=>{
    const serial=(Date.parse('2026-03-'+day+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000;
    let row=original.replace(/<c r="H3"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/,`<c r="H3" s="22"><v>${serial}</v></c>`);
    if(index)row=row.replace(/<row r="3"/, '<row r="4"').replace(/(<c r="[A-U])3"/g,'$14"');
    return row;
  });
  files['xl/worksheets/sheet1.xml']=strToU8(sheet.replace(original,rows.join('')).replace('A1:U3','A1:U4').replace('A2:U3','A2:U4'));
  files['xl/workbook.xml']=strToU8(strFromU8(files['xl/workbook.xml']).replace(/(<sheet name=")[^"]+/, '$1Кандидаты_2025'));
  const form=new FormData();form.append('file',new File([zipSync(files)],'synthetic-source.xlsx'));form.append('mode','preview');
  const r=await request('/import',{method:'POST',cookie:manager.cookie,body:form});assert.equal(r.response.status,200,JSON.stringify(r.data));assert.equal(r.data.total,2);assert.equal(r.data.invalid,0);assert.equal(r.data.dateMin,'2026-03-17');assert.equal(r.data.dateMax,'2026-03-20');assert.equal(r.data.sheets[0].name,'Кандидаты_2025');assert.equal(r.data.skipped,0);assert.equal(r.data.ready,2);
 });
}
