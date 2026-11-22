// src/components/review/HouseholdRequests.jsx — New households waiting to be accepted (Verifier decides, Admin only looks)

import { useState } from 'react';
import { decideHousehold } from '../../services/staffService';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { ageLabel, isAdultPerson } from '../../utils/family';
import { addressComplete } from '../../utils/address';

const fieldCls =
  'w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100' +
  ' placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:border-brand-500';

function HouseholdCard({ household, canDecide, onDecided }) {
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const decide = async (decision) => {
    if (decision === 'not accept' && !reason.trim()) {
      setError('Please give a reason the family can read.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await decideHousehold(household.FamilyID, decision, reason);
      if (res?.success) onDecided(household.FamilyID, res.message);
      else setError(res?.message || 'We could not save this. Please try again.');
    } catch (err) {
      setError(err.message || 'We could not save this. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const signedIn = household.SignedInAs?.[0];

  return (
    <article className="rounded-xl glass-panel">
      <div className="px-5 sm:px-6 py-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-white">{household.RegisteredByName || 'New family'}’s family</h3>
          <p className="mt-0.5 text-sm text-slate-400">
            {signedIn?.Email ? `Signed in as ${signedIn.Email} · ` : ''}{household.People.length} {household.People.length === 1 ? 'person' : 'people'} listed
          </p>
        </div>
        <Badge variant="brand" size="sm">{household.WaitingDays === 0 ? 'Today' : `${household.WaitingDays} ${household.WaitingDays === 1 ? 'day' : 'days'} waiting`}</Badge>
      </div>

      <p className="px-5 sm:px-6 py-3 border-t border-slate-800 text-sm text-slate-300">
        <span className="text-slate-500">Address: </span>
        {household.Address && addressComplete({ house: household.Address.House, street: household.Address.Street, area: household.Address.Area, landmark: household.Address.Landmark, pincode: household.Address.Pincode })
          ? `${household.Address.House}, ${household.Address.Street}, ${household.Address.Area}, ${household.Address.Landmark}, PIN ${household.Address.Pincode}`
          : <span className="text-warning-400">Not given</span>}
      </p>

      <ul className="px-5 sm:px-6 py-3 border-t border-slate-800 divide-y divide-slate-800 text-sm">
        {household.People.map((p) => (
          <li key={`${p.Name}-${p.Relation}`} className="py-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <span className="font-medium text-slate-100">{p.Name}</span>
            <span className="text-slate-400">{[p.Relation, ageLabel(p.DOB), p.Gender].filter(Boolean).join(' · ')}</span>
            {p.OwnAddress && (
              <span className="basis-full text-slate-300">
                <span className="text-slate-500">Lives at: </span>
                {p.OwnAddress.House}, {p.OwnAddress.Street}, {p.OwnAddress.Area}, {p.OwnAddress.Landmark}, PIN {p.OwnAddress.Pincode}
              </span>
            )}
            {p.TempAddress && (
              <span className="basis-full text-slate-300">
                <span className="text-slate-500">Temporary address: </span>
                {p.TempAddress.House}, {p.TempAddress.Street}, {p.TempAddress.Area}, {p.TempAddress.Landmark}, PIN {p.TempAddress.Pincode}
              </span>
            )}
            {!p.Mobile && isAdultPerson(p.DOB, p.Relation) && (
              <span className="basis-full text-warning-400">No mobile number given</span>
            )}
            {p.Mobile && (
              <span className="basis-full text-slate-300 tabular-nums">
                {p.Mobile}
                {p.MobileShared && <span className="text-slate-500"> · another family member’s number</span>}
                {p.MobileInOtherHousehold && <span className="ml-2 text-xs font-medium px-1.5 py-0.5 rounded bg-warning-950 text-warning-300">Also used by another family</span>}
              </span>
            )}
          </li>
        ))}
      </ul>

      {canDecide ? (
        <div className="px-5 sm:px-6 py-4 border-t border-slate-800">
          {declining && (
            <div className="mb-3">
              <label htmlFor={`reason-${household.FamilyID}`} className="block text-sm font-medium text-slate-200 mb-1.5">
                Reason <span className="font-normal text-slate-500">(the family will read this)</span>
              </label>
              <textarea
                id={`reason-${household.FamilyID}`}
                rows={2}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={fieldCls}
                placeholder="For example: Please add your parents who live with you."
              />
            </div>
          )}
          {error && <p role="alert" className="mb-3 text-sm text-danger-400">{error}</p>}
          <div className="flex flex-wrap gap-2">
            {!declining ? (
              <>
                <Button variant="primary" onClick={() => decide('accept')} isLoading={busy}>Accept family</Button>
                <Button variant="secondary" onClick={() => setDeclining(true)} disabled={busy}>Not accept…</Button>
              </>
            ) : (
              <>
                <Button variant="danger" onClick={() => decide('not accept')} isLoading={busy}>Send back with this reason</Button>
                <Button variant="secondary" onClick={() => { setDeclining(false); setError(null); }} disabled={busy}>Cancel</Button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function HouseholdRequests({ households, canDecide, onDecided }) {
  if (households.length === 0) return null;
  return (
    <section className="flex flex-col gap-4" aria-label="New families">
      <div>
        <h3 className="text-base font-semibold text-white">New families ({households.length})</h3>
        <p className="mt-1 text-sm text-slate-400 max-w-2xl">
          Phone the number shown and check who they are and that everyone in the home is listed. Until you accept them, they can see nothing else in the portal.
          {!canDecide && ' Only a Verifier can accept a family.'}
        </p>
      </div>
      {households.map((h) => (
        <HouseholdCard key={h.FamilyID} household={h} canDecide={canDecide} onDecided={onDecided} />
      ))}
    </section>
  );
}
