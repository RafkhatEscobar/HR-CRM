import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
export async function testTeam({request,login,check,admin,a,b,manager,dict,input,candidate,suffix,password}){
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Qyzylorda'}).format(new Date()),month=today.slice(0,7);
  let director,vacancy,topic,post,media,id;
  const mutate=(actor,body)=>request('/team',{method:'POST',cookie:actor.cookie,body});
  const team=async(actor=admin)=>(await request('/team',{cookie:actor.cookie})).data;
  await check(async()=>{
    assert.equal((await request('/team')).response.status,401);
    const result=await request('/users',{method:'POST',cookie:admin.cookie,body:{name:`Директор ${suffix}`,login:`director-${suffix}`,password,role:'director',active:true}});
    assert.equal(result.response.status,201,JSON.stringify(result.data));director=await login(result.data.user.login,password);
    assert.equal(director.user.role,'director');assert((await request('/data',{cookie:director.cookie})).data.candidates.length>=3);
    assert.equal((await request('/users',{method:'POST',cookie:director.cookie,body:{name:'Нет доступа'}})).response.status,403);
    assert.equal((await mutate(a,{action:'vacancy'})).response.status,403);
  });
  await check(async()=>{
    const r=await mutate(a,{action:'presence',device:'qa-device',activity:'candidate'});assert.equal(r.response.status,200);
    const p=(await team()).profiles.find(p=>p.id===a.user.id);assert(p.online);assert.equal(p.activity,'candidate');assert(!('login' in p));assert(!('password_hash' in p));
    await mutate(a,{action:'presence',device:'qa-device-2',activity:'online'});await mutate(a,{action:'presence',device:'qa-device',activity:'offline'});assert((await team()).profiles.find(p=>p.id===a.user.id).online,'Other active tab must keep presence');await mutate(a,{action:'presence',device:'qa-device-2',activity:'away'});assert(!(await team()).profiles.find(p=>p.id===a.user.id).online);
    assert.equal((await mutate(a,{action:'profile',id:b.user.id,bio:'spoof'})).response.status,403);
    assert.equal((await mutate(a,{action:'profile',bio:'Рекрутер региона',avatar:''})).response.status,200);assert.equal((await team()).profiles.find(p=>p.id===a.user.id).bio,'Рекрутер региона');
  });
  await check(async()=>{
    const result=await mutate(manager,{action:'vacancy',city:dict.cities[0],direction:dict.directions[0],total:2,openedOn:`${month}-01`,assignments:[{recruiterId:a.user.id,target:1}],note:'Тест вакансий'});assert.equal(result.response.status,200,JSON.stringify(result.data));vacancy=result.data.vacancy;assert.equal(vacancy.remaining,2);
    const temp=await mutate(director,{action:'vacancy',...vacancy,assignments:[{recruiterId:a.user.id,target:1,from:`${month}-01`,until:`${month}-28`}]});assert.equal(temp.response.status,200,JSON.stringify(temp.data));vacancy=temp.data.vacancy;
    assert.equal((await mutate(manager,{action:'vacancy',...vacancy,assignments:[{recruiterId:a.user.id,target:1,from:today,until:today}]})).response.status,403,'Manager must not alter director temporary assignments');
    assert.equal((await mutate(manager,{action:'vacancy',...vacancy,version:vacancy.version-1})).response.status,409);
    assert.equal((await mutate(director,{action:'vacancy',...vacancy,assignments:[{recruiterId:a.user.id,target:3}]})).response.status,400,'Assigned plan must not exceed total');
  });
  await check(async()=>{
    const result=await request(`/candidates/${candidate.id}`,{method:'PATCH',cookie:a.cookie,body:{version:candidate.version,hired:true,hireDate:today,internshipRejected:false,refusalReason:''}});assert.equal(result.response.status,200,JSON.stringify(result.data));candidate=result.data.candidate;assert.equal(candidate.hired,true,JSON.stringify(candidate));
    const latest=await team();assert.equal(latest.vacancies.find(v=>v.id===vacancy.id).remaining,1);assert.equal(latest.profiles.find(p=>p.id===a.user.id).monthHires,1);
    const repeat=await request(`/candidates/${candidate.id}`,{method:'PATCH',cookie:a.cookie,body:{version:candidate.version,comment:'Повторное сохранение'}});candidate=repeat.data.candidate;assert.equal((await team()).vacancies.find(v=>v.id===vacancy.id).remaining,1,'Save must not double consume');
    const deleted=await request(`/candidates/${candidate.id}`,{method:'DELETE',cookie:a.cookie,body:{version:candidate.version}});assert.equal(deleted.response.status,200);candidate=deleted.data.candidate;assert.equal((await team()).vacancies.find(v=>v.id===vacancy.id).remaining,2);
    const restore=await request(`/candidates/${candidate.id}/restore`,{method:'POST',cookie:a.cookie,body:{version:candidate.version}});candidate=restore.data.candidate;assert.equal((await team()).vacancies.find(v=>v.id===vacancy.id).remaining,1);
  });
  await check(async()=>{
    const r=await request(`/candidates/${candidate.id}`,{method:'PATCH',cookie:a.cookie,body:{version:candidate.version,refusalReason:'Резерв',internshipRejected:true}});assert.equal(r.response.status,200);candidate=r.data.candidate;assert(!candidate.hired);assert(candidate.internshipRejected);
    assert.equal((await team()).vacancies.find(v=>v.id===vacancy.id).remaining,2);
    const response=await request('/export?scope=reserve',{cookie:manager.cookie,raw:true});const xml=strFromU8(unzipSync(new Uint8Array(await response.arrayBuffer()))['xl/worksheets/sheet1.xml']);assert(xml.includes(candidate.name));assert(xml.includes('Резерв'));
    const old=await request('/candidates',{method:'POST',cookie:a.cookie,body:{...input,name:`Архив ${suffix}`,callDate:'2025-01-15'}});assert.equal(old.response.status,201);
    for(const [scope,wanted] of [['archive',true],['candidates',false]]){const r=await request('/export?scope='+scope,{cookie:a.cookie,raw:true});const sheet=strFromU8(unzipSync(new Uint8Array(await r.arrayBuffer()))['xl/worksheets/sheet1.xml']);assert.equal(sheet.includes(`Архив ${suffix}`),wanted,scope);}
  });
  await check(async()=>{
    const form=new FormData();form.set('file',new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5l8AAAAASUVORK5CYII=','base64')],'screen.png',{type:'image/png'}));const result=await request('/media',{method:'POST',cookie:manager.cookie,body:form});assert.equal(result.response.status,201,JSON.stringify(result.data));media=result.data.media;
    assert.equal((await request(`/media/${media.id}`,{cookie:b.cookie,raw:true})).status,403,'Private unattached upload must stay private');
    const invalid=new FormData();invalid.set('file',new File(['<svg onload="alert(1)"></svg>'],'attack.png',{type:'image/png'}));assert.equal((await request('/media',{method:'POST',cookie:manager.cookie,body:invalid})).response.status,400);
    assert.equal((await mutate(manager,{action:'cityAvatar',city:dict.cities[0],mediaId:media.id})).response.status,403);
  });
  await check(async()=>{
    const result=await request('/chat',{method:'POST',cookie:manager.cookie,body:{peer:a.user.id,body:'Вопрос по кандидату',media:[media.id],candidateId:candidate.id,sticker:'✅'}});assert.equal(result.response.status,201,JSON.stringify(result.data));id=result.data.id;
    const received=await request(`/chat?peer=${manager.user.id}`,{cookie:a.cookie});assert.equal(received.response.status,200,JSON.stringify(received.data));const receive=received.data.messages;assert(receive.some(m=>m.id===id&&m.candidate.id===candidate.id&&m.media[0].id===media.id));
    assert(!(await request(`/chat?peer=${manager.user.id}`,{cookie:b.cookie})).data.messages.some(m=>m.id===id));assert.equal((await request(`/media/${media.id}`,{cookie:b.cookie,raw:true})).status,403);
    const file=await request(`/media/${media.id}`,{cookie:a.cookie,raw:true});assert.equal(file.status,200);assert.equal(file.headers.get('x-content-type-options'),'nosniff');
    const summary=(await request('/chat?summary=1',{cookie:a.cookie})).data.unread;assert(summary.some(m=>m.id===id));assert.equal((await request('/chat',{method:'POST',cookie:a.cookie,body:{action:'read',peer:manager.user.id,lastId:id}})).response.status,200);assert(!(await request('/chat?summary=1',{cookie:a.cookie})).data.unread.some(m=>m.id===id));
    assert.equal((await request('/chat',{method:'POST',cookie:b.cookie,body:{peer:a.user.id,body:'Нет доступа',media:[media.id]}})).response.status,403);
    assert.equal((await request('/chat',{method:'POST',cookie:manager.cookie,body:{peer:'general',body:'Нельзя раскрывать',candidateId:candidate.id}})).response.status,403);
    const publicMessage=await request('/chat',{method:'POST',cookie:b.cookie,body:{peer:'general',body:'Вопрос команде',sticker:'🔥'}});assert.equal(publicMessage.response.status,201);assert((await request('/chat?peer=general',{cookie:a.cookie})).data.messages.some(m=>m.id===publicMessage.data.id));
  });
  await check(async()=>{
    assert.equal((await mutate(a,{action:'topic',title:'Запрещено'})).response.status,403);
    const t=await mutate(manager,{action:'topic',title:'Скрипты звонков'});assert.equal(t.response.status,200);topic=t.data.id;
    const p=await mutate(director,{action:'post',topicId:topic,title:'Как общаться',body:'Инструкция',media:[],sticker:'✅'});assert.equal(p.response.status,200,JSON.stringify(p.data));post=(await team(a)).posts.find(v=>v.id===p.data.id);assert(post);
    assert.equal((await mutate(manager,{action:'post',...post,media:[media.id],body:'Обновление'})).response.status,200,'Other leader can edit and add their media');post=(await team()).posts.find(v=>v.id===post.id);
    assert.equal((await mutate(director,{action:'post',...post,media:post.media.map(m=>m.id),body:'Сохранено директором'})).response.status,200,'Existing post attachments must survive another leader editing');post=(await team()).posts.find(v=>v.id===post.id);
    assert.equal((await mutate(a,{action:'post',...post,media:[]})).response.status,403);
    assert.equal((await request(`/media/${media.id}`,{cookie:b.cookie,raw:true})).status,200,'Published attachment is visible to team');
    assert.equal((await mutate(a,{action:'reaction',id:post.id,sticker:'✅'})).response.status,200);assert((await team(a)).posts.find(p=>p.id===post.id).reactions.find(r=>r.sticker==='✅').mine);
    await mutate(a,{action:'reaction',id:post.id,sticker:'✅'});assert(!(await team(a)).posts.find(p=>p.id===post.id).reactions.some(r=>r.sticker==='✅'));
    assert.equal((await mutate(manager,{action:'deletePost',id:post.id,version:post.version-1})).response.status,409);
    assert.equal((await mutate(manager,{action:'deletePost',id:post.id,version:post.version})).response.status,200);
    assert.equal((await request(`/media/${media.id}`,{cookie:b.cookie,raw:true})).status,403,'Deleted public post must revoke access, private DM must remain private');
  });
  await check(async()=>{
    const r=await request(`/media/${media.id}`,{cookie:a.cookie,raw:true});assert.equal(r.status,200,'DM participant retains file after public post deletion');
    assert((await team(director)).activityLog.some(e=>/Вакансии/.test(e.action)));assert.equal((await team(a)).activityLog.length,0);
  });
}
