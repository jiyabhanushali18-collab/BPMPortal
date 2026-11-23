// src/pages/AccountPage.jsx — The signed-in person's own account: who they are, signing in, appearance and updates.
// Family details are not edited here: they live on the Family Hub, where anyone in the family can change them, so there is
// only one place to keep them right. Name, email and photo come from the person's Google account.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { signOutEverywhere } from '../services/authService';
import { fetchPrivacyRequests } from '../services/familyService';
import { Button } from '../components/common/Button';
import { ROLE_LABELS, isStaffRole } from '../utils/roles';
import { TAB_PATHS } from '../utils/routes';

const APPEARANCE = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Same as my device' },
];

// One part of the page: a row in a single panel, its title on the left on wide screens and above on phones
function Section({ title, children }) {
  const id = `account-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section className="p-5 sm:p-6 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6" aria-labelledby={id}>
      <h3 id={id} className="text-base font-semibold text-white">{title}</h3>
      <div className="mt-2 sm:mt-0">{children}</div>
    </section>
  );
}

const linkCls = 'font-medium text-brand-300 hover:text-brand-200 underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

export function AccountPage() {
  const { user, logout } = useAuth();
  const { choice, setChoice } = useTheme();
  const [contact, setContact] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const staff = isStaffRole(user?.Role);
  const initial = (user?.Name || 'M').charAt(0).toUpperCase();

  useEffect(() => {
    fetchPrivacyRequests().then((r) => setContact(r.privacyContact || null)).catch(() => {});
  }, []);

  const signOutAll = async () => {
    setBusy(true);
    setError(null);
    try {
      await signOutEverywhere();
      logout();
    } catch (err) {
      setError(err.message || 'We could not do this. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="w-full animate-fade-in">
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 flex items-center gap-4">
          {user?.Avatar
            ? <img src={user.Avatar} alt="" width={64} height={64} className="w-16 h-16 rounded-full object-cover" />
            : <span className="w-16 h-16 rounded-full bg-brand-800 flex items-center justify-center text-2xl font-semibold text-white" aria-hidden="true">{initial}</span>}
          <div className="min-w-0">
            <h2 className="text-2xl sm:text-3xl font-bold font-display tracking-tight text-white truncate">{user?.Name || 'Your account'}</h2>
            <p className="mt-0.5 text-sm text-slate-300 break-all">{user?.Email}</p>
            {/* What they are called in the Mandal, or else their role in the portal */}
            <p className="mt-0.5 text-sm text-slate-400">{user?.Designation || ROLE_LABELS[user?.Role] || 'Family member'}</p>
          </div>
        </div>
      </section>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <div className="rounded-xl glass-panel divide-y divide-slate-800">
        <Section title="Your details">
          <p className="text-sm text-slate-300">
            Your name, email and photo come from your Google account. To change them, change them in Google.
          </p>
          <p className="mt-2 text-sm text-slate-300">
            Your date of birth, studies, work and address are with your family’s details.{' '}
            <Link to={TAB_PATHS.family} className={linkCls}>Open the Family Hub</Link>
          </p>
          {staff && (
            <p className="mt-2 text-sm text-slate-300">
              Your role, {ROLE_LABELS[user?.Role]}, is given by an Administrator. Families who open your profile from an application
              see your name, role{user?.Designation ? ` and “${user.Designation}”` : ''}.
            </p>
          )}
        </Section>

        <Section title="Signing in">
          <p className="text-sm text-slate-300">
            You sign in with Google. You are signed out after 30 minutes without use.
          </p>
          <p className="mt-2 text-sm text-slate-300">
            Used a shared or lost phone? Sign out on every device, including this one.
          </p>
          <Button variant="secondary" onClick={signOutAll} isLoading={busy} className="mt-4">Sign out on every device</Button>
          {error && <p role="alert" className="mt-2 text-sm text-danger-400">{error}</p>}
        </Section>

        <Section title="Appearance">
          <fieldset>
            <legend className="sr-only">Colours</legend>
            <div className="flex flex-wrap gap-2">
              {APPEARANCE.map((o) => (
                <label
                  key={o.value}
                  className={`inline-flex items-center gap-2 h-10 px-4 rounded-lg border text-sm cursor-pointer transition-colors
                    focus-within:ring-2 focus-within:ring-brand-400
                    ${choice === o.value ? 'border-brand-500 bg-brand-950/60 text-white font-medium' : 'border-slate-700 text-slate-300 hover:border-slate-600'}`}
                >
                  <input type="radio" name="appearance" value={o.value} checked={choice === o.value} onChange={() => setChoice(o.value)} className="accent-brand-600" />
                  {o.label}
                </label>
              ))}
            </div>
          </fieldset>
        </Section>

        <Section title="Updates">
          <p className="text-sm text-slate-300">
            When the office decides on an application you sent, you see it under the bell at the top.
            Emails are not sent yet.
          </p>
        </Section>

        <Section title="Help">
          <p className="text-sm text-slate-300">
            Questions about your data:{' '}
            {contact ? <span className="text-white">{contact.name}, {contact.contact}</span> : 'please contact the Mandal office.'}
          </p>
          <p className="mt-2 text-sm text-slate-300">
            To download your family’s data or ask for a correction, go to{' '}
            <Link to={TAB_PATHS.privacy} className={linkCls}>Your data and privacy</Link>.
          </p>
        </Section>
        </div>
      </div>
    </div>
  );
}
