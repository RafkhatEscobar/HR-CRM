import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { DatabaseSync } from 'node:sqlite';
import { Writable } from 'node:stream';
import { hashSync } from 'bcryptjs';

const args = process.argv.slice(2);
const checkOnly = args.length === 1 && args[0] === '--check';
if (args.length && !checkOnly) throw new Error('Usage: bash start-linux.sh [setup-admin|check-admin]');
const filename = path.resolve(process.env.HR_DB_PATH || 'data/hr.sqlite');
let db, reader;

try {
  if (checkOnly && !existsSync(filename)) throw new Error('База не создана. Сначала выполните bash start-linux.sh setup-admin.');
  process.umask(0o077);
  if (!checkOnly) mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  db = new DatabaseSync(filename, { readOnly: checkOnly });
  db.exec('PRAGMA busy_timeout=5000');
  if (!checkOnly) {
    db.exec(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, login TEXT UNIQUE COLLATE NOCASE, password_hash TEXT,
      role TEXT NOT NULL CHECK(role IN ('admin','director','manager','recruiter')), active INTEGER NOT NULL DEFAULT 1,
      manager_id TEXT REFERENCES users(id), created_at TEXT NOT NULL, deleted_at TEXT
    )`);
    db.prepare('INSERT OR IGNORE INTO users (id,name,login,role,active,created_at) VALUES (?,?,?,?,?,?)')
      .run('admin', 'Администратор Рафхат', 'Администратор Рафхат', 'admin', 1, new Date().toISOString());
  }

  const columns = db.prepare('PRAGMA table_info(users)').all();
  const visible = columns.some(column => column.name === 'deleted_at') ? 'AND deleted_at IS NULL' : '';
  const admins = db.prepare(`SELECT id,login,password_hash IS NOT NULL AND password_hash<>'' AS secured
    FROM users WHERE role='admin' AND active=1 ${visible} ORDER BY id`).all();
  if (!admins.length) throw new Error('В базе нет активного администратора. Проверьте базу перед запуском.');
  const pending = admins.filter(admin => !admin.secured);
  if (!pending.length) {
    console.log('Пароли активных администраторов заданы.');
  } else {
    if (checkOnly) throw new Error('Задайте пароли активных администраторов: bash start-linux.sh setup-admin.');
    if (!process.stdin.isTTY) throw new Error('Выполните настройку в интерактивном терминале.');

    const muted = new Writable({ write(_chunk, _encoding, done) { done(); } });
    reader = createInterface({ input: process.stdin, output: muted, terminal: true });
    const interrupted = new AbortController();
    reader.once('SIGINT', () => interrupted.abort());
    reader.once('close', () => interrupted.abort());
    async function hidden(prompt) {
      process.stderr.write(prompt);
      try { return await reader.question('', { signal: interrupted.signal }); }
      finally { process.stderr.write('\n'); }
    }

    const hasSessions = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sessions'").get());
    for (const admin of pending) {
      const login = String(admin.login || admin.id).replace(/[\p{Cc}]/gu, ' ');
      let password;
      for (;;) {
        password = await hidden(`Пароль для ${login} (от 12 символов): `);
        if (password.trim().length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
          console.error('Введите пароль от 12 символов и до 72 байт.');
          continue;
        }
        if (password === await hidden('Повторите пароль: ')) break;
        console.error('Пароли должны совпадать.');
      }
      const passwordHash = hashSync(password, 12);
      password = '';
      db.exec('BEGIN IMMEDIATE');
      try {
        const changed = db.prepare(`UPDATE users SET password_hash=? WHERE id=? AND role='admin' AND active=1
          AND (password_hash IS NULL OR password_hash='') ${visible}`).run(passwordHash, admin.id);
        if (changed.changes !== 1) throw new Error('Аккаунт изменился во время настройки. Запустите настройку снова.');
        if (hasSessions) db.prepare('DELETE FROM sessions WHERE user_id=?').run(admin.id);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    console.log('Пароли администраторов сохранены.');
  }
} catch (error) {
  console.error(error?.name === 'AbortError' ? 'Настройка отменена.' : error.message);
  process.exitCode = 1;
} finally {
  reader?.close();
  db?.close();
}
