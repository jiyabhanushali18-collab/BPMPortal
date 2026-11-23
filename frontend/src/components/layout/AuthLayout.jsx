// src/components/layout/AuthLayout.jsx — The sign-in page: on a computer, who the portal is for and how it works on the
// left, the sign-in card on the right; on a phone, the same in one column with the card first after the name.

import { Header } from './Header';
import { Footer } from './Footer';
import { ThemeToggle } from '../common/ThemeToggle';

export function AuthLayout({ children }) {
  return (
    <div className="min-h-screen flex flex-col bg-slate-950">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-end">
        <ThemeToggle />
      </div>

      <div className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pb-12 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_26rem] gap-10 lg:gap-20 items-start">
        {/* On a computer the introduction stays in view beside a long card (the test accounts, in development) */}
        <Header className="lg:sticky lg:top-12 lg:pt-12" />
        <main className="w-full max-w-md mx-auto lg:mx-0 animate-fade-in">
          {children}
        </main>
      </div>

      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 border-t border-slate-800">
        <Footer />
      </div>
    </div>
  );
}
