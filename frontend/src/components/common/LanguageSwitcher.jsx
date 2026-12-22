// src/components/common/LanguageSwitcher.jsx — The language selector in the top bar.
//
// Shows the language in use (English or ગુજરાતી) with its flag. Opening it
// lists both languages; choosing one switches the whole portal at once and the
// choice is remembered on this device. Works with a mouse, touch and keyboard,
// and follows the same Ocean Blue colours in light and dark mode.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe, ChevronDown, Check } from 'lucide-react';
import { LANGUAGES, changeLanguage } from '../../i18n';

export function LanguageSwitcher({ onInk = false, className = '' }) {
  const { t: tr, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const current = i18n.language === 'gu' ? 'gu' : 'en';
  const active = LANGUAGES.find((l) => l.code === current) || LANGUAGES[0];
  const label = tr('Language');

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) close(false); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, close]);

  const pick = (code) => {
    changeLanguage(code);
    close();
  };

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="language-menu"
        aria-label={`${label}: ${active.name}`}
        title={label}
        className={`inline-flex items-center gap-1.5 h-9 pl-2.5 pr-2 rounded-lg border text-sm transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 ${
          onInk
            ? 'border-on-brand/20 bg-on-brand/10 text-ink-100 hover:bg-on-brand/20 hover:text-on-brand focus-visible:ring-ink-300'
            : 'border-slate-800 bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 hover:border-slate-700 focus-visible:ring-brand-400'
        }`}
      >
        <Globe className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline whitespace-nowrap text-[13px] font-medium leading-none">
          <span aria-hidden="true" className="mr-1">{active.flag}</span>
          {active.name}
        </span>
        <span className="sm:hidden text-[13px] font-medium leading-none" aria-hidden="true">{active.code === 'gu' ? 'ગુ' : 'EN'}</span>
        <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} strokeWidth={1.75} aria-hidden="true" />
      </button>

      {open && (
        <ul
          id="language-menu"
          role="listbox"
          aria-label={label}
          className="absolute right-0 top-full mt-2 w-48 max-w-[calc(100vw-1rem)] rounded-xl border border-slate-700 bg-slate-900 shadow-raised z-50 overflow-hidden animate-fade-in py-1"
        >
          {LANGUAGES.map((lang) => {
            const isCurrent = lang.code === current;
            return (
              <li key={lang.code} role="option" aria-selected={isCurrent}>
                <button
                  type="button"
                  onClick={() => pick(lang.code)}
                  lang={lang.code}
                  className={`w-full min-h-10 px-3 flex items-center gap-2.5 text-left text-sm cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400 ${
                    isCurrent ? 'bg-slate-800/70 text-white font-medium' : 'text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <span aria-hidden="true" className="text-base leading-none">{lang.flag}</span>
                  <span className="flex-1">{lang.name}</span>
                  {isCurrent && <Check className="w-4 h-4 text-brand-300 flex-shrink-0" strokeWidth={2.25} aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
