// src/components/layout/Header.jsx

import { ServerStatusBadge } from '../common/ServerStatusBadge';

export function Header({ className = '' }) {
  return (
    <header className={`flex flex-col items-center text-center ${className}`}>
      {/* Brand Logo Avatar */}
      <div className="relative mb-4 group">
        <div className="absolute -inset-1.5 bg-gradient-to-r from-brand-500 via-sky-400 to-amber-500 rounded-full blur-md opacity-40 group-hover:opacity-75 transition duration-500"></div>
        <div className="relative w-24 h-24 rounded-full overflow-hidden border-2 border-brand-400/50 bg-slate-900 shadow-glow flex items-center justify-center p-1">
          <img
            src="/LOGO.png"
            alt="Shree Bharapar Pragati Mandal Logo"
            className="w-full h-full object-contain"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
              e.currentTarget.nextElementSibling.style.display = 'flex';
            }}
          />
          <div className="hidden w-full h-full rounded-full bg-brand-800 items-center justify-center text-2xl font-bold font-display text-white">
            BPM
          </div>
        </div>
      </div>

      {/* Brand Title */}
      <h1 className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight text-white mb-1.5">
        Bharapar <span className="text-gradient-brand">SETU</span>
      </h1>
      <p className="text-xs sm:text-sm font-medium text-slate-300 tracking-wide uppercase">
        Services for Education, Tracking & Upliftment
      </p>
      <p className="text-xs text-slate-400 mt-1">
        Shree Bharapar Pragati Mandal (Regd.)
      </p>

      {/* Server Connectivity Indicator */}
      <div className="mt-3.5">
        <ServerStatusBadge />
      </div>
    </header>
  );
}
