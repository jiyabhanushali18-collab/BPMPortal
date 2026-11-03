// src/utils/chat.js — Small helpers shared by the Team chat and the Staff discussion

import { formatDate } from './applications';

// The badge colour for each role, so a person looks the same everywhere
export const ROLE_BADGE = { Verifier: 'info', Committee: 'brand', Trustee: 'accent', Admin: 'admin' };

export const chatTime = (at) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

// "Today" and "Yesterday" read faster than a full date
export function dayLabel(at) {
  const day = formatDate(at);
  const now = new Date();
  if (day === formatDate(now)) return 'Today';
  if (day === formatDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday';
  return day;
}

// A message follows on from the one before it when the same person wrote both, within five minutes on the same day
export function followsOn(prev, cur) {
  return !!prev
    && prev.name === cur.name
    && prev.role === cur.role
    && new Date(cur.at) - new Date(prev.at) < 5 * 60 * 1000
    && formatDate(prev.at) === formatDate(cur.at);
}

// Enter sends on a computer and Shift+Enter makes a new line. Ctrl or Cmd+Enter sends everywhere.
// A phone keeps Enter for a new line, because it has no Shift key to fall back on.
export function wantsToSend(e) {
  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent?.isComposing) return false;
  if (e.ctrlKey || e.metaKey) return true;
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches === true;
}
