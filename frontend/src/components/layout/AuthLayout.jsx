import { useTr } from "../../i18n";
// src/components/layout/AuthLayout.jsx — The sign-in page: on a computer, who the portal is for and how it works on the
// left, the sign-in card on the right; on a phone, the same in one column with the card first after the name.

import { Header } from './Header';
import { Footer } from './Footer';
import { ThemeToggle } from '../common/ThemeToggle';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
export function AuthLayout({
  children
}) {
  const tr = useTr();
  return <div className="min-h-screen flex flex-col bg-slate-950">
      <div className="w-full border-b border-slate-800 ocean-topbar backdrop-blur">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full overflow-hidden flex items-center justify-center bg-brand-950/60 p-0.5 ring-1 ring-brand-800/40">
              <img src="/LOGO.png" alt="" width={28} height={28} className="w-full h-full object-contain" onError={e => {
              e.currentTarget.style.display = 'none';
            }} />
            </span>
            <span className="text-sm font-semibold text-white">{tr("Bharapar")}{" "}<span className="text-brand-400">{tr("SETU")}</span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>
      </div>

      <div className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_26rem] gap-10 lg:gap-20 items-start">
        {/* On a computer the introduction stays in view beside a long card (the test accounts, in development) */}
        <Header className="lg:sticky lg:top-12" />
        <main className="w-full max-w-md mx-auto lg:mx-0 animate-fade-in">
          {children}
        </main>
      </div>

      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 border-t border-slate-800">
        <Footer />
      </div>
    </div>;
}