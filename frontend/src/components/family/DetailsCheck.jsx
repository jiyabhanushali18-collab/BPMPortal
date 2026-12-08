// src/components/family/DetailsCheck.jsx — The yearly check-up (spec R14)
// Once every 12 months, before the next application is sent, someone in the household confirms that
// everyone's class, school or college, job and income are still correct, or fixes what changed first.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../common/Button';
import { confirmFamilyDetails } from '../../services/familyService';
import { isStudentMember, sortMembers, occupationText, relationOf, myRecord } from '../../utils/family';
import { useAuth } from '../../hooks/useAuth';
import { formatAmount, formatDate } from '../../utils/applications';
import { TAB_PATHS } from '../../utils/routes';
import { Check, ClipboardCheck } from 'lucide-react';

// What may have changed in a year, for one person, in plain words
function personLine(m) {
  const student = isStudentMember(m);
  return [
    student && (m.EducationLevel || m.CurrentClass || m.Education) && `studying ${m.EducationLevel || m.CurrentClass || m.Education}`,
    student && m.SchoolCollege,
    !student && occupationText(m),
    m.AnnualIncome > 0 && `earns ${formatAmount(m.AnnualIncome)} a year`,
  ].filter(Boolean).join(', ') || 'No class, school, job or income given';
}

// `members`: show each person (the Apply form). Without them, the people listed on the page are meant (the Family Hub).
export function DetailsCheck({ members, lastCheckedAt, onConfirmed }) {
  const { user } = useAuth();
  const mine = members ? myRecord(members, user) : null; // shown as "You"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await confirmFamilyDetails();
      onConfirmed?.(res);
    } catch (err) {
      setError(err.message || 'We could not save this. Please try again.');
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="details-check-title" className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-3">
      <h3 id="details-check-title" className="flex items-center gap-2 text-base font-semibold text-white">
        <ClipboardCheck className="w-5 h-5 shrink-0 text-brand-400" aria-hidden="true" />
        Please check your family’s details
      </h3>
      <p className="text-sm text-slate-300">
        Once a year, before the next application is sent, please check that everyone’s class, school or college, job and income are still correct.
        The Mandal decides support on today’s facts. It takes about a minute.
        {lastCheckedAt && <> Last checked {formatDate(lastCheckedAt)}.</>}
      </p>

      {members && (
        <ul className="rounded-lg border border-slate-800 divide-y divide-slate-800">
          {sortMembers(members).map((m) => (
            <li key={m.FamilyMemberID} className="px-3 sm:px-4 py-2.5">
              <p className="text-sm font-medium text-white">
                {m.Name}
                <span className="font-normal text-slate-400"> · {m === mine ? 'You' : relationOf(m, members, { short: true, me: user })}</span>
              </p>
              <p className="text-sm text-slate-300">{personLine(m)}</p>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <Button variant="primary" icon={Check} onClick={confirm} isLoading={busy}>Yes, all correct</Button>
        {members ? (
          <Link
            to={TAB_PATHS.family}
            className="inline-flex items-center justify-center h-10 px-4 rounded-xl text-sm font-medium text-slate-200 border border-slate-700 hover:border-brand-500 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            Something changed: fix it in the Family Hub
          </Link>
        ) : (
          <p className="text-sm text-slate-400 sm:self-center">If something changed, open that person below and fix it first.</p>
        )}
      </div>
      {members && <p className="text-xs text-slate-400">Your application form is saved, so you can come back to it after fixing anything.</p>}
      {error && <p role="alert" className="text-sm text-danger-400">{error}</p>}
    </section>
  );
}
