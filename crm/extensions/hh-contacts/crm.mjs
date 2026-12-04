import { parseContact, resumeUrl } from './hh.mjs';
import { DEFAULT_CRM_URL } from './crm-target.mjs';

const acceptedTargets = new Map([
  ['http://127.0.0.1:1223', { path: '/voronkahr', local: true }],
  ['http://localhost:1223', { path: '/voronkahr', local: true }],
  ['https://nsvision-int.nsv.hq', { path: '/hhvoronka', local: false }],
  ['http://nsvision-int.nsv.hq', { path: '/hhvoronka', local: false }],
]);
const defaultTarget = crmTarget(DEFAULT_CRM_URL);
const bridgeName = 'com.voronkahr.bridge';
const windowTypes = ['app', 'popup', 'normal'];
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
let transferring = false;

class OperationTimeout extends Error {}

export async function bounded(operation, deadline, limit) {
  const milliseconds = Math.min(limit, deadline - Date.now());
  if (milliseconds <= 0) throw new OperationTimeout();
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new OperationTimeout()), milliseconds); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function crmTarget(value) {
  try {
    const { origin, pathname, username, password } = new URL(value);
    const target = acceptedTargets.get(origin);
    if (!target || username || password || ![target.path, `${target.path}/`].includes(pathname)) return null;
    return { origin, ...target };
  } catch {
    return null;
  }
}

export function crmOrigin(value) {
  return crmTarget(value)?.origin ?? '';
}

function sameTarget(expected, actual) {
  if (!actual || actual.path !== expected.path) return false;
  if (actual.origin === expected.origin) return true;
  return !expected.local && !actual.local && actual.origin === expected.origin.replace(/^http:/, 'https:');
}

async function findCrmWindow(deadline) {
  const windows = await bounded(() => chrome.windows.getAll({ populate: true, windowTypes }), deadline, 1_800);
  windows.sort((a, b) => windowTypes.indexOf(a.type) - windowTypes.indexOf(b.type) || Number(b.focused) - Number(a.focused));
  let alternative = null;
  for (const window of windows) {
    const tabs = [...(window.tabs ?? [])].sort((a, b) => Number(b.active) - Number(a.active));
    for (const tab of tabs) {
      const target = crmTarget(tab.url);
      if (!target || tab.id == null || tab.incognito) continue;
      const existing = { window, tab, target };
      if (target.local === defaultTarget.local) return existing;
      alternative ??= existing;
    }
  }
  return alternative;
}

// Run inside the CRM document, using that page's own origin and base path.
async function checkCrmPage(origin, path) {
  if (window.top !== window || location.origin !== origin || ![path, `${path}/`].includes(location.pathname)) return 'wrong-page';
  try {
    const response = await fetch(`${origin}${path}/api/hh-status`, {
      credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(1_200),
    });
    if (!response.ok) return response.status === 404 ? 'wrong-app' : 'waiting';
    if (!response.headers.get('content-type')?.includes('application/json')) return 'wrong-app';
    const body = await response.json();
    if (body?.app !== 'voronkahr' || body.hhHandoff !== 1) return 'wrong-app';
    return document.title === 'Воронка HR · Нет соединения' ? 'offline' : 'ready';
  } catch {
    return 'waiting';
  }
}

function startNative(deadline) {
  const milliseconds = Math.min(3_500, deadline - Date.now());
  if (milliseconds <= 0) return Promise.resolve('timeout');
  return new Promise(resolve => {
    let port;
    let timer;
    let finished = false;
    function finish(state) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch { /* The browser may already have closed the port. */ }
      resolve(state);
    }
    try {
      port = chrome.runtime.connectNative(bridgeName);
      port.onMessage.addListener(message => finish(message?.ok ? 'started' : 'unavailable'));
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        finish('unavailable');
      });
      timer = setTimeout(() => finish('timeout'), milliseconds);
      port.postMessage({ action: 'start' });
    } catch {
      finish('unavailable');
    }
  });
}

async function canStartNative(target, deadline) {
  if (!target.local) return false;
  try {
    return (await bounded(() => chrome.runtime.getPlatformInfo(), deadline, 650)).os === 'win';
  } catch {
    return false;
  }
}

// Injected into the isolated world of the CRM tab. Keep this function self-contained.
export function writeCrmDraft(origin, path, candidate, expiresAt = Infinity) {
  if (Date.now() >= expiresAt) return 'expired';
  if (window.top !== window || location.origin !== origin || ![path, `${path}/`].includes(location.pathname)) return 'wrong-page';
  if (document.title === 'Воронка HR · Нет соединения') return 'offline';
  const key = 'hr-hh-candidate';
  const pending = sessionStorage.getItem(key);
  if (pending !== null) {
    try {
      const draft = JSON.parse(pending);
      if (draft?.id === candidate.id || (draft?.name === candidate.name && draft?.phone === candidate.phone)) return 'sent';
    } catch {
      // Preserve any occupied slot for CRM to handle.
    }
    return 'pending';
  }
  sessionStorage.setItem(key, JSON.stringify(candidate));
  window.dispatchEvent(new CustomEvent(key));
  return 'sent';
}

async function findReadyDocument(tabId, target, deadline, reloadState) {
  do {
    let tab;
    try {
      tab = await bounded(() => chrome.tabs.get(tabId), deadline, 950);
    } catch (error) {
      return { state: error instanceof OperationTimeout ? 'browser-timeout' : 'window-closed' };
    }
    const actual = crmTarget(tab.url);
    if (tab.status === 'complete' && tab.url && !['about:blank', 'chrome-error://chromewebdata/'].includes(tab.url) && !sameTarget(target, actual)) {
      return { state: 'wrong-page' };
    }
    if (sameTarget(target, actual)) {
      try {
        const [probe] = await bounded(() => chrome.scripting.executeScript({
          target: { tabId }, func: checkCrmPage, args: [actual.origin, actual.path],
        }), deadline, 1_550);
        if (probe?.result === 'ready') return { state: 'ready', documentId: probe.documentId, target: actual };
        if (probe?.result === 'wrong-app') return { state: 'wrong-app' };
        if (probe?.result === 'offline' && !reloadState.done) {
          reloadState.done = true;
          await bounded(() => chrome.tabs.reload(tabId, { bypassCache: true }), deadline, 1_300);
        }
      } catch {
        // A newly opened window can still be loading or showing a connection error.
      }
    }
    await wait(Math.max(0, Math.min(200, deadline - Date.now())));
  } while (Date.now() < deadline);
  return { state: 'waiting' };
}

async function focusExisting({ window, tab }, deadline) {
  let focused = true;
  if (!tab.active || tab.discarded) {
    try { await bounded(() => chrome.tabs.update(tab.id, { active: true }), deadline, 1_100); }
    catch { focused = false; }
  }
  try {
    await bounded(() => chrome.windows.update(window.id,
      window.state === 'minimized' ? { state: 'normal', focused: true } : { focused: true }), deadline, 1_100);
  } catch { focused = false; }
  return focused;
}

function fail(message) {
  return { ok: false, message };
}

function readinessFailure(state, target, native) {
  if (state === 'wrong-app') return fail('В окне запущена другая версия CRM. Откройте обновлённую Воронку HR.');
  if (state === 'wrong-page' || state === 'window-closed') return fail('Окно CRM закрыто или адрес изменился. Откройте главное окно Воронки HR.');
  if (state === 'browser-timeout') return fail('Браузер не ответил на проверку окна CRM. Откройте Воронку HR вручную.');
  if (!target.local) return fail(`Сервер Воронки HR не отвечает по адресу ${target.origin}${target.path}. Проверьте доступ к внутренней сети и откройте CRM вручную.`);
  if (native) return fail('CRM не отвечает в окне браузера. Запустите START_HR.bat из обновлённой папки и проверьте окно Воронки HR.');
  return fail('Локальная Воронка HR не отвечает. Запустите CRM и откройте её главное окно.');
}

export async function transferCandidate(request, sender) {
  const fromResume = resumeUrl(sender.url);
  const fromPopup = sender.url === chrome.runtime.getURL('popup.html');
  if (sender.id !== chrome.runtime.id || (!fromResume && !fromPopup)) return fail('Откройте карточку резюме на HH.');
  if (typeof request.name !== 'string' || typeof request.phone !== 'string' || request.name.length > 200 || request.phone.length > 30) {
    return fail('Для переноса нужны Ф. И. О. и прямой телефон.');
  }
  const contact = parseContact(request.name, request.phone);
  if (!contact.name || !contact.phone) return fail('Для переноса нужны Ф. И. О. и прямой телефон.');
  if (transferring) return fail('Дождитесь завершения предыдущего переноса.');
  const deadline = Math.min(Date.now() + 20_000, Number.isSafeInteger(request.expiresAt) ? request.expiresAt - 400 : Infinity);
  if (deadline <= Date.now()) return fail('Время переноса истекло. Проверьте, что Воронка HR запущена.');

  transferring = true;
  try {
    let existing;
    try { existing = await findCrmWindow(deadline); }
    catch { return fail('Браузер не ответил при поиске окна CRM. Откройте Воронку HR вручную.'); }
    const crm = existing?.target ?? defaultTarget;
    let tabId = existing?.tab.id;
    let focused = true;
    if (existing) {
      focused = await focusExisting(existing, deadline);
    } else {
      try {
        const window = await bounded(() => chrome.windows.create({ url: `${crm.origin}${crm.path}`, type: 'popup', focused: true }), deadline, 2_500);
        tabId = window?.tabs?.[0]?.id;
      } catch { /* Report an actionable error without a regular-tab fallback. */ }
      if (tabId == null) return fail('Браузер не открыл отдельное окно Воронки HR. Откройте приложение вручную.');
    }

    const reloadState = { done: false };
    let ready = await findReadyDocument(tabId, crm, Math.min(deadline, Date.now() + (crm.local ? 3_600 : 8_000)), reloadState);
    const native = ready.state === 'waiting' && await canStartNative(crm, deadline);
    if (native) {
      const bridge = await startNative(deadline);
      if (bridge === 'started' && !existing && !reloadState.done) {
        try { await bounded(() => chrome.tabs.reload(tabId, { bypassCache: true }), deadline, 1_300); }
        catch { /* The browser may already be retrying the connection. */ }
      }
      const extra = bridge === 'started' ? 7_000 : 900;
      ready = await findReadyDocument(tabId, crm, Math.min(deadline, Date.now() + extra), reloadState);
      if (ready.state === 'waiting' && bridge === 'timeout') {
        return fail('Связка запуска CRM не ответила. Запустите START_HR.bat из обновлённой папки.');
      }
    }
    if (ready.state !== 'ready') return readinessFailure(ready.state, crm, native);

    const target = ready.documentId ? { tabId, documentIds: [ready.documentId] } : { tabId };
    const expiresAt = Math.min(deadline, Date.now() + 1_800);
    try {
      const [injection] = await bounded(() => chrome.scripting.executeScript({
        target, func: writeCrmDraft, args: [ready.target.origin, ready.target.path, { id: crypto.randomUUID(), ...contact }, expiresAt],
      }), expiresAt, 1_800);
      if (injection?.result === 'pending') return fail('В CRM уже ожидает переноса другой кандидат. Сначала обработайте его.');
      if (injection?.result === 'sent') {
        return { ok: true, message: focused ? 'Данные переданы. Проверьте карточку в Воронке HR.' : 'Данные переданы. Переключитесь в окно Воронки HR.' };
      }
    } catch {
      // A script that started on time could have delivered the draft before the browser stopped responding.
    }
    return fail('CRM не подтвердила перенос. Проверьте окно Воронки HR перед повторным нажатием.');
  } catch {
    return fail('Не удалось открыть Воронку HR. Попробуйте ещё раз.');
  } finally {
    transferring = false;
  }
}
