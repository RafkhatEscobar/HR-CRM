// Loaded as a content script and imported by the popup. The popup injects this function by value.
globalThis.voronkaHrReadResumeContact = function readResumeContact() {
  const nameSelectors = [
    // The employer resume has a separate heading for the position below the contact card.
    '[data-qa="resume-main-info__header"] h2',
    '[data-qa="resume-personal-name"]',
    '[data-qa="resume-personal-fullname"]',
    '[data-qa="resume-personal-full-name"]',
    '[data-qa="resume-personal-info-name"]',
    '[data-qa="resume-personal-info-fullname"]',
    '[data-qa="resume-personal-info-full-name"]',
    '[data-qa="resume-header-name"]',
    '[data-qa="resume-header-full-name"]',
    '[data-qa="resume-applicant-name"]',
    '[data-qa="resume-fullname"]',
    '[data-qa="resume-full-name"]',
    '[data-qa="resume-personal"] [itemprop="name"]',
    '[data-qa="resume-personal-info"] [itemprop="name"]',
  ];
  const phoneSelectors = [
    'a[data-qa="resume-contact-preferred"][href^="tel:"]',
    '[data-qa="resume-contact-phone"]',
    '[data-qa="resume-contact-phone-value"]',
    '[data-qa="resume-contacts-phone"]',
    '[data-qa="resume-personal-phone"]',
    '[data-qa="resume-phone"]',
    '[data-qa="resume-contact-link"]',
    '[data-qa^="resume-contact"] a[href^="tel:"]',
    '[data-qa="resume-personal"] a[href^="tel:"]',
    '[data-qa="resume-header"] a[href^="tel:"]',
  ];
  const headings = 'h1,h2,h3,h4,[role="heading"], [data-qa="resume-contacts-title"], [data-qa="resume-contact-title"]';
  const ignored = 'aside,nav,footer,[role="complementary"],[data-qa*="comment"],[data-qa*="history"],[data-qa*="recruiter"]';
  const identity = '[data-qa="resume-personal"],[data-qa="resume-personal-info"],[data-qa="resume-personal-information"],[data-qa="resume-header"],[itemtype$="/Person"]';
  const position = '[data-qa*="position"],[data-qa*="profession"],[data-qa="resume-title"],.resume-block__title-text';
  const normalize = value => value.replace(/\s+/g, ' ').trim();
  const text = node => normalize(node.innerText);
  const visible = node => node instanceof HTMLElement
    && node.getClientRects().length > 0
    && !node.closest('[hidden], [aria-hidden="true"], [inert]')
    && (node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? true);
  const contacts = Array.from(document.querySelectorAll(`${headings},[data-voronkahr-contacts-heading]`))
    .find(node => /^(?:Контакты|Байланыс|Contacts)$/iu.test(normalize(node.textContent)) && !node.closest(ignored) && visible(node));
  const beforeContacts = node => !contacts || Boolean(node.compareDocumentPosition(contacts) & Node.DOCUMENT_POSITION_FOLLOWING);

  const hiddenName = /^(?:соискатель|кандидат|имя скрыто|скрыто|applicant|candidate|name hidden|ізденуші)$/iu;
  const namePattern = /^[\p{L}\p{M}][\p{L}\p{M} .’'\-\u2010-\u2013]*$/u;
  const validName = value => value.length <= 200 && !hiddenName.test(value) && namePattern.test(value);
  const explicitName = Array.from(document.querySelectorAll(nameSelectors.join(',')))
    .filter(node => visible(node) && !node.closest(ignored) && beforeContacts(node))
    .flatMap(node => node.innerText.split(/\r?\n/).map(normalize))
    .find(validName);

  function nameAboveDemographics() {
    const demographics = /^(?:женщина|мужчина|әйел|ер адам|woman|man|female|male)(?:\s*[,·]\s*|\s+)\d{1,3}\s*(?:лет|год(?:а)?|жас(?:та)?|years?)(?:[,.\s]|$)/iu;
    const scope = contacts?.closest('main,[role="main"]') ?? document.querySelector('main,[role="main"]') ?? document.body;
    const ageNodes = Array.from(scope.querySelectorAll('p,span,div,[data-qa="resume-personal-age"]'))
      .filter(node => {
        const raw = node.textContent.trim();
        return raw.length <= 160 && demographics.test(normalize(raw)) && !node.closest(ignored)
          && beforeContacts(node) && (contacts || node.closest(identity))
          && demographics.test(text(node)) && visible(node);
      });
    const word = /^\p{Lu}[\p{L}\p{M}.’'\-\u2010-\u2013]*$/u;
    const particle = /^(?:al|bin|da|de|del|der|di|dos|el|van|von)$/iu;
    const plausibleName = value => {
      const parts = value.split(' ');
      return validName(value) && parts.length >= 2 && parts.length <= 5 && word.test(parts[0])
        && parts.slice(1).every(part => word.test(part) || particle.test(part));
    };

    for (const demographicsNode of ageNodes) {
      let current = demographicsNode;
      // The candidate's name immediately precedes the demographics within the resume header.
      for (let level = 0; current && current !== scope && level < 4; level++, current = current.parentElement) {
        const previous = current.previousElementSibling;
        if (!previous || previous.closest(ignored) || previous.matches(position) || previous.querySelector(position) || !visible(previous)) continue;
        const heading = previous.querySelector(headings);
        const headingNode = previous.matches(headings) ? previous : heading;
        if (headingNode && !headingNode.closest(identity) && headingNode.matches('h1,[aria-level="1"]')) continue;
        if (headingNode && visible(headingNode) && plausibleName(text(headingNode))) return text(headingNode);
        const value = text(previous);
        if (plausibleName(value)) return value;
      }
    }
    return '';
  }

  const temporary = /временн|добавочн|телефон\s+для\s+звонка\s+через|temporary|extension|уақытша|қосымша\s+нөмір/iu;
  const preference = /(?:предпочтительн(?:ая\s+связь|ый\s+(?:способ\s+связи|телефон)|ое\s+средство\s+связи)|предпочитаемый\s+способ\s+связи|preferred\s+(?:contact|phone|method)|қалаулы\s+байланыс)/iu;
  const preferenceMarker = '[data-qa="resume-contact-preferred"],[data-qa="resume-contacts-preferred"],[data-qa="resume-contact-preferred-method"],[data-preferred="true"]';
  const exactPhone = /^\+?[\d ().\u00a0\u202f\-]+$/;
  const labeledPhone = /^(?:мобильный\s+телефон|контактный\s+телефон|телефон|тел\.?|номер\s+телефона|ұялы\s+телефон|телефон\s+нөмірі|phone|mobile\s+phone)\s*:?\s*(\+?[\d ().\u00a0\u202f\-]+)$/iu;
  const section = contacts?.closest('section,[data-qa="resume-contacts"],[data-qa="resume-block-contacts"]');
  let card = contacts?.nextElementSibling;
  if (card?.hasAttribute('data-voronkahr-transfer')) card = card.nextElementSibling;
  if (card?.matches(headings)) card = null;
  const directSelectors = phoneSelectors.join(',');
  const phoneNodes = Array.from(document.querySelectorAll(`${directSelectors},a[href^="tel:"]`))
    .filter(node => !node.closest(ignored) && (node.matches(directSelectors) || section?.contains(node) || card?.contains(node)));

  function readPhone(node) {
    if (!visible(node)) return '';
    const value = text(node);
    if (temporary.test(value)) return '';
    // Only rendered text is used. The tel: URL may contain masked digits.
    const numberText = normalize(value.replace(preference, '')).replace(/\s*\(\s*\)\s*$|\s*[·:–—]\s*$/g, '').trim();
    const phone = exactPhone.test(numberText) ? numberText : numberText.match(labeledPhone)?.[1];
    const digits = phone?.replace(/\D/g, '') ?? '';
    return digits.length >= 10 && digits.length <= 15 ? `${phone.startsWith('+') ? '+' : ''}${digits}` : '';
  }

  const numbers = new Map(phoneNodes.map(node => [node, readPhone(node)]));
  function rowFlags(node, phone) {
    let preferred = false;
    for (let row = node, level = 0; row && level < 4; row = row.parentElement, level++) {
      if (row === section || row.matches('body,main,[role="main"],[data-qa="resume-contacts"]')) break;
      // Stop before inheriting a badge or warning from another phone, including a masked one.
      if (phoneNodes.some(other => other !== node && row.contains(other) && !node.contains(other)
        && !other.contains(node) && numbers.get(other) !== phone)) break;
      const visibleText = text(row);
      if (temporary.test(visibleText) || temporary.test(row.getAttribute('title') ?? '')) return { temporary: true, preferred: false };
      preferred ||= preference.test(visibleText) || preference.test(row.getAttribute('title') ?? '')
        || preference.test(row.getAttribute('aria-label') ?? '') || row.matches(preferenceMarker)
        || Array.from(row.querySelectorAll(preferenceMarker)).some(visible);
    }
    return { temporary: false, preferred };
  }

  const phones = new Set();
  let preferredPhone = '';
  for (const [node, phone] of numbers) {
    if (!phone) continue;
    const flags = rowFlags(node, phone);
    if (flags.temporary) continue;
    phones.add(phone);
    if (flags.preferred && !preferredPhone) preferredPhone = phone;
  }

  return { url: location.href, name: explicitName ?? nameAboveDemographics(), phones: Array.from(phones), preferredPhone };
};
