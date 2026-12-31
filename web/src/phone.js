// Philippine mobile numbers: 09XXXXXXXXX (11 digits) or 639XXXXXXXXX (12 digits), digits only.
export const PH_MOBILE = /^(?:09\d{9}|639\d{9})$/;

export const validPhone = (v) => PH_MOBILE.test(String(v ?? ''));

/** Digits only, cut at 11 for 0… numbers and 12 for 63… numbers. Use on every keystroke. */
export function cleanPhone(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.slice(0, d.startsWith('6') ? 12 : 11);
}

/** A short message for the guest, or null when the number is fine. */
export function phoneError(v, { optional = false } = {}) {
  const d = String(v ?? '');
  if (!d) return optional ? null : 'Enter your mobile number.';
  if (validPhone(d)) return null;
  if (d.startsWith('09')) return 'A number starting with 09 must have 11 digits.';
  if (d.startsWith('639')) return 'A number starting with 639 must have 12 digits.';
  return 'Use a Philippine mobile number starting with 09 or 639.';
}

/** 0917 123 4567 / 63 917 123 4567 for reading; anything else unchanged. */
export function prettyPhone(v) {
  const d = String(v ?? '');
  if (/^09\d{9}$/.test(d)) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  if (/^639\d{9}$/.test(d)) return `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`;
  return d;
}
