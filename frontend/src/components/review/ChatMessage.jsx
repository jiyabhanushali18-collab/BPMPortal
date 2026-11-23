// src/components/review/ChatMessage.jsx — One message in a staff conversation (used by the Team chat and the Staff discussion)
//
// Read as a conversation: everyone else's messages on the left (initials, then name, role and time, then the message),
// your own on the right in a plain raised bubble. Messages a person writes one after another are grouped under one
// name. A message that asks something of you has a soft amber background and says so in words.
// menu: the actions for a message (reply, report), shown beside it when the pointer or a key reaches it.
// onSwipeReply: on a touch screen, swiping the message to the right answers it, the way phone chats work.
// meta: a short note after the time. tone: 'mention' (asks something of you) or anything else.
// followsOn: the same person wrote the message above, so the name and initials are left out.
// id: an element id for the message, so a reply's quote can jump to it

import { useRef, useState } from 'react';
import { AtSign, Reply } from 'lucide-react';
import { getInitials } from '../../utils/family';
import { ROLE_LABELS } from '../../utils/roles';
import { chatTime } from '../../utils/chat';

const SWIPE_MAX = 72; // how far the message follows the finger
const SWIPE_REPLY = 56; // past this, letting go starts a reply

// Swipe right to reply, on touch screens only. A mostly sideways movement takes over; an up-and-down one scrolls.
function useSwipeToReply(onReply) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef(null);

  if (!onReply) return { offset: 0, dragging: false, handlers: {} };

  const reset = () => { start.current = null; setDragging(false); setOffset(0); };
  const handlers = {
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse') return;
      start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, decided: false, sideways: false };
    },
    onPointerMove: (e) => {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (!s.decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        s.decided = true;
        s.sideways = Math.abs(dx) > Math.abs(dy) * 1.5 && dx > 0;
        if (s.sideways) { setDragging(true); e.currentTarget.setPointerCapture?.(e.pointerId); }
      }
      if (s.sideways) setOffset(Math.max(0, Math.min(SWIPE_MAX, dx)));
    },
    onPointerUp: () => {
      if (start.current?.sideways && offset >= SWIPE_REPLY) {
        navigator.vibrate?.(10);
        onReply();
      }
      reset();
    },
    onPointerCancel: reset,
  };
  return { offset, dragging, handlers };
}

export function ChatMessage({ id, name, role, at, mine = false, tone = 'other', label, followsOn = false, menu = null, meta = null, onSwipeReply = null, children }) {
  const asksYou = tone === 'mention';
  const time = chatTime(at);
  const { offset, dragging, handlers } = useSwipeToReply(onSwipeReply);

  // The message slides with the finger; the reply arrow fades in behind it as the swipe gets far enough
  const slide = {
    transform: offset ? `translateX(${offset}px)` : undefined,
    transition: dragging ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
  };
  const swipeHint = onSwipeReply && offset > 0 && (
    <span
      className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center"
      style={{ opacity: Math.min(1, offset / SWIPE_REPLY), transform: `translateY(-50%) scale(${offset >= SWIPE_REPLY ? 1 : 0.85})` }}
      aria-hidden="true"
    >
      <Reply className="w-4 h-4" strokeWidth={1.75} />
    </span>
  );

  if (mine) {
    return (
      <li id={id} className={`group relative ${followsOn ? 'pt-1' : 'pt-3'} [touch-action:pan-y]`} {...handlers}>
        {swipeHint}
        <div className="flex flex-row-reverse items-end gap-2" style={slide}>
          <div className="min-w-0 max-w-[85%] sm:max-w-[70%] flex flex-col items-end">
            {!followsOn && (
              <p className="mb-1 mr-1 flex flex-wrap items-baseline justify-end gap-x-2 text-xs text-slate-500">
                {meta && <span>{meta}</span>}
                <span className="tabular-nums">{time}</span>
              </p>
            )}
            <span className="sr-only">You{followsOn ? `, ${time}` : ''}: </span>
            {followsOn && meta && <p className="mb-1 text-xs">{meta}</p>}
            <div className={`rounded-2xl ${followsOn ? '' : 'rounded-tr-md'} bg-slate-800 px-3.5 py-2 text-sm leading-6 text-slate-100 text-left whitespace-pre-wrap break-words`}>
              {label && <p className="mb-0.5 text-xs font-medium text-slate-400">{label}</p>}
              {children}
            </div>
          </div>
          {/* Beside your own bubble, on its left */}
          {menu && <div className="mb-0.5 flex-shrink-0">{menu}</div>}
        </div>
      </li>
    );
  }

  return (
    <li
      id={id}
      className={`group relative rounded-lg px-2 -mx-2 transition-colors duration-150 [touch-action:pan-y]
        ${followsOn ? 'py-0.5' : 'pt-2 pb-0.5'}
        ${asksYou ? 'bg-warning-950/40' : 'hover:bg-slate-800/40 focus-within:bg-slate-800/40'}`}
      {...handlers}
    >
      {swipeHint}
      <div className="flex gap-3" style={slide}>
        {/* The left column: initials on the first message of a group, the time on hover for the rest */}
        <div className="w-8 flex-shrink-0 flex justify-center">
          {followsOn ? (
            <span className="pt-1 font-mono text-[11px] leading-4 text-slate-500 tabular-nums opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" aria-hidden="true">
              {time.replace(/\s?[ap]m$/i, '')}
            </span>
          ) : (
            <span className="mt-0.5 w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium bg-slate-800 text-slate-300" aria-hidden="true">
              {getInitials(name)}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 pb-1">
          {!followsOn && (
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm leading-6">
              <span className="font-medium text-white">{name}</span>
              <span className="text-xs text-slate-500">{ROLE_LABELS[role] || role}</span>
              <span className="text-xs text-slate-500 tabular-nums">{time}</span>
              {meta && <span className="text-xs">{meta}</span>}
            </p>
          )}
          {followsOn && <span className="sr-only">{name}, {time}: </span>}
          {followsOn && meta && <p className="text-xs">{meta}</p>}
          {label && (
            <p className={`mt-0.5 flex items-center gap-1.5 text-xs font-medium ${asksYou ? 'text-warning-300' : 'text-slate-400'}`}>
              {asksYou && <AtSign className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />}
              {label}
            </p>
          )}
          <div className="text-sm leading-6 text-slate-200 whitespace-pre-wrap break-words">{children}</div>
        </div>

        {/* The actions for this message, at the end of its row */}
        {menu && <div className="self-start flex-shrink-0">{menu}</div>}
      </div>
    </li>
  );
}
