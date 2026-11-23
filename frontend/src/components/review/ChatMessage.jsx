// src/components/review/ChatMessage.jsx — One message in a staff conversation (used by the Team chat and the Staff discussion)
//
// A flat row, the way work chats read: the person's initials, their name, role and the time on one line, the message
// under it. Messages a person writes one after another are grouped under one name. Your own messages read "You".
// A message that asks something of you has a soft amber background and says so in words.
// menu: the actions for a message (reply, report), shown at its top right when the pointer or a key reaches it.
// meta: a short note after the time. tone: 'mention' (asks something of you) or anything else.
// followsOn: the same person wrote the message above, so the name and initials are left out.
// id: an element id for the message, so a reply's quote can jump to it

import { AtSign } from 'lucide-react';
import { getInitials } from '../../utils/family';
import { ROLE_LABELS } from '../../utils/roles';
import { chatTime } from '../../utils/chat';

export function ChatMessage({ id, name, role, at, mine = false, tone = 'other', label, followsOn = false, menu = null, meta = null, children }) {
  const asksYou = tone === 'mention';
  const time = chatTime(at);

  return (
    <li
      id={id}
      className={`group relative flex gap-3 rounded-lg px-2 -mx-2 transition-colors duration-150
        ${followsOn ? 'py-0.5' : 'pt-2 pb-0.5'}
        ${asksYou ? 'bg-warning-950/40' : 'hover:bg-slate-800/40 focus-within:bg-slate-800/40'}`}
    >
      {/* The left column: initials on the first message of a group, the time on hover for the rest */}
      <div className="w-8 flex-shrink-0 flex justify-center">
        {followsOn ? (
          <span className="pt-1 font-mono text-[11px] leading-4 text-slate-500 tabular-nums opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" aria-hidden="true">
            {time.replace(/\s?[ap]m$/i, '')}
          </span>
        ) : (
          <span
            className={`mt-0.5 w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium ${mine ? 'bg-brand-950 text-brand-300' : 'bg-slate-800 text-slate-300'}`}
            aria-hidden="true"
          >
            {getInitials(name)}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1 pb-1">
        {!followsOn && (
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm leading-6">
            <span className="font-medium text-white">{mine ? 'You' : name}</span>
            <span className="text-xs text-slate-500">{ROLE_LABELS[role] || role}</span>
            <span className="text-xs text-slate-500 tabular-nums">{time}</span>
            {meta && <span className="text-xs">{meta}</span>}
          </p>
        )}
        {followsOn && <span className="sr-only">{mine ? 'You' : name}, {time}: </span>}
        {followsOn && meta && <p className="text-xs">{meta}</p>}
        {label && (
          <p className={`mt-0.5 flex items-center gap-1.5 text-xs font-medium ${asksYou ? 'text-warning-300' : 'text-slate-400'}`}>
            {asksYou && <AtSign className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />}
            {label}
          </p>
        )}
        <div className="text-sm leading-6 text-slate-200 whitespace-pre-wrap break-words">{children}</div>
      </div>

      {menu && (
        <div className="self-start flex-shrink-0 [@media(hover:hover)]:absolute [@media(hover:hover)]:right-2 [@media(hover:hover)]:-top-3 [@media(hover:hover)]:z-10">
          {menu}
        </div>
      )}
    </li>
  );
}
