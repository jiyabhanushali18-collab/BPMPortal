import { useTr } from "../../i18n";
// src/components/layout/Header.jsx — The sign-in page's introduction: the Mandal's logo, the portal's name, what SETU
// stands for, and one line on what the portal is for, centred under the logo (owner, 25 Dec 2026). On a computer it fills
// the green panel; on a phone it is smaller and sits above the sign-in card.

import { ServerStatusBadge } from '../common/ServerStatusBadge';

// The name's four letters (owner, 25 Dec 2026). A name, so the same in every language.
const SETU = [['S', 'Seva'], ['E', 'Education'], ['T', 'Transformation'], ['U', 'Unnati']];

export function Header({
  onInk = false,
  className = ''
}) {
  const tr = useTr();
  // On the green panel the text follows the panel; elsewhere it follows the page
  const strong = onInk ? 'text-on-brand' : 'text-white';
  const quiet = onInk ? 'text-ink-200' : 'text-slate-400';
  const rule = onInk ? 'border-on-brand/20' : 'border-slate-800';
  const logo = <img src="/logo-320.webp" alt={tr("Shree Bharapar Pragati Mandal logo")} width={160} height={160} className={`mx-auto flex-shrink-0 rounded-full ${onInk ? 'w-36 h-36 xl:w-40 xl:h-40 2xl:w-48 2xl:h-48' : 'w-20 h-20'}`} onError={e => {
    e.currentTarget.style.display = 'none';
  }} />;
  const name = <>
      <h1 className={`font-display tracking-tight ${strong} ${onInk ? 'mt-7 text-[48px] leading-[52px] xl:text-[60px] xl:leading-[64px] 2xl:text-[72px] 2xl:leading-[76px]' : 'mt-3 text-[30px] leading-9 min-[360px]:text-[34px] min-[360px]:leading-[40px]'}`}>
        Bharapar <span className="text-brand-300">SETU</span>
      </h1>
      <p className={`mt-1.5 text-sm ${onInk ? '2xl:text-base' : ''} ${quiet}`}>{tr("Shree Bharapar Pragati Mandal (Regd.)")}</p>
    </>;
  return <header className={`text-center ${className}`}>
      {logo}{name}

      {/* On the panel, each letter above its word; on a phone, one line with the letters marked */}
      {onInk ? <dl aria-label={tr("What SETU stands for")} className={`mt-9 mx-auto grid grid-cols-2 xl:grid-cols-4 gap-x-4 gap-y-5 border-t pt-5 max-w-lg 2xl:max-w-xl ${rule}`}>
          {SETU.map(([letter, word]) => <div key={letter} className="min-w-0">
              <dt className="font-display text-[30px] leading-8 2xl:text-[36px] 2xl:leading-10 text-brand-300">{letter}</dt>
              <dd className={`mt-1 text-sm 2xl:text-base font-medium ${strong}`}>{word}</dd>
            </div>)}
        </dl> : <p aria-label={`${tr("What SETU stands for")}: ${SETU.map(([, word]) => word).join(', ')}`} className={`mt-5 border-t pt-4 text-[15px] leading-6 ${strong} ${rule}`}>
          {SETU.map(([letter, word], i) => <span key={letter} aria-hidden="true">{i > 0 && <span className={quiet}> · </span>}<span className="whitespace-nowrap"><span className="font-display text-lg font-semibold text-brand-300">{letter}</span>{word.slice(1)}</span></span>)}
        </p>}

      <p className={`mx-auto max-w-md text-[15px] leading-6 ${quiet} ${onInk ? 'mt-9 2xl:max-w-lg 2xl:text-[17px] 2xl:leading-7' : 'mt-4'}`}>{tr("Education scholarships and interest-free loans for Bharapar families. Register your family once, then apply for each student and follow every step.")}</p>

      {/* Only shows when the server cannot be reached */}
      <ServerStatusBadge className="mt-6" />
    </header>;
}
