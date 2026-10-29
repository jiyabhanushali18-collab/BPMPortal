// src/pages/ApproverProfilePage.jsx — Who decided on your application, and what they decided for your family.
// Deliberately shows no personal contact details: questions go to the Mandal office.

import { useState, useEffect, useCallback } from 'react';
import { FormPage } from '../components/layout/FormPage';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { fetchApproverProfile } from '../services/applicationService';
import { fetchHouseholdPerson } from '../services/familyService';
import { eventPhrase, formatAmount, formatDate } from '../utils/applications';
import { getInitials } from '../utils/family';

// `appId` is null when the profile is opened from the Family Hub (who verified the household)
export function ApproverProfilePage({ appId, memberId, onBack, onOpenApplication }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(appId ? await fetchApproverProfile(appId, memberId) : await fetchHouseholdPerson(memberId));
    } catch (err) {
      setError(err.message || 'We could not load this profile.');
    }
  }, [appId, memberId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error || !data) {
    return (
      <FormPage backLabel={appId ? 'Back to the application' : 'Back to Family Hub'} onBack={onBack} title="Profile">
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

  const { person, decisions } = data;
  const firstName = person.Name.split(' ')[0];

  return (
    <FormPage
      backLabel={appId ? 'Back to the application' : 'Back to Family Hub'}
      onBack={onBack}
      title={person.Name}
      subtitle={person.Designation || person.RoleTitle}
      headerExtra={
        <div className="mt-4 flex items-center gap-3">
          <span
            className="w-11 h-11 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center text-sm font-semibold"
            aria-hidden="true"
          >
            {getInitials(person.Name)}
          </span>
          <Badge variant="brand" size="sm">{person.RoleTitle}</Badge>
        </div>
      }
    >
      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white mb-4">About</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Role in this portal</dt>
            <dd className="text-slate-200">{person.RoleTitle}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Position in the Mandal</dt>
            <dd className={person.Designation ? 'text-slate-200' : 'text-slate-500'}>{person.Designation || 'Not added'}</dd>
          </div>
        </dl>
        <p className="mt-5 pt-5 border-t border-slate-800 text-sm text-slate-400">
          If you have a question about a decision, please contact the Mandal office. Personal contact details are not shared here.
        </p>
      </section>

      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white mb-4">What {firstName} decided for your family</h3>
        <ul className="divide-y divide-slate-800">
          {decisions.map((d, i) => (
            <li key={`${d.AppID || 'household'}-${d.At}-${i}`} className="py-4 first:pt-0 last:pb-0">
              {d.Kind === 'household' ? (
                <div className="min-w-0">
                  <p className="text-sm text-slate-100">
                    <span className="font-medium text-white">Your household:</span>{' '}
                    {d.Action === 'accepted' ? 'accepted it, so your family can use the portal' : 'did not accept it yet'}
                  </p>
                  {d.Comment && <p className="mt-1 text-sm text-slate-400">“{d.Comment}”</p>}
                  <p className="mt-1 text-xs text-slate-500">Household check · {formatDate(d.At)}</p>
                </div>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <p className="text-sm text-slate-100">
                      <span className="font-medium text-white">{d.ApplicantName}’s {d.Category.toLowerCase()}:</span>{' '}
                      {eventPhrase({ Action: d.Action, Stage: d.Stage, Amount: d.Amount })}
                    </p>
                    {d.Comment && <p className="mt-1 text-sm text-slate-400">“{d.Comment}”</p>}
                    <p className="mt-1 text-xs text-slate-500">{d.AppUID} · {d.Stage} · {formatDate(d.At)}{d.Amount ? ` · ${formatAmount(d.Amount)}` : ''}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenApplication({ AppID: d.AppID })}
                    className="text-sm font-medium text-brand-400 hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    View application →
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </FormPage>
  );
}
