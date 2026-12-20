// src/pages/TeamChatPage.jsx — The chat shared by all staff (spec R62–R67). Staff only; families never see it.

import { Fragment, useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Send, Users, LockKeyhole, ArrowDown, ChevronUp, ShieldAlert, AtSign, Hash, Flag, MoreHorizontal, Trash2, Reply, X, FileText, Bell, HelpCircle } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { fetchTeam, fetchChat, sendChat, fetchQueue, reportChatMessage, hideChatMessage } from '../services/staffService';
import { ChatMessage } from '../components/review/ChatMessage';
import { StatusPicker, StatusLine } from '../components/layout/StatusPicker';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';

import { formatDate } from '../utils/applications';
import { getInitials } from '../utils/family';
import { ROLE_LABELS } from '../utils/roles';
import { reviewPath } from '../utils/routes';
import { dayLabel, followsOn, wantsToSend, mentionedIn } from '../utils/chat';

const MAX = 1000;
// A tool inside the message box (mention, attach, tips): 44px to tap on a touch screen, 32px under a mouse
const TOOL = 'w-11 h-11 [@media(hover:hover)]:w-8 [@media(hover:hover)]:h-8 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';
const REFRESH_MS = 10000;
const TEAM_REFRESH_MS = 60000;
const ROLE_ORDER = ['Trustee', 'Committee', 'Verifier', 'Admin'];

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The text typed after an "@" (names may have spaces and accents) or a "#" (an application number), for the pickers
const MENTION_TAIL = /@([\p{L} .'-]*)$/u;
const APP_TAIL = /#([A-Za-z0-9-]*)$/;

// A message with its @mentions and #application links picked out
function Rich({ text, team, cases, meName, mentionsMe }) {
  const re = useMemo(() => {
    // Longest first, so "@Ravi Kumar" is not cut short by a colleague called "Ravi"
    const names = [...team].sort((a, b) => b.Name.length - a.Name.length).map((t) => `@${escapeRegex(t.Name)}`);
    return new RegExp(`(${[...names, '#APP-\\d{2}-\\d{4}'].join('|')})`, 'gi');
  }, [team]);
  return text.split(re).map((part, i) => {
    if (part.startsWith('@') && team.some((t) => `@${t.Name}` === part)) {
      // A colleague may share your name, so it is "you" only when the server says this message mentions you
      const you = mentionsMe && part.slice(1) === meName;
      return (
        <span key={i} className={`font-medium ${you ? 'text-warning-300' : 'text-brand-300'}`}>
          {part}{you && <span className="sr-only"> (you)</span>}
        </span>
      );
    }
    if (/^#app-/i.test(part)) {
      const uid = part.slice(1).toUpperCase();
      const found = cases[uid];
      // Its parts wrap as whole pieces on a narrow screen, never letter by letter
      const chip = 'my-0.5 inline-flex max-w-full flex-wrap items-center gap-x-2 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 align-middle text-xs leading-5 text-slate-200 [&>*]:whitespace-nowrap';
      // The server only sends what this person may open
      if (!found) {
        return (
          <span key={i} className={chip}>
            <LockKeyhole className="w-3.5 h-3.5 shrink-0 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
            <span className="font-mono text-slate-400">{uid}</span>
            <span className="text-slate-500">not available to you</span>
          </span>
        );
      }
      return (
        <Link
          key={i}
          to={reviewPath(found.AppID)}
          title={`Open ${uid}, ${found.ApplicantName}`}
          className={`${chip} transition-colors duration-150 hover:border-slate-600 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400`}
        >
          <FileText className="w-3.5 h-3.5 shrink-0 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-medium text-slate-100">{found.ApplicantName}</span>
          <span className="font-mono text-slate-500">{uid}</span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span className="text-slate-400">{found.Stage}</span>
        </Link>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

// A key on the keyboard, as it is drawn in the tips
function Key({ children }) {
  return (
    <kbd className="inline-flex min-w-6 h-6 items-center justify-center rounded-md border border-slate-700 border-b-2 bg-slate-900 px-1.5 font-mono text-xs text-slate-200">
      {children}
    </kbd>
  );
}

// How to use the chat, in a few lines. Shown in an empty chat, and from the "Tips" button under the message box.
function ChatTips({ touch = false }) {
  const rows = [
    [<Key key="k">@</Key>, 'Mention a colleague', 'Type @ and the first letters of their name, then choose them. They are told.'],
    [<Key key="k">#</Key>, 'Attach an application', 'Type # and part of the student\u2019s name or the number. It shows as a link anyone allowed can open.'],
    [<Reply key="k" className="w-5 h-5 text-slate-300" aria-hidden="true" />, 'Reply to a message', 'On a phone, swipe the message to the right. On a computer, use the arrow beside it. The person you answer is told.'],
    ...(touch ? [] : [[<span key="k" className="inline-flex gap-1"><Key>Enter</Key></span>, 'Send', 'Shift + Enter starts a new line.']]),
  ];
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(([key, title, text]) => (
        <li key={title} className="grid grid-cols-[3.5rem_1fr] items-start gap-3">
          <span className="flex justify-center pt-0.5">{key}</span>
          <span className="text-sm">
            <span className="block text-slate-100">{title}</span>
            <span className="block text-xs text-slate-400">{text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// The message a reply answers, quoted at the top of the reply. Choosing it jumps to that message when it is on screen.
function Quote({ quote, onJump }) {
  const body = quote.Hidden
    ? <span className="text-slate-500">A removed message</span>
    : <span className="line-clamp-2 break-words">{quote.Text.replace(/#(APP-\d{2}-\d{4})/gi, '$1')}</span>;
  const cls = 'mt-1 mb-1.5 block w-full max-w-xl text-left rounded-md border-l-2 border-slate-600 bg-slate-950/60 px-3 py-1.5 text-xs leading-5 text-slate-400';
  const who = <span className="block font-medium text-slate-200">{quote.ByName || 'A message'}</span>;
  if (quote.Hidden || !onJump) return <span className={cls}>{who}{body}</span>;
  return (
    <button
      type="button"
      onClick={() => onJump(quote.MessageID)}
      aria-label={`Go to ${quote.ByName}'s message`}
      className={`${cls} cursor-pointer transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400`}
    >
      {who}{body}
    </button>
  );
}

// One button in a message's toolbar: 44px to tap on a touch screen, 32px under a mouse
const ACTION = 'w-11 h-11 [@media(hover:hover)]:w-8 [@media(hover:hover)]:h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-100 hover:bg-slate-800 cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

// The actions beside a message: plain icons that show when the pointer is over the message or a key reaches it.
// On a touch screen replying is a swipe, so only the menu shows there.
function MessageActions({ children }) {
  return (
    <div className="flex items-center [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100 transition-opacity duration-150">
      {children}
    </div>
  );
}

// In the toolbar: answer the message
function ReplyButton({ m, onReply }) {
  return (
    <button
      type="button"
      onClick={() => onReply(m)}
      aria-label={`Reply to ${m.Mine ? 'your message' : `${m.ByName}'s message`}`}
      className={`${ACTION} [@media(hover:none)]:sr-only [@media(hover:none)]:focus:not-sr-only`}
    >
      <Reply className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

// The team, grouped by role. Choosing someone mentions them in the message being written. On your own row you set
// yourself Busy or Away (spec R74).
function TeamList({ team, meId, onMention, onStatusSaved, idPrefix }) {
  const [settingStatus, setSettingStatus] = useState(false);
  const groups = [...ROLE_ORDER, ...new Set(team.map((t) => t.Role).filter((r) => !ROLE_ORDER.includes(r)))]
    .map((role) => [role, team.filter((t) => t.Role === role)])
    .filter(([, people]) => people.length > 0);

  if (groups.length === 0) return <p className="text-sm text-slate-400">The team list is not available right now.</p>;

  return (
    <div className="flex flex-col gap-5">
      {groups.map(([role, people]) => (
        <section key={role} aria-label={ROLE_LABELS[role] || role}>
          <h4 className="px-2 text-xs font-medium text-slate-500">{ROLE_LABELS[role] || role}</h4>
          <ul className="mt-1 flex flex-col gap-0.5">
            {people.map((t) => {
              const me = t.MemberID === meId;
              const body = (
                <>
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 text-[11px] font-medium ${me ? 'bg-brand-950 text-brand-300' : 'bg-slate-800 text-slate-300'}`} aria-hidden="true">{getInitials(t.Name)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-slate-100">{t.Name}{me && <span className="ml-1.5 text-xs text-slate-500">You</span>}</span>
                    {/* Busy or Away while it lasts; otherwise whether they are around, with a dot only when online (spec R74) */}
                    <span className="flex items-center gap-1.5 min-w-0 text-xs text-slate-500">
                      {t.StatusText ? (
                        <StatusLine status={t} className="shrink-0 max-w-full" />
                      ) : (
                        <>
                          {t.Online && <span className="w-2 h-2 rounded-full bg-success-500 shrink-0" aria-hidden="true" />}
                          <span className={`shrink-0 ${t.Online ? 'text-success-300' : ''}`}>{t.Presence || ''}</span>
                        </>
                      )}
                      {t.Designation && !t.StatusText && <span className="truncate" title={t.Designation}>· {t.Designation}</span>}
                    </span>
                  </span>
                </>
              );
              return (
                <li key={t.MemberID}>
                  {me ? (
                    <div className="py-1 px-2">
                      <div className="min-h-11 flex items-center gap-2.5">{body}</div>
                      {settingStatus ? (
                        <div className="mt-2 mb-1 rounded-lg border border-slate-800 p-3">
                          <StatusPicker
                            idPrefix={idPrefix}
                            status={t.StatusText ? t : null}
                            onSaved={() => { setSettingStatus(false); onStatusSaved?.(); }}
                            onCancel={() => setSettingStatus(false)}
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSettingStatus(true)}
                          className="ml-9 min-h-8 text-xs text-brand-300 hover:text-brand-200 underline-offset-2 hover:underline cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                        >
                          {t.StatusText ? 'Change your status' : 'Set your status'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onMention(t)}
                      aria-label={`Mention ${t.Name}`}
                      className="w-full text-left min-h-11 py-1 px-2 rounded-md flex items-center gap-2.5 cursor-pointer transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

// Beside a message: anyone can report private details in someone else's message; an Administrator can remove a message for everyone (spec R66).
// The button shows when the pointer is over the message or a key reaches it, and is always there on a touch screen.
function MessageMenu({ m, isAdmin, onReport, onHide }) {
  const [open, setOpen] = useState(false);
  const [down, setDown] = useState(false); // open the menu downwards when the message is near the top of the list
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const wrap = useRef(null);
  const canReport = !m.Mine && !m.ReportedByMe;

  const close = () => { setOpen(false); setConfirm(false); setProblem(null); };

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!wrap.current?.contains(e.target)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  if (!canReport && !isAdmin) return null;

  const toggle = () => {
    if (!open) {
      const list = wrap.current?.closest('[role="log"]');
      if (list && wrap.current) setDown(wrap.current.getBoundingClientRect().top - list.getBoundingClientRect().top < 190);
    }
    setOpen(!open);
    setConfirm(false);
    setProblem(null);
  };

  const run = async (action) => {
    setBusy(true);
    setProblem(null);
    try {
      await action(m.MessageID);
      close();
    } catch (err) {
      setProblem(err.message || 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const item = 'w-full min-h-10 px-3 rounded-md flex items-center gap-2.5 text-sm text-left text-slate-100 hover:bg-slate-800 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

  return (
    <div ref={wrap} className="relative" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(); } }}>
      <button
        type="button"
        aria-label="More for this message"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={toggle}
        className={`${ACTION} ${open ? 'bg-slate-800 text-slate-100' : ''}`}
      >
        <MoreHorizontal className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open && (
        <div className={`absolute z-20 w-64 p-1 rounded-lg border border-slate-700 bg-slate-900 shadow-raised right-0 ${down ? 'top-full mt-1' : 'bottom-full mb-1'}`}>
          {!confirm && canReport && (
            <button type="button" className={item} disabled={busy} onClick={() => run(onReport)}>
              <Flag className="w-4 h-4 flex-shrink-0 text-slate-400" strokeWidth={1.75} aria-hidden="true" />Report private details
            </button>
          )}
          {!confirm && isAdmin && (
            <button type="button" className={item} onClick={() => setConfirm(true)}>
              <Trash2 className="w-4 h-4 flex-shrink-0 text-danger-400" strokeWidth={1.75} aria-hidden="true" /><span className="text-danger-300">Remove for everyone…</span>
            </button>
          )}
          {confirm && (
            <div className="p-2">
              <p className="text-sm text-slate-100">Remove this message for everyone? Its text will not be shown to anyone again.</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="danger" isLoading={busy} onClick={() => run(onHide)}>Remove</Button>
                <Button size="sm" variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
              </div>
            </div>
          )}
          {problem && <p role="alert" className="px-3 py-2 text-xs text-danger-300">{problem}</p>}
        </div>
      )}
    </div>
  );
}

export function TeamChatPage() {
  const { user } = useAuth();
  const meName = user?.Name || '';
  const meId = user?.MemberID; // who "you" are is the account, never the name, since two people can share a name
  const isAdmin = user?.Role === 'Admin';
  const [team, setTeam] = useState([]);
  const [data, setData] = useState(null);
  const [apps, setApps] = useState(null); // the applications this person can point to with #, loaded the first time they are needed
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [showTeam, setShowTeam] = useState(false);
  const [replyTo, setReplyTo] = useState(null); // the message being answered, if any
  const [showTips, setShowTips] = useState(false);
  const [picked, setPicked] = useState(0);
  const [pickerOff, setPickerOff] = useState(false);
  const [behind, setBehind] = useState(false); // new messages arrived while the reader was further up
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderProblem, setOlderProblem] = useState(null);
  const [navH, setNavH] = useState(65); // height of the top bar, which varies with the screen
  const box = useRef(null);
  const log = useRef(null);
  const stick = useRef(true); // keep the newest message in view unless the reader scrolled up
  const openedWith = useRef(null); // what was already read when this page opened, so unread ones can be marked
  const started = useRef(false); // the first load has finished
  const newest = useRef(0); // the newest message held, so a refresh asks only for what is newer
  const polledAt = useRef(null); // the server's time at the last refresh, so messages hidden since can be picked up
  const keepPlace = useRef(null); // where the list was scrolled, to keep it still when older messages are added above
  const loadingApps = useRef(false);

  const load = useCallback(async () => {
    try {
      const first = !started.current;
      const res = await fetchChat(first ? {} : { after: newest.current, ...(polledAt.current ? { since: polledAt.current } : {}) });
      if (!res?.success) throw new Error(res?.message || 'The chat could not be loaded.');
      polledAt.current = res.now;
      if (first) {
        started.current = true;
        openedWith.current = res.lastReadAt ? new Date(res.lastReadAt).getTime() : 0;
        newest.current = res.messages.at(-1)?.MessageID || 0;
        setData(res);
      } else {
        const hidden = res.hidden || [];
        // Nothing new: leave the list alone, so it is not redrawn on every refresh
        if (res.messages.length > 0 || hidden.length > 0) {
          if (res.messages.length > 0) newest.current = res.messages.at(-1).MessageID;
          setData((prev) => ({
            ...prev,
            cases: { ...prev.cases, ...res.cases },
            messages: [...prev.messages.map((m) => (hidden.includes(m.MessageID) ? { ...m, Text: '', Hidden: true } : m)), ...res.messages],
          }));
        }
      }
      setError(null);
    } catch (err) {
      setError(err.message || 'The chat could not be loaded.');
    }
  }, []);

  const loadTeam = useCallback(() => fetchTeam().then(setTeam).catch(() => { /* the chat still works without the list */ }), []);
  useEffect(() => {
    loadTeam();
    load();
    // Colleagues may write while this page is open; who is online is looked at again each minute (spec R74)
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    const teamTimer = setInterval(() => { if (!document.hidden) loadTeam(); }, TEAM_REFRESH_MS);
    return () => { clearInterval(timer); clearInterval(teamTimer); };
  }, [load, loadTeam]);

  useEffect(() => {
    const nav = document.querySelector('nav[aria-label="Primary navigation"]');
    if (!nav) return undefined;
    const read = () => setNavH(Math.round(nav.getBoundingClientRect().height));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(nav);
    return () => watch.disconnect();
  }, []);

  const messages = useMemo(() => data?.messages || [], [data]);
  const count = messages.length;

  // After older messages are added above, keep the reader looking at the same message
  useLayoutEffect(() => {
    const keep = keepPlace.current;
    if (keep && log.current) log.current.scrollTop = log.current.scrollHeight - keep.height + keep.top;
  }, [messages]);

  useEffect(() => {
    if (!log.current) return;
    if (keepPlace.current) { keepPlace.current = null; return; }
    if (stick.current) log.current.scrollTop = log.current.scrollHeight;
    else setBehind(true);
  }, [count]);

  const toLatest = () => {
    if (!log.current) return;
    log.current.scrollTo({ top: log.current.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setBehind(false);
  };

  const loadEarlier = async () => {
    const oldest = messages[0];
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    setOlderProblem(null);
    try {
      const res = await fetchChat({ before: oldest.MessageID });
      if (!res?.success) throw new Error(res?.message || 'Earlier messages could not be loaded.');
      const el = log.current;
      keepPlace.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
      setData((prev) => ({ ...prev, hasMore: res.hasMore, cases: { ...res.cases, ...prev.cases }, messages: [...res.messages, ...prev.messages] }));
    } catch (err) {
      setOlderProblem(err.message || 'Earlier messages could not be loaded.');
    } finally {
      setLoadingOlder(false);
    }
  };

  // The applications a person can point to are the ones in their own queue; they are fetched only when # is first used
  const ensureApps = () => {
    if (apps !== null || loadingApps.current) return;
    loadingApps.current = true;
    fetchQueue().then((q) => setApps(q.applications)).catch(() => setApps([]));
  };

  // Typing "@" or "#" and a few letters offers the team or the applications
  const mentionQuery = pickerOff ? null : text.match(MENTION_TAIL);
  const appQuery = pickerOff || mentionQuery ? null : text.match(APP_TAIL);
  const options = mentionQuery
    ? team
      .filter((t) => t.MemberID !== meId && t.Name.toLowerCase().includes(mentionQuery[1].toLowerCase()))
      .slice(0, 5)
      // Busy or Away shows instead of the role, so the writer knows before sending (spec R74)
      .map((t) => ({ id: t.MemberID, label: t.Name, hint: t.StatusText || ROLE_LABELS[t.Role] || t.Role, insert: `@${t.Name}`, tail: MENTION_TAIL }))
    : appQuery
      ? (apps || [])
        .filter((a) => `${a.AppUID} ${a.ApplicantName}`.toLowerCase().includes(appQuery[1].toLowerCase()))
        .slice(0, 5)
        .map((a) => ({ id: a.AppID, label: a.ApplicantName, sub: a.AppUID, hint: a.Category, insert: `#${a.AppUID}`, tail: APP_TAIL }))
      : [];
  const open = options.length > 0;
  // Typed "@" or "#" but nothing matches: say so, instead of showing nothing
  const onlineOthers = team.filter((t) => t.Online && t.MemberID !== user?.MemberID).length;
  const noMatch = !open && !pickerOff && ((mentionQuery && team.length > 0) || (appQuery && apps !== null));
  // Who this message will tell, so the writer can see it before sending
  const willTell = [
    ...mentionedIn(text, team).filter((t) => t.MemberID !== meId).map((t) => t.Name),
    ...(replyTo && replyTo.ByName !== 'yourself' ? [replyTo.ByName] : []),
  ].filter((n, i, all) => all.indexOf(n) === i);

  const choose = (o) => {
    setText((prev) => `${prev.replace(o.tail, '')}${o.insert} `);
    setPicked(0);
    box.current?.focus();
  };

  // From the team list: add the name at the end of what is being written
  const mention = (t) => {
    setText((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}@${t.Name} `);
    setShowTeam(false);
    box.current?.focus();
  };

  // The @ and # buttons are for touch screens, where those keys are a symbol keyboard away
  const addSymbol = (symbol) => {
    setText((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}${symbol}`);
    if (symbol === '#') ensureApps();
    setPickerOff(false);
    setPicked(0);
    box.current?.focus();
  };

  const send = async (e) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy || !data) return;
    // Everyone whose @Name is in the message; the server checks they are staff
    const mentions = mentionedIn(body, team).filter((t) => t.MemberID !== meId).map((t) => t.MemberID);
    setBusy(true);
    setProblem(null);
    try {
      const res = await sendChat({ text: body, mentions, ...(replyTo ? { replyTo: replyTo.MessageID } : {}) });
      if (!res?.success) throw new Error(res?.message || 'The message could not be sent. Please try again.');
      setText('');
      setReplyTo(null);
      setPicked(0);
      stick.current = true;
      await load();
    } catch (err) {
      setProblem(err.message || 'The message could not be sent. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const startReply = (m) => {
    setReplyTo({ MessageID: m.MessageID, ByName: m.Mine ? 'yourself' : m.ByName, Text: m.Text });
    box.current?.focus();
  };

  // Bring the answered message into view, and mark it for a moment so the eye finds it
  const jumpTo = (id) => {
    const el = document.getElementById(`team-msg-${id}`);
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    el.classList.add('!bg-brand-950/60');
    setTimeout(() => el.classList.remove('!bg-brand-950/60'), 1600);
  };
  const loadedIds = new Set(messages.map((m) => m.MessageID));

  const changeMessage = (id, patch) => setData((prev) => ({ ...prev, messages: prev.messages.map((m) => (m.MessageID === id ? { ...m, ...patch } : m)) }));

  const report = async (id) => {
    const res = await reportChatMessage(id);
    if (!res?.success) throw new Error(res?.message || 'The report could not be sent. Please try again.');
    changeMessage(id, { ReportedByMe: true });
  };

  const hide = async (id) => {
    const res = await hideChatMessage(id);
    if (!res?.success) throw new Error(res?.message || 'The message could not be removed. Please try again.');
    changeMessage(id, { Hidden: true, Text: '', Reports: 0 });
  };

  const onKeyDown = (e) => {
    if (open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setPicked((picked + 1) % options.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setPicked((picked - 1 + options.length) % options.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(options[picked]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setPickerOff(true); return; }
    }
    if (e.key === 'Escape' && replyTo) { e.preventDefault(); setReplyTo(null); return; }
    if (wantsToSend(e)) { e.preventDefault(); send(); }
  };

  const readUpTo = openedWith.current || 0;
  const isUnread = (m) => !m.Mine && new Date(m.At).getTime() > readUpTo;
  const firstUnread = messages.findIndex(isUnread);
  const mentionCount = messages.filter((m) => m.MentionsMe && !m.Hidden && isUnread(m)).length;
  const reportedCount = isAdmin ? messages.filter((m) => !m.Hidden && m.Reports > 0).length : 0;

  // A day heading each time the date changes
  let lastDay = '';

  return (
    <div className="w-full animate-fade-in -mb-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4">
        <div className="flex rounded-xl glass-panel overflow-hidden min-h-[22rem]" style={{ height: `calc(100dvh - ${navH}px - 2rem)` }}>
          <section className="flex flex-col flex-1 min-w-0" aria-label="Team chat">
            <header className="px-4 sm:px-6 min-h-14 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="min-w-0 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="text-base font-semibold text-white">Team chat</h1>
                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Lock className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  Staff only. Families never see this.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {reportedCount > 0 && (
                  <Badge variant="warning"><Flag className="w-3 h-3" strokeWidth={2} aria-hidden="true" />{reportedCount} reported</Badge>
                )}
                {mentionCount > 0 && (
                  <Badge variant="warning"><AtSign className="w-3 h-3" strokeWidth={2} aria-hidden="true" />{mentionCount} new {mentionCount === 1 ? 'mention' : 'mentions'}</Badge>
                )}
                <Button size="sm" variant="secondary" icon={Users} className="lg:hidden" aria-expanded={showTeam} aria-controls="team-list-mobile" onClick={() => setShowTeam((v) => !v)}>
                  People <span className="text-slate-500 tabular-nums">{team.length}</span>
                  {/* Who else is online, so it shows without opening the list (spec R74) */}
                  {onlineOthers > 0 && (
                    <span className="ml-1.5 inline-flex items-center gap-1 text-xs text-success-300"><span className="w-2 h-2 rounded-full bg-success-500" aria-hidden="true" />{onlineOthers} online</span>
                  )}
                </Button>
              </div>
            </header>

            {showTeam && (
              <div id="team-list-mobile" className="lg:hidden max-h-72 overflow-y-auto px-2 sm:px-4 py-3 border-b border-slate-800">
                <TeamList team={team} meId={meId} onMention={mention} onStatusSaved={loadTeam} idPrefix="status-mobile" />
              </div>
            )}

            {!data && !error && (
              <div className="flex-1 flex flex-col items-center justify-center gap-3" role="status">
                <Spinner />
                <p className="text-sm text-slate-300">Loading the chat…</p>
              </div>
            )}
            {error && (
              <div className="px-4 sm:px-6 py-4">
                <Alert type="error">
                  {data ? 'The chat could not be refreshed. What you see may be out of date.' : error}{' '}
                  <button type="button" onClick={load} className="underline cursor-pointer font-medium">Try again</button>
                </Alert>
              </div>
            )}

            {data && (
              <div className="relative flex-1 min-h-0">
                <button
                  type="button"
                  onClick={() => box.current?.focus()}
                  className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10 focus:inline-flex focus:items-center focus:min-h-11 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:text-sm focus:font-medium focus:text-on-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                >
                  Skip to the message box
                </button>
                <ol
                  ref={log}
                  role="log"
                  aria-label="Messages"
                  tabIndex={0}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                    if (stick.current) setBehind(false);
                  }}
                  className="absolute inset-0 px-4 sm:px-6 pt-4 pb-6 flex flex-col overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400"
                >
                  {data.hasMore && (
                    <li className="pb-4 flex flex-col items-center gap-1">
                      <Button variant="ghost" size="sm" icon={ChevronUp} isLoading={loadingOlder} onClick={loadEarlier}>
                        Load earlier messages
                      </Button>
                      {olderProblem && <span role="alert" className="text-xs text-danger-300">{olderProblem}</span>}
                    </li>
                  )}
                  {messages.length === 0 && (
                    <li className="m-auto w-full max-w-md">
                      <p className="text-center text-base font-medium text-white">No messages yet</p>
                      <p className="mt-1 mb-5 text-center text-sm text-slate-400">Write the first one below. A few things you can do:</p>
                      <ChatTips />
                    </li>
                  )}
                  {messages.map((m, i) => {
                    const dayKey = formatDate(m.At);
                    const day = dayLabel(m.At);
                    const heading = dayKey !== lastDay;
                    lastDay = dayKey;
                    const prev = messages[i - 1];
                    const joined = !heading && i !== firstUnread && followsOn({ name: prev?.ByName, role: prev?.ByRole, at: prev?.At }, { name: m.ByName, role: m.ByRole, at: m.At });
                    return (
                      <Fragment key={m.MessageID}>
                        {heading && (
                          <li className="mt-4 mb-2 flex items-center gap-3 text-xs font-medium text-slate-500">
                            <span className="h-px flex-1 bg-slate-800" />{day}<span className="h-px flex-1 bg-slate-800" />
                          </li>
                        )}
                        {i === firstUnread && i > 0 && (
                          <li className="mt-3 mb-1 flex items-center gap-3 text-xs font-medium text-brand-400">
                            <span className="h-px flex-1 bg-brand-600/50" />New<span className="h-px flex-1 bg-brand-600/50" />
                          </li>
                        )}
                        <ChatMessage
                          id={`team-msg-${m.MessageID}`}
                          name={m.ByName}
                          role={m.ByRole}
                          at={m.At}
                          mine={m.Mine}
                          tone={m.MentionsMe && !m.Hidden ? 'mention' : m.Mine ? 'mine' : 'other'}
                          label={m.MentionsMe && !m.Hidden ? 'Mentions you' : undefined}
                          followsOn={joined}
                          onSwipeReply={m.Hidden ? null : () => startReply(m)}
                          menu={m.Hidden ? null : (
                            <MessageActions>
                              <ReplyButton m={m} onReply={startReply} />
                              <MessageMenu m={m} isAdmin={isAdmin} onReport={report} onHide={hide} />
                            </MessageActions>
                          )}
                          meta={m.Hidden ? null : isAdmin && m.Reports > 0
                            ? <span className="inline-flex items-center gap-1 font-medium text-warning-300"><Flag className="w-3 h-3" strokeWidth={2} aria-hidden="true" />{m.Reports} reported</span>
                            : m.ReportedByMe ? <span className="text-slate-500">You reported this</span> : null}
                        >
                          {m.ReplyTo && !m.Hidden && (
                            <Quote quote={m.ReplyTo} onJump={loadedIds.has(m.ReplyTo.MessageID) ? jumpTo : null} />
                          )}
                          {m.Hidden
                            ? <span className="text-slate-500">Removed by an administrator because it contained private details.</span>
                            : <Rich text={m.Text} team={team} cases={data.cases || {}} meName={meName} mentionsMe={m.MentionsMe} />}
                        </ChatMessage>
                      </Fragment>
                    );
                  })}
                </ol>
                {behind && (
                  <button
                    type="button"
                    onClick={toLatest}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-100 px-4 min-h-10 text-sm font-medium shadow-raised cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    <ArrowDown className="w-4 h-4 text-brand-400" strokeWidth={1.75} aria-hidden="true" /> New messages
                  </button>
                )}
              </div>
            )}

            <form onSubmit={send} className="px-4 sm:px-6 pt-3 pb-4 flex flex-col gap-2">
              <label htmlFor="team-text" className="sr-only">Write a message</label>
              <p className="sr-only" role="status">{open ? `${options.length} ${options.length === 1 ? 'match' : 'matches'}` : ''}</p>
              {replyTo && (
                <div className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-800/40 px-3 py-2">
                  <Reply className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
                  <p className="min-w-0 flex-1 text-xs">
                    <span className="block font-medium text-slate-100">Replying to {replyTo.ByName}</span>
                    <span className="block truncate text-slate-400">{replyTo.Text}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => { setReplyTo(null); box.current?.focus(); }}
                    aria-label="Stop replying"
                    className="-mr-1 w-8 h-8 shrink-0 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
              <div className="relative">
                <div className="rounded-xl border border-slate-700 bg-slate-900 transition-colors duration-150 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/30">
                  <textarea
                    ref={box}
                    id="team-text"
                    rows={1}
                    style={{ fieldSizing: 'content' }}
                    value={text}
                    maxLength={MAX}
                    onChange={(e) => {
                      setText(e.target.value);
                      setPickerOff(false);
                      setPicked(0);
                      if (APP_TAIL.test(e.target.value)) ensureApps();
                    }}
                    onKeyDown={onKeyDown}
                    role="combobox"
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    aria-controls={open ? 'team-people' : undefined}
                    aria-autocomplete="list"
                    aria-activedescendant={open ? `team-option-${options[picked].id}` : undefined}
                    aria-describedby="team-hint"
                    placeholder={replyTo ? 'Write your reply' : 'Write a message'}
                    className="block w-full min-h-12 max-h-40 px-3 pt-3 pb-1 resize-none bg-transparent text-base sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                  {/* The tools sit inside the box, so nobody has to remember the commands; tips open the full list */}
                  <div className="flex items-center gap-1 px-1.5 pb-1.5">
                    <button type="button" onClick={() => addSymbol('@')} aria-label="Mention a colleague" title="Mention a colleague (@)" className={TOOL}>
                      <AtSign className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => addSymbol('#')} aria-label="Attach an application" title="Attach an application (#)" className={TOOL}>
                      <Hash className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => setShowTips((v) => !v)} aria-expanded={showTips} aria-controls="team-tips" aria-label="Tips" title="Tips" className={`${TOOL} ${showTips ? 'bg-slate-800 text-slate-100' : ''}`}>
                      <HelpCircle className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    {willTell.length > 0 && (
                      <p className="ml-1 min-w-0 truncate text-xs text-slate-500" aria-live="polite">
                        <Bell className="inline w-3.5 h-3.5 mr-1 -mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                        Will tell <span className="text-slate-300">{willTell.join(', ')}</span>
                      </p>
                    )}
                    <Button type="submit" size="sm" icon={Send} isLoading={busy} disabled={!text.trim() || !data} className="ml-auto flex-shrink-0" aria-label="Send message">
                      <span className="hidden sm:inline">Send</span>
                    </Button>
                  </div>
                </div>
                {noMatch && (
                  <div className="absolute bottom-full left-0 right-0 sm:right-auto sm:w-96 mb-1 rounded-lg border border-slate-700 bg-slate-900 shadow-raised z-20 px-3 py-3 text-sm text-slate-400" role="status">
                    {appQuery
                      ? (apps.length === 0 ? 'No applications are in your queue to attach.' : 'No application matches. Try part of the student\u2019s name or the number.')
                      : 'Nobody on the team matches that name.'}
                  </div>
                )}
                {open && (
                  <div className="absolute bottom-full left-0 right-0 sm:right-auto sm:w-96 mb-1 rounded-lg border border-slate-700 bg-slate-900 shadow-raised overflow-hidden z-20">
                  <p className="px-3 pt-2.5 pb-1.5 flex items-center justify-between gap-3 text-xs text-slate-400">
                    <span className="font-medium text-slate-300">{appQuery ? 'Attach an application' : 'Mention a colleague'}</span>
                    <span className="hidden sm:inline text-slate-500">↑ ↓ to choose, Enter to add</span>
                  </p>
                  <ul id="team-people" role="listbox" aria-label={appQuery ? 'Applications' : 'People to mention'} className="border-t border-slate-800">
                    {options.map((o, i) => (
                      <li
                        key={o.id}
                        id={`team-option-${o.id}`}
                        role="option"
                        aria-selected={i === picked}
                        onMouseDown={(e) => { e.preventDefault(); choose(o); }}
                        className={`px-3 min-h-10 flex items-center justify-between gap-3 text-sm cursor-pointer ${i === picked ? 'bg-slate-800 text-white' : 'text-slate-200 hover:bg-slate-800'}`}
                      >
                        <span className="min-w-0 truncate">
                          {o.label}
                          {o.sub && <span className="ml-2 font-mono text-xs text-slate-500">{o.sub}</span>}
                        </span>
                        <span className="text-xs text-slate-500 flex-shrink-0">{o.hint}</span>
                      </li>
                    ))}
                  </ul>
                  </div>
                )}
              </div>

              {/* What must never be typed here: a quiet line, read out with the box */}
              <p id="team-hint" className="flex items-center gap-1.5 text-xs text-slate-500">
                <ShieldAlert className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Never type a family’s income or private details here.
                  {text.length >= MAX - 200 && <span className="ml-1 tabular-nums text-slate-400">{text.length} / {MAX}</span>}
                </span>
              </p>
              {showTips && (
                <div id="team-tips" className="rounded-lg border border-slate-800 bg-slate-800/30 p-4">
                  <ChatTips touch={typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches} />
                </div>
              )}
              {problem && <Alert type="error">{problem}</Alert>}
            </form>
          </section>

          <aside className="hidden lg:flex flex-col w-64 flex-shrink-0 border-l border-slate-800" aria-label="The team">
            <h2 className="px-4 min-h-14 flex items-center gap-2 border-b border-slate-800 text-sm font-semibold text-white">
              People <span className="text-xs font-normal text-slate-500 tabular-nums">{team.length}</span>
            </h2>
            <div className="flex-1 min-h-0 overflow-y-auto px-2 py-4">
              <TeamList team={team} meId={meId} onMention={mention} onStatusSaved={loadTeam} idPrefix="status-side" />
            </div>
            <p className="px-4 py-3 border-t border-slate-800 text-xs leading-5 text-slate-500">Choose a name to mention them. Messages cannot be edited or deleted.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
