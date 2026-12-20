// src/utils/presence.js — Busy or Away and presence for staff (spec R74): the kinds, their text colours, and the choices
// offered. Drawn by components/layout/Presence.jsx (the badge) and set from the menu on your picture in the top bar (AccountMenu.jsx).

// Busy or Away while it lasts; otherwise available when online now, or not online
export function presenceKind(status, online) {
  if (status?.Status === 'Busy') return 'busy';
  if (status?.Status === 'Away') return 'away';
  return online ? 'available' : 'offline';
}

export const presenceTone = (kind) => ({ available: 'text-success-300', busy: 'text-danger-300', away: 'text-warning-300' }[kind] || 'text-slate-400');

// The choices; the server works out when each ends
export const BUSY = [['1h', 'For 1 hour'], ['2h', 'For 2 hours'], ['4h', 'For 4 hours'], ['today', 'For the rest of today']];
export const AWAY = [['1', 'Until tomorrow'], ['3', 'For 3 days'], ['7', 'For a week']];

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The next days in India, where the team is: "Tue 23 Dec", with its YYYY-MM-DD, from 2 to 31 days ahead
export function laterDays() {
  const today = new Date(Date.now() + 330 * 60000);
  return Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + i + 2));
    return [d.toISOString().slice(0, 10), `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`];
  });
}
