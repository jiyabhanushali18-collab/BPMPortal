// src/pages/FamilyHubPage.jsx — Family registry

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchFamilyMembers, registerHousehold } from '../services/familyService';
import { FamilyMemberCard } from '../components/family/FamilyMemberCard';
import { HomeAddressCard } from '../components/family/HomeAddressCard';
import { isStudentMember, getFamilyHead, sortMembers, missingDetails } from '../utils/family';
import { Card, CardBody } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { Users, UserPlus, ShieldCheck } from 'lucide-react';
import { formatDate } from '../utils/applications';

export function FamilyHubPage({ registration, onRegistrationChange, onOpenVerifier, onSelectStudentForAid, onOpenMemberForm, onOpenPerson, notice, onNoticeShown }) {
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
        setRegisterError(res?.message || 'We could not register your household. Please try again.');
      }
    } catch (err) {
      setRegisterError(err.message || 'We could not register your household. Please try again.');
    } finally {
      setRegistering(false);
    }
  };

  const status = registration?.status || 'None';

  const head = getFamilyHead(members);
  const ordered = sortMembers(members);
  const studentCount = members.filter(isStudentMember).length;
  const needDetails = members.filter((m) => missingDetails(m).length > 0).length;
  const summary = [
    { label: members.length === 1 ? 'member' : 'members', value: members.length },
    { label: studentCount === 1 ? 'student' : 'students', value: studentCount },
  ];

  return (
    <div className="w-full animate-fade-in">
      {/* Header band */}
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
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

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {message && <Alert type="success" onDismiss={() => setMessage(null)}>{message}</Alert>}

        {error && (
          <Alert type="error" onDismiss={() => setError(null)}>
            {error}{' '}
            <button type="button" onClick={loadMembers} className="underline cursor-pointer font-medium">Try again</button>
          </Alert>
        )}

        {familyId && !isLoading && status === 'Accepted' && registration.decidedBy && (
          <div className="rounded-xl border border-success-800 bg-success-950/40 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="flex items-center gap-2 font-semibold text-success-300">
              <ShieldCheck className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
              Your household is verified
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
            <h3 className="text-base font-semibold text-white">Waiting for the Mandal to accept your household</h3>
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
              {status === 'Not accepted' ? 'Your household was not accepted yet' : 'Register your household'}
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
                Add yourself first (relation “Self”), then everyone else who lives in your home. The Mandal then checks your household,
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

        {familyId && !isLoading && members.length > 0 && (
          <HomeAddressCard onSaved={(text) => { setMessage(text); setTimeout(() => setMessage(null), 5000); }} />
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
                onApplyAid={status === 'Accepted' ? onSelectStudentForAid : undefined}
              />
            ))}
            <button
              type="button"
              onClick={() => onOpenMemberForm?.(null)}
              className="min-h-[9rem] rounded-xl border border-dashed border-slate-700 hover:border-brand-500 hover:bg-brand-950/30 flex flex-col items-center justify-center gap-2 text-sm font-medium text-slate-300 hover:text-white cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <UserPlus className="w-6 h-6 text-brand-400" aria-hidden="true" />
              Add family member
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
