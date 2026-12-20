// src/pages/AccountPage.jsx — Settings: the signed-in person's own profile, appearance, signing in, notifications and
// privacy, one section at a time (/account/profile, /account/appearance …), like the settings of most apps.
// Family details are not edited here: they live on the Family Hub, where anyone in the family can change them, so there is
// only one place to keep them right. Name, email and photo come from the person's Google account.

import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { signOutEverywhere } from '../services/authService';
import { fetchMyStatus } from '../services/staffService';
import { StatusPicker, StatusLine } from '../components/layout/StatusPicker';
import { fetchPrivacyRequests } from '../services/familyService';
import { Button } from '../components/common/Button';
import { ROLE_LABELS, isStaffRole } from '../utils/roles';
import { TAB_PATHS } from '../utils/routes';
import { NOTICE_PATH } from './PrivacyNoticePage';
import { PrivacyPanel } from './FamilyHubPage';
import { PageHeader } from '../components/layout/PageHeader';

const SECTIONS = [
  { id: 'profile', label: 'Profile' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'account', label: 'Account' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'privacy', label: 'Privacy' },
];

const APPEARANCE = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'Device', Icon: Monitor },
];

const linkButton =
  'inline-flex items-center h-9 px-3.5 rounded-lg border border-slate-700 text-sm font-medium text-slate-100 hover:bg-slate-900 hover:border-slate-600 ' +
  'transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

// One setting: its name and a short note on the left, its value or control on the right (below it on a phone)
function Row({ label, hint, children }) {
  return (
    <div className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-8">
      <div className="min-w-0">
        <p className="text-sm font-medium text-white">{label}</p>
        {hint && <p className="mt-0.5 text-sm text-slate-400">{hint}</p>}
      </div>
      {children && <div className="flex-shrink-0 text-sm text-slate-200 sm:text-right min-w-0 break-words">{children}</div>}
    </div>
  );
}

function Profile({ user }) {
  const staff = isStaffRole(user?.Role);
  const initial = (user?.Name || 'M').charAt(0).toUpperCase();
  return (
    <>
      <Row label="Photo" hint="From your Google account">
        {user?.Avatar
          ? <img src={user.Avatar} alt="" width={40} height={40} className="w-10 h-10 rounded-full object-cover" />
          : <span className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center text-sm font-medium text-slate-300" aria-hidden="true">{initial}</span>}
      </Row>
      <Row label="Full name" hint="To change it, change it in your Google account">{user?.Name}</Row>
      <Row label="Email" hint="You sign in with this Google account">{user?.Email}</Row>
      <Row label={staff ? 'Role' : 'In the portal'} hint={staff ? 'Given by an Administrator' : undefined}>
        {ROLE_LABELS[user?.Role] || 'Family member'}
      </Row>
      {staff && (
        <Row label="Title in the Mandal" hint="Families see this, with your name and role, when they open your profile from an application">
          {user?.Designation || <span className="text-slate-400">Not set</span>}
        </Row>
      )}
      {/* Staff only: Busy or Away. Other staff see it; families never do (spec R74) */}
      {staff && <YourStatus />}
      <Row label="Family details" hint="Your date of birth, studies, work and address are kept with your family’s details">
        <Link to={TAB_PATHS.family} className={linkButton}>Open the Family Hub</Link>
      </Row>
    </>
  );
}

function Appearance() {
  const { choice, setChoice } = useTheme();
  return (
    <Row label="Colours" hint="“Device” follows your phone or computer’s own setting">
      <div role="radiogroup" aria-label="Colours" className="inline-flex rounded-lg border border-slate-700 p-0.5">
        {APPEARANCE.map((o) => {
          const on = choice === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setChoice(o.value)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-sm transition-colors cursor-pointer
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400
                ${on ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-white'}`}
            >
              <o.Icon className="w-4 h-4" aria-hidden="true" />
              {o.label}
            </button>
          );
        })}
      </div>
    </Row>
  );
}

// Staff only, in Settings → Profile: Busy or Away, set by the person (spec R74). The same choice as on their own row in
// the Team list.
function YourStatus() {
  const [status, setStatus] = useState(undefined); // undefined while loading
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(null);
  useEffect(() => { fetchMyStatus().then(setStatus).catch(() => setStatus(null)); }, []);
  return (
    <div className="py-4 flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-8">
        <div className="min-w-0">
          <p className="text-sm font-medium text-white">Your status</p>
          <p className="mt-0.5 text-sm text-slate-400">Busy or away? Other staff see it in the Team list; families never do. It ends on its own.</p>
        </div>
        {!editing && status !== undefined && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {status ? <StatusLine status={status} /> : <span className="text-slate-400">Not set</span>}
            <Button variant="secondary" size="sm" onClick={() => { setEditing(true); setNote(null); }}>{status ? 'Change' : 'Set status'}</Button>
          </div>
        )}
      </div>
      {note && <p role="status" className="text-sm text-success-300">{note}</p>}
      {editing && (
        <div className="max-w-sm rounded-lg border border-slate-800 p-3">
          <StatusPicker
            idPrefix="status-settings"
            status={status}
            onSaved={(next, message) => { setStatus(next); setEditing(false); setNote(message); }}
            onCancel={() => setEditing(false)}
          />
        </div>
      )}
    </div>
  );
}

function Account() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Signing out on purpose starts afresh: whoever signs in next starts at the home page, not in these settings
  const signOut = () => {
    logout();
    navigate('/', { replace: true });
  };
  const signOutAll = async () => {
    setBusy(true);
    setError(null);
    try {
      await signOutEverywhere();
      signOut();
    } catch (err) {
      setError(err.message || 'We could not do this. Please try again.');
      setBusy(false);
    }
  };
  return (
    <>
      <Row label="Signing in" hint="With your Google account. There is no password to remember here.">Google</Row>
      <Row label="Automatic sign-out" hint="To keep your family’s details safe on a shared phone">After 30 minutes without use</Row>
      <Row label="Sign out" hint="Sign out on this device">
        <Button variant="secondary" size="sm" onClick={signOut}>Sign out</Button>
      </Row>
      <Row label="Sign out on every device" hint="Used a shared or lost phone? This signs you out everywhere, including here.">
        <Button variant="secondary" size="sm" onClick={signOutAll} isLoading={busy}>Sign out everywhere</Button>
      </Row>
      {error && <p role="alert" className="pb-4 text-sm text-danger-400">{error}</p>}
    </>
  );
}

function Notifications() {
  return (
    <>
      <Row label="In the portal" hint="When the office sends back, decides on or pays an application you sent, it appears under the bell at the top">On</Row>
      <Row label="Email" hint="Emails about your applications will come later">Not available yet</Row>
    </>
  );
}

// Your family's data: download it, ask the office to correct or delete something, and read the replies (spec P10, P11)
function Privacy() {
  const { user } = useAuth();
  const [contact, setContact] = useState(undefined);
  useEffect(() => {
    if (!user?.FamilyID) { setContact(null); return; }
    fetchPrivacyRequests().then((r) => setContact(r.privacyContact || null)).catch(() => setContact(null));
  }, [user?.FamilyID]);
  return (
    <>
      <div className="py-4">
        <p className="mb-3 text-sm text-slate-400">See what the portal holds about your family, ask the office to correct or delete something, and read their replies.</p>
        {user?.FamilyID
          ? <PrivacyPanel />
          : <p className="text-sm text-slate-400">Your account is not linked to a family yet, so there is no family data to show.</p>}
      </div>
      <Row label="Questions about your data" hint="The person the Mandal has named to answer them">
        {contact === undefined ? '' : contact ? `${contact.name}, ${contact.contact}` : <span className="text-slate-400">The Mandal office</span>}
      </Row>
      <Row label="Privacy notice" hint="What the portal collects, why, and your rights">
        <Link to={NOTICE_PATH} className={linkButton}>Read</Link>
      </Row>
    </>
  );
}

export function AccountPage() {
  const { user } = useAuth();
  const { section } = useParams();
  const current = SECTIONS.find((s) => s.id === section);
  const navRef = useRef(null);
  // On a phone the open section may be off to the side of the row: bring it into view (only the row moves, never the page)
  useEffect(() => {
    const row = navRef.current;
    const open = row?.querySelector('[aria-current="page"]');
    if (!row || !open || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = Math.max(0, open.offsetLeft - row.offsetLeft - 16);
  }, [section]);
  if (!current) return <Navigate to={`${TAB_PATHS.account}/profile`} replace />;

  const body = {
    profile: <Profile user={user} />,
    appearance: <Appearance />,
    account: <Account />,
    notifications: <Notifications />,
    privacy: <Privacy />,
  }[current.id];

  return (
    <div className="w-full animate-fade-in">
      <PageHeader title="Settings" />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row gap-6 md:gap-10">
        {/* The sections: a list on the left from md up, a row to swipe on a phone */}
        <nav aria-label="Settings" className="md:w-48 flex-shrink-0">
          <ul ref={navRef} className="flex md:flex-col gap-1 overflow-x-auto scrollbar-none -mx-1 px-1 pr-8 md:pr-1 fade-right md:[mask-image:none] md:[-webkit-mask-image:none]">
            {SECTIONS.map((s) => (
              <li key={s.id} className="flex-shrink-0">
                <NavLink
                  to={`${TAB_PATHS.account}/${s.id}`}
                  className={({ isActive }) => `block whitespace-nowrap px-3 py-2 rounded-lg text-sm transition-colors
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400
                    ${isActive ? 'bg-slate-800/80 text-white font-medium' : 'text-slate-400 hover:text-white hover:bg-slate-900'}`}
                >
                  {s.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <section className="flex-1 min-w-0 max-w-2xl" aria-labelledby="settings-section-title">
          <h3 id="settings-section-title" className="text-lg font-semibold text-white pb-3 border-b border-slate-800">{current.label}</h3>
          <div className="divide-y divide-slate-800">{body}</div>
        </section>
      </div>
    </div>
  );
}
