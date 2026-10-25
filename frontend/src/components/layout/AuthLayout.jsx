// src/components/layout/AuthLayout.jsx

import { Header } from './Header';
import { Footer } from './Footer';

export function AuthLayout({ children }) {
  return (
    <div className="relative min-h-screen flex flex-col justify-between overflow-x-hidden p-4 sm:p-6 lg:p-8">
      {/* Background visual effects */}
      <div 
        className="pointer-events-none absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: `
            linear-gradient(to right, #ffffff 1px, transparent 1px),
            linear-gradient(to bottom, #ffffff 1px, transparent 1px)
          `,
          backgroundSize: '40px 40px',
        }}
      />
      <div className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[450px] bg-brand-600/15 rounded-full blur-[120px]" />
      <div className="pointer-events-none absolute bottom-10 right-10 w-[400px] h-[300px] bg-amber-600/10 rounded-full blur-[100px]" />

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
