// src/components/layout/Header.jsx

import { ServerStatusBadge } from '../common/ServerStatusBadge';

export function Header({ className = '' }) {
  return (
    <header className={`flex flex-col items-center text-center ${className}`}>
      {/* Brand Logo Avatar */}
      <div className="relative mb-4 group">
        <div className="relative w-24 h-24 rounded-full overflow-hidden ring-1 ring-on-brand/20 bg-on-brand shadow-raised flex items-center justify-center p-1">
          <img
            src="/LOGO.png"
            alt="Shree Bharapar Pragati Mandal Logo"
            width={88}
            height={88}
            className="w-full h-full object-contain"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
              e.currentTarget.nextElementSibling.style.display = 'flex';
            }}
          />
          {/* Fallback when logo fails to load */}
          <div
            className="hidden w-full h-full rounded-full bg-brand-600 items-center justify-center text-2xl font-bold font-display text-on-brand"
            aria-hidden="true"
          >
            BPM
          </div>
        </div>
      </div>

      {/* Brand Title — h1 for the unauthenticated (login) page */}
      <h1 className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight text-on-brand mb-1.5 text-balance">
        Bharapar <span className="text-ink-accent-400">SETU</span>
      </h1>
      <p className="text-xs sm:text-sm font-medium text-ink-100 tracking-wide uppercase">
        Services for Education, Tracking &amp; Upliftment
      </p>
      <p className="text-xs text-ink-200 mt-1">
        Shree Bharapar Pragati Mandal (Regd.)
      </p>

      {/* Server Connectivity Indicator */}
      <div className="mt-3.5">
        <ServerStatusBadge onInk />
      </div>
    </header>
  );
}
