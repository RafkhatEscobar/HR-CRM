import { PACKAGE_KEY, packagesFrom, packageStatus, pendingReminders } from './quota.mjs';
import { transferCandidate } from './crm.mjs';
import { openWhatsAppChat } from './whatsapp.mjs';

const alarm = 'hh-quota-reminders';
let refresh = Promise.resolve();

function updateReminders() {
  refresh = refresh.catch(() => {}).then(async () => {
    const storage = await chrome.storage.local.get(null);
    const { reminders = {} } = storage;
    const packages = packagesFrom(storage);
    const now = Date.now();
    const count = packages.filter(item => packageStatus(item, now) === 'soon').length;
    await chrome.action.setBadgeBackgroundColor({ color: '#b53d22' });
    await chrome.action.setBadgeText({ text: count ? String(count) : '' });

    const nextReminders = Object.fromEntries(packages
      .filter(item => reminders[item.id] === item.expiresAt)
      .map(item => [item.id, item.expiresAt]));
    if (await chrome.notifications.getPermissionLevel() === 'granted') {
      for (const item of pendingReminders(packages, reminders, now)) {
        await chrome.notifications.create(`hh-quota-${item.id}`, {
          type: 'basic',
          iconUrl: 'icon.png',
          title: 'Скоро истекает пакет HH',
          message: `${item.label} · по вашей записи осталось ${item.remaining}. Проверьте баланс HH и откройте выбранные резюме.`,
        });
        nextReminders[item.id] = item.expiresAt;
      }
    }
    await chrome.storage.local.set({ reminders: nextReminders });
  }).catch(error => console.warn('HH: не удалось обновить напоминания', error));
}

async function start() {
  if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm, { periodInMinutes: 15 });
  updateReminders();
}

chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(event => {
  if (event.name === alarm) updateReminders();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith(PACKAGE_KEY))) updateReminders();
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'transfer-candidate') return false;
  void transferCandidate(message, sender).then(respond, () => respond({
    ok: false,
    message: 'Расширение не смогло завершить перенос. Проверьте окно Воронки HR.',
  }));
  return true;
});
chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
  if (message?.type !== 'open-whatsapp-chat') return false;
  void openWhatsAppChat(message, sender).then(respond, () => respond({
    ok: false,
    message: 'Не удалось открыть WhatsApp Web. Проверьте вкладку браузера.',
  }));
  return true;
});
