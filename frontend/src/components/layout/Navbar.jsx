// src/components/layout/Navbar.jsx — Main Navigation Header

import { useAuth } from '../../hooks/useAuth';
import { Button } from '../common/Button';
import { ThemeToggle } from '../common/ThemeToggle';
import {
  LogOut,
  User as UserIcon,
} from 'lucide-react';

export function Navbar({ activeTab = 'home', onTabChange, className = '' }) {
  const { user, logout } = useAuth();

  const navItems = [
    { id: 'home',         label: 'Dashboard' },
    { id: 'family',       label: 'Family Hub' },
    { id: 'applications', label: 'Applications' },
  ];

  return (
    <nav
      className={`w-full bg-ink-700 dark:bg-ink-900 border-b border-ink-accent-500/60 ${className}`}
      aria-label="Primary navigation"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-auto sm:h-16 py-3 sm:py-0 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {/* Brand */}
        <button
          onClick={() => onTabChange && onTabChange('home')}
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
        </button>

        {/* Navigation links */}
        <div
          className="flex items-center gap-1 order-3 sm:order-2 w-full sm:w-auto sm:flex-1 sm:ml-4"
          role="list"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                role="listitem"
                onClick={() => onTabChange && onTabChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-150 cursor-pointer
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-accent-300
                  ${isActive
                    ? 'bg-on-brand/15 text-on-brand'
                    : 'text-ink-100 hover:text-on-brand hover:bg-on-brand/10'
                  }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* User */}
        {user && (
          <div className="flex items-center gap-2 sm:gap-3 order-2 sm:order-3">
            <span className="hidden md:block text-sm font-medium text-ink-50 truncate max-w-[160px]">
              {user.Name || 'Member'}
            </span>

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
