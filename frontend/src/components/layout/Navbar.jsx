// src/components/layout/Navbar.jsx — Top utility navigation bar
//
// Displays mobile menu trigger, brand on mobile, current workspace label on desktop,
// and right-aligned controls: Light/Dark ThemeToggle, NoticeBell, and AccountMenu.

import { useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { NoticeBell } from './NoticeBell';
import { AccountMenu } from './AccountMenu';
import { ThemeToggle } from '../common/ThemeToggle';
import { useReviewSummary } from '../../hooks/useReviewSummary';
import { TAB_PATHS } from '../../utils/routes';
import { fetchPrivacyRequests, newestReplyAt, lastSeenReplyAt } from '../../services/familyService';

const TAB_TITLES = {
  home: 'Dashboard',
  family: 'Family Hub',
  applications: 'Applications',
  review: 'Review Queue',
  families: 'Families',
  team: 'Team Chat',
  overview: 'Financial Overview',
  admin: 'Administration',
  account: 'Settings',
  privacy: 'Data & Privacy',
};

export function Navbar({ activeTab = 'home', onTabChange, refreshKey, onOpenMobileMenu, className = '' }) {
  const { user } = useAuth();
  const summary = useReviewSummary(user, refreshKey ?? activeTab);

  // A new reply from the office to a privacy request, not seen yet on this device
  const [newReply, setNewReply] = useState(false);
  const onPrivacy = refreshKey === TAB_PATHS.privacy;
  useEffect(() => {
    if (!user?.FamilyID || onPrivacy) { setNewReply(false); return undefined; }
    let live = true;
    fetchPrivacyRequests()
      .then((r) => { if (live) setNewReply(newestReplyAt(r.requests) > lastSeenReplyAt(user.MemberID)); })
      .catch(() => {});
    return () => { live = false; };
  }, [user?.FamilyID, user?.MemberID, activeTab, onPrivacy]);

  return (
    <header className={`sticky top-0 z-30 w-full ocean-topbar backdrop-blur border-b border-slate-800 ${className}`}>
      <div className="h-16 max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <Menu className="w-4 h-4" aria-hidden="true" />
          </button>

          {/* Brand shown on mobile where sidebar is hidden */}
          <a
            href={TAB_PATHS.home}
            onClick={(e) => {
              if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              onTabChange?.('home');
            }}
            className="lg:hidden flex items-center gap-2 min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <span className="w-7 h-7 rounded-full flex items-center justify-center overflow-hidden flex-shrink-0">
              <img src="/LOGO.png" alt="" width={28} height={28} className="w-full h-full object-contain" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            </span>
            <span className="font-semibold text-white text-sm whitespace-nowrap">
              Bharapar <span className="text-brand-400">SETU</span>
            </span>
          </a>

          {/* Current section label on desktop */}
          <div className="hidden lg:flex items-center gap-2.5 min-w-0">
            <span className="text-sm font-semibold text-white truncate">
              {TAB_TITLES[activeTab] || 'Bharapar SETU'}
            </span>
            {user?.FamilyID && (
              <span className="text-xs text-slate-500 font-mono hidden sm:inline">
                · {user.FamilyID}
              </span>
            )}
          </div>
        </div>

        {/* Right controls: ThemeToggle, NoticeBell, AccountMenu */}
        {user && (
          <div className="flex items-center gap-2 flex-shrink-0">
            <ThemeToggle />
            <NoticeBell refreshKey={refreshKey ?? activeTab} />
            <AccountMenu
              user={user}
              status={summary?.myStatus}
              newReply={newReply}
              settingsOpen={activeTab === 'account'}
              onAccount={() => onTabChange?.(newReply ? 'privacy' : 'account')}
            />
          </div>
        )}
      </div>
    </header>
  );
}
