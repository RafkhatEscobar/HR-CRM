import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';

export async function testRecruitment({ request, check, a, b, manager, input }) {
  const month = '2026-11';
  const route = `/recruitment-plans?month=${month}`;
  const targets = { interviews: 12, hires: 4, expectedHires: 3 };
  const planInput = { month, recruiterId: a.user.id, direction: input.direction, targets, version: 0 };
  let pending;
  let plan;

  await check(async () => {
    assert.equal((await request(route)).response.status, 401);
    assert.equal((await request('/recruitment-plans?month=2026-13', { cookie: manager.cookie })).response.status, 400);
    assert.equal((await request('/recruitment-plans', { method: 'POST', cookie: a.cookie, body: planInput })).response.status, 403);
    for (const target of [-1, 1.5, '4']) {
      const response = await request('/recruitment-plans', {
        method: 'POST', cookie: manager.cookie, body: { ...planInput, targets: { ...targets, hires: target } },
      });
      assert.equal(response.response.status, 400);
    }
    const created = await request('/recruitment-plans', { method: 'POST', cookie: manager.cookie, body: planInput });
    assert.equal(created.response.status, 200, JSON.stringify(created.data));
    plan = created.data.plan;
    assert.deepEqual(plan.targets, targets);
    assert.equal(plan.version, 1);
    assert.equal((await request('/recruitment-plans', { method: 'POST', cookie: manager.cookie, body: planInput })).response.status, 409);
    const own = await request(route, { cookie: a.cookie });
    assert.equal(own.data.canEdit, false);
    assert.equal(own.data.plans.find(value => value.recruiterId === a.user.id)?.targets.hires, 4);
    assert(!(await request(route, { cookie: b.cookie })).data.plans.some(value => value.recruiterId === a.user.id));
  });

  await check(async () => {
    const result = await request('/data', { cookie: a.cookie });
    assert(result.data.dictionaries.results.includes('Ожидается приём'));
    const body = {
      ...input, name: 'Проверка ожидаемого приёма', phone: '+7 777 520-01-91', callDate: '2026-10-25',
      workflowStage: 'Ожидается приём', result: 'Ожидается приём', interviewAt: '2026-11-02T10:30',
      hired: true, expectedHireDate: '',
    };
    assert.equal((await request('/candidates', { method: 'POST', cookie: a.cookie, body })).response.status, 400);
    assert.equal((await request('/candidates', { method: 'POST', cookie: a.cookie, body: { ...body, expectedHireDate: '2026-11-31' } })).response.status, 400);
    const created = await request('/candidates', { method: 'POST', cookie: a.cookie, body: { ...body, expectedHireDate: '2026-11-20' } });
    assert.equal(created.response.status, 201, JSON.stringify(created.data));
    pending = created.data.candidate;
    assert.equal(pending.workflowStage, 'Ожидается приём');
    assert.equal(pending.expectedHireDate, '2026-11-20');
    assert.equal(pending.hired, false);
    const edit = await request(`/candidates/${pending.id}`, { method: 'PATCH', cookie: a.cookie, body: { version: pending.version, comment: 'Согласовано оформление' } });
    assert.equal(edit.response.status, 200);
    pending = edit.data.candidate;
    assert.equal(pending.expectedHireDate, '2026-11-20');
    assert.equal((await request(`/candidates/${pending.id}`, { method: 'PATCH', cookie: b.cookie, body: { version: pending.version, expectedHireDate: '2026-11-21' } })).response.status, 403);
    const exported = await request(`/export?stage=${encodeURIComponent('Ожидается приём')}`, { cookie: a.cookie, raw: true });
    const xml = strFromU8(unzipSync(new Uint8Array(await exported.arrayBuffer()))['xl/worksheets/sheet1.xml']);
    assert.match(xml, /Ожидаемая дата при[её]ма/);
    assert.match(xml, /<c r="V3"/);
  });

  await check(async () => {
    const update = await request(`/candidates/${pending.id}`, { method: 'PATCH', cookie: a.cookie, body: {
      version: pending.version, workflowStage: 'Принят', result: 'Принят', hireDate: '2026-11-21',
    } });
    assert.equal(update.response.status, 200, JSON.stringify(update.data));
    assert.equal(update.data.candidate.hired, true);
    const updatedPlan = await request('/recruitment-plans', { method: 'POST', cookie: manager.cookie, body: {
      ...planInput, version: plan.version, targets: { ...targets, hires: 5 },
    } });
    assert.equal(updatedPlan.response.status, 200);
    assert.equal(updatedPlan.data.plan.version, plan.version + 1);
    assert.equal((await request(route, { cookie: a.cookie })).data.plans.find(value => value.recruiterId === a.user.id)?.targets.hires, 5);
    const concurrent = await Promise.all([6, 7].map(hires => request('/recruitment-plans', {
      method: 'POST', cookie: manager.cookie,
      body: { ...planInput, version: updatedPlan.data.plan.version, targets: { ...targets, hires } },
    })));
    assert.deepEqual(concurrent.map(result => result.response.status).sort(), [200, 409]);
  });

  await check(async () => {
    const original = `План направления ${a.user.id}`;
    const renamed = `${original} обновлено`;
    let state = (await request('/dictionaries', { cookie: manager.cookie })).data;
    let result = await request('/dictionaries', { method: 'POST', cookie: manager.cookie, body: {
      operation: 'add', key: 'directions', value: original, version: state.version,
    } });
    assert.equal(result.response.status, 200);
    state = result.data;
    result = await request('/recruitment-plans', { method: 'POST', cookie: manager.cookie, body: {
      ...planInput, direction: original,
    } });
    assert.equal(result.response.status, 200);
    result = await request('/dictionaries', { method: 'POST', cookie: manager.cookie, body: {
      operation: 'rename', key: 'directions', previous: original, value: renamed, version: state.version,
    } });
    assert.equal(result.response.status, 200);
    const migrated = (await request(route, { cookie: a.cookie })).data.plans.find(value => value.direction === renamed);
    assert(migrated);
    assert.equal(migrated.version, 2);
    assert.deepEqual(migrated.targets, targets);
  });
}
