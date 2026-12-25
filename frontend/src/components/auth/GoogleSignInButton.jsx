import { useTr } from "../../i18n";
// src/components/auth/GoogleSignInButton.jsx — Production Google OAuth Sign-In

import { useEffect, useRef, useState } from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../../hooks/useAuth';
import { Spinner } from '../common/Spinner';
import { Alert } from '../common/Alert';
import { Info } from 'lucide-react';
export function GoogleSignInButton({
  onSuccess,
  className = ''
}) {
  const tr = useTr();
  const {
    login,
    isAuthenticating
  } = useAuth();
  const [internalError, setInternalError] = useState(null);
  // Google draws its button at a fixed width: as wide as the card allows, up to 340 px, so it never spills out on a phone
  const boxRef = useRef(null);
  const [buttonWidth, setButtonWidth] = useState(340);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return undefined;
    const fit = () => setButtonWidth(Math.max(200, Math.min(340, Math.floor(box.clientWidth))));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
  const isPlaceholderClientId = !clientId || clientId.includes('your_google_client_id_here') || clientId.length < 20;
  const handleGoogleSuccess = async credentialResponse => {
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
  return <div ref={boxRef} className={`w-full flex flex-col items-center gap-4 ${className}`}>
      {internalError && <Alert type="error" onDismiss={() => setInternalError(null)} className="w-full">
          {internalError}
        </Alert>}

      {isAuthenticating ? <div className="w-full flex items-center justify-center gap-3 h-11 px-4 rounded-lg border border-slate-700 text-slate-300 text-sm" role="status">
          <Spinner size="sm" className="text-brand-400" />
          <span>{tr("Signing you in…")}</span>
        </div> : isPlaceholderClientId ? <div className="w-full flex flex-col gap-3">
          <div className="w-full p-4 rounded-lg bg-warning-950 border border-warning-800 text-warning-200 text-xs leading-relaxed">
            <div className="flex items-center gap-2 font-semibold text-warning-300 mb-1.5">
              <Info className="w-4 h-4 text-warning-400 flex-shrink-0" />
              <span>{tr("Google Client ID Configuration Required")}</span>
            </div>
            <p className="opacity-90">{tr("Add your Google OAuth Client ID in")}{" "}<code className="bg-warning-900/60 px-1.5 py-0.5 rounded text-warning-200 font-mono text-[11px]">{tr("frontend/.env")}</code> (<code className="font-mono text-[11px]">{tr("VITE_GOOGLE_CLIENT_ID")}</code>{tr(") and")}{" "}<code className="bg-warning-900/60 px-1.5 py-0.5 rounded text-warning-200 font-mono text-[11px]">{tr("backend/.env")}</code>{" "}{tr("to activate live Google authentication.")}{" "}</p>
          </div>
        </div> : <div className="w-full flex justify-center py-1">
          <GoogleLogin onSuccess={handleGoogleSuccess} onError={handleGoogleError} useOneTap={false} theme="outline" size="large" text="signin_with" shape="rectangular" width={String(buttonWidth)} logo_alignment="left" />
        </div>}

      <p className="text-xs text-slate-500 text-center">{tr("There is no separate password. Google confirms it is you.")}</p>
    </div>;
}