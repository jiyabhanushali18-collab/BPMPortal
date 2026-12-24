import { useTr } from "../../i18n";
// src/components/layout/AuthLayout.jsx — The sign-in page: on a computer, a pale green panel with who the portal is for and how
// it works, and the sign-in card beside it; on a phone, the name, one line, then the card.

import { Header } from './Header';
import { Footer } from './Footer';
import { ThemeToggle } from '../common/ThemeToggle';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
function Brand({
  className = ''
}) {
  const tr = useTr();
  return <div className={`flex items-center gap-3 ${className}`}>
      <img src="/LOGO.png" alt="" width={36} height={36} className="w-9 h-9 rounded-full object-contain" onError={e => {
      e.currentTarget.style.display = 'none';
    }} />
      <span className="font-display text-lg font-medium">{tr("Bharapar SETU")}</span>
    </div>;
}
export function AuthLayout({
  children
}) {
  return <div className="min-h-screen bg-slate-950 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Stays in view beside a long card (the test accounts, in development) */}
      <div className="hidden lg:flex lg:sticky lg:top-0 lg:h-screen flex-col gap-10 overflow-y-auto ocean-sidebar text-on-brand px-12 xl:px-16 py-10">
        <Brand />
        <Header onInk className="my-auto" />
      </div>

      <div className="min-h-screen flex flex-col min-w-0">
        <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between lg:justify-end">
          <Brand className="lg:hidden text-white" />
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>

        <div className="flex-1 w-full max-w-md mx-auto px-4 sm:px-0 pt-6 pb-10 lg:py-10 flex flex-col lg:justify-center gap-8">
          <Header className="lg:hidden" />
          <main className="w-full animate-fade-in">
            {children}
          </main>
        </div>

        <div className="px-4 sm:px-6 lg:px-8 py-5 border-t border-slate-800">
          <Footer />
        </div>
      </div>
    </div>;
}
