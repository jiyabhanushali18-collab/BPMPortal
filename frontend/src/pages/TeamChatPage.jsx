// src/pages/TeamChatPage.jsx — The chat shared by all staff (spec R62–R65). Staff only; families never see it.

import { Fragment, useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Send, Users, LockKeyhole, ArrowDown, AlertTriangle, AtSign } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { fetchTeam, fetchChat, sendChat } from '../services/staffService';
import { ChatMessage } from '../components/review/ChatMessage';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';

import { formatDate } from '../utils/applications';
import { getInitials } from '../utils/family';
import { ROLE_LABELS } from '../utils/roles';
import { reviewPath } from '../utils/routes';
import { dayLabel, followsOn, wantsToSend } from '../utils/chat';

const MAX = 1000;
const REFRESH_MS = 10000;
const ROLE_ORDER = ['Trustee', 'Committee', 'Verifier', 'Admin'];

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The text typed after an "@", for the name picker. Names may have spaces and accents.
const MENTION_TAIL = /@([\p{L} .'-]*)$/u;

// A message with its @mentions and #application links picked out
function Rich({ text, team, cases, meName, mine }) {
  // On your own (brand-coloured) bubble the usual link colours would not read, so use the bubble's own text colour
  const accent = mine ? 'text-on-brand font-semibold' : '';
  const re = useMemo(() => {
    // Longest first, so "@Ravi Kumar" is not cut short by a colleague called "Ravi"
    const names = [...team].sort((a, b) => b.Name.length - a.Name.length).map((t) => `@${escapeRegex(t.Name)}`);
    return new RegExp(`(${[...names, '#APP-\\d{2}-\\d{4}'].join('|')})`, 'gi');
  }, [team]);
  return text.split(re).map((part, i) => {
    if (part.startsWith('@') && team.some((t) => `@${t.Name}` === part)) {
      const you = part.slice(1) === meName;
      return (
        <span key={i} className={mine ? accent : `font-medium ${you ? 'text-warning-300' : 'text-brand-300'}`}>
          {part}{you && <span className="sr-only"> (you)</span>}
        </span>
      );
    }
    if (/^#app-/i.test(part)) {
      const found = cases[part.slice(1).toUpperCase()];
      // The server only sends what this person may open
      if (!found) {
        return (
          <span key={i} className={`inline-flex items-center gap-1 ${mine ? 'text-on-brand' : 'text-slate-400'}`}>
            <LockKeyhole className="w-3 h-3" aria-hidden="true" />{part} · Not available
          </span>
        );
      }
      return (
        <Link key={i} to={reviewPath(found.AppID)} className={`break-words rounded font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 ${mine ? 'text-on-brand' : 'text-brand-300 hover:text-white'}`}>
          {part} · {found.ApplicantName} · {found.Stage}
        </Link>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

// The team, grouped by role. Choosing someone mentions them in the message being written.
function TeamList({ team, meName, onMention }) {
  const groups = [...ROLE_ORDER, ...new Set(team.map((t) => t.Role).filter((r) => !ROLE_ORDER.includes(r)))]
    .map((role) => [role, team.filter((t) => t.Role === role)])
    .filter(([, people]) => people.length > 0);

  if (groups.length === 0) return <p className="text-sm text-slate-400">The team list is not available right now.</p>;

  return (
    <div className="flex flex-col gap-5">
      {groups.map(([role, people]) => (
        <section key={role} aria-label={ROLE_LABELS[role] || role}>
          <h4 className="text-xs font-semibold text-slate-400">{ROLE_LABELS[role] || role}</h4>
          <ul className="mt-1">
            {people.map((t) => {
              const me = t.Name === meName;
              const body = (
                <>
                  <span className="w-9 h-9 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center flex-shrink-0 text-xs font-semibold" aria-hidden="true">{getInitials(t.Name)}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-white break-words">{t.Name}{me && <span className="ml-1.5 text-xs font-normal text-slate-400">(you)</span>}</span>
                    {t.Designation && <span className="block text-xs text-slate-400 break-words">{t.Designation}</span>}
                  </span>
                </>
              );
              return (
                <li key={t.MemberID}>
                  {me ? (
                    <div className="min-h-11 py-1.5 px-2 -mx-2 flex items-center gap-3">{body}</div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onMention(t)}
                      aria-label={`Mention ${t.Name}`}
                      className="w-full text-left min-h-11 py-1.5 px-2 -mx-2 rounded-lg flex items-center gap-3 cursor-pointer transition-colors hover:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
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

export function TeamChatPage() {
  const { user } = useAuth();
  const meName = user?.Name || '';
  const [team, setTeam] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [showTeam, setShowTeam] = useState(false);
  const [picked, setPicked] = useState(0);
  const [pickerOff, setPickerOff] = useState(false);
  const [behind, setBehind] = useState(false); // new messages arrived while the reader was further up
  const [navH, setNavH] = useState(65); // height of the top bar, which varies with the screen
  const box = useRef(null);
  const log = useRef(null);
  const stick = useRef(true); // keep the newest message in view unless the reader scrolled up
  const openedWith = useRef(null); // what was already read when this page opened, so unread ones can be marked

  const load = useCallback(async () => {
    try {
      const res = await fetchChat();
      if (!res?.success) throw new Error(res?.message || 'The chat could not be loaded.');
      if (openedWith.current === null) openedWith.current = res.lastReadAt ? new Date(res.lastReadAt).getTime() : 0;
      // Keep the same data when nothing is new, so the list is not redrawn every refresh
      setData((prev) => (
        prev && prev.messages?.length === res.messages?.length && prev.messages?.at(-1)?.MessageID === res.messages?.at(-1)?.MessageID ? prev : res
      ));
      setError(null);
    } catch (err) {
      setError(err.message || 'The chat could not be loaded.');
    }
  }, []);

  useEffect(() => {
    fetchTeam().then(setTeam).catch(() => { /* the chat still works without the list */ });
    load();
    // Colleagues may write while this page is open
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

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
  useEffect(() => {
    if (!log.current) return;
    if (stick.current) log.current.scrollTop = log.current.scrollHeight;
    else setBehind(true);
  }, [count]);

  const toLatest = () => {
    if (!log.current) return;
    log.current.scrollTo({ top: log.current.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setBehind(false);
  };

  // Typing "@" and a few letters offers the team
  const query = text.match(MENTION_TAIL);
  const options = !pickerOff && query ? team.filter((t) => t.Name !== meName && t.Name.toLowerCase().includes(query[1].toLowerCase())).slice(0, 5) : [];
  const open = options.length > 0;

  const choose = (t) => {
    setText((prev) => `${prev.replace(MENTION_TAIL, '')}@${t.Name} `);
    setPicked(0);
    box.current?.focus();
  };

  // From the team list: add the name at the end of what is being written
  const mention = (t) => {
    setText((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}@${t.Name} `);
    setShowTeam(false);
    box.current?.focus();
  };

  const send = async (e) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy || !data) return;
    // Everyone whose @Name is in the message; the server checks they are staff
    const mentions = team.filter((t) => t.Name !== meName && body.includes(`@${t.Name}`)).map((t) => t.MemberID);
    setBusy(true);
    setProblem(null);
    try {
      const res = await sendChat({ text: body, mentions });
      if (!res?.success) throw new Error(res?.message || 'The message could not be sent. Please try again.');
      setText('');
      setPicked(0);
      stick.current = true;
      await load();
    } catch (err) {
      setProblem(err.message || 'The message could not be sent. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e) => {
    if (open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setPicked((picked + 1) % options.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setPicked((picked - 1 + options.length) % options.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(options[picked]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setPickerOff(true); return; }
    }
    if (wantsToSend(e)) { e.preventDefault(); send(); }
  };

  const readUpTo = openedWith.current || 0;
  const isUnread = (m) => !m.Mine && new Date(m.At).getTime() > readUpTo;
  const firstUnread = messages.findIndex(isUnread);
  const mentionCount = messages.filter((m) => m.MentionsMe && isUnread(m)).length;

  // A day heading each time the date changes
  let lastDay = '';

  return (
    <div className="w-full animate-fade-in -mb-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4">
        <div className="flex rounded-xl glass-panel overflow-hidden min-h-[22rem]" style={{ height: `calc(100dvh - ${navH}px - 2rem)` }}>
          <section className="flex flex-col flex-1 min-w-0" aria-label="Team chat">
            <header className="px-4 sm:px-6 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-white">Team chat</h2>
                <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-300">
                  <Lock className="w-4 h-4 flex-shrink-0 text-slate-400" aria-hidden="true" />
                  Only staff can see this. Families never do.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {mentionCount > 0 && (
                  <p className="flex items-center gap-1.5 text-sm font-medium text-warning-300">
                    <AtSign className="w-4 h-4" aria-hidden="true" />
                    {mentionCount} new {mentionCount === 1 ? 'mention' : 'mentions'} of you
                  </p>
                )}
                <Button size="sm" variant="outline" icon={Users} className="lg:hidden min-h-11" aria-expanded={showTeam} aria-controls="team-list-mobile" onClick={() => setShowTeam((v) => !v)}>
                  People ({team.length})
                </Button>
              </div>
            </header>

            {showTeam && (
              <div id="team-list-mobile" className="lg:hidden max-h-72 overflow-y-auto px-4 sm:px-6 py-4 border-b border-slate-800">
                <TeamList team={team} meName={meName} onMention={mention} />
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
                  className="absolute inset-0 bg-slate-950/30 px-4 sm:px-6 py-5 flex flex-col gap-3 overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400"
                >
                  {messages.length === 0 && (
                    <li className="m-auto max-w-sm text-center text-sm text-slate-300">
                      <span className="block font-medium text-white">No messages yet</span>
                      Write the first one below.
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
                          <li className="flex items-center gap-3 text-xs font-medium text-slate-400">
                            <span className="h-px flex-1 bg-slate-800" />{day}<span className="h-px flex-1 bg-slate-800" />
                          </li>
                        )}
                        {i === firstUnread && i > 0 && (
                          <li className="flex items-center gap-3 text-xs font-semibold text-warning-300">
                            <span className="h-px flex-1 bg-warning-700" />New messages<span className="h-px flex-1 bg-warning-700" />
                          </li>
                        )}
                        <ChatMessage
                          name={m.ByName}
                          role={m.ByRole}
                          at={m.At}
                          mine={m.Mine}
                          tone={m.MentionsMe ? 'mention' : m.Mine ? 'mine' : 'other'}
                          label={m.MentionsMe ? 'Mentions you' : undefined}
                          followsOn={joined}
                        >
                          <Rich text={m.Text} team={team} cases={data.cases || {}} meName={meName} mine={m.Mine} />
                        </ChatMessage>
                      </Fragment>
                    );
                  })}
                </ol>
                {behind && (
                  <button
                    type="button"
                    onClick={toLatest}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full bg-brand-600 hover:bg-brand-500 text-on-brand px-5 min-h-11 text-sm font-medium shadow-card cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
                  >
                    <ArrowDown className="w-4 h-4" aria-hidden="true" /> New messages
                  </button>
                )}
              </div>
            )}

            <form onSubmit={send} className="px-4 sm:px-6 py-3 border-t border-slate-800 flex flex-col gap-2">
              <label htmlFor="team-text" className="sr-only">Write a message</label>
              <p id="team-hint" className="flex items-start gap-2 text-xs text-slate-400">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 text-warning-400" aria-hidden="true" />
                <span>
                  <span className="font-medium text-warning-300">Do not type a family’s income or private details here.</span>
                  <span className="hidden sm:inline"> Use @ to mention someone and # for an application.</span>
                  {text.length >= MAX - 200 && <span className="ml-1 tabular-nums">{text.length} / {MAX}</span>}
                </span>
              </p>
              <p className="sr-only" role="status">{open ? `${options.length} ${options.length === 1 ? 'person matches' : 'people match'}` : ''}</p>
              <div className="relative">
                <div className="flex items-end gap-2 rounded-2xl border border-slate-700 bg-slate-900 p-1.5 pl-3 transition-colors focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/40">
                  <button
                    type="button"
                    aria-label="Mention someone"
                    onClick={() => { setText((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' ' : ''}@`); setPickerOff(false); setPicked(0); box.current?.focus(); }}
                    className="lg:hidden flex-shrink-0 w-11 h-11 -ml-1.5 rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    <AtSign className="w-5 h-5" aria-hidden="true" />
                  </button>
                  <textarea
                    ref={box}
                    id="team-text"
                    rows={1}
                    style={{ fieldSizing: 'content' }}
                    value={text}
                    maxLength={MAX}
                    onChange={(e) => { setText(e.target.value); setPickerOff(false); setPicked(0); }}
                    onKeyDown={onKeyDown}
                    role="combobox"
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    aria-controls={open ? 'team-people' : undefined}
                    aria-autocomplete="list"
                    aria-activedescendant={open ? `team-person-${options[picked].MemberID}` : undefined}
                    aria-describedby="team-hint"
                    placeholder="Message the team"
                    className="flex-1 min-w-0 min-h-11 max-h-40 py-2.5 resize-none bg-transparent text-base sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                  <Button type="submit" icon={Send} isLoading={busy} disabled={!text.trim() || !data} className="flex-shrink-0 !rounded-xl min-h-11" aria-label="Send message">
                    <span className="hidden sm:inline">Send</span>
                  </Button>
                </div>
                {open && (
                  <ul id="team-people" role="listbox" aria-label="People to mention" className="absolute bottom-full left-0 right-0 sm:right-auto sm:w-80 mb-1 rounded-xl border border-slate-700 bg-slate-900 shadow-card overflow-hidden z-20">
                    {options.map((t, i) => (
                      <li
                        key={t.MemberID}
                        id={`team-person-${t.MemberID}`}
                        role="option"
                        aria-selected={i === picked}
                        onMouseDown={(e) => { e.preventDefault(); choose(t); }}
                        className={`px-3 min-h-11 flex items-center justify-between gap-3 text-sm cursor-pointer ${i === picked ? 'bg-brand-950 text-white' : 'text-slate-200 hover:bg-slate-800'}`}
                      >
                        <span>{t.Name}</span>
                        <span className="text-xs text-slate-400">{ROLE_LABELS[t.Role] || t.Role}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {problem && <Alert type="error">{problem}</Alert>}
            </form>
          </section>

          <aside className="hidden lg:flex flex-col w-72 flex-shrink-0 border-l border-slate-800 bg-slate-950/30" aria-label="The team">
            <h3 className="px-5 min-h-[4.25rem] flex items-center border-b border-slate-800 text-base font-semibold text-white">
              People <span className="ml-1.5 text-sm font-normal text-slate-400">({team.length})</span>
            </h3>
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
              <TeamList team={team} meName={meName} onMention={mention} />
            </div>
            <p className="px-5 py-3 border-t border-slate-800 text-xs text-slate-400">Choose a name to mention them. Messages cannot be edited or deleted.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
