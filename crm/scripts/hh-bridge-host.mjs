import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('./com.voronkahr.bridge.json', import.meta.url), 'utf8'));
const origin = process.argv[2];
const statusUrl = 'http://127.0.0.1:1223/voronkahr/api/hh-status';

function readMessage() {
  return new Promise((resolve, reject) => {
    let input = Buffer.alloc(0);
    process.stdin.on('data', chunk => {
      input = Buffer.concat([input, chunk]);
      if (input.length < 4) return;
      const length = input.readUInt32LE(0);
      if (!length || length > 256 || input.length > 260) {
        process.stdin.pause();
        reject(new Error('Некорректное сообщение'));
        return;
      }
      if (input.length < length + 4) return;
      process.stdin.pause();
      try { resolve(JSON.parse(input.toString('utf8', 4, length + 4))); }
      catch (error) { reject(error); }
    });
    process.stdin.once('end', () => reject(new Error('Сообщение не получено')));
    process.stdin.once('error', reject);
  });
}

async function startServer() {
  const response = await fetch(statusUrl, { redirect: 'manual', signal: AbortSignal.timeout(1200) }).catch(() => null);
  if (response) {
    const state = await response.json().catch(() => null);
    if (response.ok && state?.app === 'voronkahr' && state.hhHandoff === 1) return;
    throw new Error('На порту 1223 отвечает другая версия CRM. Закройте её и запустите обновлённую Воронку HR.');
  }
  if (!existsSync(path.join(root, '.next', 'BUILD_ID'))) {
    throw new Error('В этой папке нет готовой сборки CRM. Распакуйте обновлённый архив целиком.');
  }

  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '1223'], {
    cwd: root,
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
  });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.unref();
}

let reply;
try {
  if (!origin || !manifest.allowed_origins.includes(origin.endsWith('/') ? origin : origin + '/')) {
    throw new Error('Неизвестное расширение');
  }
  const message = await readMessage();
  if (message?.action !== 'start' || Object.keys(message).length !== 1) throw new Error('Неизвестная команда');
  await startServer();
  reply = { ok: true };
} catch (error) {
  reply = { ok: false, error: error.message };
}
const data = Buffer.from(JSON.stringify(reply), 'utf8');
const size = Buffer.alloc(4);
size.writeUInt32LE(data.length);
process.stdout.write(Buffer.concat([size, data]));
