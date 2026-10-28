// src/App.jsx — Main Application Router & View Switcher

import { useState } from 'react';
import { useAuth } from './hooks/useAuth';
import { AuthLayout } from './components/layout/AuthLayout';
import { Navbar } from './components/layout/Navbar';
import { LoginPage } from './pages/LoginPage';
import { PortalLandingPage } from './pages/PortalLandingPage';
import { FamilyHubPage } from './pages/FamilyHubPage';
import { ApplicationsHubPage } from './pages/ApplicationsHubPage';
import { Spinner } from './components/common/Spinner';

export default function App() {
  const { isAuthenticated, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState('home');

  // Initial loading state while verifying stored session
  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 animate-pulse">
          <div className="w-16 h-16 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center p-1 shadow-card overflow-hidden">
            <img
              src="/LOGO.png"
              alt="Bharapar SETU"
              width={56}
              height={56}
              className="w-full h-full object-contain"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </div>
          <div className="text-center">
            <h1 className="text-xl font-bold font-display text-white">Bharapar SETU</h1>
            <p className="text-xs text-slate-400 mt-1">Initializing secure session…</p>
          </div>
          <Spinner size="lg" className="text-brand-400 mt-2" />
        </div>
      </div>
    );
  }

  // Authenticated: render Navbar + tab content
  if (isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <Navbar activeTab={activeTab} onTabChange={setActiveTab} />

        {/* id="main-content" is the skip-link target from index.html */}
        <main id="main-content" className="flex-1 flex flex-col pb-12" tabIndex={-1}>
          {activeTab === 'home' && (
            <PortalLandingPage onNavigateTab={setActiveTab} />
          )}

          {activeTab === 'family' && (
            <FamilyHubPage
              onSelectStudentForAid={() => {
                setActiveTab('applications');
              }}
            />
          )}

          {activeTab === 'applications' && (
            <ApplicationsHubPage />
          )}
        </main>
      </div>
    );
  }

  // Unauthenticated: Google-only LoginPage inside AuthLayout
  return (
    <AuthLayout>
      <LoginPage />
    </AuthLayout>
  );
}
