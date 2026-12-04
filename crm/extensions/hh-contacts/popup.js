import { parseContact, readResumeContact, resumeUrl } from './hh.mjs';
import { PACKAGE_KEY, packagesFrom, packageStatus, readPackage } from './quota.mjs';

const byId = id => document.getElementById(id);
const queueKey = 'queue:';
const sections = [...document.querySelectorAll('[data-panel]')];
const copyButtons = [...document.querySelectorAll('[data-copy]')];
const contactName = byId('contact-name');
const contactPhone = byId('contact-phone');
const transferContact = byId('transfer-contact');
const refreshContact = byId('refresh-contact');
const editor = byId('package-editor');
const packageForm = byId('package-form');
const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const statusText = { active: 'Действует', soon: 'Истекает в течение суток', expired: 'Срок истёк', empty: 'Остаток исчерпан' };
let activeTab;
let currentResume = '';
let transferBusy = false;

function message(text, error = false) {
  const node = byId('message');
  node.dataset.error = String(error);
  node.textContent = text;
}

function showPanel(panel) {
  for (const button of sections) {
    const active = button.dataset.panel === panel;
    button.setAttribute('aria-pressed', String(active));
    byId(button.dataset.panel).hidden = !active;
  }
  message('');
}

function updateCopyButtons() {
  const { name, phone } = parseContact(contactName.value, contactPhone.value);
  const allowed = { name: !!name, phone: !!phone, both: !!name && !!phone };
  for (const button of copyButtons) button.disabled = !allowed[button.dataset.copy];
  transferContact.disabled = transferBusy || !allowed.both;
}

async function scanContact() {
  refreshContact.disabled = true;
  const status = byId('contact-status');
  status.textContent = 'Считываем открытые данные резюме…';
  try {
    const [scan] = await chrome.scripting.executeScript({ target: { tabId: activeTab.id }, func: readResumeContact });
    const { name, phones, url } = scan.result;
    if (resumeUrl(url) !== currentResume) throw new Error('Вкладка изменилась');
    contactName.value = name;
    contactPhone.value = phones.length === 1 ? phones[0] : '';
    byId('phone-options').replaceChildren(...phones.map(phone => new Option(phone, phone)));
    status.textContent = phones.length > 1
      ? 'Найдено несколько номеров. Выберите нужный из списка.'
      : name && phones.length ? 'Проверьте данные перед копированием.'
        : 'Заполните пустые поля видимыми данными из резюме. Если контакты закрыты, откройте их на HH и считайте снова.';
  } catch {
    status.textContent = 'Не удалось считать резюме. Обновите вкладку HH или вставьте видимые данные вручную.';
  } finally {
    refreshContact.disabled = false;
    updateCopyButtons();
  }
}

function action(text, handler, ariaLabel = text) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-label', ariaLabel);
  button.addEventListener('click', () => Promise.resolve().then(handler)
    .catch(() => message('Не удалось выполнить действие. Попробуйте ещё раз.', true)));
  return button;
}

function listItem(title, subtitle, buttons) {
  const li = document.createElement('li');
  li.className = 'item';
  const heading = document.createElement('strong');
  heading.textContent = title;
  const detail = document.createElement('small');
  detail.textContent = subtitle;
  const actions = document.createElement('div');
  actions.className = 'item-actions';
  actions.append(...buttons);
  li.append(heading, detail, actions);
  return li;
}

function editPackage(item) {
  packageForm.reset();
  byId('package-id').value = item?.id ?? '';
  byId('package-name').value = item?.label ?? '';
  byId('package-remaining').value = item?.remaining ?? '';
  if (item) {
    const offset = new Date(item.expiresAt).getTimezoneOffset() * 60_000;
    byId('package-expires').value = new Date(item.expiresAt - offset).toISOString().slice(0, 16);
  }
  editor.querySelector('summary').textContent = item ? 'Изменить пакет' : 'Добавить пакет';
  editor.open = !!item;
  if (item) byId('package-name').focus();
}

async function loadLists() {
  const storage = await chrome.storage.local.get(null);
  const packages = packagesFrom(storage);
  const queue = Object.entries(storage).filter(([key]) => key.startsWith(queueKey))
    .map(([, item]) => item)
    .sort((a, b) => a.addedAt - b.addedAt);

  const packageRows = packages.map(item => {
    const status = packageStatus(item);
    const row = listItem(item.label, `${statusText[status]} · остаток ${item.remaining} · до ${dateTime.format(item.expiresAt)}`, [
      action('Изменить', () => editPackage(item), `Изменить пакет ${item.label}`),
      action('Удалить', async () => {
        await chrome.storage.local.remove(`${PACKAGE_KEY}${item.id}`);
        if (byId('package-id').value === item.id) editPackage();
        message('Пакет удалён из расширения.');
      }, `Удалить пакет ${item.label}`),
    ]);
    row.dataset.status = status;
    return row;
  });
  const queueRows = queue.map((item, index) => listItem(`Резюме ${index + 1}`, item.url, [
    action('Открыть на HH', () => chrome.tabs.create({ url: item.url }), `Открыть резюме ${index + 1} на HH`),
    action('Убрать', async () => {
      await chrome.storage.local.remove(`${queueKey}${item.url}`);
      message('Резюме убрано из очереди.');
    }, `Убрать резюме ${index + 1} из очереди`),
  ]));
  byId('packages').replaceChildren(...packageRows);
  byId('queue').replaceChildren(...queueRows);
  byId('queue-count').textContent = `· ${queue.length}`;
  const queued = queue.some(item => item.url === currentResume);
  byId('queue-current').disabled = queued;
  byId('queue-current').textContent = queued ? 'Уже в очереди' : 'Добавить в очередь';
}

for (const button of sections) button.addEventListener('click', () => showPanel(button.dataset.panel));
for (const input of [contactName, contactPhone]) input.addEventListener('input', updateCopyButtons);
for (const button of copyButtons) {
  button.addEventListener('click', async () => {
    const contact = parseContact(contactName.value, contactPhone.value);
    const field = button.dataset.copy;
    const value = field === 'both' ? `${contact.name}\t${contact.phone}` : contact[field];
    try {
      await navigator.clipboard.writeText(value);
      message(field === 'both' ? 'Скопировано. Вставьте данные в поле Ф. И. О. нового кандидата в CRM.' : 'Скопировано.');
    } catch {
      message('Буфер обмена недоступен. Скопируйте значение из поля вручную.', true);
    }
  });
}

transferContact.addEventListener('click', async () => {
  transferBusy = true;
  updateCopyButtons();
  message('Открываем Воронку HR…');
  let timer;
  try {
    const contact = parseContact(contactName.value, contactPhone.value);
    const timeout = 22_000;
    const result = await Promise.race([
      chrome.runtime.sendMessage({ type: 'transfer-candidate', ...contact, expiresAt: Date.now() + timeout }),
      new Promise(resolve => { timer = setTimeout(() => resolve({
        ok: false, message: 'Расширение не получило ответ вовремя. Проверьте окно Воронки HR.',
      }), timeout); }),
    ]);
    message(result?.message ?? 'Не удалось передать данные. Попробуйте ещё раз.', !result?.ok);
  } catch {
    message('Не удалось передать данные. Попробуйте ещё раз.', true);
  } finally {
    clearTimeout(timer);
    transferBusy = false;
    updateCopyButtons();
  }
});

refreshContact.addEventListener('click', () => {
  message('');
  void scanContact();
});
byId('queue-current').addEventListener('click', async () => {
  if (!currentResume) return;
  try {
    await chrome.storage.local.set({ [`${queueKey}${currentResume}`]: { url: currentResume, addedAt: Date.now() } });
    showPanel('quotas');
    message('Резюме добавлено в очередь.');
  } catch {
    message('Не удалось добавить резюме в очередь.', true);
  }
});

byId('cancel-package').addEventListener('click', () => editPackage());
packageForm.addEventListener('submit', async event => {
  event.preventDefault();
  const item = readPackage(byId('package-name').value, byId('package-remaining').value, byId('package-expires').value, byId('package-id').value || undefined);
  if (!item) {
    message('Укажите название, целый остаток, дату и время окончания.', true);
    return;
  }
  try {
    await chrome.storage.local.set({ [`${PACKAGE_KEY}${item.id}`]: item });
    editPackage();
    message('Пакет сохранён.');
  } catch {
    message('Не удалось сохранить пакет.', true);
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith(PACKAGE_KEY) || key.startsWith(queueKey))) {
    loadLists().catch(() => message('Не удалось обновить список.', true));
  }
});

async function start() {
  updateCopyButtons();
  byId('package-timezone').textContent = `Часовой пояс браузера · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentResume = resumeUrl(activeTab?.url);
  if (currentResume) {
    byId('contact-fields').hidden = false;
    void scanContact();
  } else {
    showPanel('quotas');
  }
  await loadLists();
}

start().catch(() => message('Не удалось открыть расширение. Попробуйте ещё раз.', true));
