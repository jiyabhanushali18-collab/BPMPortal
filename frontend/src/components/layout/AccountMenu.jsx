// src/components/layout/AccountMenu.jsx — The person's own button in the top bar: their initial (and first name where it
// fits), opening a short menu with who they are, "Your data and privacy", light or dark mode, and signing out.
// Keeps the bar to two controls on the right: this and the bell.

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, Moon, ShieldCheck, Sun, UserRound } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';
import { ROLE_LABELS } from '../../utils/roles';

const itemCls =
  'w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-200 hover:bg-slate-900 hover:text-white cursor-pointer ' +
  'focus-visible:outline-none focus-visible:bg-slate-900 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400';

export function AccountMenu({ user, onAccount, onPrivacy, onSignOut, newReply = false, privacyOpen = false }) {
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const firstName = (user?.Name || 'Member').split(' ')[0];
  const isDark = theme === 'dark';

  // Close on Escape (focus goes back to the button) or on a click outside
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    const onClick = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [open]);

  const choose = (action) => { setOpen(false); action?.(); };

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="account-menu"
        aria-label={`Your account, ${user?.Name || 'Member'}${newReply ? ', the office has replied about your data' : ''}`}
        className={`inline-flex items-center gap-2 h-10 pl-1 pr-2 md:pr-3 rounded-full transition-colors duration-150 cursor-pointer
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300
          ${open || privacyOpen ? 'bg-on-brand/15' : 'hover:bg-on-brand/10'}`}
      >
        <span className="relative w-8 h-8 flex-shrink-0" aria-hidden="true">
          {user?.Avatar ? (
            <img src={user.Avatar} alt="" width={32} height={32} loading="lazy" className="w-8 h-8 rounded-full object-cover" />
          ) : (
            <span className="w-8 h-8 rounded-full bg-on-brand/15 flex items-center justify-center text-sm font-semibold text-on-brand">
              {firstName.charAt(0).toUpperCase()}
            </span>
          )}
          {newReply && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-ink-accent-400 ring-2 ring-ink-700 dark:ring-ink-900" />}
        </span>
        <span className="hidden md:inline text-sm font-medium text-on-brand max-w-[8rem] truncate" aria-hidden="true">{firstName}</span>
        <ChevronDown className={`w-4 h-4 text-ink-200 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          id="account-menu"
          role="region"
          aria-label="Your account"
          className="absolute right-0 top-12 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-800 bg-slate-950 shadow-xl text-slate-100 py-1.5"
        >
          <div className="px-4 pt-2 pb-3 border-b border-slate-800">
            <p className="text-sm font-semibold text-white truncate">{user?.Name || 'Member'}</p>
            <p className="mt-0.5 text-xs text-slate-400">
              {ROLE_LABELS[user?.Role] || 'Family member'}
              {user?.IsDemo && <span className="ml-2 rounded px-1.5 py-px bg-accent-900/40 text-accent-300 font-medium">Test account</span>}
            </p>
          </div>
          <div className="py-1.5">
            <button type="button" className={itemCls} onClick={() => choose(onAccount)}>
              <UserRound className="w-4 h-4 text-slate-400" aria-hidden="true" />
              <span className="flex-1">Your account</span>
            </button>
            <button type="button" className={itemCls} onClick={() => choose(onPrivacy)}>
              <ShieldCheck className="w-4 h-4 text-slate-400" aria-hidden="true" />
              <span className="flex-1">Your data and privacy</span>
              {newReply && <span className="text-xs font-medium text-accent-300">New reply</span>}
            </button>
            <button type="button" className={itemCls} onClick={toggleTheme}>
              {isDark ? <Sun className="w-4 h-4 text-slate-400" aria-hidden="true" /> : <Moon className="w-4 h-4 text-slate-400" aria-hidden="true" />}
              <span className="flex-1">{isDark ? 'Light mode' : 'Dark mode'}</span>
            </button>
          </div>
          <div className="pt-1.5 border-t border-slate-800">
            <button type="button" className={itemCls} onClick={() => choose(onSignOut)}>
              <LogOut className="w-4 h-4 text-slate-400" aria-hidden="true" />
              <span className="flex-1">Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
