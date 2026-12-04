import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';

const sheet = (bytes, index) => strFromU8(unzipSync(bytes)[`xl/worksheets/sheet${index}.xml`]);
const records = xml => [...xml.matchAll(/<row r="(\d+)"/g)].filter(match => Number(match[1]) >= 3).length;

export async function testReportExport({ request, check, a, b, manager }) {
  await check(async () => {
    const params = new URLSearchParams();
    params.append('recruiterId', a.user.id);
    params.append('recruiterId', b.user.id);
    assert.equal((await request(`/export?${params}`, { cookie: a.cookie, raw: true })).status, 403);
    const all = (await request('/data', { cookie: manager.cookie })).data.candidates;
    const expected = all.filter(candidate => [a.user.id, b.user.id].includes(candidate.recruiterId));
    const response = await request(`/export?${params}`, { cookie: manager.cookie, raw: true });
    assert.equal(response.status, 200);
    assert.equal(records(sheet(new Uint8Array(await response.arrayBuffer()), 1)), expected.length);
  });

  await check(async () => {
    const all = (await request('/data', { cookie: manager.cookie })).data.candidates;
    const results = [...new Set(all.map(candidate => candidate.result))].slice(0, 2);
    const cities = [...new Set(all.map(candidate => candidate.city))].slice(0, 2);
    const directions = [...new Set(all.map(candidate => candidate.direction))].slice(0, 2);
    const params = new URLSearchParams({ from: '2026-10-01', to: '2026-11-30' });
    for (const result of results) params.append('result', result);
    for (const city of cities) params.append('city', city);
    for (const direction of directions) params.append('direction', direction);
    const expected = all.filter(candidate => candidate.callDate >= '2026-10-01' && candidate.callDate <= '2026-11-30'
      && results.includes(candidate.result) && cities.includes(candidate.city) && directions.includes(candidate.direction));
    const response = await request(`/export?${params}`, { cookie: manager.cookie, raw: true });
    assert.equal(response.status, 200);
    assert.equal(records(sheet(new Uint8Array(await response.arrayBuffer()), 1)), expected.length);
  });

  await check(async () => {
    const params = new URLSearchParams();
    for (const metric of ['interviews', 'hires', 'expectedHires']) params.append('metric', metric);
    const response = await request(`/export?${params}`, { cookie: a.cookie, raw: true });
    assert.equal(response.status, 200);
    const summary = sheet(new Uint8Array(await response.arrayBuffer()), 2);
    const header = summary.match(/<row r="1"[^>]*>([\s\S]*?)<\/row>/)[1];
    assert.match(header, /Собеседования/);
    assert.match(header, /Приёмы/);
    assert.match(header, /Ожидается приём/);
    assert.equal([...header.matchAll(/<c\b/g)].length, 5);
    assert.equal((await request('/export?metric=not-a-metric', { cookie: a.cookie, raw: true })).status, 400);
    assert.equal((await request('/export?from=2026-11-25&to=2026-11-01', { cookie: a.cookie, raw: true })).status, 400);
  });
}
