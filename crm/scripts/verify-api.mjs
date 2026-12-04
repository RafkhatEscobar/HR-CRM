import assert from 'node:assert/strict';

// Read-only smoke check. Start the platform separately before running this file.
// No login, candidate changes, account changes or database cleanup are performed.
const baseUrl = (process.argv[2] || process.env.HR_BASE_URL || 'http://127.0.0.1:1223/voronkahr').replace(/\/+$/, '');
let failures = 0;

async function check(label, run) {
  try {
    await run();
    console.log(`OK  ${label}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL  ${label}: ${error.message}`);
  }
}

function request(path) {
  return fetch(`${baseUrl}${path}`, {
    method: 'GET',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
}

await check('Страница платформы доступна', async () => {
  const response = await request('');
  assert.equal(response.status, 200, `HTTP ${response.status}`);
  assert.match(response.headers.get('content-type') || '', /text\/html/i);
  assert.match(await response.text(), /<html[\s>]/i);
});

await check('Новая сессия не авторизована', async () => {
  const response = await request('/api/session');
  assert.ok([200, 401].includes(response.status), `HTTP ${response.status}`);
  const payload = await response.json();
  assert.ok(payload.user == null, 'Сессия без cookie получила пользователя');
});

for (const path of ['/api/data', '/api/users', '/api/export']) {
  await check(`Данные защищены: ${path}`, async () => {
    const response = await request(path);
    assert.ok([401, 403].includes(response.status), `Ожидался 401/403, получен HTTP ${response.status}`);
  });
}

if (failures) {
  console.error(`Проверка завершена с ошибками: ${failures}.`);
  process.exitCode = 1;
} else {
  console.log('Все проверки пройдены. Рабочие данные не изменялись.');
}
