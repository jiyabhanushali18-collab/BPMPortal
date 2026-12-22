import { useTr } from "../../i18n";
import { useTranslation } from "react-i18next";
// src/components/layout/AccountMenu.jsx — The person's own button in the top bar: their picture or initial (and first
// name where it fits).
// Families: it opens Settings straight away; signing out, privacy and light or dark mode are all there.
// Staff: like a chat app, the picture carries a presence badge (Presence.jsx), and the button opens a small menu to
// set yourself Available, Busy or Away (spec R74; owner, 20 Dec 2026), with Settings and Sign out below. Every status
// ends on its own.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, Check, Settings, LogOut } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { TAB_PATHS } from '../../utils/routes';
import { isStaffRole } from '../../utils/roles';
import { setMyStatus } from '../../services/staffService';
import { PresenceBadge } from './Presence';
import { presenceKind, presenceTone, BUSY, AWAY, laterDays } from '../../utils/presence';
import { SelectBox } from '../common/FormControls';
import { Button } from '../common/Button';
import { fieldCls } from '../../utils/formFields';
function Picture({
  user,
  size = 8
}) {
  useTranslation();
  const box = size === 10 ? 'w-10 h-10 text-base' : 'w-8 h-8 text-sm';
  const initial = (user?.Name || 'M').charAt(0).toUpperCase();
  return user?.Avatar ? <img src={user.Avatar} alt="" width={size * 4} height={size * 4} loading="lazy" className={`${box} rounded-full object-cover`} /> :
  // Tinted like your own row in the Team list, so it stands apart from the button's hover background
  <span className={`${box} rounded-full bg-brand-950 flex items-center justify-center font-medium text-brand-300`}>{initial}</span>;
}

// A row in the menu: rounded, inset from the panel's edge, with a soft fill on hover and when it is the current choice
const ROW = 'w-full min-h-10 px-2.5 rounded-lg flex items-center gap-3 text-left text-sm cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-60 disabled:cursor-wait';
// A duration: a small chip in a two-column grid under Busy or Away
const CHIP = 'h-8 px-2 rounded-md border border-slate-700 bg-slate-900 text-xs font-medium text-slate-200 cursor-pointer transition-colors duration-150 hover:border-slate-500 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-60 disabled:cursor-wait';
export function AccountMenu({
  user,
  status = null,
  onAccount,
  newReply = false,
  settingsOpen = false
}) {
  const tr = useTr();
  const firstName = (user?.Name || 'Member').split(' ')[0];
  const staff = isStaffRole(user?.Role);
  // A new reply from the office opens Settings at Privacy, where the reply is
  const href = newReply ? TAB_PATHS.privacy : TAB_PATHS.account;

  // A real link, so it can be opened in a new tab; an ordinary click moves within the app
  const open = e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onAccount?.();
  };
  const replyDot = newReply && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-accent-500 ring-2 ring-slate-900" />;
  if (!staff) {
    return <a href={href} onClick={open} aria-current={settingsOpen ? 'page' : undefined} aria-label={`Settings, ${user?.Name || 'Member'}${newReply ? ', the office has replied about your data' : ''}`} title={tr("Settings")} className={`inline-flex items-center gap-2 h-10 pl-1 pr-1 md:pr-3 rounded-lg transition-colors duration-150 cursor-pointer
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400
          ${settingsOpen ? 'bg-slate-800' : 'hover:bg-slate-800'}`}>
        <span className="relative w-8 h-8 flex-shrink-0" aria-hidden="true"><Picture user={user} />{replyDot}</span>
        <span className="hidden md:inline text-sm font-medium text-slate-200 max-w-32 truncate" aria-hidden="true">{firstName}</span>
      </a>;
  }
  return <StaffMenu user={user} status={status} firstName={firstName} replyDot={replyDot} newReply={newReply} settingsOpen={settingsOpen} onAccount={onAccount} />;
}
function StaffMenu({
  user,
  status,
  firstName,
  replyDot,
  newReply,
  settingsOpen,
  onAccount
}) {
  const tr = useTr();
  const navigate = useNavigate();
  const {
    logout
  } = useAuth();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(null); // 'Busy' or 'Away' while its durations show
  const [saving, setSaving] = useState(null);
  const [error, setError] = useState(null);
  const [pickingDate, setPickingDate] = useState(false); // Away until a later day, chosen in the menu
  const [awayDate, setAwayDate] = useState(() => laterDays()[0][0]);
  const button = useRef(null);
  const panel = useRef(null);
  const kind = presenceKind(status, true); // you are using the portal, so you are online
  const words = tr(status?.StatusText || 'Available');
  const close = useCallback((refocus = true) => {
    setOpen(false);
    setExpanded(null);
    setPickingDate(false);
    setError(null);
    if (refocus) button.current?.focus();
  }, []);

  // A click outside, or Escape, closes it; opening it puts the keyboard on its first choice
  useEffect(() => {
    if (!open) return undefined;
    panel.current?.querySelector('button')?.focus();
    const onDown = e => {
      if (!panel.current?.contains(e.target) && !button.current?.contains(e.target)) close(false);
    };
    const onKey = e => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  const save = async (choice, key) => {
    setSaving(key);
    setError(null);
    try {
      await setMyStatus(choice); // the top bar updates itself when it is saved (useReviewSummary)
      close();
    } catch (err) {
      setError(err.message || 'We could not change your status. Please try again.');
    } finally {
      setSaving(null);
    }
  };

  // Available, Busy or Away; Busy and Away open their durations underneath
  const choice = (value, label) => {
    const current = value === 'Available' && !status || status?.Status === value;
    const opens = value !== 'Available';
    const k = value === 'Available' ? 'available' : value === 'Busy' ? 'busy' : 'away';
    return <button key={value} type="button" className={`${ROW} ${current ? 'bg-slate-800/70 text-white' : 'text-slate-200 hover:bg-slate-800/60'}`} aria-expanded={opens ? expanded === value : undefined} aria-label={current ? `${label}, now${status?.StatusText ? `: ${status.StatusText}` : ''}` : label} disabled={Boolean(saving)} onClick={() => opens ? setExpanded(e => e === value ? null : value) : save({
      kind: null
    }, 'available')}>
        <PresenceBadge kind={k} size="md" className="shrink-0 ring-0" />
        <span className="flex-1 min-w-0">{tr(label)}</span>
        {current && <Check className="w-4 h-4 text-brand-300 shrink-0" strokeWidth={2.25} aria-hidden="true" />}
        {opens && <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-150 ${expanded === value ? 'rotate-180' : ''}`} strokeWidth={1.75} aria-hidden="true" />}
      </button>;
  };
  // The durations as chips, two to a row, lined up under the choice's label
  const durations = (list, toChoice) => list.map(([v, short, said]) => <button key={v} type="button" className={CHIP} aria-label={tr(said)} disabled={Boolean(saving)} onClick={() => save(toChoice(v), `${v}`)}>
      {saving === `${v}` ? '…' : tr(short)}
    </button>);
  const chipGrid = 'mt-1 mb-2 ml-9 mr-1 grid grid-cols-2 gap-1.5';
  return <div className="relative">
      <button ref={button} type="button" onClick={() => open ? close() : setOpen(true)} aria-expanded={open} aria-controls="status-menu" aria-label={`${user?.Name || 'Your account'}, ${words}${newReply ? ', the office has replied about your data' : ''}. Status and settings`} title={`${words} · Status and settings`} className={`inline-flex items-center gap-2 h-10 pl-1 pr-1 md:pr-3 rounded-lg transition-colors duration-150 cursor-pointer
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400
          ${open || settingsOpen ? 'bg-slate-800' : 'hover:bg-slate-800'}`}>
        <span className="relative w-8 h-8 flex-shrink-0" aria-hidden="true">
          <Picture user={user} />
          {replyDot}
          <PresenceBadge kind={kind} className="absolute -bottom-0.5 -right-0.5" />
        </span>
        <span className="hidden md:inline text-sm font-medium text-slate-200 max-w-32 truncate" aria-hidden="true">{firstName}</span>
      </button>

      {open && <div ref={panel} id="status-menu" role="dialog" aria-label={tr("Your status and settings")} className="absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-1rem)] rounded-xl border border-slate-700 bg-slate-900 shadow-raised z-50 overflow-hidden animate-fade-in">
          {/* Who you are and where you stand now */}
          <div className="px-4 pt-4 pb-3 flex items-center gap-3">
            <span className="relative flex-shrink-0" aria-hidden="true">
              <Picture user={user} size={10} />
              <PresenceBadge kind={kind} size="md" className="absolute -bottom-0.5 -right-0.5" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-white truncate">{user?.Name}</span>
              <span className={`mt-0.5 block text-xs truncate ${presenceTone(kind)}`}>{words}</span>
            </span>
          </div>

          <div className="px-2 pb-1" role="group" aria-label={tr("Your status")}>
            {choice('Available', 'Available')}
            {choice('Busy', 'Busy')}
            {expanded === 'Busy' && <div className={chipGrid}>{durations(BUSY, v => ({
            kind: 'Busy',
            for: v
          }))}</div>}
            {choice('Away', 'Away')}
            {expanded === 'Away' && <div className={chipGrid}>
                {durations(AWAY, v => ({
            kind: 'Away',
            days: Number(v)
          }))}
                {/* A later day, chosen here in the menu: no need to leave the page */}
                {pickingDate ? <div className="col-span-2 flex items-center gap-1.5">
                    <label htmlFor="status-menu-date" className="sr-only">{tr("Away until")}</label>
                    <SelectBox id="status-menu-date" value={awayDate} onChange={e => setAwayDate(e.target.value)} wrapperClassName="flex-1 min-w-0" className={`${fieldCls} !h-8 w-full !text-xs`}>
                      {laterDays().map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </SelectBox>
                    <Button size="sm" className="!h-8" onClick={() => save({
              kind: 'Away',
              until: awayDate
            }, 'date')} isLoading={saving === 'date'} disabled={Boolean(saving)}>{tr("Set")}</Button>
                  </div> : <button type="button" className={CHIP} disabled={Boolean(saving)} onClick={() => setPickingDate(true)}>{tr("Pick a day…")}</button>}
              </div>}
          </div>
          <p className="px-4 pb-3 text-xs text-slate-500">{tr("It ends on its own. Only staff see it.")}</p>
          {error && <p role="alert" className="px-4 pb-3 text-sm text-danger-400">{error}</p>}

          <div className="border-t border-slate-800 p-2">
            <button type="button" className={`${ROW} text-slate-200 hover:bg-slate-800/60`} onClick={() => {
          close(false);
          onAccount?.();
        }}>
              <Settings className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="flex-1">{tr("Settings")}</span>
              {newReply && <span className="text-xs text-accent-300">{tr("New reply")}</span>}
            </button>
            {/* The same as Sign out in Settings: this sign-in ends on the server too, and whoever signs in next starts at home */}
            <button type="button" className={`${ROW} text-slate-200 hover:bg-slate-800/60`} onClick={() => {
          close(false);
          logout();
          navigate('/', {
            replace: true
          });
        }}>
              <LogOut className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="flex-1">{tr("Sign out")}</span>
            </button>
          </div>
        </div>}
    </div>;
}