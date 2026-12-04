import {ensureBackupSchedule} from './backups';
import { createHash, randomBytes } from 'node:crypto';
import { compareSync } from 'bcryptjs';
import { ApiError, findUser, getDb, publicUser, userForLogin } from './store';
import { BASE_PATH } from './base-path';
import type { User } from './types';

export const SESSION_COOKIE = 'voronkahr_session';
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const loopbackPeers = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function isLocalSetupRequest(request: Request): boolean {
  const host = request.headers.get('host');
  if (!host || request.headers.has('x-hr-reverse-proxy') || request.headers.has('forwarded')) return false;
  const peer = request.headers.get('x-forwarded-for')?.trim();
  // Next sets X-Forwarded-For from the socket on direct requests too.
  if (peer && !loopbackPeers.has(peer)) return false;
  try {
    const target = new URL(request.url);
    const incoming = new URL(`http://${host}`);
    return target.protocol === 'http:' && loopbackHosts.has(target.hostname) && loopbackHosts.has(incoming.hostname)
      && !incoming.username && !incoming.password && incoming.pathname === '/' && !incoming.search && !incoming.hash;
  } catch { return false; }
}

function requestToken(request: Request): string {
  const cookie = request.headers.get('cookie') || '';
  return cookie.split(';').map(s => s.trim()).find(s => s.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1) || '';
}
export function currentUser(request: Request): User | null {
  const token = requestToken(request);
  if (!/^[a-f\d]{64}$/.test(token)) return null;
  const row = getDb().prepare('SELECT user_id,expires_at FROM sessions WHERE token_hash=?').get(digest(token)) as { user_id: string; expires_at: number } | undefined;
  if (!row || row.expires_at < Date.now()) return null;
  const user = findUser(row.user_id);
  return user?.active ? user : null;
}
export function requireUser(request: Request): User { const user = currentUser(request); if (!user) throw new ApiError('Войдите в аккаунт', 401);ensureBackupSchedule(); return user; }
export function requireAdmin(request: Request): User { const user = requireUser(request); if (user.role !== 'admin') throw new ApiError('Доступ только для администратора', 403); return user; }
export function assertOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origin || !host) throw new ApiError('Не удалось проверить источник запроса. Откройте платформу в браузере.', 403);
  let parsed: URL;
  try { parsed = new URL(origin); } catch { throw new ApiError('Недопустимый источник запроса', 403); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.host !== host) throw new ApiError('Недопустимый источник запроса', 403);
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new ApiError('Недопустимый источник запроса', 403);
}
export function login(input: Record<string, unknown>, request: Request): { user: User; token: string } {
  const loginName = typeof input.login === 'string' ? input.login.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!loginName || loginName.length > 100 || password.length > 200) throw new ApiError('Укажите логин и пароль', 400);
  const db = getDb();
  const key = digest(`${request.headers.get('x-forwarded-for') || 'local'}:${loginName.toLowerCase()}`);
  const attempt = db.prepare('SELECT * FROM login_attempts WHERE key=?').get(key) as { attempts: number; blocked_until: number; updated_at: number } | undefined;
  if (attempt && attempt.blocked_until > Date.now()) throw new ApiError('Слишком много попыток входа. Повторите через 15 минут.', 429);
  const row = userForLogin(loginName);
  const localSetup = row?.id === 'admin' && !row.password_hash && !password && isLocalSetupRequest(request);
  const allowed = row?.active && (row.password_hash ? compareSync(password, row.password_hash) : localSetup);
  if (!row || !allowed) {
    const attempts = attempt && Date.now() - attempt.updated_at < 15 * 60000 ? attempt.attempts + 1 : 1;
    db.prepare('INSERT INTO login_attempts (key,attempts,blocked_until,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET attempts=excluded.attempts,blocked_until=excluded.blocked_until,updated_at=excluded.updated_at').run(key, attempts, attempts >= 8 ? Date.now() + 15 * 60000 : 0, Date.now());
    throw new ApiError('Неверный логин или пароль, либо аккаунт не активирован', 401);
  }
  db.prepare('DELETE FROM login_attempts WHERE key=?').run(key);
  db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(digest(token), row.id, Date.now() + SESSION_SECONDS * 1000);
  return { user: publicUser(row), token };
}
export function logout(request: Request): void { const token = requestToken(request); if (token) getDb().prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token)); }
export function cookieHeader(token: string, request: Request, clear = false): string {
  const secure = request.headers.get('x-hr-reverse-proxy') === '1'
    ? request.headers.get('x-forwarded-proto') === 'https'
    : new URL(request.url).protocol === 'https:';
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=${BASE_PATH}; SameSite=Lax; Max-Age=${clear ? 0 : SESSION_SECONDS}${secure ? '; Secure' : ''}`;
}
export async function bodyObject(request: Request): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 100000) throw new ApiError('Запрос слишком большой', 413);
  let value: unknown;
  try { value = JSON.parse(await request.text()); } catch { throw new ApiError('Некорректный JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError('Ожидался объект с полями');
  return value as Record<string, unknown>;
}
export function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
  console.error('[voronkahr]', error);
  return Response.json({ error: 'Не удалось выполнить операцию. Повторите попытку.' }, { status: 500 });
}
