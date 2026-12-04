'use strict';

// This function is serialized by the browser and runs in the site's isolated extension world.
async function hhPage(input) {
  const openLabel = 'Открыть контакты';
  const phoneLabel = 'Показать телефон';
  const cardSelector = '[data-qa="resume-serp__resume"], [data-qa="resume-serp__resume-card"], [data-qa="resume-search-card"]';
  const titleSelector = '[data-qa="resume-serp__resume-title"], [data-qa="resume-search-card-title"]';
  const rowLabels = ['Контакты', 'Где живёт', 'Где живет', 'Регион и переезд', 'Общий опыт', 'Опыт работы', 'Последнее место работы'];
  const labelSelector = 'dt, th, td, span, p, div, strong, small, label';
  const dialogSelector = '[role="dialog"], [aria-modal="true"], dialog[open]';
  let attempted = false;

  const normalize = text => String(text ?? '').replace(/\s+/g, ' ').trim();
  const textOf = node => normalize(node?.innerText ?? node?.textContent);
  const onHh = hostname => /^(?:[a-z0-9-]+\.)*hh\.kz$/i.test(hostname);

  function pageKey() {
    const url = new URL(location.href);
    if (url.protocol !== 'https:' || url.port || !onHh(url.hostname) || !/^\/search\/resume\/?$/.test(url.pathname)) return null;
    url.hash = '';
    return url.href;
  }

  function searchScope(url) {
    const params = new URLSearchParams(url.search);
    for (const key of [...params.keys()]) {
      if (/^(?:page|from|hhtm\w*|utm_\w+|search_session_id)$/i.test(key)) params.delete(key);
    }
    params.sort();
    return params.toString();
  }

  function nextPage(currentPage) {
    const current = new URL(currentPage);
    const page = Number(current.searchParams.get('page') || 0);
    if (!Number.isSafeInteger(page) || page < 0) return null;
    const scope = searchScope(current);
    const enabled = node => visible(node) && !node.closest(':disabled, [aria-disabled="true"], [disabled]');
    function linkToNext(anchor) {
      if (!enabled(anchor)) return null;
      try {
        const target = new URL(anchor.getAttribute('href'), current);
        if (target.origin === current.origin && !target.username && !target.password &&
            /^\/search\/resume\/?$/.test(target.pathname) &&
            target.searchParams.get('page') === String(page + 1) && searchScope(target) === scope) {
          target.hash = '';
          return { url: target.href };
        }
      } catch {
        return null;
      }
      return null;
    }

    const marked = document.querySelectorAll('[data-qa="pager-next"], [data-qa="pagination-next"], a[rel="next"]');
    const labelNext = /^(следующая страница|следующая|далее|дальше|next page)$/i;
    const buttons = new Set();
    for (const node of marked) {
      const anchor = node.matches('a[href]') ? node : node.querySelector('a[href]');
      if (anchor) {
        const next = linkToNext(anchor);
        if (next) return next;
      } else {
        const button = node.matches('button, [role="button"]') ? node : node.querySelector('button, [role="button"]');
        if (button && enabled(button)) buttons.add(button);
      }
    }
    for (const anchor of document.querySelectorAll('a[href*="page="]')) {
      const next = linkToNext(anchor);
      if (next) return next;
    }
    for (const button of document.querySelectorAll('button[aria-label], [role="button"][aria-label]')) {
      if (enabled(button) && labelNext.test(normalize(button.getAttribute('aria-label'))) &&
          button.closest('nav, [role="navigation"], [data-qa*="pager"], [data-qa*="pagination"]')) buttons.add(button);
    }
    return buttons.size === 1 ? { button: [...buttons][0] } : null;
  }

  function visible(node) {
    if (!node?.isConnected || !node.getClientRects().length || node.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    const style = getComputedStyle(node);
    return style.visibility !== 'hidden' && style.visibility !== 'collapse' && style.display !== 'none' && style.opacity !== '0';
  }

  function exactLabel(root, labels) {
    return [...root.querySelectorAll(labelSelector)].find(node => visible(node) && labels.includes(textOf(node)) &&
      ![...node.children].some(child => visible(child) && labels.includes(textOf(child))));
  }

  function controls(root, label) {
    const actionable = [...root.querySelectorAll('button, a, [role="button"], [role="link"], [tabindex="0"], input[type="button"]')];
    const eligible = node => visible(node) && !node.matches(':disabled, [aria-disabled="true"]');
    const matching = actionable.filter(node => eligible(node) &&
      [textOf(node), normalize(node.value), normalize(node.getAttribute('aria-label'))].includes(label));
    if (matching.length) return matching.filter(node => !matching.some(other => other !== node && other.contains(node)));
    const leaf = exactLabel(root, [label]);
    return leaf && eligible(leaf) && getComputedStyle(leaf).cursor === 'pointer' ? [leaf] : [];
  }

  function field(root, labels) {
    let label = exactLabel(root, labels);
    for (let depth = 0; label && label !== root && depth < 4; depth += 1, label = label.parentElement) {
      const siblings = [];
      for (let sibling = label.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
        if (rowLabels.includes(textOf(sibling)) || exactLabel(sibling, rowLabels)) break;
        if (visible(sibling)) siblings.push(sibling);
      }
      if (siblings.length) return siblings;
    }
    return [];
  }

  function resumeLink(anchor) {
    if (!visible(anchor) || !textOf(anchor)) return null;
    try {
      const url = new URL(anchor.getAttribute('href'), location.href);
      const id = /^\/resume\/([A-Za-z0-9_-]{1,60})\/?$/.exec(url.pathname)?.[1];
      if (!id || url.protocol !== 'https:' || !onHh(url.hostname) || url.port || url.username || url.password) return null;
      url.hash = '';
      return { id, anchor, title: textOf(anchor), url: `${url.origin}/resume/${id}`, detailUrl: url.href };
    } catch {
      return null;
    }
  }

  function contactAreas(card) {
    const areas = field(card, ['Контакты']);
    for (const selector of ['[data-qa="resume-serp__resume-contacts"]', '[data-qa="resume-search-card-contacts"]']) {
      areas.push(...[...card.querySelectorAll(selector)].filter(visible));
    }
    const show = controls(card, phoneLabel);
    if (show.length === 1 && !areas.some(area => area.contains(show[0]))) {
      const group = show[0].parentElement;
      if (group && group !== card) areas.push(group);
    }
    if (!areas.length) {
      const links = [...card.querySelectorAll('a[href^="tel:"], a[href^="mailto:"]')].filter(visible);
      areas.push(...links);
    }
    return [...new Set(areas)];
  }

  function resultCards() {
    const links = [...document.querySelectorAll('a[href*="/resume/"]')].map(resumeLink).filter(Boolean);
    const cards = new Map();
    for (const link of links) {
      let node = link.anchor.parentElement;
      let record = null;
      let fallback = null;
      const knownCard = link.anchor.closest(cardSelector);
      if (knownCard) {
        const ownLinks = links.filter(other => other.anchor.closest(cardSelector) === knownCard);
        const mainLink = ownLinks.find(other => other.anchor.closest(titleSelector)) || ownLinks[0];
        if (mainLink !== link) continue;
        record = { ...link, card: knownCard, open: controls(knownCard, openLabel), areas: contactAreas(knownCard) };
      }
      for (let depth = 0; !record && node && node !== document.body && depth < 13; depth += 1, node = node.parentElement) {
        if (node.matches('main, [role="main"]')) break;
        const contained = links.filter(other => node.contains(other.anchor));
        if (contained.some(other => other.id !== link.id)) break;
        const open = controls(node, openLabel);
        const areas = contactAreas(node);
        const candidate = { ...link, card: node, open, areas };
        if (open.length === 1 || areas.length) record = candidate;
        else if (!fallback && exactLabel(node, ['Общий опыт', 'Последнее место работы']) &&
                 exactLabel(node, ['Где живёт', 'Где живет', 'Регион и переезд'])) fallback = candidate;
      }
      record ||= fallback;
      if (!record) continue;
      if (!cards.has(link.id) || link.anchor.matches(titleSelector) || link.anchor.closest(titleSelector)) cards.set(link.id, record);
    }
    return cards;
  }

  function valueOf(card, labels) {
    return field(card, labels).map(textOf).filter(Boolean).join(' ')
      .replace(/\s*Подробнее о последнем месте.*$/i, '').replace(/\s*На карте.*$/i, '');
  }

  function candidateName(record) {
    const named = record.card.querySelector('[data-qa="resume-serp__resume-fullname"], [data-qa="resume-search-card-fullname"]');
    const nameWithAge = /^([\p{L}][\p{L}\p{M}'’-]+(?:\s+[\p{L}][\p{L}\p{M}'’-]+){1,4}),?\s+\d{1,3}\s+(?:лет|года?)(?=\s|[•.,]|$)/u;
    if (visible(named)) {
      const name = textOf(named);
      return nameWithAge.exec(name)?.[1] || (/^[\p{L}\p{M} .’'-]+$/u.test(name) ? name : '');
    }
    for (const node of record.card.querySelectorAll('span, p, div')) {
      const text = textOf(node);
      if (text.length > 110 || !visible(node)) continue;
      const name = nameWithAge.exec(text)?.[1];
      if (name) return name;
    }
    return '';
  }

  function numbers(text) {
    const matches = text.matchAll(/(?:^|[^\p{L}\d+])((?:\+\s*)?\(?\d[\d() .\u00a0\u202f‐‑–-]{8,25}\d)(?![\d*…]|\.{2,})/gu);
    return [...matches].filter(match => {
      const value = match[1].trim();
      const size = value.replace(/\D/g, '').length;
      const following = text.slice(match.index + match[0].length);
      if (/^[ \u00a0\u202f().‐‑–-]*(?:\d|…|\.{2,}|\*|x{2,}|•{2,})/i.test(following)) return false;
      if (/^\+\s*7/.test(value)) return size === 11;
      return size >= 10 && size <= 15;
    }).map(match => match[1].trim());
  }

  function messenger(anchor) {
    const href = anchor.getAttribute('href');
    if (!href) return '';
    try {
      const url = new URL(href, location.href);
      if (url.protocol === 'tg:' || (url.protocol === 'https:' && /^(t\.me|telegram\.me)$/.test(url.hostname))) return `Telegram: ${url.href}`;
      if (url.protocol === 'viber:') return `Viber: ${url.href}`;
      if (url.protocol === 'whatsapp:' || (url.protocol === 'https:' && /^(wa\.me|api\.whatsapp\.com)$/.test(url.hostname))) return `WhatsApp: ${url.href}`;
    } catch {
      return '';
    }
    return '';
  }

  function contacts(areas) {
    const phones = [];
    const emails = [];
    const messengers = [];
    for (const area of areas.filter(visible)) {
      const text = area.innerText ?? area.textContent ?? '';
      phones.push(...numbers(text));
      emails.push(...(text.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []));
      const links = area.matches('a[href]') ? [area] : [...area.querySelectorAll('a[href]')];
      messengers.push(...links.filter(visible).map(messenger).filter(Boolean));
    }
    const phoneByDigits = new Map(phones.map(phone => [phone.replace(/\D/g, ''), phone]));
    return { phones: [...phoneByDigits.values()], emails: [...new Set(emails)], messengers: [...new Set(messengers)] };
  }

  function makeRow(record, info) {
    const name = candidateName(record);
    const salary = textOf(record.card.querySelector('[data-qa="resume-serp__resume-salary"]')) ||
      /\d[\d\s]*\s*(?:₸|KZT|₽|руб\.|USD|€|\$)/.exec(textOf(record.card))?.[0]?.trim() || '';
    return [name, record.title, valueOf(record.card, ['Где живёт', 'Где живет', 'Регион и переезд']),
      salary, valueOf(record.card, ['Общий опыт', 'Опыт работы']), valueOf(record.card, ['Последнее место работы']),
      info.phones.join('\n'), info.emails.join('\n'), info.messengers.join('\n'), record.url];
  }

  function dialogs() {
    return [...document.querySelectorAll(dialogSelector)].filter(visible);
  }

  async function waitFor(check) {
    const until = Date.now() + 8500;
    do {
      const result = check();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 200));
    } while (Date.now() < until);
    return null;
  }

  function newDialogs(previous) {
    return dialogs().filter(node => !previous.includes(node));
  }

  function closePhoneDialog(dialog) {
    const known = [...dialog.querySelectorAll('[data-qa="modal-close"], [data-qa="bloko-modal-close"], [aria-label="Закрыть"], [title="Закрыть"]')]
      .filter(node => visible(node) && !node.matches(':disabled, [aria-disabled="true"]'));
    if (known.length !== 1) return false;
    known[0].click();
    return true;
  }

  const pageChanged = 'Страница поиска изменилась. Загрузите список с вкладки hh.kz заново.';
  try {
    const currentPage = pageKey();
    if (input.kind === 'preview') {
      if (!currentPage) return { items: [], pageKey: null, hasNext: false, notice: 'Откройте поиск по базе резюме на вкладке hh.kz.' };
      const items = [...resultCards().values()].map(record => ({
        id: record.id, title: record.title, url: record.url, detailUrl: record.detailUrl,
        area: valueOf(record.card, ['Где живёт', 'Где живет', 'Регион и переезд']),
        alreadyOpen: !record.open.length && record.areas.length > 0,
      }));
      const notice = items.length ? '' : 'Карточки не найдены. Проверьте, что открыта выдача поиска и вы вошли как работодатель.';
      return { items, pageKey: currentPage, hasNext: Boolean(nextPage(currentPage)), notice };
    }
    if (!currentPage || currentPage !== input.pageKey) return { attempted, stop: pageChanged };
    if (input.kind === 'next') {
      const next = nextPage(currentPage);
      if (next?.url) return { nextUrl: next.url };
      if (next?.button) {
        next.button.click();
        return { clicked: true };
      }
      return { finished: true };
    }
    if (input.kind !== 'step') return { attempted, stop: pageChanged };

    let record = resultCards().get(input.id);
    if (!record) return { attempted };
    let info = contacts(record.areas);
    const row = () => makeRow(record, info);
    const contactStatus = () => record.open.length ? 'Закрыты' : record.areas.length ? 'Открыты' : 'Не найдены';
    const previousDialogs = dialogs();
    if (previousDialogs.some(node => node.matches('[aria-modal="true"], dialog[open]'))) {
      return { attempted, row: row(), contactStatus: contactStatus(), stop: 'На hh.kz открыто диалоговое окно. Проверьте его и загрузите список заново.' };
    }
    if (record.open.length) {
      if (record.open.length !== 1 || !input.allowOpen) return { attempted, row: row(), contactStatus: contactStatus() };
      attempted = true;
      record.open[0].click();
      const opened = await waitFor(() => {
        if (pageKey() !== currentPage) return { stop: pageChanged };
        const updated = resultCards().get(input.id);
        if (updated && !updated.open.length && updated.areas.length) return { record: updated };
        if (newDialogs(previousDialogs).length) return { stop: 'hh.kz показал диалог. Проверьте его во вкладке сайта.' };
        return null;
      });
      if (!opened?.record) return { attempted, row: row(), contactStatus: 'Требуют проверки', stop: opened?.stop || 'hh.kz не подтвердил открытие контактов. Проверьте карточку и остаток квоты.' };
      record = opened.record;
    }

    info = contacts(record.areas);
    if (newDialogs(previousDialogs).length) {
      return { attempted, row: row(), contactStatus: contactStatus(), stop: 'hh.kz показал диалог. Проверьте его во вкладке сайта.' };
    }
    const reveal = controls(record.card, phoneLabel);
    if (!info.phones.length && reveal.length === 1) {
      const beforeReveal = dialogs();
      reveal[0].click();
      const revealed = await waitFor(() => {
        if (pageKey() !== currentPage) return { stop: pageChanged };
        const updated = resultCards().get(input.id);
        if (updated && contacts(updated.areas).phones.length) return { record: updated };
        for (const dialog of newDialogs(beforeReveal)) {
          if (!/телефон|контакт/i.test(textOf(dialog))) continue;
          const dialogContacts = contacts([dialog]);
          if (dialogContacts.phones.length) return { dialog, dialogContacts };
        }
        return null;
      });
      if (revealed?.stop) return { attempted, row: row(), contactStatus: 'Требуют проверки', stop: revealed.stop };
      if (revealed?.record) {
        record = revealed.record;
        info = contacts(record.areas);
      } else if (revealed?.dialog) {
        info.phones.push(...revealed.dialogContacts.phones);
        if (!closePhoneDialog(revealed.dialog) || !await waitFor(() => !visible(revealed.dialog))) {
          return { attempted, row: row(), contactStatus: contactStatus(), stop: 'Телефон сохранён. Закройте окно телефона на hh.kz перед продолжением.' };
        }
      } else {
        const dialog = newDialogs(beforeReveal).length > 0;
        return { attempted, row: row(), contactStatus: 'Требуют проверки', stop: dialog ? 'hh.kz показал окно телефона. Проверьте его во вкладке сайта.' : undefined };
      }
    }
    return { attempted, row: row(), contactStatus: contactStatus() };
  } catch {
    return { attempted, stop: 'Не удалось прочитать карточку hh.kz. Проверьте страницу и заново загрузите список.' };
  }
}
