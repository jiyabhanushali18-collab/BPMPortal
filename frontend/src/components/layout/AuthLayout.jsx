// src/components/layout/AuthLayout.jsx — The sign-in page: on a computer, the green panel with the Mandal's logo, the
// portal's name and what SETU stands for, and the sign-in card beside it; on a phone, the same introduction, smaller,
// then the card.

import { Header } from './Header';
import { Footer } from './Footer';
import { ThemeToggle } from '../common/ThemeToggle';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
export function AuthLayout({
  children
}) {
  return <div className="min-h-screen bg-slate-950 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Stays in view beside a long card (the test accounts, in development) */}
      <div className="hidden lg:flex lg:sticky lg:top-0 lg:h-screen flex-col overflow-y-auto ocean-sidebar px-10 xl:px-16 2xl:px-24 py-12">
        <Header onInk className="my-auto" />
      </div>

      <div className="min-h-screen flex flex-col min-w-0">
        <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-end">
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>

        <div className="flex-1 w-full max-w-md mx-auto px-4 sm:px-0 pb-10 lg:py-10 flex flex-col lg:justify-center gap-8">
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
