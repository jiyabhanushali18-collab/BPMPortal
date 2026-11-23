// src/components/layout/Header.jsx — The sign-in page's left side: the Mandal's emblem and name, what the portal does,
// and how it works in three steps. On a phone only the name and one line show, so the sign-in card comes quickly.

import { ServerStatusBadge } from '../common/ServerStatusBadge';

const STEPS = [
  ['Sign in with Google', 'No password to remember.'],
  ['Register your family once', 'Add everyone who lives in your home. The office checks it and may phone you.'],
  ['Apply for a student', 'Follow each application through Document check, Committee review, Financial approval and payment.'],
];

export function Header({ className = '' }) {
  return (
    <header className={`pt-4 ${className}`}>
      <div className="flex items-center gap-3">
        <span className="w-12 h-12 rounded-full overflow-hidden flex-shrink-0 flex items-center justify-center">
          <img
            src="/LOGO.png"
            alt="Shree Bharapar Pragati Mandal emblem"
            width={48}
            height={48}
            className="w-full h-full object-contain"
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        </span>
        <div>
          {/* h1 for the signed-out page */}
          <h1 className="text-xl font-semibold text-white">
            Bharapar <span className="text-accent-300">SETU</span>
          </h1>
          <p className="text-sm text-slate-500">Shree Bharapar Pragati Mandal (Regd.)</p>
        </div>
      </div>

      <p className="mt-6 lg:mt-10 text-2xl lg:text-[32px] lg:leading-10 font-semibold text-white max-w-xl text-balance">
        Education scholarships and interest-free loans for Bharapar families
      </p>
      <p className="mt-3 text-base text-slate-400 max-w-lg">
        Register your family once, apply for each student, and see where every application has reached.
      </p>

      <ol className="hidden lg:flex mt-10 flex-col gap-5 max-w-lg">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex gap-4">
            <span className="w-7 h-7 flex-shrink-0 rounded-full border border-slate-700 flex items-center justify-center text-xs font-medium text-slate-400 tabular-nums" aria-hidden="true">
              {i + 1}
            </span>
            <span>
              <span className="block text-sm font-medium text-slate-100">{title}</span>
              <span className="block mt-0.5 text-sm text-slate-400">{text}</span>
            </span>
          </li>
        ))}
      </ol>

      {/* Only shows when the server cannot be reached */}
      <ServerStatusBadge className="mt-6" />
    </header>
  );
}
