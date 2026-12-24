import { i18nT, useTr } from "../../i18n";
// src/components/layout/Header.jsx — The sign-in page's introduction: whose portal it is, what it does, and how it works in
// three steps. On a phone only the name and one line show, so the sign-in card comes quickly.

import { ServerStatusBadge } from '../common/ServerStatusBadge';
const STEPS = [['Sign in with Google', 'No password to remember.'], ['Register your family once', 'Add everyone who lives in your home. The office checks it and may phone you.'], ['Apply for a student', 'Follow each application through Document check, Committee review, Financial approval and payment.']];
export function Header({
  onInk = false,
  className = ''
}) {
  const tr = useTr();
  const quiet = onInk ? 'text-ink-200' : 'text-slate-400';
  return <header className={className}>
      <p className={`text-sm ${quiet}`}>{tr("Shree Bharapar Pragati Mandal (Regd.)")}</p>
      <h1 className={`mt-2 page-title max-w-xl ${onInk ? 'xl:text-4xl xl:leading-[46px] !text-on-brand' : ''}`}>{tr("Education scholarships and interest-free loans for Bharapar families")}{" "}</h1>
      <p className={`mt-3 text-[15px] leading-6 max-w-lg ${quiet}`}>{tr("Register your family once, apply for each student, and track every application from verification to disbursement.")}{" "}</p>

      {onInk && <ol className="mt-10 max-w-lg border-t border-on-brand/15 divide-y divide-on-brand/15">
          {STEPS.map(([title, text], i) => <li key={title} className="py-4 flex gap-5">
              <span className="w-4 flex-shrink-0 font-display text-lg leading-6 text-ink-300 tabular-nums" aria-hidden="true">{i + 1}</span>
              <span>
                <span className="block text-[15px] leading-6 font-medium text-on-brand">{i18nT(title)}</span>
                <span className={`block mt-0.5 text-sm ${quiet}`}>{i18nT(text)}</span>
              </span>
            </li>)}
        </ol>}

      {/* Only shows when the server cannot be reached */}
      <ServerStatusBadge className="mt-6" />
    </header>;
}
