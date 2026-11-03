// src/components/auth/GoogleSignInButton.jsx — Production Google OAuth Sign-In

import { useState } from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../../hooks/useAuth';
import { Spinner } from '../common/Spinner';
import { Alert } from '../common/Alert';
import { ShieldCheck, Info } from 'lucide-react';

export function GoogleSignInButton({ onSuccess, className = '' }) {
  const { login, isAuthenticating } = useAuth();
  const [internalError, setInternalError] = useState(null);

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
  const isPlaceholderClientId = 
    !clientId || 
    clientId.includes('your_google_client_id_here') || 
    clientId.length < 20;

  const handleGoogleSuccess = async (credentialResponse) => {
    setInternalError(null);
    if (!credentialResponse.credential) {
      setInternalError('No credential received from Google.');
      return;
    }

    const res = await login(credentialResponse.credential);
    if (res.success && onSuccess) {
      onSuccess(res.user);
    }
  };

  const handleGoogleError = () => {
    setInternalError('Google sign-in popup was closed or encountered an error. Please try again.');
  };

  return (
    <div className={`w-full flex flex-col items-center gap-4 ${className}`}>
      {internalError && (
        <Alert type="error" onDismiss={() => setInternalError(null)} className="w-full">
          {internalError}
        </Alert>
      )}

      {isAuthenticating ? (
        <div className="w-full flex items-center justify-center gap-3 py-3.5 px-4 rounded-xl bg-slate-800/80 border border-slate-700/80 text-brand-300 font-medium text-sm animate-pulse">
          <Spinner size="sm" className="text-brand-400" />
          <span>Verifying Google account with server…</span>
        </div>
      ) : isPlaceholderClientId ? (
        <div className="w-full flex flex-col gap-3">
          <div className="w-full p-4 rounded-xl bg-warning-950/40 border border-warning-800/60 text-warning-200 text-xs leading-relaxed">
            <div className="flex items-center gap-2 font-semibold text-warning-300 mb-1.5">
              <Info className="w-4 h-4 text-warning-400 flex-shrink-0" />
              <span>Google Client ID Configuration Required</span>
            </div>
            <p className="opacity-90">
              Add your Google OAuth Client ID in <code className="bg-warning-900/60 px-1.5 py-0.5 rounded text-warning-200 font-mono text-[11px]">frontend/.env</code> (<code className="font-mono text-[11px]">VITE_GOOGLE_CLIENT_ID</code>) and <code className="bg-warning-900/60 px-1.5 py-0.5 rounded text-warning-200 font-mono text-[11px]">backend/.env</code> to activate live Google authentication.
            </p>
          </div>
        </div>
      ) : (
        <div className="w-full flex justify-center py-1">
          <GoogleLogin
            onSuccess={handleGoogleSuccess}
            onError={handleGoogleError}
            useOneTap={false}
            theme="outline"
            size="large"
            text="signin_with"
            shape="rectangular"
            width="340"
            logo_alignment="left"
          />
        </div>
      )}

      <div className="flex items-center justify-center gap-1.5 text-xs text-slate-400 select-none">
        <ShieldCheck className="w-4 h-4 text-success-400" />
        <span>Authenticated directly via Google Identity Services</span>
      </div>
    </div>
  );
}
