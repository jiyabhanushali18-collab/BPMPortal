// src/components/layout/Presence.jsx — Where a staff member stands, drawn the way chat apps do (spec R74): a small badge
// on their picture. Each kind has its own shape as well as its colour, so it never relies on colour alone:
//   Available (online now)  green, a tick      Busy  red, a minus
//   Away                    amber, a clock     Not online  grey, no mark
// The words are always said too (next to it, or in the label), for screen readers and on hover.

import { Check, Minus, Clock } from 'lucide-react';
import { presenceKind, presenceTone } from '../../utils/presence';
const LOOK = {
  available: {
    fill: 'bg-success-500',
    Icon: Check,
    words: 'Available'
  },
  busy: {
    fill: 'bg-danger-500',
    Icon: Minus,
    words: 'Busy'
  },
  away: {
    fill: 'bg-warning-500',
    Icon: Clock,
    words: 'Away'
  },
  offline: {
    fill: 'bg-slate-500',
    Icon: null,
    words: 'Not online'
  }
};

// Which kind, and its text colour: utils/presence.js

// The badge itself. Place it with `className` (for example on a picture's corner); it is hidden from screen readers,
// so the words must be said nearby.
export function PresenceBadge({
  kind,
  size = 'sm',
  className = ''
}) {
  const look = LOOK[kind] || LOOK.offline;
  const box = size === 'md' ? 'w-4 h-4' : size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5';
  const icon = size === 'md' ? 'w-2.5 h-2.5' : 'w-2 h-2';
  return <span className={`inline-flex items-center justify-center rounded-full ring-2 ring-slate-900 ${look.fill} ${box} ${className}`} aria-hidden="true">
      {look.Icon && <look.Icon className={`${icon} text-on-brand`} strokeWidth={3.5} />}
    </span>;
}

// Busy or Away in words with its badge, for a staff member's page (Admin → Users); nothing when none is set
export function StatusLine({
  status,
  className = ''
}) {
  if (!status?.StatusText) return null;
  const kind = presenceKind(status, false);
  return <span className={`inline-flex items-center gap-1.5 min-w-0 ${presenceTone(kind)} ${className}`}>
      <PresenceBadge kind={kind} size="xs" className="shrink-0 ring-0" />
      <span className="truncate">{status.StatusText}</span>
    </span>;
}