// src/utils/formFields.js — Shared form styling and date check

export const fieldCls =
  'w-full h-11 px-3.5 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100' +
  ' placeholder:text-slate-500 transition-colors duration-150 hover:border-slate-600' +
  ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/35 focus-visible:border-brand-400';
export const errorCls = ' !border-danger-500 focus-visible:!ring-danger-500/25';
export const labelCls = 'block text-sm font-medium text-slate-200 mb-1.5';

/** True when the text is a real calendar date written as YYYY-MM-DD. */
export function isRealDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return false;
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  return date.getUTCFullYear() === +match[1] && date.getUTCMonth() === +match[2] - 1 && date.getUTCDate() === +match[3];
}

/** Today's date in India as YYYY-MM-DD, the day the server checks typed dates against. */
export const todayInIndia = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
