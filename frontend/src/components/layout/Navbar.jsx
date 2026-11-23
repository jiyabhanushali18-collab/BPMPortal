// src/components/layout/Navbar.jsx — Main navigation
//
// Wide screens: one row with the name, the tabs and the account controls.
// Narrower screens: the name and account controls on top, and the tabs in one row below that can be swiped sideways.
// On the right only two controls: the bell, and the person's own menu (their data, light or dark mode, signing out).

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { NoticeBell } from './NoticeBell';
import { AccountMenu } from './AccountMenu';
import { isStaffRole } from '../../utils/roles';
import { useReviewSummary } from '../../hooks/useReviewSummary';
import { TAB_PATHS } from '../../utils/routes';
import { fetchPrivacyRequests, newestReplyAt, lastSeenReplyAt } from '../../services/familyService';

// A count on a tab, kept quiet so the saffron line under the open tab stays the one strong mark; very large numbers are
// shortened so the tab keeps its size
function Count({ value, label }) {
  return (
    <>
      <span
        className="ml-2 inline-flex min-w-[1.25rem] justify-center rounded-full bg-on-brand/15 px-1.5 py-px text-xs font-semibold leading-5 text-on-brand tabular-nums"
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
  const { user } = useAuth();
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
  const onPrivacy = refreshKey === TAB_PATHS.privacy; // Settings, Privacy: the replies are on screen
  useEffect(() => {
    if (!user?.FamilyID || onPrivacy) { setNewReply(false); return undefined; }
    let live = true;
    fetchPrivacyRequests()
      .then((r) => { if (live) setNewReply(newestReplyAt(r.requests) > lastSeenReplyAt(user.MemberID)); })
      .catch(() => {});
    return () => { live = false; };
  }, [user?.FamilyID, user?.MemberID, activeTab, onPrivacy]);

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
    <nav className={`w-full bg-ink-700 dark:bg-ink-900 border-b border-on-brand/10 ${className}`} aria-label="Primary navigation">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-wrap xl:flex-nowrap items-center gap-x-6">
        {/* Name */}
        <a
          href={TAB_PATHS.home}
          onClick={(e) => goTo(e, 'home')}
          aria-label="Bharapar SETU, go to the dashboard"
          className="h-14 xl:h-16 flex items-center gap-2.5 flex-shrink-0 rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300"
        >
          <span className="w-9 h-9 rounded-full bg-on-brand flex items-center justify-center overflow-hidden flex-shrink-0">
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

        {/* Tabs: their own row below xl, flush with the bar's bottom edge (swiped sideways if they do not fit), in the
            middle from xl up. The open tab has a saffron line on the bottom edge. */}
        <ul
          ref={rowRef}
          className={`order-3 xl:order-2 w-full xl:w-auto xl:flex-1 min-w-0 flex items-stretch -mx-3 xl:mx-0 overflow-x-auto scrollbar-none ${moreRight ? 'fade-right' : ''}`}
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <li key={item.id} className="relative flex-shrink-0 flex">
                <a
                  ref={isActive ? activeRef : undefined}
                  href={TAB_PATHS[item.id]}
                  onClick={(e) => goTo(e, item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative inline-flex items-center h-11 xl:h-16 px-3 text-sm whitespace-nowrap transition-colors duration-150 cursor-pointer
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink-accent-300
                    ${isActive ? 'font-semibold text-on-brand' : 'font-medium text-ink-200 hover:text-on-brand'}`}
                >
                  {item.label}
                  {countFor(item.id)}
                  {isActive && <span className="absolute inset-x-3 bottom-0 h-[3px] rounded-t-full bg-ink-accent-400" aria-hidden="true" />}
                </a>
              </li>
            );
          })}
        </ul>

        {/* The two controls on the right: updates, and the person's own menu */}
        {user && (
          <div className="order-2 xl:order-3 ml-auto h-14 xl:h-16 flex items-center gap-1.5 flex-shrink-0">
            {!limited && <NoticeBell refreshKey={refreshKey ?? activeTab} />}
            <AccountMenu
              user={user}
              newReply={newReply}
              settingsOpen={activeTab === 'account'}
              // A new reply from the office opens Settings straight at Privacy, where the reply is
              onAccount={() => onTabChange?.(newReply ? 'privacy' : 'account')}
            />
          </div>
        )}
      </div>
    </nav>
  );
}
