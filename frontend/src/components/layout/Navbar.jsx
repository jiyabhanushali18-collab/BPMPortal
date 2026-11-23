// src/components/layout/Navbar.jsx — Main navigation
//
// Wide screens: one row with the name, the tabs and the account controls.
// Narrower screens: the name and account controls on top, and the tabs in one row below that can be swiped sideways.
// The words on the account buttons and the person's name show from 768 px, where they fit on one line with the bell.

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { ThemeToggle } from '../common/ThemeToggle';
import { NoticeBell } from './NoticeBell';
import { isStaffRole } from '../../utils/roles';
import { useReviewSummary } from '../../hooks/useReviewSummary';
import { TAB_PATHS } from '../../utils/routes';
import { fetchPrivacyRequests, newestReplyAt, lastSeenReplyAt } from '../../services/familyService';
import { LogOut, ShieldCheck, User as UserIcon } from 'lucide-react';

// A count on a tab; very large numbers are shortened so the tab keeps its size
function Count({ value, label }) {
  return (
    <>
      <span
        className="ml-1.5 inline-flex min-w-[1.25rem] justify-center rounded-full bg-ink-accent-400 px-1.5 py-px text-xs font-semibold leading-5 text-ink-950 tabular-nums"
        aria-hidden="true"
      >
        {value > 99 ? '99+' : value}
      </span>
      <span className="sr-only"> ({label})</span>
    </>
  );
}

// `limited`: the household is not accepted yet, so the family can only use the Family Hub
export function Navbar({ activeTab = 'home', onTabChange, refreshKey, limited = false, className = '' }) {
  const { user, logout } = useAuth();
  // How many applications are waiting for this reviewer; refreshed whenever they move between tabs
  const summary = useReviewSummary(user, refreshKey ?? activeTab);
  const rowRef = useRef(null);
  const activeRef = useRef(null);
  // More tabs off to the right (narrow screens): the row's edge fades to show it can be swiped
  const [moreRight, setMoreRight] = useState(false);

  // On a narrow screen the open tab may be off to the side: bring it into view
  // (only the tab row moves, never the page)
  useEffect(() => {
    const row = rowRef.current;
    const tab = activeRef.current;
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
    const left = tab.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + tab.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = Math.max(0, left - 16);
    }
  }, [activeTab]);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    const check = () => setMoreRight(row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
    check();
    row.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => { row.removeEventListener('scroll', check); window.removeEventListener('resize', check); };
  }, [user?.Role, limited]);

  // A tab is a real link, so it can be opened in a new tab; an ordinary click moves within the app
  const goTo = (e, id) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onTabChange?.(id);
  };

  // A new reply from the office to a privacy request, not seen yet on this device
  const [newReply, setNewReply] = useState(false);
  useEffect(() => {
    if (!user?.FamilyID || activeTab === 'privacy') { setNewReply(false); return undefined; }
    let live = true;
    fetchPrivacyRequests()
      .then((r) => { if (live) setNewReply(newestReplyAt(r.requests) > lastSeenReplyAt(user.MemberID)); })
      .catch(() => {});
    return () => { live = false; };
  }, [user?.FamilyID, user?.MemberID, activeTab]);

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

  const countFor = (id) => {
    if (id === 'review' && summary?.canDecide && waitingTotal > 0) {
      return <Count value={waitingTotal} label={`${waitingTotal} waiting for you`} />;
    }
    if (id === 'team' && activeTab !== 'team' && summary?.chatUnread > 0) {
      const mentions = summary.chatMentions > 0 ? `, ${summary.chatMentions} mention you` : '';
      return <Count value={summary.chatUnread} label={`${summary.chatUnread} unread${mentions}`} />;
    }
    return null;
  };

  return (
    <nav className={`w-full bg-ink-700 dark:bg-ink-900 border-b border-ink-accent-500/60 ${className}`} aria-label="Primary navigation">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-wrap xl:flex-nowrap items-center gap-x-4">
        {/* Name */}
        <a
          href={TAB_PATHS.home}
          onClick={(e) => goTo(e, 'home')}
          aria-label="Bharapar SETU, go to the dashboard"
          className="h-14 xl:h-16 flex items-center gap-2.5 flex-shrink-0 rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300"
        >
          {/* Left out on the narrowest phones, with the picture on the right, so the bar keeps to one line */}
          <span className="w-9 h-9 rounded-full bg-on-brand flex items-center justify-center overflow-hidden flex-shrink-0 max-[449px]:hidden">
            <img
              src="/LOGO.png"
              alt=""
              width={36}
              height={36}
              className="w-full h-full object-contain"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </span>
          <span className="font-bold font-display text-on-brand text-lg tracking-tight whitespace-nowrap">
            Bharapar <span className="text-ink-accent-400">SETU</span>
          </span>
        </a>

        {/* Tabs: their own row below xl (swiped sideways if they do not fit), in the middle from xl up */}
        <ul
          ref={rowRef}
          className={`order-3 xl:order-2 w-full xl:w-auto xl:flex-1 min-w-0 flex items-center gap-1 overflow-x-auto scrollbar-none pb-2 xl:pb-0 ${moreRight ? 'fade-right' : ''}`}
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <li key={item.id} className="relative flex-shrink-0">
                <a
                  ref={isActive ? activeRef : undefined}
                  href={TAB_PATHS[item.id]}
                  onClick={(e) => goTo(e, item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`inline-flex items-center h-9 px-2.5 sm:px-3 rounded-lg text-sm font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink-accent-300
                    ${isActive ? 'bg-on-brand/15 text-on-brand' : 'text-ink-100 hover:text-on-brand hover:bg-on-brand/10'}`}
                >
                  {item.label}
                  {countFor(item.id)}
                </a>
              </li>
            );
          })}
        </ul>

        {/* Account */}
        {user && (
          <div className="order-2 xl:order-3 ml-auto h-14 xl:h-16 flex items-center gap-2 flex-shrink-0">
            {user.IsDemo && (
              <span className="hidden md:inline text-xs font-medium px-1.5 py-0.5 rounded bg-ink-accent-400 text-ink-950">
                Test account
              </span>
            )}
            {/* The picture is left out on the narrowest phones, so the bar keeps to one line */}
            <span className="flex items-center gap-2 max-[449px]:[&>img]:hidden max-[449px]:[&>span[aria-hidden]]:hidden" title={user.Name || 'Member'}>
              {user.Avatar ? (
                <img
                  src={user.Avatar}
                  alt=""
                  width={32}
                  height={32}
                  className="w-8 h-8 rounded-full object-cover ring-2 ring-on-brand/25"
                  loading="lazy"
                />
              ) : (
                <span className="w-8 h-8 rounded-full bg-ink-accent-400 flex items-center justify-center text-xs font-bold text-ink-950" aria-hidden="true">
                  {user.Name ? user.Name.charAt(0).toUpperCase() : <UserIcon className="w-4 h-4" />}
                </span>
              )}
              {/* The name shows when there is room for it; screen readers always get it */}
              <span className="sr-only md:not-sr-only xl:sr-only text-sm font-medium text-ink-50 truncate max-w-[10rem]">
                {user.Name || 'Member'}
              </span>
            </span>

            {!limited && <NoticeBell refreshKey={refreshKey ?? activeTab} />}

            <ThemeToggle onInk />

            <a
              href={TAB_PATHS.privacy}
              onClick={(e) => goTo(e, 'privacy')}
              aria-current={activeTab === 'privacy' ? 'page' : undefined}
              aria-label={newReply ? 'Your data and privacy, the office has replied' : 'Your data and privacy'}
              title="Your data and privacy"
              className={`relative inline-flex items-center justify-center gap-1.5 h-9 w-9 md:w-auto md:px-3 xl:w-9 xl:px-0 rounded-xl text-sm font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300
                ${activeTab === 'privacy' ? 'bg-on-brand/15 text-on-brand' : 'text-ink-100 hover:text-on-brand hover:bg-on-brand/10'}`}
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span className="hidden md:inline xl:hidden" aria-hidden="true">Your data</span>
              {newReply && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-ink-accent-400 ring-2 ring-ink-700 dark:ring-ink-900" aria-hidden="true" />}
            </a>

            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              title="Sign out"
              className="inline-flex items-center justify-center gap-1.5 h-9 w-9 md:w-auto md:px-3 xl:w-9 xl:px-0 rounded-xl text-sm font-medium text-ink-100 hover:text-on-brand hover:bg-on-brand/10 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span className="hidden md:inline xl:hidden" aria-hidden="true">Sign out</span>
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}
