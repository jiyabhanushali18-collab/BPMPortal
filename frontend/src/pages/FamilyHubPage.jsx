// src/pages/FamilyHubPage.jsx — Family registry

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchFamilyMembers } from '../services/familyService';
import { FamilyMemberCard } from '../components/family/FamilyMemberCard';
import { isStudentMember, getFamilyHead, sortMembers, missingDetails } from '../utils/family';
import { Card, CardBody } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { Users, UserPlus } from 'lucide-react';

export function FamilyHubPage({ onSelectStudentForAid, onOpenMemberForm, onOpenPerson, notice, onNoticeShown }) {
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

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
                onApplyAid={onSelectStudentForAid}
              />
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
