// src/pages/MemberPage.jsx — One family member: their details, their applications, and (carefully) removing them

import { useState, useEffect, useCallback } from 'react';
import { FormPage } from '../components/layout/FormPage';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { fetchMemberProfile, fetchFamilyMembers, deleteFamilyMember } from '../services/familyService';
import { statusVariant, statusLabel, formatAmount, formatDate, amountOf } from '../utils/applications';
import { isEarner } from '../utils/education';
import { useAuth } from '../hooks/useAuth';
import { ageLabel, getFamilyHead, isStudentMember, missingDetails, getInitials, isAdultPerson, occupationText, relationOf } from '../utils/family';
import { addressLine } from '../utils/address';
import { Pencil, Trash2 } from 'lucide-react';

const yesNo = (v) => (v ? 'Yes' : 'No');
// A Yes or No question that may not have been answered yet (shown as empty then)
const answerText = (v) => (v === true ? 'Yes' : v === false ? 'No' : '');

// Asks before removing. Focus starts on Cancel, so an accidental Enter does not remove anyone, and Escape closes it.
function ConfirmRemove({ name, busy, error, onCancel, onConfirm }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="remove-title"
      aria-describedby="remove-desc"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 animate-fade-in"
    >
      <div className="glass-panel rounded-xl p-6 max-w-sm w-full flex flex-col gap-4 shadow-raised">
        <h3 id="remove-title" className="text-base font-semibold text-white">Remove {name} from your family?</h3>
        <p id="remove-desc" className="text-sm text-slate-300">
          Their details will be deleted from your family. This cannot be undone. Applications that are already finished keep their name.
        </p>
        {error && <p role="alert" className="text-sm text-danger-400">{error}</p>}
        <div className="flex items-center justify-end gap-3">
          <Button autoFocus variant="secondary" size="sm" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="danger" size="sm" onClick={onConfirm} isLoading={busy}>Remove</Button>
        </div>
      </div>
    </div>
  );
}

function Details({ title, rows }) {
  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <h3 className="text-base font-semibold text-white mb-4">{title}</h3>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className={value ? 'text-slate-200 break-words' : 'text-slate-500'}>{value || 'Not added'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function MemberPage({ familyId, memberId, notice, onBack, onEdit, onOpenApplication, onRemoved }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [head, setHead] = useState(null);
  const [people, setPeople] = useState([]); // the family, to say whom a relation is to ("Son of Suraj")
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [profile, household] = await Promise.all([fetchMemberProfile(memberId), fetchFamilyMembers(familyId)]);
      setData(profile);
      setHead(getFamilyHead(household));
      setPeople(household);
    } catch (err) {
      setError(err.message || 'We could not load this person.');
    }
  }, [memberId, familyId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error || !data) {
    return (
      <FormPage backLabel="Back to Family Hub" onBack={onBack} title="Family member">
        {error ? (
          <>
            <Alert type="error">{error}</Alert>
            <div><Button variant="secondary" onClick={load}>Try again</Button></div>
          </>
        ) : (
          <div className="py-16 flex flex-col items-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading…</p>
          </div>
        )}
      </FormPage>
    );
  }

  const { member, applications, removal } = data;
  const firstName = member.Name.split(' ')[0];
  const isHead = head?.FamilyMemberID === member.FamilyMemberID;
  const missing = missingDetails(member);
  const age = ageLabel(member.DOB);

  const handleRemove = async () => {
    setRemoving(true);
    setRemoveError(null);
    try {
      const res = await deleteFamilyMember(member.FamilyMemberID);
      // In an accepted family, removing someone waits for the office (spec R73)
      onRemoved(res?.pending ? res.message : `${member.Name} was removed from your family.`);
    } catch (err) {
      setRemoveError(err.message || 'We could not remove this person.');
      setRemoving(false);
    }
  };

  return (
    <FormPage
      backLabel="Back to Family Hub"
      onBack={onBack}
      title={member.Name}
      subtitle={[relationOf(member, people, { me: user }), age].filter(Boolean).join(' · ')}
      headerExtra={
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-3">
          <span
            className="w-11 h-11 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center text-sm font-medium"
            aria-hidden="true"
          >
            {getInitials(member.Name)}
          </span>
          {isHead && <Badge variant="brand" size="sm">Family head</Badge>}
          {isStudentMember(member) && <Badge variant="info" size="sm">Student</Badge>}
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <Button variant="secondary" icon={Pencil} onClick={() => onEdit(member)}>Edit details</Button>
          </div>
        </div>
      }
    >
      {notice && <Alert type="success">{notice}</Alert>}

      {member.HeldAsDuplicate && (
        <Alert type="warning">The office found that {firstName} is registered in another family. Nothing can be approved or paid for {firstName} here. Please call the Mandal office.</Alert>
      )}

      {missing.length > 0 && (
        <section className="rounded-xl border border-warning-900 bg-warning-950/40 p-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-200">
            Please add {missing.join(' and ')} for {firstName}. {missing.includes('date of birth') && 'The oldest adult is shown as the family head.'}
          </p>
          <Button size="sm" variant="secondary" onClick={() => onEdit(member)}>Add it now</Button>
        </section>
      )}

      <Details
        title="Personal details"
        rows={[
          ['Name as on Aadhaar', member.AadhaarName],
          ['Date of birth', member.DOB ? `${formatDate(member.DOB)}${age ? ` (${age})` : ''}` : ''],
          ['Gender', member.Gender],
          ...(isAdultPerson(member.DOB, member.Relation) ? [['Mobile', member.Mobile ? `${member.Mobile}${member.MobileShared ? ' (another family member’s number)' : ''}` : '']] : []),
          ...(isAdultPerson(member.DOB, member.Relation) ? [['Email', member.Email]] : []),
          ['Address', member.SameAddress === false && member.Address ? addressLine(member.Address) : 'Same as the family'],
          ...(member.HasTempAddress && member.TempAddress ? [['Temporary address', addressLine(member.TempAddress)]] : []),
          ['Blood group', member.BloodGroup],
          ...(isAdultPerson(member.DOB, member.Relation) ? [['Marital status', member.MaritalStatus || (member.IsMarried ? 'Married' : '')]] : []),
          ...(isAdultPerson(member.DOB, member.Relation) ? [
            ['Bharapar Pragati Mandal member', member.BpmMember === true && member.BpmDepartment ? `Yes, ${member.BpmDepartment}` : answerText(member.BpmMember)],
            ['BPM Lifetime member', answerText(member.BpmLifetimeMember)],
            ...(member.BpmMember === true ? [['Committee position', member.BpmCommittee === true ? [member.BpmPosition, member.BpmTerm && member.BpmTerm.replace('-', ' to ')].filter(Boolean).join(', ') : answerText(member.BpmCommittee)]] : []),
          ] : []),
          ['Status', member.LifeStatus],
          ['Medical insurance', member.MedInsurance
            ? ['Yes', member.MedInsuranceType, member.MedInsuranceDetails, member.MedInsuranceAmount > 0 && `covers ${formatAmount(member.MedInsuranceAmount)}`].filter(Boolean).join(', ')
            : 'No'],
          ['Life insurance', member.LifeInsuranceAmount > 0 ? formatAmount(member.LifeInsuranceAmount) : ''],
          ...(!isAdultPerson(member.DOB, member.Relation) ? [['Parent or guardian consent', member.GuardianConsent?.At
            ? `Given by ${member.GuardianConsent.ByName} on ${formatDate(member.GuardianConsent.At)}`
            : '']] : []),
        ]}
      />

      <Details
        title="Education and work"
        rows={[
          ['Current level of education', member.EducationLevel],
          ['Faculty / field of study', member.Stream],
          ['Occupation', occupationText(member)],
          ...(isStudentMember(member) ? [
            ['School or college', member.SchoolCollege],
            ['Course', member.Education],
            ['Education board', member.Board],
            ['Last result', [member.ResultStatus, member.LastResultPct !== null && member.LastResultPct !== undefined && `${member.LastResultPct}%`].filter(Boolean).join(', ')],
            ['Stays in a hostel', yesNo(member.InHostel)],
          ] : []),
          ...(isEarner(member.Occupation) ? [['Yearly income', member.AnnualIncome > 0 ? formatAmount(member.AnnualIncome) : '']] : []),
        ]}
      />

      {(member.Hobby || member.Ambition) && (
        <Details
          title="Interests"
          rows={[
            ['Hobby or interest', member.Hobby],
            ['Wants to become', member.Ambition],
          ]}
        />
      )}

      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white mb-4">Applications for {firstName}</h3>
        {applications.length === 0 ? (
          <p className="text-sm text-slate-400">No applications yet.</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {applications.map((app) => (
              <li key={app.AppID} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenApplication(app)}
                    className="text-left text-sm font-medium text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    {app.Category}{app.CourseName ? ` — ${app.CourseName}` : ''}
                  </button>
                  <p className="text-xs text-slate-500">{app.AppUID} · {formatDate(app.SubmittedDate)}</p>
                </div>
                <div className="flex items-center gap-3">
                  {amountOf(app).main && <span className="text-sm font-semibold text-white tabular-nums">{amountOf(app).main}</span>}
                  <Badge variant={statusVariant(app.Status)} size="sm">{statusLabel(app.Status, app.CurrentStep)}</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Removing is deliberately out of the way, and explained when it is not possible */}
      <section className="rounded-xl border border-slate-800 p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white">Remove from family</h3>
        <p className="mt-1 text-sm text-slate-400 max-w-xl">
          {removal.allowed
            ? `Take ${firstName} out of your family if they were added by mistake or no longer belong here.`
            : removal.reason}
        </p>
        <div className="mt-4">
          <Button variant="secondary" icon={Trash2} disabled={!removal.allowed} onClick={() => { setRemoveError(null); setConfirming(true); }}>
            Remove {firstName}
          </Button>
        </div>
      </section>

      {confirming && (
        <ConfirmRemove
          name={member.Name}
          busy={removing}
          error={removeError}
          onCancel={() => setConfirming(false)}
          onConfirm={handleRemove}
        />
      )}
    </FormPage>
  );
}
