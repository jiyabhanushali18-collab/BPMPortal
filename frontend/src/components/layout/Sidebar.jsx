import { i18nT, useTr } from "../../i18n";
// src/components/layout/Sidebar.jsx — The menu: pale green, with the page you are on as one solid block. Your name, role and
// family ID are at the foot, with Sign out.

import { LayoutDashboard, Users, UserPlus, FileText, ClipboardCheck, Building2, MessageSquare, BarChart3, ShieldCheck, PanelLeftClose, PanelLeftOpen, X, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { isStaffRole, isHelperRole, canOverviewRole, ROLE_LABELS } from '../../utils/roles';
import { useReviewSummary } from '../../hooks/useReviewSummary';
import { TAB_PATHS } from '../../utils/routes';
import { getInitials } from '../../utils/family';
const ICONS = {
  home: LayoutDashboard,
  family: Users,
  applications: FileText,
  review: ClipboardCheck,
  families: Building2,
  team: MessageSquare,
  overview: BarChart3,
  admin: ShieldCheck,
  helper: UserPlus
};
function NavCount({
  value,
  collapsed,
  active = false
}) {
  const tr = useTr();
  const text = value > 99 ? '99+' : value;
  if (collapsed) {
    return <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-ink-300 ring-2 ring-ink-900" aria-hidden="true" />;
  }
  return <span className={`ml-auto inline-flex min-w-5 justify-center rounded-full px-1.5 text-[11px] font-semibold leading-5 tabular-nums ${active ? 'bg-ink-500/20' : 'bg-on-brand/10 text-ink-100'}`} aria-hidden="true">
      {tr(text)}
    </span>;
}
export function Sidebar({
  activeTab = 'home',
  onTabChange,
  refreshKey,
  limited = false,
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile
}) {
  const tr = useTr();
  const navigate = useNavigate();
  const {
    user,
    logout
  } = useAuth();
  const summary = useReviewSummary(user, refreshKey ?? activeTab);
  const goTo = (e, id) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onTabChange?.(id);
    onCloseMobile?.();
  };
  const waitingTotal = summary?.waiting || 0;
  const familiesWaiting = summary?.householdsWaiting || 0;
  const portalItems = [{
    id: 'home',
    label: 'Dashboard'
  }, {
    id: 'family',
    label: 'Family Hub'
  }, {
    id: 'applications',
    label: 'Applications'
  },
  // A Registration helper's own list of the families they entered, open whatever family is on screen (spec §4.7)
  ...(isHelperRole(user?.Role) ? [{
    id: 'helper',
    label: 'Families you entered'
  }] : [])].filter(item => !limited || item.id === 'family' || item.id === 'helper');
  const officeItems = limited ? [] : [...(isStaffRole(user?.Role) ? [{
    id: 'review',
    label: 'Review'
  }] : []), ...(user?.Role === 'Verifier' || user?.Role === 'Admin' ? [{
    id: 'families',
    label: 'Families'
  }] : []), ...(isStaffRole(user?.Role) ? [{
    id: 'team',
    label: 'Team'
  }] : [])];
  const adminItems = limited ? [] : [...(canOverviewRole(user?.Role) ? [{
    id: 'overview',
    label: 'Overview'
  }] : []), ...(user?.Role === 'Admin' ? [{
    id: 'admin',
    label: 'Admin'
  }] : [])];
  const groups = [{
    title: 'Portal',
    items: portalItems
  }, ...(officeItems.length > 0 ? [{
    title: 'Operations',
    items: officeItems
  }] : []), ...(adminItems.length > 0 ? [{
    title: 'Governance',
    items: adminItems
  }] : [])];
  const countFor = (id, isCollapsed) => {
    if (id === 'review' && summary?.canDecide && waitingTotal > 0) {
      return <NavCount value={waitingTotal} collapsed={isCollapsed} active={activeTab === id} />;
    }
    if (id === 'families' && familiesWaiting > 0) {
      return <NavCount value={familiesWaiting} collapsed={isCollapsed} active={activeTab === id} />;
    }
    if (id === 'team' && activeTab !== 'team' && summary?.chatUnread > 0) {
      return <NavCount value={summary.chatUnread} collapsed={isCollapsed} active={activeTab === id} />;
    }
    return null;
  };
  const renderBody = (isCollapsed, isMobile = false) => <div className="flex flex-col h-full ocean-sidebar text-on-brand select-none border-r border-ink-900">
      {/* Brand header */}
      <div className={`h-14 mt-1 flex items-center ${isCollapsed ? 'justify-center px-2' : 'justify-between px-4'} flex-shrink-0`}>
        <a href={TAB_PATHS.home} onClick={e => goTo(e, 'home')} aria-label={i18nT("Bharapar SETU, go to dashboard")} className="flex items-center gap-2.5 min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-300">
          <span className="w-8 h-8 rounded-full bg-on-brand/10 p-0.5 flex items-center justify-center overflow-hidden flex-shrink-0 ring-1 ring-on-brand/20">
            <img src="/LOGO.png" alt="" width={32} height={32} className="w-full h-full object-contain" onError={e => {
            e.currentTarget.style.display = 'none';
          }} />
          </span>
          {!isCollapsed && <span className="truncate font-display text-lg font-medium text-on-brand">{i18nT("Bharapar SETU")}</span>}
        </a>

        {isMobile ? <button type="button" onClick={onCloseMobile} aria-label={i18nT("Close navigation menu")} className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-200 hover:text-on-brand hover:bg-on-brand/10 cursor-pointer">
            <X className="w-4 h-4" aria-hidden="true" />
          </button> : !isCollapsed && <button type="button" onClick={onToggleCollapse} aria-label={i18nT("Collapse sidebar")} title={i18nT("Collapse sidebar")} className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-200/80 hover:text-on-brand hover:bg-on-brand/10 transition-colors cursor-pointer">
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            </button>}
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 flex flex-col gap-6" aria-label={i18nT("Primary navigation")}>
        {groups.map(group => <div key={group.title}>
            {!isCollapsed && <p className="px-3 mb-1.5 text-xs text-ink-200/70">
                {tr(group.title)}
              </p>}
            <ul className="flex flex-col gap-0.5">
              {group.items.map(item => {
            const isActive = activeTab === item.id;
            const Icon = ICONS[item.id] || LayoutDashboard;
            return <li key={item.id}>
                    <a href={TAB_PATHS[item.id]} onClick={e => goTo(e, item.id)} aria-current={isActive ? 'page' : undefined} title={isCollapsed ? tr(item.label) : undefined} className={`relative group flex items-center ${isCollapsed ? 'justify-center px-0' : 'px-3'} h-10 lg:h-9 rounded-lg text-sm transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-300 ${isActive ? 'nav-active font-medium' : 'text-ink-100/80 hover:bg-on-brand/[0.07] hover:text-on-brand'}`}>
                      <Icon className="w-[18px] h-[18px] flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      {!isCollapsed && <span className="ml-3 truncate">{tr(item.label)}</span>}
                      {countFor(item.id, isCollapsed)}
                    </a>
                  </li>;
          })}
            </ul>
          </div>)}
      </nav>

      {/* Who is signed in */}
      {!isCollapsed && user && <div className="mx-3 mb-3 pt-3 border-t border-on-brand/10 flex items-center gap-2.5">
          <a href={TAB_PATHS.account} onClick={e => goTo(e, 'account')} title={i18nT("Settings")} className="min-w-0 flex-1 flex items-center gap-2.5 rounded-lg p-1.5 -ml-1.5 hover:bg-on-brand/[0.07] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-300">
            <span className="w-8 h-8 rounded-full bg-on-brand/10 text-ink-100 text-xs font-semibold inline-flex items-center justify-center flex-shrink-0" aria-hidden="true">{getInitials(user.Name || 'Member')}</span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] leading-5 font-medium text-on-brand">{user.Name}</span>
              <span className="block truncate text-xs text-ink-200/75">{tr(ROLE_LABELS[user.Role] || 'Family Portal')}</span>
              {user.FamilyID && <span className="block truncate font-mono text-[11px] leading-4 text-ink-200/75">{user.FamilyID}</span>}
            </span>
          </a>
          <button type="button" onClick={() => {
        logout();
        navigate('/', {
          replace: true
        });
      }} aria-label={i18nT("Sign out")} title={i18nT("Sign out")} className="w-9 h-9 flex-shrink-0 rounded-lg inline-flex items-center justify-center text-ink-200/80 hover:text-on-brand hover:bg-on-brand/[0.07] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-300">
            <LogOut className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>}

      {/* Expand button when collapsed on desktop */}
      {!isMobile && isCollapsed && <div className="p-2.5 border-t border-on-brand/10 flex justify-center">
          <button type="button" onClick={onToggleCollapse} aria-label={i18nT("Expand sidebar")} title={i18nT("Expand sidebar")} className="w-10 h-10 rounded-lg inline-flex items-center justify-center text-ink-200/80 hover:text-on-brand hover:bg-on-brand/10 transition-colors cursor-pointer">
            <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>}
    </div>;
  return <>
      {/* Desktop sidebar */}
      <aside className={`hidden lg:block flex-shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${collapsed ? 'w-[4.5rem]' : 'w-60'}`}>
        {renderBody(collapsed, false)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-ink-950/60 " onClick={onCloseMobile} aria-hidden="true" />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full shadow-raised">
            {renderBody(false, true)}
          </aside>
        </div>}
    </>;
}