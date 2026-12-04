'use strict';

// This function is serialized into the isolated world of a single résumé tab.
function hhDetail(input) {
  const unavailable = { detailStatus: 'unavailable', sections: [] };
  const titleSelector = '[data-qa="resume-block-title-position"], [data-qa="resume-view-title"], [data-qa="resume-title"]';
  const mainInfoSelector = '[data-qa="resume-main-info__content-wrapper"]';
  const mainInfoHeaderSelector = '[data-qa="resume-main-info__header"]';
  const nameSelector = [
    '[data-qa="resume-personal-name"]', '[data-qa="resume-personal-fullname"]',
    '[data-qa="resume-personal-full-name"]', '[data-qa="resume-personal-info-name"]',
    '[data-qa="resume-personal-info-fullname"]', '[data-qa="resume-personal-info-full-name"]',
    '[data-qa="resume-header-name"]', '[data-qa="resume-header-full-name"]',
    '[data-qa="resume-view-name"]', '[data-qa="resume-applicant-name"]',
    '[data-qa="resume-fullname"]', '[data-qa="resume-full-name"]', '.resume-header-name',
  ].join(', ');
  const rootSelector = '[data-qa="resume-view-content"], [data-qa="resume-content"], [data-qa="resume-view"], [data-qa="resume"], [data-qa="resume-body"], .resume-applicant, .resume-content, .resume-view, .resume-wrapper, .resume-body-wrapper, .resume-body';
  const personalSelector = '[data-qa="resume-personal-info"], [data-qa="resume-personal"], [data-qa="resume-personal-information"], [data-qa="resume-view-personal-info"], [data-qa="resume-header"], .resume-header, .resume-header-title';
  const contactsSelector = '[data-qa="resume-contacts"], [data-qa="resume-contacts-block"], [data-qa="resume-block-contacts"], [data-qa="resume-block-contact"], [data-qa="resume-view-contacts"], [data-qa="resume-personal-contacts"], [data-qa="resume-contact"], .resume-contacts';
  const headingSelector = 'h1, h2, h3, h4, [role="heading"]';
  const sectionsByQa = {
    'resume-block-experience': 'Опыт работы',
    'resume-block-education': 'Образование',
    'resume-block-skills': 'Навыки',
    'resume-block-languages': 'Языки',
    'resume-block-portfolio': 'Портфолио',
    'resume-block-certificates': 'Сертификаты',
    'resume-block-courses': 'Повышение квалификации и курсы',
    'resume-block-tests': 'Тесты и экзамены',
    'resume-block-recommendations': 'Рекомендации',
    'resume-block-driving': 'Опыт вождения',
    'resume-block-additional': 'Дополнительная информация',
    'resume-block-about': 'О себе',
    'resume-block-skills-content': 'О себе',
  };
  const sectionSelector = Object.keys(sectionsByQa).map(key => '[data-qa="' + key + '"]').join(', ');
  const detailHeading = /^(?:опыт работы|общий опыт|нет опыта работы|без опыта работы|навыки|ключевые навыки|образование|высшее образование|знание языков|языки|о себе|портфолио|сертификаты|рекомендации|повышение квалификации|курсы|тесты|опыт вождения|дополнительная информация|experience|work experience|skills|education|languages|about me|portfolio|сертификаттар|білімі|жұмыс тәжірибесі|дағдылар|тілдер|өзім туралы)(?:$|[\s:·,–—])/iu;
  const contactHeading = /^(?:контакт(?:ы|ная информация)|contact(?:s| information)?|байланыс деректері)\s*:?$/iu;
  const excludedHeading = /^(?:комментарии(?: к резюме| о кандидате)?|заметки(?: о кандидате| к резюме)?|история(?: откликов| контактов| взаимодействий| приглашений)|отклики и приглашения|похожие резюме|другие резюме|рекомендованные резюме|действия с резюме|приглашения(?: на вакансии)?|notes|comments|similar resumes|other resumes)\s*(?:\(\d+\)|\d+)?\s*:?$/iu;
  const uiSelector = [
    'aside', 'nav', 'footer', '[role="complementary"]', '[role="navigation"]', '[role="contentinfo"]',
    'dialog', '[role="dialog"]', '[role="alertdialog"]', '[aria-modal="true"]',
    'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'textarea', 'input', 'select',
    '[hidden]', '[inert]', '[aria-hidden="true"]', '[class*="visually-hidden"]', '[class~="sr-only"]',
    '[data-qa^="resume-sidebar"]', '[data-qa^="resume-comment"]', '[data-qa^="resume-note"]',
    '[data-qa^="resume-similar"]', '[data-qa^="resume-other"]', '[data-qa^="resume-actions"]',
    '[data-qa^="resume-negotiation"]', '[data-qa^="resume-invitation"]', '[data-qa^="applicant-comment"]',
    '.resume-sidebar', '.resume-comments', '.resume-actions', '.resume-similar', '.resume-other',
  ].join(', ');
  const controlText = /^(?:открыть контакты|показать (?:телефон|номер|контакты|ещ[её].*)|свернуть|развернуть|пригласить(?: на вакансию)?|написать(?: сообщение)?|отправить сообщение|позвонить|добавить в избранное|в избранное|скопировать|копировать|распечатать|скачать(?: резюме)?(?: в (?:pdf|rtf))?|пожаловаться|поделиться|на карте|редактировать|закрыть)\s*$/iu;
  const styles = new WeakMap();
  const excluded = new Set();
  const clean = text => String(text ?? '').replace(/[ \t\f\v\u00a0\u202f]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const oneLine = text => clean(text).replace(/\s+/g, ' ');

  function styleOf(node) {
    if (!styles.has(node)) styles.set(node, getComputedStyle(node));
    return styles.get(node);
  }

  function hidden(node) {
    if (node.matches(uiSelector)) return true;
    if (node.parentElement?.matches('details:not([open])') && node.tagName !== 'SUMMARY') return true;
    const style = styleOf(node);
    return style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0';
  }

  function visible(node) {
    if (!node?.isConnected) return false;
    for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
      if (excluded.has(ancestor) || hidden(ancestor)) return false;
    }
    return styleOf(node).display === 'contents' || node.getClientRects().length > 0;
  }

  function findAll(root, selector) {
    return [...root.querySelectorAll(selector)].filter(visible);
  }

  function label(node) {
    return oneLine(node?.innerText ?? node?.textContent);
  }

  function readName(title) {
    const hiddenName = /^(?:кандидат|соискатель|(?:имя|ф\.?\s*и\.?\s*о\.?|данные кандидата|личные данные) (?:скрыт[оы]|не указан[оы])|скрыто|applicant|candidate|name hidden|ізденуші)$/iu;
    const word = /^(?:\p{L}[\p{L}\p{M}'’ʻʼ\-‐‑]*|\p{L}\.)$/u;
    const person = text => {
      const parts = text.split(' ');
      return parts.length <= 8 && !hiddenName.test(text) && parts.every(part => word.test(part));
    };
    const particle = /^(?:al|bin|da|de|del|der|di|dos|el|van|von|оглы|кызы|ұлы|қызы|уулу|теги|тегі)$/iu;
    const plausible = text => person(text) && text.includes(' ') &&
      text.split(' ').every(part => /^\p{Lu}/u.test(part) || particle.test(part)) &&
      !detailHeading.test(text) && !contactHeading.test(text) && !excludedHeading.test(text);
    const nameText = node => oneLine(content(node, null, false));
    for (const mainInfo of findAll(document, mainInfoSelector)) {
      for (const header of findAll(mainInfo, mainInfoHeaderSelector)) {
        const headings = findAll(header, 'h2');
        for (const node of headings.length ? headings : [header]) {
          const value = nameText(node);
          if (person(value)) return { node, value };
        }
      }
    }
    for (const node of findAll(document, nameSelector)) {
      const value = nameText(node).replace(/,?\s+\d{1,3}\s+(?:лет|год(?:а)?|жас(?:та)?|years?)(?:$|[\s,·].*)/iu, '').trim();
      if (node !== title && person(value)) return { node, value };
    }

    const demographics = /^(?:женщина|мужчина|әйел|ер адам|woman|man|female|male)\s*[,·•]?\s*\d{1,3}\s*(?:лет|год(?:а)?|жас(?:та)?|years?)(?=$|[,.\s·•])/iu;
    const contacts = findAll(document, headingSelector + ', [data-qa="resume-contacts-title"], [data-qa="resume-contact-title"]')
      .find(node => contactHeading.test(label(node))) || [...document.querySelectorAll('div, p, span')]
      .find(node => contactHeading.test(oneLine(node.textContent)) && visible(node) && contactHeading.test(label(node)));
    const boundary = contacts || title;
    const nodes = document.querySelectorAll('p, span, div, [data-qa="resume-personal-age"]');
    for (const node of nodes) {
      const raw = oneLine(node.textContent);
      if (raw.length > 160 || !demographics.test(raw) || !visible(node) || !demographics.test(label(node))) continue;
      const identity = node.closest(personalSelector);
      // A demographic line in the résumé body is not evidence of the candidate's name.
      if (!identity && (!boundary || !(node.compareDocumentPosition(boundary) & Node.DOCUMENT_POSITION_FOLLOWING))) continue;
      for (let line = node, depth = 0; line && line !== identity && depth < 4; line = line.parentElement, depth += 1) {
        if (!demographics.test(label(line))) break;
        let previous = line.previousElementSibling;
        while (previous && previous.tagName === 'BR') previous = previous.previousElementSibling;
        if (!previous) continue;
        if (!visible(previous) || previous === title || previous.matches(titleSelector) || previous.querySelector(titleSelector)) break;
        const headings = findAll(previous, headingSelector);
        const nameNode = headings.length === 1 ? headings[0] : previous;
        const value = nameText(nameNode);
        if (plausible(value)) return { node: nameNode, value };
        break;
      }
    }
    for (const identity of findAll(document, personalSelector)) {
      const heading = findAll(identity, headingSelector)[0];
      if (!heading || heading === title || heading.matches(titleSelector)) continue;
      const value = nameText(heading);
      if (plausible(value)) return { node: heading, value };
    }
    return null;
  }

  function destination(node) {
    const href = node.getAttribute('href');
    if (!href || href.startsWith('#')) return '';
    try {
      const url = new URL(href, location.href);
      if (url.username || url.password) return '';
      const messenger = /^(?:tg:|whatsapp:|viber:)$/.test(url.protocol);
      if (!messenger && !/^https?:$/.test(url.protocol)) return '';
      if (/(^|\.)hh\.kz$/i.test(url.hostname) && !/^\/(?:employer\/\d+|file\/\d+)(?:\/|$)/i.test(url.pathname)) return '';
      return url.href;
    } catch {
      return '';
    }
  }

  function skipControl(node) {
    if (!node.matches('button, a, [role="button"], [role="link"]')) return false;
    const text = label(node);
    if (controlText.test(text)) return true;
    if (!text && !destination(node)) return true;
    if (!node.matches('button, [role="button"]')) return false;
    return !node.matches('[data-qa^="bloko-tag"], [data-qa^="skills-element"], [class*="bloko-tag"]') &&
      !node.closest(contactsSelector) && !destination(node);
  }

  function walk(node, chunks, boundary, omit, linkDestinations = true) {
    if (node.nodeType === 3) {
      chunks.push(node.nodeValue);
      return;
    }
    if (node.nodeType !== 1 || node === omit || excluded.has(node) || hidden(node) || skipControl(node)) return;
    if (boundary?.(node)) return;
    if (node.tagName === 'BR') {
      chunks.push('\n');
      return;
    }
    const multiline = /^(?:block|flow-root|flex|grid|table|table-row|list-item)/.test(styleOf(node).display) ||
      node.matches('[data-qa="bloko-tag__text"], [data-qa="skills-element"]');
    if (multiline) chunks.push('\n');
    for (const child of node.childNodes) walk(child, chunks, boundary, omit, linkDestinations);
    if (linkDestinations && node.matches('a[href]') && visible(node)) {
      const url = destination(node);
      const text = label(node);
      if (url && text !== url) chunks.push(text ? ' (' + url + ')' : url);
    }
    if (multiline) chunks.push('\n');
  }

  function content(node, omit, linkDestinations = true) {
    const chunks = [];
    if (visible(node)) walk(node, chunks, null, omit, linkDestinations);
    return clean(chunks.join(''));
  }

  function excludeRecruiterSections(root) {
    for (const heading of findAll(root, headingSelector)) {
      if (!excludedHeading.test(label(heading))) continue;
      const section = heading.closest('section, [role="region"], article');
      if (section && section !== root && root.contains(section) &&
        !findAll(section, headingSelector).some(other => other !== heading && detailHeading.test(label(other)))) {
        excluded.add(section);
        continue;
      }
      const parent = heading.parentElement;
      if (parent && parent !== root && parent.firstElementChild === heading &&
        !findAll(parent, headingSelector).some(other => other !== heading && detailHeading.test(label(other)))) {
        excluded.add(parent);
      }
    }
  }

  function extractSections(root, title, trustedRoot, nameNode) {
    const sections = [];
    const seen = new Set();
    const chunks = [];
    let sectionTitle = 'Общие сведения';
    let suppressed = false;
    function add(titleText, body) {
      if (!body || body === titleText) return;
      const key = titleText + '\n' + body;
      if (seen.has(key)) return;
      seen.add(key);
      sections.push({ title: titleText, text: body });
    }
    function flush() {
      if (!suppressed) add(sectionTitle, clean(chunks.join('')));
      chunks.length = 0;
    }
    function boundary(node) {
      if (node === root || node === title || node === nameNode) return false;
      const qa = node.getAttribute('data-qa');
      const sectionName = Object.hasOwn(sectionsByQa, qa) ? sectionsByQa[qa] : '';
      if (sectionName && !node.matches(headingSelector)) {
        const heading = findAll(node, headingSelector).find(item => detailHeading.test(label(item)));
        flush();
        add(label(heading) || sectionName, content(node, heading));
        sectionTitle = 'Дополнительные сведения';
        suppressed = !trustedRoot;
        return true;
      }
      if (!node.matches(headingSelector)) return false;
      const text = label(node);
      if (!text || text.length > 120 || node.matches(nameSelector)) return false;
      if (!trustedRoot && !detailHeading.test(text) && !contactHeading.test(text) && !excludedHeading.test(text)) return false;
      flush();
      sectionTitle = text;
      suppressed = excludedHeading.test(text);
      return true;
    }
    walk(root, chunks, boundary);
    flush();
    return sections;
  }

  function readContacts(root) {
    const areas = findAll(root, contactsSelector + ', ' + personalSelector);
    for (const heading of findAll(root, headingSelector).filter(node => contactHeading.test(label(node)))) {
      const group = heading.closest('section, [role="region"]') || heading.parentElement;
      if (group && group !== root && root.contains(group) &&
        !findAll(group, headingSelector).some(node => node !== heading && detailHeading.test(label(node)))) areas.push(group);
    }
    const phones = new Map();
    const emails = new Map();
    const messengers = new Set();
    for (const area of new Set(areas)) {
      const text = content(area, null, false);
      for (const match of text.matchAll(/(?:^|[^\p{L}\d+])((?:\+ *)?\(?\d[\d() .‐‑–-]{8,25}\d)(?![\d*…]|\.{2,})/gu)) {
        const phone = match[1].trim();
        const digits = phone.replace(/\D/g, '');
        const tail = text.slice(match.index + match[0].length);
        if (/^[ ().‐‑–-]*(?:\d|…|\.{2,}|\*|x{2,}|•{2,})/iu.test(tail)) continue;
        if (/^\+\s*7/.test(phone) ? digits.length === 11 : digits.length >= 10 && digits.length <= 15) phones.set(digits, phone);
      }
      for (const email of text.match(/[A-Z0-9.!#$%&'*+/=?^_{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []) {
        emails.set(email.toLowerCase(), email);
      }
      for (const anchor of findAll(area, 'a[href]')) {
        const url = destination(anchor);
        if (/^(?:tg:|https?:\/\/(?:t\.me|telegram\.me)\/)/i.test(url)) messengers.add('Telegram: ' + url);
        if (/^(?:whatsapp:|https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/)/i.test(url)) messengers.add('WhatsApp: ' + url);
        if (/^viber:/i.test(url)) messengers.add('Viber: ' + url);
      }
    }
    return { phone: [...phones.values()].join('\n'), email: [...emails.values()].join('\n'), messengers: [...messengers].join('\n') };
  }

  try {
    const url = new URL(location.href);
    const id = /^\/resume\/([a-z0-9_-]{1,60})\/?$/i.exec(url.pathname)?.[1];
    if (url.protocol !== 'https:' || !/(^|\.)hh\.kz$/i.test(url.hostname) ||
      url.port || url.username || url.password || !id || id !== input?.id) return unavailable;

    const position = findAll(document, '[data-qa="resume-position"]')[0];
    const title = (position && findAll(position, '[data-qa="title"], h2')[0]) || findAll(document, titleSelector)[0];
    if (document.body) excludeRecruiterSections(document.body);
    const name = readName(title);
    const nameOnly = name ? { detailStatus: 'partial', sections: [], summaryPatch: { name: name.value } } : unavailable;
    const detailNodes = findAll(document, sectionSelector + ', ' + headingSelector)
      .filter(node => node.matches(sectionSelector) || detailHeading.test(label(node)));
    const explicitRoots = findAll(document, rootSelector);
    const knownRoot = explicitRoots.find(node => (!title || node.contains(title)) &&
      detailNodes.some(detail => detail !== node && node.contains(detail)));
    let root = knownRoot;
    if (!root && detailNodes.length) {
      const evidence = [...new Set([title, ...detailNodes].filter(Boolean))];
      root = findAll(document, 'article, main, [role="main"]').reverse().find(node =>
        evidence.every(item => node.contains(item)) && (title || name || detailNodes.length > 1));
    }
    if (!root) root = explicitRoots.find(node => [title, name?.node].some(marker => marker && node.contains(marker)));
    if (!root) return document.readyState === 'loading' ? { ...nameOnly, retryable: true } : nameOnly;

    excludeRecruiterSections(root);
    const sections = extractSections(root, title, Boolean(knownRoot) || root.tagName === 'ARTICLE', name?.node);
    if (!sections.length) return nameOnly;

    const firstText = selector => label(findAll(root, selector)[0]);
    const experience = firstText('[data-qa="resume-block-experience-total"], [data-qa="resume-experience-total"]') ||
      sections.find(section => /^опыт работы[\s:–—]+[\dн]/i.test(section.title))?.title.replace(/^опыт работы[\s:–—]+/i, '') || '';
    const lastJob = [
      firstText('[data-qa="resume-block-experience-company"]'),
      firstText('[data-qa="resume-block-experience-position"]'),
    ].filter(Boolean).join(' — ');
    const summaryPatch = {
      name: name?.value || '',
      title: title && root.contains(title) && visible(title) ? label(title) : '',
      area: firstText('[data-qa="resume-personal-address"], [data-qa="resume-personal-area"], [data-qa="resume-view-area"]')
        .replace(/^(?:проживает|город|регион|где жив[её]т)\s*:\s*/i, ''),
      salary: firstText('[data-qa="resume-block-salary"], [data-qa="resume-view-salary"]'),
      experience,
      lastJob,
      ...readContacts(root),
    };
    const employment = findAll(root, '[data-qa="resume-block-experience-item"]').map(item => {
      const read = selector => label(findAll(item,selector)[0]);
      const company=read('[data-qa="resume-block-experience-company"]');
      const position=read('[data-qa="resume-block-experience-position"]');
      const description=content(findAll(item,'[data-qa="resume-block-experience-description"]')[0]);
      const date=read('[data-qa="resume-block-experience-date"]') || [...item.children].filter(node=>!node.querySelector('[data-qa="resume-block-experience-company"], [data-qa="resume-block-experience-position"]')).map(node=>label(node)).find(text=>text.length<150&&/(?:19|20)\d\d/.test(text)) || '';
      return {date,company,position,description};
    }).filter(item=>item.company||item.position);
    return {
      employment,
      detailStatus: knownRoot ? 'ok' : 'partial',
      sections,
      summaryPatch: Object.fromEntries(Object.entries(summaryPatch).filter(([, value]) => value)),
    };
  } catch {
    return unavailable;
  }
}
