// src/pages/LoginPage.jsx — Google-Only Sign-In Page

import { Card, CardBody } from '../components/common/Card';
import { Alert } from '../components/common/Alert';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { RememberMeCheckbox } from '../components/auth/RememberMeCheckbox';
import { DemoAccounts } from '../components/auth/DemoAccounts';
import { useAuth } from '../hooks/useAuth';

export function LoginPage({ onLoginSuccess }) {
  const { authError, setAuthError, signedOutNotice, setSignedOutNotice } = useAuth();

  return (
    <div className="w-full">
      <Card glass className="rounded-xl border-t-2 border-t-accent-400 shadow-raised">
        <CardBody className="p-6 sm:p-8 flex flex-col gap-6">
          <div className="text-center">
            <h2 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-white">
              Sign in to KutumbSeva
            </h2>
            <p className="text-sm text-slate-400 mt-2 max-w-sm mx-auto leading-relaxed">
              Manage your family registry and apply for education loans and scholarships.
            </p>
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
              title="Authentication failed"
              onDismiss={() => setAuthError(null)}
            >
              {authError}
            </Alert>
          )}

          <div className="flex flex-col items-center gap-4">
            <GoogleSignInButton onSuccess={onLoginSuccess} />
            <RememberMeCheckbox />
          </div>

          <DemoAccounts />
        </CardBody>
      </Card>
    </div>
  );
}
