import './resume-dom.js';

export const readResumeContact = globalThis.voronkaHrReadResumeContact;

export function resumeUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return '';
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
  const site = url.hostname.match(/^(?:[a-z0-9-]+\.)*(hh\.(?:kz|ru))$/)?.[1];
  const path = url.pathname.match(/^\/resume\/[a-z0-9_-]+(?=\/?$)/i)?.[0];
  return site && path ? `https://${site}${path}` : '';
}

export function parseContact(name, phone) {
  const cleanName = name.replace(/\s+/g, ' ').trim();
  const cleanPhone = phone.trim();
  const digits = cleanPhone.replace(/\D/g, '');
  return {
    name: cleanName.length <= 200 && /^[\p{L}\p{M}][\p{L}\p{M} .’'\-\u2010-\u2013]*$/u.test(cleanName)
      ? cleanName
      : '',
    phone: /^\+?[\d ().\u00a0\u202f\-]+$/.test(cleanPhone) && digits.length >= 10 && digits.length <= 15
      ? `${cleanPhone.startsWith('+') ? '+' : ''}${digits}`
      : '',
  };
}
