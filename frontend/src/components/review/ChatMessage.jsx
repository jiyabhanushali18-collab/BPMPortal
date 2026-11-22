// src/components/review/ChatMessage.jsx — One message in a staff conversation (used by the Team chat and the Staff discussion)

import { AtSign } from 'lucide-react';
import { getInitials } from '../../utils/family';
import { ROLE_LABELS } from '../../utils/roles';
import { chatTime } from '../../utils/chat';

// Your messages sit on the right, everyone else's on the left. A message that asks something of you is warm-tinted.
// menu: a small control beside the bubble (the Team chat uses it to report a message). meta: a short note before the time.
// tone: 'mention' (asks something of you) or anything else.  followsOn: the same person wrote the message above, so the name and avatar are left out.
// id: an element id for the message, so a reply's quote can jump to it
export function ChatMessage({ id, name, role, at, mine = false, tone = 'other', label, followsOn = false, menu = null, meta = null, children }) {
  const asksYou = tone === 'mention';
  const bubble = mine
    ? 'bg-brand-600 text-on-brand rounded-br-md'
    : asksYou
      ? 'bg-warning-950/60 border border-warning-700 text-slate-100 rounded-bl-md'
      : 'bg-slate-800/80 border border-slate-700/60 text-slate-100 rounded-bl-md';

  return (
    <li id={id} className={`group relative flex items-end gap-2 rounded-xl transition-colors ${mine ? 'flex-row-reverse' : ''} ${followsOn ? '-mt-2.5' : ''}`}>
      {!mine && (
        followsOn ? (
          <span className="w-8 flex-shrink-0" aria-hidden="true" />
        ) : (
          <span className="w-8 h-8 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center flex-shrink-0 text-xs font-semibold" aria-hidden="true">
            {getInitials(name)}
          </span>
        )
      )}
      <div className={`min-w-0 max-w-[85%] sm:max-w-[72%] flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
        {!mine && !followsOn && (
          <p className="mb-1 ml-1 text-xs text-slate-400">
            <span className="font-semibold text-slate-200">{name}</span> · {ROLE_LABELS[role] || role}
          </p>
        )}
        {followsOn && <span className="sr-only">{mine ? 'You' : name}: </span>}
        <div className={`rounded-2xl px-3.5 py-2 text-sm leading-relaxed text-left whitespace-pre-wrap break-words ${bubble}`}>
          {label && (
            <p className={`mb-1 flex items-center gap-1.5 text-xs font-semibold ${asksYou ? 'text-warning-300' : mine ? 'text-on-brand' : 'text-slate-400'}`}>
              {asksYou && <AtSign className="w-3.5 h-3.5" aria-hidden="true" />}
              {label}
            </p>
          )}
          {children}
          <span className={`mt-1 block text-right text-xs leading-none ${mine ? 'text-on-brand opacity-80' : 'text-slate-400'}`}>{meta && <>{meta} · </>}{chatTime(at)}</span>
        </div>
      </div>
      {menu && <div className="self-end mb-1 flex-shrink-0">{menu}</div>}
    </li>
  );
}
