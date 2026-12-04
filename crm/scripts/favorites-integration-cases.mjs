import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {unzipSync,strFromU8} from 'fflate';

export async function testFavorites({request,check,a,b,manager,candidate,origin,dbPath}){
 const route='/favorites',body={candidateId:candidate.id,days:365,note:'Личная заметка А'};
 let initial;
 await check(async()=>{
  assert.equal((await request(route)).response.status,401);
  const denied=await fetch(origin+'/voronkahr/api/favorites',{method:'POST',headers:{Cookie:a.cookie,Origin:'http://invalid-origin.test','Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal(denied.status,403);
  assert.equal((await request(route,{method:'POST',cookie:b.cookie,body})).response.status,403);
  for(const days of [0,366,'365',1.5])assert.equal((await request(route,{method:'POST',cookie:a.cookie,body:{...body,days}})).response.status,400);
  assert.equal((await request(route,{method:'POST',cookie:a.cookie,body:{...body,note:'x'.repeat(1001)}})).response.status,400);
 });
 await check(async()=>{
  const before=(await request('/data',{cookie:a.cookie})).data;
  const history=(await request(`/candidates/${candidate.id}/history`,{cookie:a.cookie})).data.history;
  const saved=await request(route,{method:'POST',cookie:a.cookie,body:{...body,userId:b.user.id}});
  assert.equal(saved.response.status,200);initial=saved.data.favorite;
  assert.equal(Date.parse(initial.expiresAt)-Date.parse(initial.updatedAt),365*86400000);
  const after=(await request('/data',{cookie:a.cookie})).data;
  assert.deepEqual(after.candidates,before.candidates,'A bookmark must not modify any candidate or candidate version');
  assert.deepEqual((await request(`/candidates/${candidate.id}/history`,{cookie:a.cookie})).data.history,history);
  assert.deepEqual(after.favorites,[initial]);
  for(const actor of [b,manager])assert.deepEqual((await request(route+`?userId=${a.user.id}`,{cookie:actor.cookie})).data.favorites,[]);
 });
 await check(async()=>{
  const saved=await request(route,{method:'POST',cookie:manager.cookie,body:{...body,note:'Личная заметка руководителя'}});
  assert.equal(saved.response.status,200);
  const updated=await request(route,{method:'POST',cookie:a.cookie,body:{...body,days:7,note:'Продолжить работу'}});
  assert.equal(updated.data.favorite.addedAt,initial.addedAt);
  assert.equal(Date.parse(updated.data.favorite.expiresAt)-Date.parse(updated.data.favorite.updatedAt),7*86400000);
  const own=(await request(route,{cookie:a.cookie})).data.favorites;
  assert.equal(own.length,1);assert.equal(own[0].note,'Продолжить работу');
  assert.equal((await request(route,{cookie:manager.cookie})).data.favorites[0].note,'Личная заметка руководителя');
  const response=await request('/export?scope=favorites',{cookie:a.cookie,raw:true});assert.equal(response.status,200);
  const xml=strFromU8(unzipSync(new Uint8Array(await response.arrayBuffer()))['xl/worksheets/sheet1.xml']);
  assert.equal([...xml.matchAll(/<row r="[3-9]\d*"/g)].length,1);
  assert(!xml.includes('Продолжить работу'),'Private notes must not change the source Excel format');
  assert.equal((await request(`/export?scope=favorites&recruiterId=${a.user.id}`,{cookie:b.cookie,raw:true})).status,403);
 });
 await check(async()=>{
  assert.equal((await request(route,{method:'DELETE',cookie:a.cookie,body:{candidateId:candidate.id}})).response.status,200);
  assert.deepEqual((await request(route,{cookie:a.cookie})).data.favorites,[]);
  assert.equal((await request(route,{cookie:manager.cookie})).data.favorites.length,1,'Removal must affect only the current user');
  await request(route,{method:'POST',cookie:a.cookie,body});
  const db=new DatabaseSync(dbPath);db.prepare('UPDATE hr_favorites SET expires_at=? WHERE user_id=?').run('2000-01-01T00:00:00.000Z',a.user.id);db.close();
  assert.deepEqual((await request(route,{cookie:a.cookie})).data.favorites,[],'Expired bookmarks must be hidden');
  assert((await request('/data',{cookie:a.cookie})).data.candidates.some(c=>c.id===candidate.id));
  await request(route,{method:'DELETE',cookie:manager.cookie,body:{candidateId:candidate.id}});
 });
 await check(async()=>{
  await request(route,{method:'POST',cookie:a.cookie,body});
  const db=new DatabaseSync(dbPath);db.prepare("UPDATE candidates SET data=json_set(data,'$.deletedAt',?) WHERE id=?").run(new Date().toISOString(),candidate.id);db.close();
  assert.deepEqual((await request(route,{cookie:a.cookie})).data.favorites,[],'Trash must hide bookmarks');
  const restoreDb=new DatabaseSync(dbPath);restoreDb.prepare("UPDATE candidates SET data=json_remove(data,'$.deletedAt') WHERE id=?").run(candidate.id);restoreDb.close();
  assert.equal((await request(route,{cookie:a.cookie})).data.favorites.length,1,'Restore before expiry must restore the bookmark');
  await request(route,{method:'DELETE',cookie:a.cookie,body:{candidateId:candidate.id}});
 });
}
