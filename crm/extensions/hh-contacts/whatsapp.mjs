import { bounded, crmOrigin } from './crm.mjs';

const whatsappOrigin = 'https://web.whatsapp.com';
const whatsappPattern = `${whatsappOrigin}/*`;
let opening = false;

function isWhatsAppUrl(value) {
  try { return new URL(value).origin === whatsappOrigin; }
  catch { return false; }
}

function result(ok, message) {
  return { ok, message };
}

async function findWhatsAppTab(deadline) {
  const tabs = await bounded(() => chrome.tabs.query({ url: whatsappPattern }), deadline, 1_400);
  return tabs.filter(tab => Number.isInteger(tab.id) && !tab.incognito && isWhatsAppUrl(tab.pendingUrl ?? tab.url))
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) || Number(b.active) - Number(a.active))[0];
}

async function focusWindow(windowId, deadline) {
  let state;
  try { state = (await bounded(() => chrome.windows.get(windowId), deadline, 700))?.state; }
  catch { /* A focus request can still work if window metadata is unavailable. */ }
  try {
    await bounded(() => chrome.windows.update(windowId,
      state === 'minimized' ? { state: 'normal', focused: true } : { focused: true }), deadline, 1_000);
    return true;
  } catch {
    return false;
  }
}

async function createChatTab(url, sourceWindowId, deadline) {
  const windows = (await bounded(() => chrome.windows.getAll({ windowTypes: ['normal'] }), deadline, 1_000))
    .filter(window => Number.isInteger(window.id) && !window.incognito);
  const window = windows.find(item => item.id === sourceWindowId) ?? windows.find(item => item.focused) ?? windows[0];
  if (!window) {
    const created = await bounded(() => chrome.windows.create({ url, type: 'normal', focused: true }), deadline, 1_800);
    if (!created) throw new Error('Window not created');
    return true;
  }
  await bounded(() => chrome.tabs.create({ url, windowId: window.id, active: true }), deadline, 1_800);
  return focusWindow(window.id, deadline);
}

export async function openWhatsAppChat(request, sender) {
  const origin = crmOrigin(sender.url);
  if (!origin || sender.frameId !== 0 || sender.origin !== origin || sender.tab?.incognito) {
    return result(false, 'Откройте главное окно Воронки HR по адресу из инструкции.');
  }
  if (typeof request.phone !== 'string' || !/^[1-9]\d{9,14}$/.test(request.phone)) {
    return result(false, 'Укажите номер телефона в международном формате.');
  }
  if (opening) return result(false, 'WhatsApp Web уже открывается.');

  opening = true;
  const deadline = Date.now() + 6_000;
  const url = `${whatsappOrigin}/send?phone=${request.phone}`;
  try {
    if (!await bounded(() => chrome.permissions.contains({ origins: [whatsappPattern] }), deadline, 650)) {
      return { ...result(false, 'Разрешите расширению доступ к web.whatsapp.com в настройках браузера.'), fallback: true };
    }
    const tab = await findWhatsAppTab(deadline);
    let focused;
    if (tab) {
      const currentUrl = tab.pendingUrl ?? tab.url;
      const update = currentUrl === url ? { active: true } : { url, active: true };
      await bounded(() => chrome.tabs.update(tab.id, update), deadline, 1_800);
      focused = await focusWindow(tab.windowId, deadline);
    } else {
      focused = await createChatTab(url, sender.tab?.windowId, deadline);
    }
    return result(true, focused ? 'WhatsApp Web открыт.' : 'Чат открыт. Переключитесь на вкладку WhatsApp Web.');
  } catch {
    return result(false, 'Браузер не подтвердил открытие чата. Проверьте вкладку WhatsApp Web.');
  } finally {
    opening = false;
  }
}
