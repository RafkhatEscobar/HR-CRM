import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {unzipSync,strFromU8} from 'fflate';

export async function testWork({request,login,check,admin,a,b,manager,input,origin,dbPath}){
 let c,task,privateMessage,reply,post,copy;
 const act=(actor,body)=>request('/work',{method:'POST',cookie:actor.cookie,body});
 const data=async actor=>(await request('/data',{cookie:actor.cookie})).data;
 const work=async actor=>(await request('/work',{cookie:actor.cookie})).data;
 const bulk=(actor,rows,body)=>act(actor,{action:'bulk',candidates:rows.map(c=>({id:c.id,version:c.version})),...body});
 await check(async()=>{
  for(const route of ['/work','/access','/backups','/recommendations'])assert.equal((await request(route)).response.status,401);
  assert.equal((await request('/access',{cookie:a.cookie})).response.status,403);
  assert.equal((await request('/backups',{cookie:a.cookie})).response.status,403);
  const page=await fetch(origin+'/voronkahr');assert.equal(page.status,200);const html=await page.text();assert(html.includes('manifest.webmanifest'));assert(html.includes('apple'));
  const manifest=await (await fetch(origin+'/voronkahr/manifest.webmanifest')).json();assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/voronkahr');assert.equal(manifest.scope,'/voronkahr');
  for(const icon of manifest.icons){const r=await fetch(origin+icon.src);assert.equal(r.status,200);const bytes=new Uint8Array(await r.arrayBuffer());assert.deepEqual([...bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);}
  const swResponse=await fetch(origin+'/voronkahr/sw.js');assert.equal(swResponse.headers.get('service-worker-allowed'),'/voronkahr');const sw=await swResponse.text();assert(sw.includes("event.request.mode==='navigate'"));assert(!sw.includes('cache.put(event.request'));
  assert.equal((await fetch(origin+'/voronkahr/offline.html')).status,200);
 });
 await check(async()=>{
  const created=await request('/candidates',{method:'POST',cookie:a.cookie,body:{...input,phone:'+7 777 900-81-44',name:'Кандидат рабочего дня',duplicateAcknowledged:false}});assert.equal(created.response.status,201,JSON.stringify(created.data));c=created.data.candidate;
  const duplicate=await request('/candidates',{method:'POST',cookie:b.cookie,body:{...input,phone:'8 (777) 900-81-44'}});assert.equal(duplicate.response.status,201,JSON.stringify(duplicate.data));assert.notEqual(duplicate.data.candidate.id,c.id);assert.equal(duplicate.data.candidate.recruiterId,b.user.id);
  const matches=(await request('/work?phone='+encodeURIComponent('87779008144'),{cookie:b.cookie})).data.matches;
  assert.equal(matches.length,2);const masked=matches.find(row=>row.recruiterId===a.user.id);assert.equal(masked.accessible,false);assert(!('id' in masked));assert(!('city' in masked));assert(!JSON.stringify(masked).includes(c.name));assert(matches.some(row=>row.id===duplicate.data.candidate.id&&row.accessible));
  const own=(await request('/work?phone='+encodeURIComponent(c.phone),{cookie:a.cookie})).data.matches;assert(own.some(row=>row.id===c.id&&row.accessible));assert(own.some(row=>row.recruiterId===b.user.id&&!row.accessible&&!('id' in row)));
 });
 await check(async()=>{
  const dueAt=new Date(Date.now()-60000).toISOString();const created=await act(a,{action:'saveTask',candidateId:c.id,title:'Перезвонить кандидату',dueAt,kind:'call',note:'Уточнить решение'});assert.equal(created.response.status,200,JSON.stringify(created.data));
  task=(await work(a)).tasks.find(t=>t.id===created.data.id);assert.equal(task.status,'open');assert.equal(task.assigneeId,a.user.id);
  assert.equal((await request('/work?candidateId='+c.id,{cookie:b.cookie})).response.status,403);
  assert.equal((await act(b,{action:'saveTask',id:task.id,version:task.version,status:'done'})).response.status,403);
  assert.equal((await act(a,{action:'saveTask',id:task.id,version:task.version-1,status:'done'})).response.status,409);
  const notice=(await work(a)).notifications.find(n=>n.id.startsWith('task:'+task.id));assert(notice&&!notice.read);
  assert.equal((await act(b,{action:'read',ids:[notice.id]})).response.status,400);
  assert.equal((await act(a,{action:'read',ids:[notice.id]})).response.status,200);assert((await work(a)).notifications.find(n=>n.id===notice.id).read);
  assert.equal((await act(a,{action:'saveTask',id:task.id,version:task.version,status:'done'})).response.status,200);
  assert(!(await work(a)).notifications.some(n=>n.id.startsWith('task:'+task.id)));
  const timeline=(await request('/work?candidateId='+c.id,{cookie:a.cookie})).data;assert(timeline.history.some(h=>h.action.includes('выполнена')));
 });
 await check(async()=>{
  const created=await act(manager,{action:'saveTask',candidateId:c.id,assigneeId:a.user.id,title:'Согласовать встречу',dueAt:new Date(Date.now()+86400000).toISOString(),kind:'meeting'});assert.equal(created.response.status,200,JSON.stringify(created.data));
  assert((await work(a)).notifications.some(n=>n.kind==='task'&&n.body.includes('Согласовать')));
  task=(await work(a)).tasks.find(t=>t.id===created.data.id);
  assert.equal((await act(a,{action:'saveTask',id:task.id,version:task.version,title:'Подтвердить встречу',dueAt:new Date(Date.now()+7200000).toISOString()})).response.status,200);
  assert.equal((await work(a)).tasks.find(t=>t.id===task.id).title,'Подтвердить встречу');
 });
 await check(async()=>{
  const before=await data(a);const denied=await bulk(a,[c],{operation:'stage',stage:'Отказ'});assert.equal(denied.response.status,400);assert.deepEqual((await data(a)).candidates,before.candidates,'Invalid stage must not partially mutate the selected records');
  const stage=await bulk(a,[c],{operation:'stage',stage:'Собеседование',interviewAt:'2026-12-05T14:30'});assert.equal(stage.response.status,200,JSON.stringify(stage.data));c=(await data(a)).candidates.find(row=>row.id===c.id);assert.equal(c.workflowStage,'Собеседование');assert.equal(c.invited,true);
  assert.equal((await bulk(a,[c],{operation:'stage',stage:'Принят'})).response.status,400);
  assert.equal((await bulk(a,[c],{operation:'stage',stage:'Отказ',refusalReason:'Резерв'})).response.status,200);c=(await data(a)).candidates.find(row=>row.id===c.id);assert.equal(c.internshipRejected,true);assert.equal(c.refusalReason,'Резерв');
  const undone=await request('/candidates/'+c.id,{method:'PATCH',cookie:a.cookie,body:{version:c.version,internshipRejected:false,refusalReason:''}});assert.equal(undone.response.status,200,JSON.stringify(undone.data));c=undone.data.candidate;assert(!c.internshipRejected);assert(c.result!=='Отказ');
  assert.equal((await bulk(a,[c],{operation:'stage',stage:'В работе'})).response.status,200);c=(await data(a)).candidates.find(row=>row.id===c.id);assert.equal(c.refusalReason,'');assert.equal(c.hired,false);assert.equal(c.result,'В работе');assert.equal(c.interviewAt,'2026-12-05T14:30');assert.equal(c.invited,true,'Historical recruitment flags must survive stage movement');
  const response=await request('/export',{cookie:a.cookie,raw:true});assert.equal(response.status,200);const xml=strFromU8(unzipSync(new Uint8Array(await response.arrayBuffer()))['xl/worksheets/sheet1.xml']);assert(xml.includes('В работе'));
  assert.equal((await bulk(a,[c],{operation:'favorite',days:90})).response.status,200);assert((await data(a)).favorites.some(f=>f.candidateId===c.id));
 });
 await check(async()=>{
  const other=(await data(a)).candidates.find(row=>row.id!==c.id);assert(other);
  const snapshot=await data(a);const r=await act(a,{action:'bulk',operation:'stage',stage:'Обучение',candidates:[{id:c.id,version:c.version},{id:other.id,version:other.version-1}]});assert.equal(r.response.status,409);assert.deepEqual((await data(a)).candidates,snapshot.candidates);
  const db=new DatabaseSync(dbPath);db.prepare("UPDATE candidates SET data=json_set(data,'$.updatedAt','2026-01-01T00:00:00.000Z') WHERE id=?").run(c.id);db.prepare("UPDATE history SET created_at='2026-01-01T00:00:00.000Z' WHERE candidate_id=?").run(c.id);db.close();assert((await work(a)).stale.some(row=>row.id===c.id&&row.days>=3));
 });
 await check(async()=>{
  const sent=await request('/chat',{method:'POST',cookie:a.cookie,body:{peer:manager.user.id,body:'Личное обсуждение кандидата',media:[],candidateId:c.id}});assert.equal(sent.response.status,201);privateMessage=sent.data.id;
  assert((await request('/work?candidateId='+c.id,{cookie:a.cookie})).data.discussions.some(m=>m.id===privateMessage));
  assert((await request('/work?candidateId='+c.id,{cookie:manager.cookie})).data.discussions.some(m=>m.id===privateMessage));
  const created=await request('/chat',{method:'POST',cookie:manager.cookie,body:{peer:a.user.id,body:'Отвечаю на вопрос',media:[],replyTo:privateMessage}});assert.equal(created.response.status,201);reply=created.data.id;
  let messages=(await request('/chat?peer='+manager.user.id,{cookie:a.cookie})).data.messages;assert.equal(messages.find(m=>m.id===reply).reply.id,privateMessage);
  assert.equal((await request('/chat',{method:'POST',cookie:b.cookie,body:{peer:'general',body:'Неверная ссылка',replyTo:privateMessage}})).response.status,400);
  assert.equal((await request('/chat',{method:'POST',cookie:b.cookie,body:{action:'react',id:privateMessage,sticker:'🔥'}})).response.status,403);
  assert.equal((await request('/chat',{method:'POST',cookie:manager.cookie,body:{action:'edit',id:privateMessage,version:1,body:'Чужая правка'}})).response.status,403);
  assert.equal((await request('/chat',{method:'POST',cookie:a.cookie,body:{action:'edit',id:privateMessage,version:1,body:'Исправленное обсуждение кандидата'}})).response.status,200);
  assert.equal((await request('/chat',{method:'POST',cookie:a.cookie,body:{action:'edit',id:privateMessage,version:1,body:'Устаревшая правка'}})).response.status,409);
  messages=(await request('/chat?peer='+manager.user.id+'&search='+encodeURIComponent('ИСПРАВЛЕННОЕ'),{cookie:a.cookie})).data.messages;assert.equal(messages.length,1);assert(messages[0].editedAt);
  assert.equal((await request('/chat',{method:'POST',cookie:a.cookie,body:{action:'pin',id:privateMessage,version:messages[0].version}})).response.status,200);
  assert.equal((await request('/chat?peer='+manager.user.id+'&pinned=1',{cookie:a.cookie})).data.messages[0].id,privateMessage);
  assert.equal((await request('/chat',{method:'POST',cookie:manager.cookie,body:{action:'react',id:privateMessage,sticker:'🔥'}})).response.status,200);
  const reaction=(await request('/chat?peer='+a.user.id,{cookie:manager.cookie})).data.messages.find(m=>m.id===privateMessage).reactions.find(r=>r.sticker==='🔥');assert(reaction.mine&&reaction.count===1);
 });
 await check(async()=>{
  const topic=await request('/team',{method:'POST',cookie:manager.cookie,body:{action:'topic',title:'Обязательные инструкции'}});assert.equal(topic.response.status,200);
  const created=await request('/team',{method:'POST',cookie:manager.cookie,body:{action:'post',topicId:topic.data.id,title:'Правила общения',body:'Инструкция для команды',media:[],required:true,pinned:true}});assert.equal(created.response.status,200,JSON.stringify(created.data));post=(await request('/team',{cookie:a.cookie})).data.posts.find(p=>p.id===created.data.id);assert(post.required&&post.pinned&&!post.acknowledged);
  assert((await work(a)).notifications.some(n=>n.kind==='knowledge'&&n.body===post.title));
  assert.equal((await request('/team',{method:'POST',cookie:a.cookie,body:{action:'acknowledge',id:post.id,version:post.version}})).response.status,200);
  const read=(await request('/team',{cookie:a.cookie})).data.posts.find(p=>p.id===post.id);assert(read.acknowledged);assert.equal(read.acknowledgedCount,1);assert(!('readers' in read));
  const leader=(await request('/team',{cookie:manager.cookie})).data.posts.find(p=>p.id===post.id);assert(leader.readers.some(r=>r.name===a.user.name));
  assert.equal((await request('/team',{method:'POST',cookie:manager.cookie,body:{action:'post',...post,media:[],body:'Обновлённая инструкция'}})).response.status,200);
  assert(!(await request('/team',{cookie:a.cookie})).data.posts.find(p=>p.id===post.id).acknowledged,'A new revision requires acknowledgement again');
  assert.equal((await request('/team',{method:'POST',cookie:a.cookie,body:{action:'acknowledge',id:post.id,version:post.version}})).response.status,409);
 });
 await check(async()=>{
  const access=(await request('/access',{cookie:admin.cookie})).data;const all=Object.keys(access.catalog);assert(all.includes('viewAll'));
  assert.equal((await request('/access',{method:'POST',cookie:a.cookie,body:{userId:b.user.id,permissions:all}})).response.status,403);
  assert.equal((await request('/access',{method:'POST',cookie:admin.cookie,body:{userId:'admin',permissions:[]}})).response.status,400);
  assert.equal((await request('/access',{method:'POST',cookie:admin.cookie,body:{userId:b.user.id,permissions:['editAll']}})).response.status,400);
  assert.equal((await request('/access',{method:'POST',cookie:admin.cookie,body:{userId:b.user.id,permissions:['viewAll','export','delete','vacancies']}})).response.status,200);
  assert((await data(b)).candidates.some(row=>row.id===c.id));
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Qyzylorda'}).format(new Date());assert.equal((await request('/team',{method:'POST',cookie:b.cookie,body:{action:'vacancy',city:c.city,direction:c.direction,openedOn:today,total:1,assignments:[{recruiterId:b.user.id,target:1,from:today,until:today}]}})).response.status,403,'Delegated vacancy rights must not grant director-only temporary appointments');
  assert.equal((await request('/candidates/'+c.id,{method:'PATCH',cookie:b.cookie,body:{version:c.version,comment:'Нет права'}})).response.status,403);
  assert.deepEqual((await request('/work?candidateId='+c.id,{cookie:b.cookie})).data.discussions,[],'Candidate view permission must never reveal somebody else\'s DMs');
  assert.equal((await bulk(b,[c],{operation:'owner',recruiterId:b.user.id})).response.status,403);
  assert.equal((await request('/access',{method:'POST',cookie:admin.cookie,body:{userId:b.user.id,permissions:[]}})).response.status,200);
  assert.equal((await request('/export',{cookie:b.cookie,raw:true})).status,403);
  assert(!(await data(b)).candidates.some(row=>row.id===c.id));
  const own=(await data(b)).candidates[0];if(own)assert.equal((await request('/candidates/'+own.id,{method:'DELETE',cookie:b.cookie,body:{version:own.version}})).response.status,403);
  assert.equal((await request('/access',{method:'POST',cookie:admin.cookie,body:{userId:b.user.id,permissions:['delete','export']}})).response.status,200);
  const managerOriginal=(await data(manager)).user.permissions;
  assert.equal((await request('/access',{method:'POST',cookie:admin.cookie,body:{userId:manager.user.id,permissions:['viewAll']}})).response.status,200);
  const dictionaries=(await request('/dictionaries',{cookie:manager.cookie})).data;
  assert.equal((await request('/dictionaries',{method:'POST',cookie:manager.cookie,body:{operation:'add',key:'cities',value:'Запрещённый город',version:dictionaries.version}})).response.status,403);
  assert.equal((await request('/import/template',{cookie:manager.cookie,raw:true})).status,403);
  assert.equal((await request('/recommendations',{cookie:manager.cookie})).response.status,403);
  assert.equal((await request('/team',{method:'POST',cookie:manager.cookie,body:{action:'topic',title:'Запрещённая тема'}})).response.status,403);
  assert.equal((await request('/access',{method:'POST',cookie:admin.cookie,body:{userId:manager.user.id,permissions:managerOriginal}})).response.status,200);
 });
 await check(async()=>{
  assert.equal((await request('/recommendations',{cookie:a.cookie})).response.status,403);
  const before=(await request('/team',{cookie:manager.cookie})).data.vacancies;
  const recommendations=await request('/recommendations?city='+encodeURIComponent(c.city)+'&direction='+encodeURIComponent(c.direction),{cookie:manager.cookie});assert.equal(recommendations.response.status,200,JSON.stringify(recommendations.data));assert(recommendations.data.recommendations.some(r=>r.recruiterId===a.user.id));assert(recommendations.data.recommendations.every(r=>r.reasons.length>=3));
  assert.deepEqual((await request('/team',{cookie:manager.cookie})).data.vacancies,before,'Recommendations must not automatically assign a recruiter');
  c=(await data(a)).candidates.find(row=>row.id===c.id);assert.equal((await bulk(manager,[c],{operation:'owner',recruiterId:b.user.id})).response.status,200);
  assert(!(await data(a)).candidates.some(row=>row.id===c.id));assert((await data(b)).candidates.some(row=>row.id===c.id));assert(!(await data(a)).favorites.some(f=>f.candidateId===c.id));
  assert((await work(b)).tasks.some(t=>t.candidateId===c.id&&t.assigneeId===b.user.id));assert((await work(b)).notifications.some(n=>n.kind==='assignment'&&n.candidateId===c.id));
 });
 await check(async()=>{
  for(let i=0;i<40;i++){const status=await request('/backups',{cookie:admin.cookie});assert.equal(status.response.status,200);if(!status.data.busy&&status.data.lastDaily)break;await delay(100);}
  const before=await data(admin);let created=await request('/backups',{method:'POST',cookie:admin.cookie,body:{action:'create'}});assert.equal(created.response.status,200,JSON.stringify(created.data));copy=created.data.id;assert(/^hr-\d{8}-\d{6}-[a-f0-9]{8}\.sqlite$/.test(copy));
  const download=await request('/backups?download='+encodeURIComponent(copy),{cookie:admin.cookie,raw:true});assert.equal(download.status,200);assert.equal(new TextDecoder().decode(new Uint8Array(await download.arrayBuffer()).slice(0,15)),'SQLite format 3');
  assert.equal((await request('/backups?download=../../hr.sqlite',{cookie:admin.cookie,raw:true})).status,400);
  assert.equal((await request('/backups',{method:'POST',cookie:manager.cookie,body:{action:'create'}})).response.status,403);
  const extra=await request('/candidates',{method:'POST',cookie:admin.cookie,body:{...input,name:'Только после резервной копии',phone:'+7 777 900-81-45',duplicateAcknowledged:false}});assert.equal(extra.response.status,201);
  assert.equal((await request('/backups',{method:'POST',cookie:admin.cookie,body:{action:'restore',id:copy,confirmation:'нет'}})).response.status,400);
  const restored=await request('/backups',{method:'POST',cookie:admin.cookie,body:{action:'restore',id:copy,confirmation:'ВОССТАНОВИТЬ'}});assert.equal(restored.response.status,200,JSON.stringify(restored.data));assert(restored.data.previous!==copy);
  assert.equal((await request('/data',{cookie:admin.cookie})).response.status,401);
  const fresh=await login('Администратор Рафхат');const after=await data(fresh);assert.deepEqual(after.candidates,before.candidates);assert(!after.candidates.some(c=>c.id===extra.data.candidate.id));
  const db=new DatabaseSync(dbPath,{readOnly:true});assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');db.close();
 });
}
