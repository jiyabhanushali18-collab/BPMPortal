import { useTr } from "../../i18n";
// src/components/layout/Navbar.jsx — Top utility navigation bar
//
// On a phone: the menu button and the portal's name. On a computer: whose portal it is and where you are in it.
// On the right: language, light or dark mode, updates and your account.

import { useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { NoticeBell } from './NoticeBell';
import { AccountMenu } from './AccountMenu';
import { ThemeToggle } from '../common/ThemeToggle';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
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
  privacy: 'Data & Privacy'
};
export function Navbar({
  activeTab = 'home',
  onTabChange,
  refreshKey,
  onOpenMobileMenu,
  className = ''
}) {
  const tr = useTr();
  const {
    user
  } = useAuth();
  const summary = useReviewSummary(user, refreshKey ?? activeTab);

  // A new reply from the office to a privacy request, not seen yet on this device
  const [newReply, setNewReply] = useState(false);
  const onPrivacy = refreshKey === TAB_PATHS.privacy;
  useEffect(() => {
    if (!user?.FamilyID || onPrivacy) {
      setNewReply(false);
      return undefined;
    }
    let live = true;
    fetchPrivacyRequests().then(r => {
      if (live) setNewReply(newestReplyAt(r.requests) > lastSeenReplyAt(user.MemberID));
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [user?.FamilyID, user?.MemberID, activeTab, onPrivacy]);
  return <header className={`sticky top-0 z-30 w-full ocean-topbar backdrop-blur border-b border-slate-800 ${className}`}>
      <div className="h-14 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-1 sm:gap-3">
        <div className="flex items-center gap-1 sm:gap-3 min-w-0">
          <button type="button" onClick={onOpenMobileMenu} aria-label={tr("Open navigation menu")} className="lg:hidden inline-flex items-center justify-center -ml-2 w-10 h-10 flex-shrink-0 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
            <Menu className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </button>

          {/* Brand shown on mobile where sidebar is hidden */}
          <a href={TAB_PATHS.home} onClick={e => {
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          onTabChange?.('home');
        }} className="lg:hidden flex items-center gap-2 min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
            <span className="w-7 h-7 rounded-full hidden min-[380px]:flex items-center justify-center overflow-hidden flex-shrink-0">
              <img src="/LOGO.png" alt="" width={28} height={28} className="w-full h-full object-contain" onError={e => {
              e.currentTarget.style.display = 'none';
            }} />
            </span>
            <span className="font-display font-medium text-white text-sm min-[380px]:text-[15px] sm:text-base whitespace-nowrap truncate">{tr("Bharapar SETU")}</span>
          </a>

          {/* Current section label on desktop */}
          <div className="hidden lg:flex items-center gap-2 min-w-0 text-[13px]">
            <span className="text-slate-500 truncate">{tr("Shree Bharapar Pragati Mandal")}</span>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <span className="font-medium text-slate-100 truncate">{TAB_TITLES[activeTab] ? tr(TAB_TITLES[activeTab]) : tr("Bharapar SETU")}</span>
          </div>
        </div>

        {/* Right controls: ThemeToggle, NoticeBell, AccountMenu */}
        {user && <div className="flex items-center sm:gap-1 flex-shrink-0">
            <LanguageSwitcher />
            <ThemeToggle className="!w-8 sm:!w-9" />
            <NoticeBell refreshKey={refreshKey ?? activeTab} />
            <AccountMenu user={user} status={summary?.myStatus} newReply={newReply} settingsOpen={activeTab === 'account'} onAccount={() => onTabChange?.(newReply ? 'privacy' : 'account')} />
          </div>}
      </div>
    </header>;
}