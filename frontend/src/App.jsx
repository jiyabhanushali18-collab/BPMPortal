// src/App.jsx — Main Application Router & View Switcher

import { useAuth } from './hooks/useAuth';
import { AuthLayout } from './components/layout/AuthLayout';
import { Navbar } from './components/layout/Navbar';
import { LoginPage } from './pages/LoginPage';
import { PortalLandingPage } from './pages/PortalLandingPage';
import { Spinner } from './components/common/Spinner';

export default function App() {
  const { isAuthenticated, isLoading } = useAuth();

  // Initial loading state while verifying stored session
  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 animate-pulse">
          <div className="w-16 h-16 rounded-full bg-brand-800 border-2 border-brand-500/60 flex items-center justify-center p-1 shadow-glow overflow-hidden">
            <img
              src="/LOGO.png"
              alt="Bharapar SETU"
              className="w-full h-full object-contain"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </div>
          <div className="text-center">
            <h2 className="text-xl font-bold font-display text-white">Bharapar SETU</h2>
            <p className="text-xs text-slate-400 mt-1">Initializing secure session…</p>
          </div>
          <Spinner size="lg" className="text-brand-400 mt-2" />
        </div>
      </div>
    );
  }

  // If user is authenticated, render the Authenticated Portal Landing View
  if (isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <Navbar />
        <main className="flex-1 flex flex-col">
          <PortalLandingPage />
        </main>
      </div>
    );
  }

  // Unauthenticated user -> render Google-only LoginPage inside AuthLayout
  return (
    <AuthLayout>
      <LoginPage />
    </AuthLayout>
  );
}
