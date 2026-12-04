import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { assertOrigin, SESSION_COOKIE } from './auth';
import { claimNextDesktopBreakStart } from './break-store';
import { ApiError, findUser, getDb } from './store';
import type { User } from './types';

const PAIR_PREFIX = 'break-desktop:pair:';
const DEVICE_PREFIX = 'break-desktop:device:';
const PAIR_LIFETIME_MS = 5 * 60_000;
const ACTIVE_WINDOW_MS = 60_000;
const DEVICE_WRITE_INTERVAL_MS = 15_000;
const secretPattern = /^[\w-]{43}$/;
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
const randomSecret = () => randomBytes(32).toString('base64url');

type SessionRow = { user_id: string; expires_at: number };
type Binding = { sessionHash: string; expiresAt: number };
type Pairing = Binding & { codeHash: string };
type Device = Binding & { tokenHash: string; lastPollAt: number };
type BindingRow = { key: string; value: string };

export function desktopBreaksAvailable(request: Request) {
  if (process.platform !== 'win32') return false;
  const host = request.headers.get('host') || '';
  const peer = request.headers.get('x-forwarded-for');
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(host) || peer && !loopbackAddresses.has(peer.trim())) return false;
  const url = new URL(request.url);
  return url.protocol === 'http:' && loopbackHosts.has(url.hostname);
}

export function assertNativeDesktopRequest(request: Request) {
  if (!desktopBreaksAvailable(request) || request.headers.has('origin') || request.headers.has('cookie') || request.headers.has('sec-fetch-site')) {
    throw new ApiError('Фоновый помощник доступен только локально в Windows', 403);
  }
}

function webSessionHash(request: Request) {
  const raw = (request.headers.get('cookie') || '').split(';').map(value => value.trim())
    .find(value => value.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1) || '';
  if (!/^[a-f0-9]{64}$/.test(raw)) throw new ApiError('Войдите в аккаунт', 401);
  return hash(raw);
}

function session(db: DatabaseSync, userId: string, sessionHash: string, now: number) {
  return db.prepare(`SELECT s.user_id,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>? AND u.active=1 AND u.deleted_at IS NULL`)
    .get(sessionHash, userId, now) as SessionRow | undefined;
}

function storeBinding(db: DatabaseSync, key: string, binding: Pairing | Device) {
  db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, JSON.stringify(binding));
}

function findBinding(db: DatabaseSync, prefix: string, field: 'codeHash' | 'tokenHash', value: string) {
  return db.prepare('SELECT key,value FROM settings WHERE key GLOB ? AND json_extract(value,?)=?')
    .get(`${prefix}*`, `$.${field}`, value) as BindingRow | undefined;
}

export function enrollDesktopBreaks(request: Request, actor: User, now = Date.now()) {
  assertOrigin(request);
  if (!desktopBreaksAvailable(request)) throw new ApiError('Фоновый помощник доступен только в локальной CRM в Windows', 403);
  const db = getDb(), sessionHash = webSessionHash(request), existing = session(db, actor.id, sessionHash, now);
  if (!existing) throw new ApiError('Войдите в аккаунт', 401);
  const code = randomSecret();
  const expiresAt = Math.min(now + PAIR_LIFETIME_MS, existing.expires_at);
  storeBinding(db, PAIR_PREFIX + actor.id, { codeHash: hash(code), sessionHash, expiresAt });
  return { code, expiresAt: new Date(expiresAt).toISOString() };
}

export function desktopBreakStatus(request: Request, actor: User, now = Date.now()) {
  const available = desktopBreaksAvailable(request);
  if (!available) return { available, active: false };
  const db = getDb();
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(DEVICE_PREFIX + actor.id) as { value: string } | undefined;
  const device = row ? JSON.parse(row.value) as Device : null;
  const active = Boolean(device && device.expiresAt > now && now - device.lastPollAt < ACTIVE_WINDOW_MS && session(db, actor.id, device.sessionHash, now));
  return { available, active };
}

export function revokeDesktopBreaks(request: Request, actor: User) {
  if (!desktopBreaksAvailable(request)) throw new ApiError('Фоновый помощник доступен только в локальной CRM в Windows', 403);
  getDb().prepare('DELETE FROM settings WHERE key IN (?,?)').run(PAIR_PREFIX + actor.id, DEVICE_PREFIX + actor.id);
}

export function pairDesktopBreaks(code: unknown, now = Date.now()) {
  if (typeof code !== 'string' || !secretPattern.test(code)) throw new ApiError('Код подключения недействителен или истёк', 401);
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = findBinding(db, PAIR_PREFIX, 'codeHash', hash(code));
    if (!row) throw new ApiError('Код подключения недействителен или истёк', 401);
    const userId = row.key.slice(PAIR_PREFIX.length);
    const pairing = JSON.parse(row.value) as Pairing;
    const existing = pairing.expiresAt > now ? session(db, userId, pairing.sessionHash, now) : undefined;
    if (!existing) throw new ApiError('Код подключения недействителен или истёк', 401);
    const token = randomSecret();
    storeBinding(db, DEVICE_PREFIX + userId, { tokenHash: hash(token), sessionHash: pairing.sessionHash, expiresAt: existing.expires_at, lastPollAt: now });
    db.prepare('DELETE FROM settings WHERE key=?').run(row.key);
    db.exec('COMMIT');
    return { token, expiresAt: new Date(existing.expires_at).toISOString() };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function verifiedDevice(request: Request, now: number) {
  const token = request.headers.get('authorization')?.match(/^Bearer ([\w-]{43})$/i)?.[1];
  const denied = () => new ApiError('Подключение фонового помощника истекло. Включите его снова в CRM.', 401);
  if (!token) throw denied();
  const db = getDb();
  const row = findBinding(db, DEVICE_PREFIX, 'tokenHash', hash(token));
  if (!row) throw denied();
  const userId = row.key.slice(DEVICE_PREFIX.length);
  const device = JSON.parse(row.value) as Device;
  if (device.expiresAt <= now || !session(db, userId, device.sessionHash, now)) throw denied();
  const actor = findUser(userId);
  if (!actor?.active) throw denied();
  return { db, row, device, actor };
}

export function pollDesktopBreaks(request: Request, now = Date.now()) {
  const { db, row, device, actor } = verifiedDevice(request, now);
  if (now - device.lastPollAt >= DEVICE_WRITE_INTERVAL_MS) {
    db.prepare('UPDATE settings SET value=? WHERE key=? AND value=?').run(JSON.stringify({ ...device, lastPollAt: now }), row.key, row.value);
  }
  const due = claimNextDesktopBreakStart(actor, now);
  const event = due ? { id: due.id, title: due.title, start: due.start, end: due.end, at: due.at } : null;
  return { event, expiresAt: new Date(device.expiresAt).toISOString() };
}

export function revokeDesktopDevice(request: Request, now = Date.now()) {
  const { db, row, device } = verifiedDevice(request, now);
  db.prepare("DELETE FROM settings WHERE key=? AND json_extract(value,'$.tokenHash')=?").run(row.key, device.tokenHash);
}
