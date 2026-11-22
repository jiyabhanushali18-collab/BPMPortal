// src/pages/FamilyHubPage.jsx — Family registry

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchFamilyMembers, registerHousehold, fetchMyData, fetchPrivacyRequests, sendPrivacyRequest, saveMemberCount } from '../services/familyService';
import { fetchApplications } from '../services/applicationService';
import { signOutEverywhere } from '../services/authService';
import { Badge } from '../components/common/Badge';
import { SelectBox } from '../components/common/FormControls';
import { fieldCls, labelCls } from '../utils/formFields';
import { FamilyMemberCard } from '../components/family/FamilyMemberCard';
import { isStudentMember, getFamilyHead, sortMembers, missingDetails } from '../utils/family';
import { Card, CardBody } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { Users, UserPlus, ShieldCheck, Download, AlertTriangle } from 'lucide-react';
import { formatDate } from '../utils/applications';

// ── How many people are in the family, against the people listed (spec R55a) ──
// Shown whenever the two differ, or before registering if the number was never given. It stops nothing after the
// family is accepted; before that, the server will not send the family to the office until they agree.
function MemberCountReminder({ said, listed, onAdd, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(said ? String(said) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const save = async () => {
    if (!value) { setError('Please choose a number.'); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await saveMemberCount(Number(value));
      setEditing(false);
      onSaved(res.message);
    } catch (err) {
      setError(err.message || 'We could not save this. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const missing = said - listed;
  const title = !said
    ? 'How many people are in your family?'
    : missing > 0
      ? `You said ${said} people are in your family, but ${listed === 1 ? 'only 1 is' : `only ${listed} are`} listed`
      : `You listed ${listed} people, but said ${said} ${said === 1 ? 'is' : 'are'} in your family`;
  const help = !said
    ? 'Count everyone, including anyone studying or working away from home. We check it against the people you list.'
    : missing > 0
      ? `Add the missing ${missing === 1 ? 'person' : `${missing} people`}, or change the number if it was wrong.`
      : 'Change the number, or remove anyone who was listed by mistake.';

  return (
    <div className="rounded-xl border border-warning-900 bg-warning-950/40 px-4 sm:px-5 py-4">
      <p className="flex items-start gap-2 text-sm font-medium text-warning-200">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-warning-400" aria-hidden="true" />
        {title}
      </p>
      <p className="mt-1 pl-6 text-sm text-slate-300">{help}</p>
      {editing || !said ? (
        <div className="mt-3 pl-6 flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="member-count" className="block text-xs text-slate-400 mb-1">People in your family</label>
            <SelectBox id="member-count" value={value} onChange={(e) => { setValue(e.target.value); setError(null); }} className={`${fieldCls} w-28`}>
              <option value="">Choose</option>
              {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </SelectBox>
          </div>
          <Button variant="primary" onClick={save} isLoading={busy}>Save</Button>
          {said > 0 && <Button variant="ghost" onClick={() => { setEditing(false); setValue(String(said)); setError(null); }} disabled={busy}>Cancel</Button>}
        </div>
      ) : (
        <div className="mt-3 pl-6 flex flex-wrap gap-2">
          {missing > 0 && <Button variant="primary" icon={UserPlus} onClick={onAdd}>Add family member</Button>}
          <Button variant="secondary" onClick={() => setEditing(true)}>Change the number</Button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 pl-6 text-sm text-danger-400">{error}</p>}
    </div>
  );
}

// ── Your data and privacy (spec §13.4) ─────────────────────────
const REQUEST_KINDS = [
  ['correction', 'Correct something', 'For example a wrong detail in an application that is already sent.'],
  ['erasure', 'Delete our data', 'This also withdraws your consent. The office checks first: it cannot be done while an application is going, or after a loan is paid out.'],
  ['complaint', 'A complaint', 'About how your family’s information is used.'],
];
const KIND_LABEL = Object.fromEntries(REQUEST_KINDS.map(([k, label]) => [k, label]));
const STATUS_SHOWN = { Open: ['Waiting for the office', 'brand'], Done: ['Done', 'success'], 'Not done': ['Not done', 'warning'] };

function PrivacyPanel() {
  const { logout } = useAuth();
  const [requests, setRequests] = useState(null);
  const [contact, setContact] = useState(null);
  const [apps, setApps] = useState([]);
  const [kind, setKind] = useState('');
  const [appId, setAppId] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(null); // 'download' | 'send' | 'signout'
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(null);

  const load = useCallback(() => {
    fetchPrivacyRequests()
      .then((r) => { setRequests(r.requests); setContact(r.privacyContact); })
      .catch(() => setRequests([]));
  }, []);
  useEffect(() => {
    load();
    fetchApplications().then(setApps).catch(() => setApps([])); // none until the family is accepted
  }, [load]);

  const download = async () => {
    setBusy('download');
    setError(null);
    try {
      const data = await fetchMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `bharapar-setu-family-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message || 'We could not get your data. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const send = async (e) => {
    e.preventDefault();
    setError(null);
    setSent(null);
    if (!kind) { setError('Please choose what the request is about.'); document.getElementById('privacy-kind')?.focus(); return; }
    if (!text.trim()) { setError('Please write what you would like the office to do.'); document.getElementById('privacy-text')?.focus(); return; }
    setBusy('send');
    try {
      const res = await sendPrivacyRequest({ kind, text, appId: kind === 'correction' && appId ? Number(appId) : undefined });
      setSent(res.message || 'Your request was sent to the office.');
      setKind('');
      setAppId('');
      setText('');
      load();
    } catch (err) {
      setError(err.message || 'We could not send your request. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const signOutAll = async () => {
    setBusy('signout');
    setError(null);
    try {
      await signOutEverywhere();
      logout();
    } catch (err) {
      setError(err.message || 'We could not do this. Please try again.');
      setBusy(null);
    }
  };

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6" aria-labelledby="privacy-title">
      <h3 id="privacy-title" className="text-base font-semibold text-white">Your data and privacy</h3>
      <p className="mt-1 text-sm text-slate-400 max-w-2xl">
        Download everything the portal holds about your family, ask the office to correct or delete it, or make a complaint.
      </p>
      <p className="mt-2 text-sm text-slate-300">
        Questions about your data:{' '}
        {contact ? <span className="font-medium text-white">{contact.name}, {contact.contact}</span> : <span>please contact the Mandal office.</span>}
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="secondary" icon={Download} onClick={download} isLoading={busy === 'download'}>Download our data</Button>
        <Button variant="ghost" onClick={signOutAll} isLoading={busy === 'signout'}>Sign out on all devices</Button>
      </div>

      <form onSubmit={send} noValidate className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 max-w-3xl">
        <div>
          <label htmlFor="privacy-kind" className={labelCls}>What is it about?</label>
          <SelectBox id="privacy-kind" value={kind} onChange={(e) => { setKind(e.target.value); setError(null); }} className={fieldCls}>
            <option value="">Choose one</option>
            {REQUEST_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </SelectBox>
          {kind && <p className="mt-1.5 text-xs text-slate-400">{REQUEST_KINDS.find(([k]) => k === kind)[2]}</p>}
        </div>
        {kind === 'correction' && apps.length > 0 && (
          <div>
            <label htmlFor="privacy-app" className={labelCls}>Which application? <span className="font-normal text-slate-500">(optional)</span></label>
            <SelectBox id="privacy-app" value={appId} onChange={(e) => setAppId(e.target.value)} className={fieldCls}>
              <option value="">Not about one application</option>
              {apps.map((a) => <option key={a.AppID} value={a.AppID}>{a.AppUID}, {a.ApplicantName}</option>)}
            </SelectBox>
          </div>
        )}
        <div className="sm:col-span-2">
          <label htmlFor="privacy-text" className={labelCls}>What would you like the office to do?</label>
          <textarea id="privacy-text" rows={3} maxLength={2000} value={text} onChange={(e) => { setText(e.target.value); setError(null); }} className={`${fieldCls} !h-auto py-2`} />
        </div>
        {error && <p role="alert" className="sm:col-span-2 text-sm text-danger-400">{error}</p>}
        {sent && <p role="status" className="sm:col-span-2 text-sm text-success-300">{sent}</p>}
        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" isLoading={busy === 'send'}>Send request</Button>
        </div>
      </form>

      {requests && requests.length > 0 && (
        <div className="mt-6">
          <h4 className="text-sm font-semibold text-white">Your requests</h4>
          <ul className="mt-2 divide-y divide-slate-800">
            {requests.map((r) => {
              const [label, variant] = STATUS_SHOWN[r.Status] || [r.Status, 'default'];
              return (
                <li key={r.RequestID} className="py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm font-medium text-slate-100">{KIND_LABEL[r.Kind] || r.Kind}</span>
                    <Badge variant={variant} size="sm">{label}</Badge>
                    <span className="text-xs text-slate-500">{formatDate(r.At)}, by {r.ByName}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-300 break-words">{r.Text}</p>
                  {r.Reply && (
                    <p className="mt-1 text-sm text-slate-300 break-words">
                      <span className="text-slate-500">Reply{r.DecidedByName ? ` from ${r.DecidedByName}` : ''}: </span>{r.Reply}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

export function FamilyHubPage({ registration, onRegistrationChange, onOpenVerifier, onOpenMemberForm, onOpenPerson, notice, onNoticeShown }) {
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [allListed, setAllListed] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [registerError, setRegisterError] = useState(null);

  // The family comes from the signed-in account. There is no stand-in family to fall back on.
  const familyId = user?.FamilyID;

  const loadMembers = useCallback(async () => {
    if (!familyId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setMembers(await fetchFamilyMembers(familyId));
    } catch (err) {
      setError(err.message || 'We could not load your family.');
    } finally {
      setIsLoading(false);
    }
  }, [familyId]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  // The family's status and stated size may have changed on another screen (for example the first person's form)
  useEffect(() => {
    onRegistrationChange?.();
  }, [onRegistrationChange]);

  // A message from another page (for example "Riya was added to your family."), shown once
  useEffect(() => {
    if (!notice) return undefined;
    setMessage(notice);
    onNoticeShown?.();
    const timer = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [notice, onNoticeShown]);

  const finishRegistration = async () => {
    setRegistering(true);
    setRegisterError(null);
    try {
      const res = await registerHousehold();
      if (res?.success) {
        setMessage(res.message);
        setAllListed(false);
        onRegistrationChange?.();
      } else {
        setRegisterError(res?.message || 'We could not register your family. Please try again.');
      }
    } catch (err) {
      setRegisterError(err.message || 'We could not register your family. Please try again.');
    } finally {
      setRegistering(false);
    }
  };

  const status = registration?.status || 'None';

  const head = getFamilyHead(members);
  const ordered = sortMembers(members);
  const studentCount = members.filter(isStudentMember).length;
  const needDetails = members.filter((m) => missingDetails(m).length > 0).length;
  const said = registration?.memberCount || 0;
  const summary = [
    said > 0
      ? { label: said === 1 ? 'member' : 'members', value: `${members.length} of ${said}` }
      : { label: members.length === 1 ? 'member' : 'members', value: members.length },
    { label: studentCount === 1 ? 'student' : 'students', value: studentCount },
  ];

  return (
    <div className="w-full animate-fade-in">
      {/* Header band */}
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="min-w-0">
            {familyId && <p className="text-sm font-medium text-brand-300">Family ID {familyId}</p>}
            <h2 className="mt-1 text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">
              Family Hub
            </h2>
            {!isLoading && members.length > 0 && (
              <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                {summary.map((s) => (
                  <div key={s.label} className="flex items-baseline gap-1.5">
                    <dd className="font-semibold text-slate-100 tabular-nums">{s.value}</dd>
                    <dt className="text-slate-400">{s.label}</dt>
                  </div>
                ))}
                {needDetails > 0 && (
                  <div className="flex items-baseline gap-1.5">
                    <dd className="font-semibold text-warning-400 tabular-nums">{needDetails}</dd>
                    <dt className="text-slate-400">{needDetails === 1 ? 'needs a few details' : 'need a few details'}</dt>
                  </div>
                )}
              </dl>
            )}
          </div>

          <Button
            variant="primary"
            icon={UserPlus}
            onClick={() => onOpenMemberForm?.(null)}
            disabled={!familyId}
            className="flex-shrink-0 self-start md:self-auto"
          >
            Add family member
          </Button>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {message && <Alert type="success" onDismiss={() => setMessage(null)}>{message}</Alert>}

        {error && (
          <Alert type="error" onDismiss={() => setError(null)}>
            {error}{' '}
            <button type="button" onClick={loadMembers} className="underline cursor-pointer font-medium">Try again</button>
          </Alert>
        )}

        {familyId && !isLoading && members.length > 0 && (said > 0 ? said !== members.length : status === 'None' || status === 'Not accepted') && (
          <MemberCountReminder
            key={said}
            said={said}
            listed={members.length}
            onAdd={() => onOpenMemberForm?.(null)}
            onSaved={(text) => { setMessage(text); onRegistrationChange?.(); }}
          />
        )}

        {familyId && !isLoading && status === 'Accepted' && registration.decidedBy && (
          <div className="rounded-xl border border-success-800 bg-success-950/40 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="flex items-center gap-2 font-semibold text-success-300">
              <ShieldCheck className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
              Your family is verified
            </span>
            <p className="flex-1 min-w-[14rem] text-sm text-slate-300">
              Checked and accepted by{' '}
              <button
                type="button"
                onClick={() => onOpenVerifier?.(registration.decidedBy.MemberID)}
                className="font-medium text-brand-300 hover:text-brand-200 hover:underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                {registration.decidedBy.Name}
              </button>
              <span className="text-slate-400"> ({registration.decidedBy.Designation || registration.decidedBy.RoleTitle})</span>
              {registration.decidedAt && <> on {formatDate(registration.decidedAt)}</>}.
            </p>
            <Button size="sm" variant="secondary" onClick={() => onOpenVerifier?.(registration.decidedBy.MemberID)}>View profile</Button>
          </div>
        )}

        {familyId && !isLoading && status === 'Pending' && (
          <Card glass className="p-5 sm:p-6">
            <h3 className="text-base font-semibold text-white">Waiting for the Mandal to accept your family</h3>
            <p className="mt-1 text-sm text-slate-300 max-w-2xl">
              The office is checking the people you listed. You will be able to use the rest of the portal as soon as it is accepted.
              You can still add or correct people here while you wait.
            </p>
            <div className="mt-4">
              <Button variant="secondary" onClick={onRegistrationChange}>Check again</Button>
            </div>
          </Card>
        )}

        {familyId && !isLoading && (status === 'None' || status === 'Not accepted') && (
          <Card glass className="p-5 sm:p-6">
            <h3 className="text-base font-semibold text-white">
              {status === 'Not accepted' ? 'Your family was not accepted yet' : 'Register your family'}
            </h3>
            {status === 'Not accepted' ? (
              <>
                <p className="mt-1 text-sm text-slate-300 max-w-2xl">
                  {registration.decidedBy ? (
                    <button
                      type="button"
                      onClick={() => onOpenVerifier?.(registration.decidedBy.MemberID)}
                      className="font-medium text-brand-300 hover:text-brand-200 hover:underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                      {registration.decidedBy.Name}
                    </button>
                  ) : 'The office'}{' '}
                  gave this reason: <span className="font-medium text-white">“{registration.reason}”</span>
                </p>
                <p className="mt-1 text-sm text-slate-300 max-w-2xl">Please fix your family list below, then send it again.</p>
              </>
            ) : (
              <p className="mt-1 text-sm text-slate-300 max-w-2xl">
                Add yourself first (relation “Self”), then everyone else who lives in your home. The Mandal then checks your family,
                and you can use the rest of the portal once it is accepted.
              </p>
            )}
            <label className="mt-4 flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
              <input
                id="registerAllListed"
                type="checkbox"
                checked={allListed}
                disabled={members.length === 0}
                onChange={(e) => setAllListed(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer disabled:cursor-not-allowed"
              />
              <span>Everyone who lives in my home is listed below.</span>
            </label>
            {members.length === 0 && <p className="mt-2 text-xs text-slate-400">Add at least yourself to continue.</p>}
            {registerError && <p role="alert" className="mt-2 text-sm text-danger-400">{registerError}</p>}
            <div className="mt-4">
              <Button variant="primary" onClick={finishRegistration} isLoading={registering} disabled={!allListed || members.length === 0}>
                {status === 'Not accepted' ? 'Send again' : 'Finish registration'}
              </Button>
            </div>
          </Card>
        )}

        {!familyId ? (
          <Alert type="warning">
            Your account is not linked to a family yet. Please sign out and sign in again, and if this stays, tell the Mandal office.
          </Alert>
        ) : isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading your family…</p>
          </div>
        ) : members.length === 0 && !error ? (
          <Card glass className="py-14 px-6 text-center">
            <CardBody className="max-w-md mx-auto flex flex-col items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-brand-950 text-brand-300 flex items-center justify-center" aria-hidden="true">
                <Users className="w-7 h-7" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-white mb-1 text-balance">
                  No family members yet
                </h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Start with yourself, then add your spouse, children and other dependents.
                </p>
              </div>
              <Button variant="primary" icon={UserPlus} onClick={() => onOpenMemberForm?.(null)} className="mt-2">
                Add first member
              </Button>
            </CardBody>
          </Card>
        ) : (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-label="Family members">
            {ordered.map((m) => (
              <FamilyMemberCard
                key={m.FamilyMemberID || m._id}
                member={m}
                isHead={head?.FamilyMemberID === m.FamilyMemberID}
                onOpen={(person) => onOpenPerson?.(person)}
              />
            ))}
          </section>
        )}

        {familyId && <PrivacyPanel />}
      </div>
    </div>
  );
}
