// src/components/layout/AccountMenu.jsx — The person's own button in the top bar: their picture or initial (and first
// name where it fits). It opens Settings straight away; signing out, privacy and light or dark mode are all there.

import { TAB_PATHS } from '../../utils/routes';

export function AccountMenu({ user, onAccount, newReply = false, settingsOpen = false }) {
  const firstName = (user?.Name || 'Member').split(' ')[0];
  // A new reply from the office opens Settings at Privacy, where the reply is
  const href = newReply ? TAB_PATHS.privacy : TAB_PATHS.account;

  // A real link, so it can be opened in a new tab; an ordinary click moves within the app
  const open = (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onAccount?.();
  };

  return (
    <a
      href={href}
      onClick={open}
      aria-current={settingsOpen ? 'page' : undefined}
      aria-label={`Settings, ${user?.Name || 'Member'}${newReply ? ', the office has replied about your data' : ''}`}
      title="Settings"
      className={`inline-flex items-center gap-2 h-10 pl-1 pr-1 md:pr-3 rounded-full transition-colors duration-150 cursor-pointer
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300
        ${settingsOpen ? 'bg-on-brand/15' : 'hover:bg-on-brand/10'}`}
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
    </a>
  );
}
