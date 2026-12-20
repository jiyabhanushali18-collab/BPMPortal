// src/components/layout/AccountMenu.jsx — The person's own button in the top bar: their picture or initial (and first
// name where it fits). It opens Settings straight away; signing out, privacy and light or dark mode are all there.

import { TAB_PATHS } from '../../utils/routes';
import { isStaffRole } from '../../utils/roles';

// `status`: staff only, your own Busy or Away while it lasts ({ Status, StatusText }), shown as a dot on the picture and
// said in the button's name and tooltip (spec R74). Staff with none set read "Available", so the place is always there;
// the button opens Settings → Profile, where it is set. Families see nothing of it.
export function AccountMenu({ user, status = null, onAccount, newReply = false, settingsOpen = false }) {
  const firstName = (user?.Name || 'Member').split(' ')[0];
  const staff = isStaffRole(user?.Role);
  const statusWords = staff ? (status?.StatusText || 'Available') : '';
  const statusTone = status?.Status === 'Busy' ? 'text-warning-300' : status?.Status === 'Away' ? 'text-slate-400' : 'text-success-300';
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
      aria-label={`Settings, ${user?.Name || 'Member'}${statusWords ? `, ${statusWords}` : ''}${newReply ? ', the office has replied about your data' : ''}`}
      title={statusWords ? `Settings · ${statusWords}` : 'Settings'}
      className={`inline-flex items-center gap-2 h-10 pl-1 pr-1 md:pr-3 rounded-lg transition-colors duration-150 cursor-pointer
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400
        ${settingsOpen ? 'bg-slate-800' : 'hover:bg-slate-800'}`}
    >
      <span className="relative w-8 h-8 flex-shrink-0" aria-hidden="true">
        {user?.Avatar ? (
          <img src={user.Avatar} alt="" width={32} height={32} loading="lazy" className="w-8 h-8 rounded-full object-cover" />
        ) : (
          <span className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-sm font-medium text-slate-200">
            {firstName.charAt(0).toUpperCase()}
          </span>
        )}
        {newReply && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-accent-500 ring-2 ring-slate-900" />}
        {status?.StatusText && (
          <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-900 ${status.Status === 'Busy' ? 'bg-warning-500' : 'bg-slate-500'}`} />
        )}
      </span>
      <span className="hidden md:flex flex-col leading-tight min-w-0 max-w-36" aria-hidden="true">
        <span className="text-sm font-medium text-slate-200 truncate">{firstName}</span>
        {/* In words too, so the dot is never the only sign */}
        {statusWords && <span className={`text-xs truncate ${statusTone}`}>{statusWords}</span>}
      </span>
    </a>
  );
}
