// src/components/layout/Navbar.jsx — Main Navigation Header

import { useAuth } from '../../hooks/useAuth';
import { Button } from '../common/Button';
import { ThemeToggle } from '../common/ThemeToggle';
import { isStaffRole } from '../../utils/roles';
import { useReviewSummary } from '../../hooks/useReviewSummary';
import { TAB_PATHS } from '../../utils/routes';
import {
  LogOut,
  User as UserIcon,
} from 'lucide-react';

// `limited`: the household is not accepted yet, so the family can only use the Family Hub
export function Navbar({ activeTab = 'home', onTabChange, refreshKey, limited = false, className = '' }) {
  const { user, logout } = useAuth();
  // How many applications are waiting for this reviewer; refreshed whenever they move between tabs
  const summary = useReviewSummary(user, refreshKey ?? activeTab);

  // A tab is a real link, so it can be opened in a new tab; an ordinary click moves within the app
  const goTo = (e, id) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onTabChange?.(id);
  };

  const waitingTotal = (summary?.waiting || 0) + (summary?.householdsWaiting || 0);

  const allItems = [
    { id: 'home',         label: 'Dashboard' },
    { id: 'family',       label: 'Family Hub' },
    { id: 'applications', label: 'Applications' },
    ...(isStaffRole(user?.Role) ? [{ id: 'review', label: 'Review' }, { id: 'team', label: 'Team' }] : []),
    ...(user?.Role === 'Trustee' || user?.Role === 'Admin' ? [{ id: 'overview', label: 'Overview' }] : []),
    ...(user?.Role === 'Admin' ? [{ id: 'admin', label: 'Admin' }] : []),
  ];
  const navItems = limited ? allItems.filter((item) => item.id === 'family') : allItems;

  return (
    <nav
      className={`w-full bg-ink-700 dark:bg-ink-900 border-b border-ink-accent-500/60 ${className}`}
      aria-label="Primary navigation"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-auto sm:min-h-16 py-3 sm:py-0 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {/* Brand */}
        <a
          href={TAB_PATHS.home}
          onClick={(e) => goTo(e, 'home')}
          aria-label="Go to dashboard — Bharapar SETU home"
          className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300 rounded-lg"
        >
          <div className="w-9 h-9 rounded-full bg-on-brand flex items-center justify-center p-0.5 overflow-hidden">
            <img
              src="/LOGO.png"
              alt="Bharapar SETU — Shree Bharapar Pragati Mandal"
              width={32}
              height={32}
              className="w-full h-full object-contain"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </div>
          <span className="font-bold font-display text-on-brand text-lg tracking-tight">
            Bharapar <span className="text-ink-accent-400">SETU</span>
          </span>
        </a>

        {/* Navigation links */}
        <div
          className="flex flex-wrap sm:flex-nowrap items-center gap-1 order-3 sm:order-2 w-full sm:w-auto sm:flex-1 sm:ml-4"
          role="list"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <a
                key={item.id}
                role="listitem"
                href={TAB_PATHS[item.id]}
                onClick={(e) => goTo(e, item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`px-2.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300
                  ${isActive
                    ? 'bg-on-brand/15 text-on-brand'
                    : 'text-ink-100 hover:text-on-brand hover:bg-on-brand/10'
                  }`}
              >
                {item.label}
                {item.id === 'review' && summary?.canDecide && waitingTotal > 0 && (
                  <>
                    <span
                      className="ml-1.5 inline-flex min-w-[1.25rem] justify-center rounded-full bg-ink-accent-400 px-1.5 py-0.5 text-xs font-semibold text-ink-950 tabular-nums"
                      aria-hidden="true"
                    >
                      {waitingTotal}
                    </span>
                    <span className="sr-only"> ({waitingTotal} waiting for you)</span>
                  </>
                )}
                {item.id === 'team' && activeTab !== 'team' && summary?.chatUnread > 0 && (
                  <>
                    <span
                      className="ml-1.5 inline-flex min-w-[1.25rem] justify-center rounded-full bg-ink-accent-400 px-1.5 py-0.5 text-xs font-semibold text-ink-950 tabular-nums"
                      aria-hidden="true"
                    >
                      {summary.chatUnread}
                    </span>
                    <span className="sr-only"> ({summary.chatUnread} unread{summary.chatMentions > 0 ? `, ${summary.chatMentions} mention you` : ''})</span>
                  </>
                )}
              </a>
            );
          })}
        </div>

        {/* User */}
        {user && (
          <div className="flex items-center gap-2 sm:gap-3 order-2 sm:order-3">
            {/* Staff have more tabs, so their name waits for a wider screen */}
            <span className={`${navItems.length > 3 ? 'hidden 2xl:block' : 'hidden md:block'} text-sm font-medium text-ink-50 truncate max-w-[160px]`}>
              {user.Name || 'Member'}
            </span>
            {user.IsDemo && (
              <span className="hidden sm:inline text-xs font-medium px-1.5 py-0.5 rounded bg-ink-accent-400 text-ink-950">
                Test account
              </span>
            )}

            {user.Avatar ? (
              <img
                src={user.Avatar}
                alt={`${user.Name || 'User'} profile picture`}
                width={32}
                height={32}
                className="w-8 h-8 rounded-full object-cover ring-2 ring-on-brand/25"
                loading="lazy"
              />
            ) : (
              <div
                className="w-8 h-8 rounded-full bg-ink-accent-400 flex items-center justify-center text-xs font-bold text-ink-950"
                aria-hidden="true"
              >
                {user.Name ? user.Name.charAt(0).toUpperCase() : <UserIcon className="w-4 h-4" aria-hidden="true" />}
              </div>
            )}

            <ThemeToggle onInk />

            <Button
              variant="onInk"
              size="sm"
              onClick={logout}
              icon={LogOut}
              aria-label="Sign out of Bharapar SETU"
            >
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        )}
      </div>
    </nav>
  );
}
