// src/pages/LoginPage.jsx — Google-Only Sign-In Page

import { Card, CardBody } from '../components/common/Card';
import { Alert } from '../components/common/Alert';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { DemoAccounts } from '../components/auth/DemoAccounts';
import { useAuth } from '../hooks/useAuth';
import { Link } from 'react-router-dom';
import { NOTICE_PATH } from './PrivacyNoticePage';

export function LoginPage({ onLoginSuccess }) {
  const { authError, setAuthError, signedOutNotice, setSignedOutNotice } = useAuth();

  return (
    <div className="w-full">
      <Card className="rounded-xl">
        <CardBody className="p-6 sm:p-8 flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold text-white">Sign in</h2>
            <p className="text-sm text-slate-400 mt-1">Use your Google account to continue.</p>
          </div>

          {signedOutNotice && !authError && (
            <Alert
              type="info"
              title="Signed out"
              onDismiss={() => setSignedOutNotice(null)}
            >
              {signedOutNotice}
            </Alert>
          )}

          {authError && (
            <Alert
              type="error"
              title="Could not sign you in"
              onDismiss={() => setAuthError(null)}
            >
              {authError}
            </Alert>
          )}

          <div className="flex flex-col items-center gap-4">
            <GoogleSignInButton onSuccess={onLoginSuccess} />
          </div>

          <DemoAccounts />

          <p className="text-xs text-slate-500">
            How we use your family’s information:{' '}
            <Link to={NOTICE_PATH} className="font-medium text-brand-300 hover:underline underline-offset-2">Privacy notice</Link>
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
