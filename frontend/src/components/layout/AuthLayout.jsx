// src/components/layout/AuthLayout.jsx

import { Header } from './Header';
import { Footer } from './Footer';
import { ThemeToggle } from '../common/ThemeToggle';

export function AuthLayout({ children }) {
  return (
    <div className="relative min-h-screen flex flex-col justify-between overflow-x-hidden p-4 sm:p-6 lg:p-8">
      {/* Solid brand band behind the logo + title */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[400px] sm:h-[440px] bg-ink-900 dark:bg-ink-950 border-b border-on-brand/10"
        aria-hidden="true"
      />

      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
        <ThemeToggle onInk />
      </div>

      {/* Top Header */}
      <div className="relative z-10 w-full pt-4 sm:pt-8 pb-4">
        <Header />
      </div>

      {/* Main Form Center */}
      <main className="relative z-10 w-full max-w-md mx-auto my-auto py-4 animate-slide-up">
        {children}
      </main>

      {/* Bottom Footer */}
      <div className="relative z-10 w-full pt-6 pb-2">
        <Footer />
      </div>
    </div>
  );
}
