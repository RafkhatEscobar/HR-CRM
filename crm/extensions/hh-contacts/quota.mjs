export const REMINDER_MS = 24 * 60 * 60 * 1000;
export const PACKAGE_KEY = 'package:';

export function packagesFrom(storage) {
  return Object.entries(storage)
    .filter(([key]) => key.startsWith(PACKAGE_KEY))
    .map(([, item]) => item)
    .sort((a, b) => a.expiresAt - b.expiresAt);
}

export function readPackage(label, remaining, expires, id = crypto.randomUUID()) {
  const title = label.trim();
  const count = Number(remaining);
  const expiresAt = new Date(expires).getTime();
  if (!title || title.length > 60 || !remaining.trim() || !Number.isSafeInteger(count) || count < 0 || count > 1_000_000 || !Number.isFinite(expiresAt)) {
    return null;
  }
  return { id, label: title, remaining: count, expiresAt };
}

export function packageStatus(item, now = Date.now()) {
  if (item.expiresAt <= now) return 'expired';
  if (item.remaining === 0) return 'empty';
  if (item.expiresAt - now <= REMINDER_MS) return 'soon';
  return 'active';
}

export function pendingReminders(packages, reminders, now = Date.now()) {
  return packages.filter(item => packageStatus(item, now) === 'soon' && reminders[item.id] !== item.expiresAt);
}
