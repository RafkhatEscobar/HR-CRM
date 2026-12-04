(() => {
  if (globalThis.voronkaHrButtonLoaded) return;
  globalThis.voronkaHrButtonLoaded = true;

  const wrapper = document.createElement('span');
  wrapper.className = 'voronkahr-transfer';
  wrapper.dataset.voronkahrTransfer = '';

  const button = document.createElement('button');
  button.className = 'voronkahr-transfer__button';
  button.type = 'button';
  button.textContent = 'Вбить в Воронку';

  const isHhKazakhstan = location.hostname === 'hh.kz' || location.hostname.endsWith('.hh.kz');
  const callButton = document.createElement('button');
  callButton.className = 'voronkahr-transfer__button voronkahr-transfer__call';
  callButton.type = 'button';
  callButton.textContent = 'Позвонить через Cisco Jabber';

  const status = document.createElement('span');
  status.className = 'voronkahr-transfer__status';
  status.setAttribute('role', 'status');
  wrapper.append(button);
  if (isHhKazakhstan) wrapper.append(callButton);
  wrapper.append(status);

  const resumePath = /^\/resume\/[a-z0-9_-]+\/?$/i;
  const isResume = () => resumePath.test(location.pathname);
  const text = node => node.textContent.replace(/\s+/g, ' ').trim();
  const visible = node => node instanceof HTMLElement && node.getClientRects().length > 0
    && !node.closest('[hidden], [aria-hidden="true"], [inert]')
    && (node.checkVisibility?.({checkOpacity: true, checkVisibilityCSS: true}) ?? true);
  let currentPath;
  let contactHeading;

  function show(value, error = false) {
    status.textContent = value;
    status.dataset.error = String(error);
  }

  callButton.addEventListener('click', event => {
    if (!event.isTrusted || !isHhKazakhstan || !isResume()) return;
    try {
      const readContact = globalThis.voronkaHrReadResumeContact;
      if (typeof readContact !== 'function') {
        show('Обновите страницу HH, чтобы включить считывание контактов.', true);
        return;
      }
      const { phones, preferredPhone } = readContact();
      const phone = preferredPhone || phones[0];
      if (!phone || !/^\+?\d{10,15}$/.test(phone)) {
        show('В видимой части резюме HH нет прямого телефона для звонка.', true);
        return;
      }
      show('Подтвердите открытие Cisco Jabber, если браузер попросит.');
      window.location.assign(`ciscotel:${phone}`);
    } catch {
      show('Не удалось передать номер в Cisco Jabber.', true);
    }
  });

  button.addEventListener('click', async event => {
    if (!event.isTrusted || button.disabled || !isResume()) return;
    button.disabled = true;
    const sourcePath = location.pathname;
    let timer;
    try {
      const readContact = globalThis.voronkaHrReadResumeContact;
      if (typeof readContact !== 'function') {
        show('Обновите страницу HH, чтобы включить считывание контактов.', true);
        return;
      }
      const { name, phones, preferredPhone } = readContact();
      const phone = preferredPhone || phones[0];
      if (!name || !phone) {
        const missing = !name && !phone ? 'Ф. И. О. и прямой телефон' : !name ? 'Ф. И. О. кандидата' : 'прямой телефон кандидата';
        show(`В видимой части резюме HH не удалось прочитать ${missing}.`, true);
        return;
      }
      show('Открываем Воронку HR…');
      const timeout = 22_000;
      const result = await Promise.race([
        chrome.runtime.sendMessage({ type: 'transfer-candidate', name, phone, expiresAt: Date.now() + timeout }),
        new Promise(resolve => { timer = setTimeout(() => resolve({
          ok: false, message: 'Расширение не получило ответ вовремя. Проверьте окно Воронки HR.',
        }), timeout); }),
      ]);
      if (location.pathname === sourcePath) show(result?.message ?? 'Не удалось передать данные. Проверьте окно Воронки HR.', !result?.ok);
    } catch {
      if (location.pathname === sourcePath) show('Не удалось передать данные. Обновите страницу HH и попробуйте ещё раз.', true);
    } finally {
      clearTimeout(timer);
      button.disabled = false;
    }
  });

  const contactLabel = /^(?:Контакты|Байланыс|Contacts)$/iu;
  const headingSelectors = 'h1,h2,h3,h4,[role="heading"],[data-qa="resume-contacts-title"],[data-qa="resume-contact-title"]';
  const outsideCard = 'aside,nav,footer,[role="complementary"],[data-qa*="comment"],[data-qa*="history"]';
  function findHeading() {
    const matches = node => contactLabel.test(text(node)) && !node.closest(outsideCard) && visible(node);
    const heading = Array.from(document.querySelectorAll(headingSelectors)).find(matches);
    if (heading) return heading;
    const main = document.querySelector('main,[role="main"]') ?? document.body;
    return Array.from(main.querySelectorAll('div,span')).find(node => !node.children.length && matches(node));
  }

  function placeButton() {
    const path = location.pathname;
    if (path !== currentPath) {
      currentPath = path;
      contactHeading?.removeAttribute('data-voronkahr-contacts-heading');
      contactHeading = null;
      wrapper.remove();
      show('');
    }
    if (!isResume() || (contactHeading?.nextElementSibling === wrapper && wrapper.isConnected && visible(contactHeading))) return;

    // A previously installed script can leave its controls on the page until reload.
    document.querySelectorAll('.voronkahr-transfer:not([data-voronkahr-transfer])').forEach(node => node.remove());
    const heading = findHeading();
    if (heading) {
      contactHeading?.removeAttribute('data-voronkahr-contacts-heading');
      contactHeading = heading;
      heading.setAttribute('data-voronkahr-contacts-heading', '');
      wrapper.classList.remove('voronkahr-transfer--floating');
      heading.after(wrapper);
      return;
    }

    const actionLabel = /^(?:Пригласить|Пожаловаться|Отправить нанимающему|Invite)$/iu;
    const action = Array.from(document.querySelectorAll('button,a,[role="button"]'))
      .find(node => actionLabel.test(text(node)) && !node.closest(outsideCard) && visible(node));
    if (action) {
      wrapper.classList.remove('voronkahr-transfer--floating');
      if (wrapper.previousElementSibling !== action) action.after(wrapper);
    } else {
      wrapper.classList.add('voronkahr-transfer--floating');
      if (wrapper.parentElement !== document.body) document.body.append(wrapper);
    }
  }

  let frame = 0;
  function schedulePlacement() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      placeButton();
    });
  }

  placeButton();
  window.navigation?.addEventListener('currententrychange', schedulePlacement);
  window.addEventListener('popstate', schedulePlacement);
  new MutationObserver(() => {
    if (wrapper.isConnected || isResume()) schedulePlacement();
  }).observe(document.body, { childList: true, subtree: true });
})();
