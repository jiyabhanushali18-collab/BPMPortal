// src/pages/LoginPage.jsx — Google-Only Sign-In Page

import { Card, CardBody } from '../components/common/Card';
import { Alert } from '../components/common/Alert';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { RememberMeCheckbox } from '../components/auth/RememberMeCheckbox';
import { SecurityAssurance } from '../components/auth/SecurityAssurance';
import { useAuth } from '../hooks/useAuth';
import { Sparkles, Users, Award, Shield } from 'lucide-react';

export function LoginPage({ onLoginSuccess }) {
  const { authError, setAuthError } = useAuth();

  return (
    <div className="w-full">
      <Card glass glow className="overflow-hidden border-slate-700/60">
        <CardBody className="p-6 sm:p-8 flex flex-col gap-6">
          {/* Card Top Title */}
          <div className="text-center">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-950/60 border border-brand-700/60 text-brand-300 text-xs font-semibold mb-3">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Single Sign-On (SSO) Portal</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold font-display text-white tracking-tight">
              Sign in to KutumbSeva
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-1.5 max-w-sm mx-auto leading-relaxed">
              Access the Family Welfare Portal, scholarship and education loan applications, and trust benefits.
            </p>
          </div>

          {/* Error Message if Login Fails */}
          {authError && (
            <Alert
              type="error"
              title="Authentication Failed"
              onDismiss={() => setAuthError(null)}
            >
              {authError}
            </Alert>
          )}

          {/* Google Sign-In Action Area */}
          <div className="py-2 flex flex-col items-center gap-4">
            <GoogleSignInButton onSuccess={onLoginSuccess} />
            <RememberMeCheckbox className="pt-1" />
          </div>

          {/* Quick Perks / Info highlights */}
          <div className="pt-4 border-t border-slate-800/80">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2 rounded-lg bg-slate-950/40 border border-slate-800/50">
                <Users className="w-4 h-4 text-sky-400 mx-auto mb-1" />
                <span className="text-[11px] text-slate-300 font-medium block">Family Tree</span>
              </div>
              <div className="p-2 rounded-lg bg-slate-950/40 border border-slate-800/50">
                <Award className="w-4 h-4 text-amber-400 mx-auto mb-1" />
                <span className="text-[11px] text-slate-300 font-medium block">Scholarships</span>
              </div>
              <div className="p-2 rounded-lg bg-slate-950/40 border border-slate-800/50">
                <Shield className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
                <span className="text-[11px] text-slate-300 font-medium block">Welfare Loans</span>
              </div>
            </div>
          </div>

          {/* Reassurance footer inside card */}
          <div className="pt-2">
            <SecurityAssurance />
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
