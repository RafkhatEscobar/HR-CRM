export function normalizeCandidatePhone(value: string): string {
  const formatted = value.trim();
  if (!/^\+?[\d .()\u00a0\u202f\u2010-\u2013-]+$/.test(formatted)) return '';

  let digits = formatted.replace(/\D/g, '');
  if (!formatted.startsWith('+')) {
    if (digits.startsWith('00')) digits = digits.slice(2);
    else if (digits.length === 10 && !digits.startsWith('0')) digits = `7${digits}`;
    else if (digits.length === 11 && digits.startsWith('8')) digits = `7${digits.slice(1)}`;
  }

  if (!/^[1-9]\d{9,14}$/.test(digits) || (digits.startsWith('7') && digits.length !== 11)) return '';
  return digits;
}
