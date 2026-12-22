// src/components/layout/Sidebar.jsx — Premium Navy Corporate Sidebar

import {
  LayoutDashboard,
  Users,
  FileText,
  ClipboardCheck,
  Building2,
  MessageSquare,
  BarChart3,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { isStaffRole, canOverviewRole, ROLE_LABELS } from '../../utils/roles';
import { useReviewSummary } from '../../hooks/useReviewSummary';
import { TAB_PATHS } from '../../utils/routes';

const ICONS = {
  home: LayoutDashboard,
  family: Users,
  applications: FileText,
  review: ClipboardCheck,
  families: Building2,
  team: MessageSquare,
  overview: BarChart3,
  admin: ShieldCheck,
};

function NavCount({ value, collapsed }) {
  const text = value > 99 ? '99+' : value;
  if (collapsed) {
    return (
      <span
        className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-ink-300 ring-2 ring-ink-900"
        aria-hidden="true"
      />
    );
  }
  return (
    <span
      className="ml-auto inline-flex min-w-5 justify-center rounded-full bg-on-brand/15 px-1.5 text-[11px] font-semibold leading-5 text-on-brand tabular-nums"
      aria-hidden="true"
    >
      {text}
    </span>
  );
}

export function Sidebar({
  activeTab = 'home',
  onTabChange,
  refreshKey,
  limited = false,
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
}) {
  const { user } = useAuth();
  const summary = useReviewSummary(user, refreshKey ?? activeTab);

  const goTo = (e, id) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onTabChange?.(id);
    onCloseMobile?.();
  };

  const waitingTotal = summary?.waiting || 0;
  const familiesWaiting = summary?.householdsWaiting || 0;

  const portalItems = [
    { id: 'home', label: 'Dashboard' },
    { id: 'family', label: 'Family Hub' },
    { id: 'applications', label: 'Applications' },
  ].filter((item) => !limited || item.id === 'family');

  const officeItems = limited
    ? []
    : [
        ...(isStaffRole(user?.Role) ? [{ id: 'review', label: 'Review' }] : []),
        ...(user?.Role === 'Verifier' || user?.Role === 'Admin' ? [{ id: 'families', label: 'Families' }] : []),
        ...(isStaffRole(user?.Role) ? [{ id: 'team', label: 'Team' }] : []),
      ];

  const adminItems = limited
    ? []
    : [
        ...(canOverviewRole(user?.Role) ? [{ id: 'overview', label: 'Overview' }] : []),
        ...(user?.Role === 'Admin' ? [{ id: 'admin', label: 'Admin' }] : []),
      ];

  const groups = [
    { title: 'Portal', items: portalItems },
    ...(officeItems.length > 0 ? [{ title: 'Operations', items: officeItems }] : []),
    ...(adminItems.length > 0 ? [{ title: 'Governance', items: adminItems }] : []),
  ];

  const countFor = (id, isCollapsed) => {
    if (id === 'review' && summary?.canDecide && waitingTotal > 0) {
      return <NavCount value={waitingTotal} collapsed={isCollapsed} />;
    }
    if (id === 'families' && familiesWaiting > 0) {
      return <NavCount value={familiesWaiting} collapsed={isCollapsed} />;
    }
    if (id === 'team' && activeTab !== 'team' && summary?.chatUnread > 0) {
      return <NavCount value={summary.chatUnread} collapsed={isCollapsed} />;
    }
    return null;
  };

  const renderBody = (isCollapsed, isMobile = false) => (
    <div className="flex flex-col h-full ocean-sidebar text-on-brand select-none border-r border-on-brand/10">
      {/* Brand header */}
      <div className={`h-16 flex items-center ${isCollapsed ? 'justify-center px-2' : 'justify-between px-4'} border-b border-on-brand/10 flex-shrink-0`}>
        <a
          href={TAB_PATHS.home}
          onClick={(e) => goTo(e, 'home')}
          aria-label="Bharapar SETU, go to dashboard"
          className="flex items-center gap-2.5 min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-300"
        >
          <span className="w-8 h-8 rounded-full bg-on-brand/10 p-0.5 flex items-center justify-center overflow-hidden flex-shrink-0 ring-1 ring-on-brand/20">
            <img
              src="/LOGO.png"
              alt=""
              width={32}
              height={32}
              className="w-full h-full object-contain"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </span>
          {!isCollapsed && (
            <span className="truncate">
              <span className="block font-semibold text-on-brand text-sm leading-tight">
                Bharapar <span className="text-ink-300">SETU</span>
              </span>
              <span className="block text-[11px] text-ink-200/75 truncate">
                {ROLE_LABELS[user?.Role] || 'Family Portal'}
              </span>
            </span>
          )}
        </a>

        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-200 hover:text-on-brand hover:bg-on-brand/10 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          !isCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-200/80 hover:text-on-brand hover:bg-on-brand/10 transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            </button>
          )
        )}
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 flex flex-col gap-5" aria-label="Primary navigation">
        {groups.map((group) => (
          <div key={group.title}>
            {!isCollapsed && (
              <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-200/60">
                {group.title}
              </p>
            )}
            <ul className="flex flex-col gap-1">
              {group.items.map((item) => {
                const isActive = activeTab === item.id;
                const Icon = ICONS[item.id] || LayoutDashboard;
                return (
                  <li key={item.id}>
                    <a
                      href={TAB_PATHS[item.id]}
                      onClick={(e) => goTo(e, item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      title={isCollapsed ? item.label : undefined}
                      className={`relative group flex items-center ${isCollapsed ? 'justify-center px-0' : 'px-3'} h-10 rounded-lg text-sm font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-300 ${
                        isActive
                          ? 'bg-ink-600 text-on-brand shadow-sm'
                          : 'text-ink-100/80 hover:bg-on-brand/10 hover:text-on-brand'
                      }`}
                    >
                      {isActive && !isCollapsed && (
                        <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-ink-300" aria-hidden="true" />
                      )}
                      <Icon className="w-[18px] h-[18px] flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      {!isCollapsed && <span className="ml-3 truncate">{item.label}</span>}
                      {countFor(item.id, isCollapsed)}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Expand button when collapsed on desktop */}
      {!isMobile && isCollapsed && (
        <div className="p-2.5 border-t border-on-brand/10 flex justify-center">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="w-10 h-10 rounded-lg inline-flex items-center justify-center text-ink-200/80 hover:text-on-brand hover:bg-on-brand/10 transition-colors cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:block flex-shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${
          collapsed ? 'w-[4.5rem]' : 'w-60'
        }`}
      >
        {renderBody(collapsed, false)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-ink-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full shadow-raised">
            {renderBody(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
