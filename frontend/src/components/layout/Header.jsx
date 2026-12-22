import { i18nT, useTr } from "../../i18n";
// src/components/layout/Header.jsx — The sign-in page's left side: the Mandal's emblem and name, what the portal does,
// and how it works in three steps. On a phone only the name and one line show, so the sign-in card comes quickly.

import { ServerStatusBadge } from '../common/ServerStatusBadge';
const STEPS = [['Sign in with Google', 'No password to remember.'], ['Register your family once', 'Add everyone who lives in your home. The office checks it and may phone you.'], ['Apply for a student', 'Follow each application through Document check, Committee review, Financial approval and payment.']];
export function Header({
  className = ''
}) {
  const tr = useTr();
  return <header className={`pt-2 ${className}`}>
      <div className="inline-flex items-center gap-2 rounded-full border border-brand-800/40 bg-brand-950/60 px-3 py-1 text-xs font-medium text-brand-300">
        <span>{tr("Shree Bharapar Pragati Mandal (Regd.)")}</span>
      </div>

      <h1 className="mt-5 text-2xl lg:text-[34px] lg:leading-[42px] font-semibold text-white max-w-xl tracking-tight text-balance">{tr("Education scholarships and interest-free loans for Bharapar families")}{" "}</h1>
      <p className="mt-3 text-base text-slate-400 max-w-lg">{tr("Register your family once, apply for each student, and track every application from verification to disbursement.")}{" "}</p>

      <ol className="hidden lg:flex mt-8 flex-col gap-4 max-w-lg">
        {STEPS.map(([title, text], i) => <li key={title} className="flex gap-3.5 items-start rounded-xl glass-panel p-4">
            <span className="w-7 h-7 flex-shrink-0 rounded-full bg-brand-950/80 border border-brand-800/50 flex items-center justify-center text-xs font-semibold text-brand-300 tabular-nums" aria-hidden="true">
              {i + 1}
            </span>
            <span>
              <span className="block text-sm font-semibold text-white">{i18nT(title)}</span>
              <span className="block mt-0.5 text-sm text-slate-400">{i18nT(text)}</span>
            </span>
          </li>)}
      </ol>

      {/* Only shows when the server cannot be reached */}
      <ServerStatusBadge className="mt-6" />
    </header>;
}