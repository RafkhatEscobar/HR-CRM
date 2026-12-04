import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { unzipSync, strFromU8, strToU8, zipSync } from 'fflate';
import { DatabaseSync } from 'node:sqlite';
import { testTeam } from './team-integration-cases.mjs';
import {testWork} from './work-integration-cases.mjs';
import {testFavorites} from './favorites-integration-cases.mjs';
import { testManagement } from './management-integration-cases.mjs';
import { testRecruitment } from './recruitment-integration-cases.mjs';
import { testReportExport } from './report-export-integration-cases.mjs';

// Run after npm run build. The app receives a separate database and port;
// this script never sends requests to the normal local app on port 1223.
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const origin = 'http://127.0.0.1:1224';
const base = `${origin}/voronkahr/api`;
const tempPrefix = 'hr-platform-integration-';
let temporaryDirectory;
let temporaryRoot;
let server;
let serverError;
let serverOutput = '';
let checks = 0;

// The production runtime is copied; the seed data is always synthetic. HR_DB_PATH
// alone is insufficient because getDb() also reads cwd/data/candidates.json.
async function createFixtureApp(directory) {
  const fixture=path.join(directory,'app'),data=path.join(fixture,'data');
  await mkdir(data,{recursive:true});
  const nextSource=path.join(projectRoot,'.next');
  await cp(nextSource,path.join(fixture,'.next'),{recursive:true,filter:file=>!['cache','dev'].includes(path.relative(nextSource,file).split(path.sep)[0])});
  for(const name of ['package.json','next.config.ts','tsconfig.json'])await cp(path.join(projectRoot,name),path.join(fixture,name));
  await cp(path.join(projectRoot,'public'),path.join(fixture,'public'),{recursive:true});
  await cp(path.join(projectRoot,'data','export-template.json'),path.join(data,'export-template.json'));
  const modules=path.dirname(path.dirname(require.resolve('next/package.json')));
  await symlink(modules,path.join(fixture,'node_modules'),process.platform==='win32'?'junction':'dir');
  const dictionaries={cities:['Алматы','Астана'],companies:['Тестовое ТОО'],directions:['Оператор'],sources:['hh.kz'],results:['Собеседование','Отказ','В работе','Не дозвонились','Принят','Обучение','Иное'],refusalReasons:['Резерв','По инициативе кандидата']};
  const source=[17,20].map((day,index)=>({id:'qa-seed-'+index,recruiterName:'QA исходный специалист '+index,name:'Синтетический кандидат '+index,phone:'+7 700 111-22-3'+index,city:dictionaries.cities[index],company:dictionaries.companies[0],direction:dictionaries.directions[0],source:dictionaries.sources[0],callDate:'2026-03-'+day,contact:true,result:'В работе',interviewAt:'',refusalReason:'',comment:'Только тестовые данные',createdAt:'2026-03-01T00:00:00Z',updatedAt:'2026-03-01T00:00:00Z',version:1}));
  await writeFile(path.join(data,'dictionaries.json'),JSON.stringify(dictionaries));
  await writeFile(path.join(data,'candidates.json'),JSON.stringify(source));
  return fixture;
}

async function waitForBuild() {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try { if ((await readFile(path.join(projectRoot, '.next', 'BUILD_ID'), 'utf8')).trim()) return; } catch { /* Build may still be writing its output. */ }
    await delay(250);
  }
  throw new Error('Production build is missing. Run npm run build before the integration test.');
}
async function assertPortFree() {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', () => reject(new Error('Integration test port 1224 is already in use.')));
    probe.listen(1224, '127.0.0.1', () => probe.close(resolve));
  });
}
async function request(route, { method = 'GET', cookie = '', body, raw = false } = {}) {
  const headers = new Headers();
  if (cookie) headers.set('Cookie', cookie);
  if (method !== 'GET') headers.set('Origin', origin);
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${base}${route}`, { method, headers, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body), signal: AbortSignal.timeout(route.startsWith('/import')?120_000:15_000) });
  if (raw) return response;
  let data;
  try { data = await response.json(); } catch { throw new Error(`Expected JSON from ${method} ${route} (status ${response.status}).`); }
  return { response, data };
}
async function login(loginName, password = '') {
  const { response, data } = await request('/session', { method: 'POST', body: { login: loginName, password } });
  assert.equal(response.status, 200, 'Account login must succeed');
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert(cookie?.startsWith('voronkahr_session='), 'Login must return an opaque session cookie');
  assert.match(response.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(response.headers.get('set-cookie'), /Path=\/voronkahr/i);
  return { cookie, user: data.user };
}
async function waitForServer() {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (serverError) throw new Error('Integration test server could not start.');
    if (server.exitCode !== null) throw new Error(`Integration test server exited before readiness (code ${server.exitCode}).`);
    try { const response = await fetch(`${base}/session`, { signal: AbortSignal.timeout(1_500) }); if (response.ok) return; } catch { /* Socket is not ready yet. */ }
    await delay(250);
  }
  throw new Error(`Integration test server did not become ready within 45 seconds. ${serverOutput.slice(-800)}`);
}
async function check(run) { await run(); checks++; }
async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const exited = once(server, 'exit').catch(() => {});
  server.kill();
  await Promise.race([exited, delay(5_000)]);
  if (server.exitCode === null) { server.kill('SIGKILL'); await Promise.race([exited, delay(3_000)]); }
}

try {
  await waitForBuild();
  await assertPortFree();
  temporaryRoot = await realpath(os.tmpdir());
  temporaryDirectory = await mkdtemp(path.join(temporaryRoot, tempPrefix));
  const fixtureApp=await createFixtureApp(temporaryDirectory);
  const migrationDb=new DatabaseSync(path.join(temporaryDirectory,'hr.sqlite'));
  migrationDb.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users (id TEXT PRIMARY KEY,name TEXT NOT NULL,login TEXT UNIQUE COLLATE NOCASE,password_hash TEXT,role TEXT NOT NULL CHECK(role IN ('admin','manager','recruiter')),active INTEGER NOT NULL DEFAULT 1,manager_id TEXT REFERENCES users(id),created_at TEXT NOT NULL);
    INSERT INTO users VALUES('migration-sentinel','Existing account','migration-sentinel','unchanged-password-hash','recruiter',0,NULL,'2025-01-01');
    CREATE TABLE migration_reference(user_id TEXT REFERENCES users(id));
    INSERT INTO migration_reference VALUES('migration-sentinel');`);
  migrationDb.close();
  server = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', '-p', '1224', '-H', '127.0.0.1'], { cwd: fixtureApp, env: { ...process.env, NODE_ENV:'production', HR_DB_PATH: path.join(temporaryDirectory, 'hr.sqlite'), NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  server.once('error', error => { serverError = error; });
  for (const output of [server.stdout, server.stderr]) output.on('data', chunk => { serverOutput = (serverOutput + chunk.toString()).slice(-4_000); });
  await waitForServer();

  await check(async () => {
    for (const route of ['/data', '/trash', '/audit', '/export', '/import/template']) assert.equal((await request(route, { raw: true })).status, 401, 'Anonymous requests must be rejected');
    assert.equal((await request('/session')).data.user, null);
  });
  let admin;
  await check(async () => { admin = await login('Администратор Рафхат'); assert.equal(admin.user.id, 'admin'); assert.equal(admin.user.role, 'admin'); });
  let initial;
  await check(async () => {
    const { response, data } = await request('/data', { cookie: admin.cookie });
    assert.equal(response.status, 200); initial = data;
    assert.equal(data.candidates.length, 2, 'Separate test database must contain the two source candidates');
    for (const key of ['cities', 'companies', 'directions', 'sources', 'results']) assert(data.dictionaries[key].length > 0, 'Source dictionaries must be available');
    assert.equal(data.dictionaries.results.length, 8);
    assert(data.dictionaries.results.includes('Ожидается приём'));
  });
  let a; let b; let manager;
  const suffix = randomBytes(5).toString('hex');
  const password = randomBytes(18).toString('base64url');
  await check(async () => {
    async function createAccount(label, role, managerId) {
      const account = { name: `Проверка ${label} ${suffix}`, login: `integration-${label}-${suffix}`, role, active: true, managerId: managerId || null, password };
      const result = await request('/users', { method: 'POST', cookie: admin.cookie, body: account });
      assert.equal(result.response.status, 201, 'Administrator must be able to create accounts');
      return login(account.login, password);
    }
    manager = await createAccount('manager', 'manager');
    a = await createAccount('a', 'recruiter', manager.user.id);
    b = await createAccount('b', 'recruiter', manager.user.id);
    assert.equal((await request('/data', { cookie: manager.cookie })).data.candidates.length, 2);
    assert.equal((await request('/data', { cookie: a.cookie })).data.candidates.length, 0);
    assert.equal((await request('/data', { cookie: b.cookie })).data.candidates.length, 0);
  });
  let candidate;
  const dict = initial.dictionaries;
  const input = { recruiterId: b.user.id, name: `Проверка кандидата ${suffix}`, phone: '+7 777 123-45-67', city: dict.cities[0], company: dict.companies[0], direction: dict.directions[0], source: dict.sources[0], callDate: '2026-10-20', contact: true, result: dict.results.find(value => /собеседован/i.test(value)), interviewAt: '2026-10-21T10:30', invited: true, comment: 'До проверки' };
  await check(async () => {
    assert.equal((await request('/candidates', { method: 'POST', cookie: a.cookie, body: { ...input, interviewAt: '' } })).response.status, 400, 'Interview date and time are required');
    const created = await request('/candidates', { method: 'POST', cookie: a.cookie, body: input });
    assert.equal(created.response.status, 201); candidate = created.data.candidate;
    assert.equal(candidate.recruiterId, a.user.id, 'Recruiter ownership must ignore a spoofed user identifier');
    assert.equal(candidate.recruiterName, a.user.name, 'Recruiter name must be populated automatically');
    assert.equal((await request('/data', { cookie: a.cookie })).data.candidates.length, 1);
    assert.equal((await request('/data', { cookie: b.cookie })).data.candidates.length, 0);
    assert.equal((await request('/data', { cookie: manager.cookie })).data.candidates.length, 3);
  });
  await check(async () => {
    const updated = await request(`/candidates/${candidate.id}`, { method: 'PATCH', cookie: a.cookie, body: { version: candidate.version, comment: 'После проверки' } });
    assert.equal(updated.response.status, 200); candidate = updated.data.candidate;
    const { data } = await request(`/candidates/${candidate.id}/history`, { cookie: a.cookie });
    assert(data.history[0].changes.some(change => change.field === 'comment' && change.before === 'До проверки' && change.after === 'После проверки'), 'History must retain before and after values');
    assert.equal(data.history[0].eventType, 'update');
    assert.equal((await request(`/candidates/${candidate.id}/history`, { cookie: b.cookie })).response.status, 403);
  });
  await check(async () => {
    assert.equal((await request(`/candidates/${candidate.id}`, { method: 'PATCH', cookie: a.cookie, body: { version: 1, comment: 'Устаревшая правка' } })).response.status, 409, 'Stale changes must be rejected');
    assert.equal((await request(`/candidates/${candidate.id}`, { method: 'DELETE', cookie: b.cookie, body: { version: candidate.version } })).response.status, 403, 'Other recruiters must not delete candidates');
  });
  await check(async () => {
    const deleted = await request(`/candidates/${candidate.id}`, { method: 'DELETE', cookie: a.cookie, body: { version: candidate.version, reason: 'Проверка восстановления' } });
    assert.equal(deleted.response.status, 200); candidate = deleted.data.candidate;
    assert(candidate.deletedAt); assert.equal((await request('/data', { cookie: a.cookie })).data.candidates.length, 0);
    assert.equal((await request('/trash', { cookie: a.cookie })).data.candidates.length, 1);
    assert.equal((await request('/trash', { cookie: b.cookie })).data.candidates.length, 0);
    assert.equal((await request('/trash', { cookie: manager.cookie })).data.candidates.length, 1);
    assert.equal((await request('/audit', { cookie: a.cookie })).data.entries[0].eventType, 'delete');
    assert.equal((await request('/audit', { cookie: b.cookie })).data.entries.length, 0);
  });
  await check(async () => {
    assert.equal((await request(`/candidates/${candidate.id}/restore`, { method: 'POST', cookie: a.cookie, body: { version: candidate.version - 1 } })).response.status, 409);
    const restored = await request(`/candidates/${candidate.id}/restore`, { method: 'POST', cookie: manager.cookie, body: { version: candidate.version } });
    assert.equal(restored.response.status, 200); candidate = restored.data.candidate;
    assert(!candidate.deletedAt); assert.equal((await request('/trash', { cookie: a.cookie })).data.candidates.length, 0);
    assert.equal((await request('/data', { cookie: a.cookie })).data.candidates.length, 1);
    assert.equal((await request('/audit', { cookie: a.cookie })).data.entries[0].eventType, 'restore');
  });
  let workbook;
  await check(async () => {
    const response = await request('/export?group=day', { cookie: a.cookie, raw: true });
    assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /spreadsheetml/);
    workbook = new Uint8Array(await response.arrayBuffer());
    const files = unzipSync(workbook);
    const worksheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    const headers = worksheet.match(/<row r="2"[^>]*>([\s\S]*?)<\/row>/)?.[1];
    assert.equal([...headers.matchAll(/<c\b/g)].length, 21, 'Export must preserve all 21 source columns');
    assert.match(worksheet, /<c r="G3"[^>]*t="inlineStr">[\s\S]*?\+7 777 123-45-67/, 'Phone must remain a text cell');
    assert.match(worksheet, /<c r="H3"[^>]*><v>\d+<\/v>/, 'Call date must be a numeric Excel date');
    assert(files['xl/worksheets/sheet2.xml'], 'Export must include summary worksheet');
    const emptyResponse = await request(`/export?stage=${encodeURIComponent('Принят')}`, { cookie: a.cookie, raw: true });
    const emptyXml = strFromU8(unzipSync(new Uint8Array(await emptyResponse.arrayBuffer()))['xl/worksheets/sheet1.xml']);
    assert(!emptyXml.includes('<row r="3"'), 'Export must respect the selected stage');
  });
  await check(async () => {
    const before=(await request('/data',{cookie:manager.cookie})).data.candidates;
    const form = new FormData(); form.set('file', new File([workbook], 'integration-export.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const imported = await request('/import', { method: 'POST', cookie: manager.cookie, body: form });
    assert.equal(imported.response.status, 200); assert.equal(imported.data.imported, 1); assert.equal(imported.data.skipped, 0); assert.equal(imported.data.invalid, 0);
    const after=(await request('/data',{cookie:manager.cookie})).data.candidates;
    assert.equal(after.length,before.length+1,'Import must append an independent copy of an existing record');
    const copy=after.find(row=>!before.some(previous=>previous.id===row.id));assert(copy&&copy.id!==candidate.id);assert.equal(copy.phone,candidate.phone);assert.equal(copy.recruiterId,candidate.recruiterId);
    for(const original of before)assert.deepEqual(after.find(row=>row.id===original.id),original,'Appending a duplicate must not modify an earlier card');
  });
  await check(async () => {
    assert.equal((await request('/import/template', { cookie: a.cookie, raw: true })).status, 403, 'Recruiter must not download the leader import template');
    const response=await request('/import/template', { cookie: manager.cookie, raw: true });
    assert.equal(response.status,200);
    const xml=strFromU8(unzipSync(new Uint8Array(await response.arrayBuffer()))['xl/worksheets/sheet1.xml']);
    assert.equal([...xml.match(/<row r="2"[^>]*>([\s\S]*?)<\/row>/)[1].matchAll(/<c\b/g)].length,21);
    assert(!xml.includes('<row r="3"'), 'Import template must not contain candidate records');
    const form=new FormData();form.set('mode','preview');form.set('file',new File([workbook],'qa.xlsx'));
    assert.equal((await request('/import',{method:'POST',cookie:a.cookie,body:form})).response.status,403);
  });
  await check(async () => {
    const files=unzipSync(workbook);
    const original=strFromU8(files['xl/worksheets/sheet1.xml']);
    const newOwner=`QA preview owner ${suffix}`;
    const validXml=original.replace(/(<c r="A3"[^>]*>)[\s\S]*?<\/c>/,`$1<is><t>${newOwner}</t></is></c>`).replace('+7 777 123-45-67','+7 777 123-45-68');
    files['xl/worksheets/sheet1.xml']=strToU8(validXml);
    const validBook=zipSync(files);
    const before=(await request('/data',{cookie:manager.cookie})).data;
    const auditCount=(await request('/audit',{cookie:manager.cookie})).data.entries.length;
    const formFor=(bytes,mode)=>{const form=new FormData();form.set('mode',mode);form.set('file',new File([bytes],'qa-import.xlsx'));return form;};
    const preview=await request('/import',{method:'POST',cookie:manager.cookie,body:formFor(validBook,'preview')});
    assert.equal(preview.response.status,200);assert.equal(preview.data.imported,0);assert.equal(preview.data.ready,1);assert.equal(preview.data.preview.length,1);
    const afterPreview=(await request('/data',{cookie:manager.cookie})).data;
    assert.equal(afterPreview.candidates.length,before.candidates.length,'Preview must not create candidates');
    assert.equal(afterPreview.users.length,before.users.length,'Preview must not create specialist accounts');
    assert.equal((await request('/audit',{cookie:manager.cookie})).data.entries.length,auditCount,'Preview must not append audit records');
    const imported=await request('/import',{method:'POST',cookie:manager.cookie,body:formFor(validBook,'import')});
    assert.equal(imported.response.status,200);assert.equal(imported.data.imported,1);
    const afterCommit=(await request('/data',{cookie:manager.cookie})).data;
    assert.equal(afterCommit.candidates.length,before.candidates.length+1);
    const owner=afterCommit.users.find(user=>user.name===newOwner);assert(owner&&!owner.active,'Imported specialists must remain inactive');
    const repeated=await request('/import',{method:'POST',cookie:manager.cookie,body:formFor(validBook,'preview')});
    assert.equal(repeated.data.ready,1);assert.equal(repeated.data.skipped,0);
    files['xl/worksheets/sheet1.xml']=strToU8(validXml.replace(/(<c r="G3"[^>]*>)[\s\S]*?<\/c>/,'$1<is><t>invalid-phone</t></is></c>'));
    const invalidBook=zipSync(files);
    const invalid=await request('/import',{method:'POST',cookie:manager.cookie,body:formFor(invalidBook,'preview')});
    assert.equal(invalid.data.ready,1);assert.equal(invalid.data.invalid,1);assert.equal(invalid.data.incomplete,1);assert.equal(invalid.data.errors[0].row,3);
    const invalidCommit=await request('/import',{method:'POST',cookie:manager.cookie,body:formFor(invalidBook,'import')});
    assert.equal(invalidCommit.data.imported,1);assert.equal(invalidCommit.data.invalid,1);assert.equal(invalidCommit.data.incomplete,1);
    const afterIncomplete=(await request('/data',{cookie:manager.cookie})).data.candidates;
    assert.equal(afterIncomplete.length,afterCommit.candidates.length+1,'Malformed rows must be saved as separate incomplete cards');
    const pending=afterIncomplete.find(row=>!afterCommit.candidates.some(previous=>previous.id===row.id));assert(pending.importIssues.length);assert.equal(pending.importOriginal.G,'invalid-phone');
    for(const original of afterCommit.candidates)assert.deepEqual(afterIncomplete.find(row=>row.id===original.id),original,'Incomplete import must preserve every earlier card');
  });
  await check(async () => {
    await testFavorites({request,check,a,b,manager,candidate,origin,dbPath:path.join(temporaryDirectory,"hr.sqlite")});
    await testTeam({request,login,check,admin,a,b,manager,dict,input,candidate,suffix,password});
    await testManagement({request,login,check,admin,a,manager,dict,password,suffix,origin,workbook,input});
    const denied = await fetch(`${base}/candidates`, { method: 'POST', headers: { Cookie: a.cookie, Origin: 'http://invalid-origin.test', 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(10_000) });
    assert.equal(denied.status, 403, 'Cross-origin changes must be rejected');
    assert.equal((await request('/users', { method: 'POST', cookie: a.cookie, body: { name: 'Проверка' } })).response.status, 403, 'Only administrator may create accounts');
    await testWork({request,login,check,admin,a,b,manager,input,origin,dbPath:path.join(temporaryDirectory,'hr.sqlite')});
  });
  // The restore check intentionally revokes all existing sessions.
  a = await login(a.user.login, password);
  b = await login(b.user.login, password);
  manager = await login(manager.user.login, password);
  await testRecruitment({ request, check, a, b, manager, input });
  await testReportExport({ request, check, a, b, manager });
  await check(async () => {
    assert.equal((await request('/session', { method: 'DELETE', cookie: a.cookie })).response.status, 200);
    assert.equal((await request('/data', { cookie: a.cookie })).response.status, 401, 'Logout must invalidate the server session');
  });
  const migrated=new DatabaseSync(path.join(temporaryDirectory,'hr.sqlite'),{readOnly:true});
  assert.equal(migrated.prepare("SELECT password_hash FROM users WHERE id='migration-sentinel'").get().password_hash,'unchanged-password-hash');
  assert.equal(migrated.prepare('SELECT user_id FROM migration_reference').get().user_id,'migration-sentinel');
  assert.equal(migrated.prepare('PRAGMA foreign_key_check').all().length,0);migrated.close();
  console.log(`Integration smoke passed: ${checks} checks; existing role-schema migration preserved account credentials and references; isolated production server and temporary SQLite.`);
} catch (error) {
  console.error(error instanceof Error ? error.stack : 'Integration smoke failed.');
  console.error(serverOutput.slice(-3000));
  process.exitCode = 1;
} finally {
  await stopServer();
  if (temporaryDirectory) {
    const exactTarget = path.resolve(temporaryDirectory);
    const exactRoot = path.resolve(temporaryRoot);
    if (path.dirname(exactTarget) !== exactRoot || !path.basename(exactTarget).startsWith(tempPrefix)) throw new Error('Refusing to remove an unexpected temporary directory.');
    await rm(exactTarget, { recursive: true, force: true });
  }
}
