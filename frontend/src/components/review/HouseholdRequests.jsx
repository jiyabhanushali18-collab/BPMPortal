// src/components/review/HouseholdRequests.jsx — New families waiting to be accepted (spec §4.5, R56).
// The Verifier phones each family, checks who lives in the home, then accepts it or sends it back with a reason.
// An Administrator can look but not decide. Laid out as a list of families next to the one being checked,
// so a Verifier can work through several in a row without scrolling past the others.

import { useState, useEffect, useRef } from 'react';
import { Phone, MapPin, ChevronLeft, AlertTriangle } from 'lucide-react';
import { decideHousehold } from '../../services/staffService';
import { Button } from '../common/Button';
import { ageLabel, isAdultPerson } from '../../utils/family';
import { addressLine, addressComplete, addressFromSaved } from '../../utils/address';
import { formatDate } from '../../utils/applications';
import { fieldCls, labelCls } from '../../utils/formFields';

const waitingLabel = (days) => (days === 0 ? 'Today' : `${days} ${days === 1 ? 'day' : 'days'}`);
// 9876543210 → 98765 43210, the way people read a number out on the phone
const spacedNumber = (n) => (/^\d{10}$/.test(n || '') ? `${n.slice(0, 5)} ${n.slice(5)}` : n);
const familyName = (h) => h.RegisteredByName || 'New family';

// Ready-made reasons the Verifier can start from; the text can always be changed before sending
const REASONS = [
  'Someone who lives in your home is not listed. Please add them.',
  'We could not reach you on the number given. Please check it.',
  'Your home address is incomplete. Please add the missing parts.',
];

// The things worth looking at twice, in plain words
function concernsFor(h) {
  const found = [];
  if (!h.Address || !addressComplete(addressFromSaved(h.Address))) found.push('The home address is incomplete');
  if (h.MemberCount > 0 && h.MemberCount !== h.People.length) {
    found.push(`The family said ${h.MemberCount} ${h.MemberCount === 1 ? 'person lives' : 'people live'} in the home, but listed ${h.People.length}`);
  }
  const noPhone = h.People.filter((p) => !p.Mobile && isAdultPerson(p.DOB, p.Relation));
  if (noPhone.length > 0) found.push(`No mobile number for ${noPhone.map((p) => p.Name).join(', ')}`);
  const shared = h.People.filter((p) => p.MobileInOtherHousehold);
  if (shared.length > 0) found.push(`${shared.length === 1 ? 'A number is' : 'Numbers are'} also used by another family`);
  return found;
}

function FamilyList({ households, selectedId, onSelect }) {
  return (
    <ul className="flex flex-col gap-1" aria-label="Families waiting">
      {households.map((h) => {
        const selected = h.FamilyID === selectedId;
        const flagged = concernsFor(h).length > 0;
        return (
          <li key={h.FamilyID}>
            <button
              type="button"
              onClick={() => onSelect(h.FamilyID)}
              aria-current={selected ? 'true' : undefined}
              className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                selected ? 'bg-slate-800 ring-1 ring-inset ring-slate-700' : 'hover:bg-slate-800/60'
              }`}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className={`truncate text-sm ${selected ? 'font-medium text-white' : 'text-slate-200'}`}>{familyName(h)}</span>
                <span className="shrink-0 text-xs text-slate-500 tabular-nums">{waitingLabel(h.WaitingDays)}</span>
              </span>
              <span className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                <span className="tabular-nums">{h.People.length} {h.People.length === 1 ? 'person' : 'people'}</span>
                {flagged && (
                  <span className="inline-flex items-center gap-1 text-warning-400">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    Check
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// One number to call, with whose it is and anything to know about it
function CallRow({ person }) {
  return (
    <li className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div className="min-w-0">
        <p className="text-sm text-slate-100">{person.Name}</p>
        <p className="text-xs text-slate-400">
          {person.Relation}
          {person.MobileShared && ', uses another family member’s number'}
        </p>
      </div>
      <div className="flex items-center gap-3">
        {person.MobileInOtherHousehold && (
          <span className="inline-flex items-center gap-1 text-xs text-warning-400">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            Also used by another family
          </span>
        )}
        <a
          href={`tel:+91${person.Mobile}`}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-1.5 font-mono text-sm text-slate-100 tabular-nums transition-colors hover:bg-slate-800 hover:border-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          aria-label={`Call ${person.Name} on ${spacedNumber(person.Mobile)}`}
        >
          <Phone className="w-4 h-4 text-brand-400" aria-hidden="true" />
          {spacedNumber(person.Mobile)}
        </a>
      </div>
    </li>
  );
}

function Section({ title, children, aside }) {
  return (
    <section className="py-5 border-t border-slate-800 first:border-t-0 first:pt-0">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h4 className="text-sm font-medium text-slate-200">{title}</h4>
        {aside && <span className="text-xs text-slate-500">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function FamilyReview({ household, canDecide, onDecided, onBack }) {
  const [mode, setMode] = useState(null); // null, or 'send back' while the reason is written
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const reasonRef = useRef(null);

  // A new family on screen starts fresh
  useEffect(() => {
    setMode(null);
    setReason('');
    setError(null);
  }, [household.FamilyID]);
  useEffect(() => { if (mode) reasonRef.current?.focus(); }, [mode]);

  const decide = async (decision) => {
    if (decision === 'not accept' && !reason.trim()) {
      setError('Please write what the family needs to fix. They will read it.');
      reasonRef.current?.focus();
      return;
    }
    setBusy(decision);
    setError(null);
    try {
      const res = await decideHousehold(household.FamilyID, decision, reason);
      if (res?.success) onDecided(household.FamilyID, res.message);
      else setError(res?.message || 'We could not save this. Please try again.');
    } catch (err) {
      setError(err.message || 'We could not save this. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const signedIn = household.SignedInAs?.[0];
  const toCall = household.People.filter((p) => p.Mobile && !p.MobileShared);
  const sharing = household.People.filter((p) => p.Mobile && p.MobileShared);
  const concerns = concernsFor(household);
  const home = household.Address ? addressLine(household.Address) : '';
  const elsewhere = household.People.filter((p) => p.OwnAddress || p.TempAddress);

  return (
    <article className="rounded-xl glass-panel flex flex-col" aria-labelledby="family-title">
      <header className="px-5 sm:px-6 pt-5 pb-4 border-b border-slate-800">
        <button
          type="button"
          onClick={onBack}
          className="lg:hidden mb-3 -ml-1 inline-flex items-center gap-1 rounded text-sm text-slate-400 hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          All families
        </button>
        <h3 id="family-title" className="text-xl font-medium text-white">{familyName(household)}’s family</h3>
        <p className="mt-1 text-sm text-slate-400">
          <span className="font-mono tabular-nums">{household.FamilyID}</span>
          <span aria-hidden="true"> · </span>
          sent {formatDate(household.RegisteredAt)}, waiting {waitingLabel(household.WaitingDays).toLowerCase()}
          {signedIn?.Email && <><span aria-hidden="true"> · </span>signed in as {signedIn.Email}</>}
        </p>
      </header>

      <div className="px-5 sm:px-6 py-5">
        {concerns.length > 0 && (
          <div className="mb-5 rounded-lg border border-warning-900 bg-warning-950/40 px-4 py-3">
            <p className="flex items-center gap-2 text-sm font-medium text-warning-300">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              Worth a second look
            </p>
            <ul className="mt-1.5 flex flex-col gap-1 pl-6 text-sm text-slate-200 list-disc marker:text-warning-500">
              {concerns.map((c) => <li key={c}>{c}</li>)}
            </ul>
          </div>
        )}

        <Section title="Call the family" aside="Check who they are, and that everyone in the home is listed">
          {toCall.length === 0 ? (
            <p className="text-sm text-warning-400">No mobile number was given.</p>
          ) : (
            <ul className="divide-y divide-slate-800">
              {toCall.map((p) => <CallRow key={`${p.Name}-${p.Relation}`} person={p} />)}
            </ul>
          )}
          {sharing.length > 0 && (
            <p className="mt-3 text-xs text-slate-400">
              {sharing.map((p) => p.Name).join(', ')} {sharing.length === 1 ? 'uses' : 'use'} one of these numbers.
            </p>
          )}
        </Section>

        <Section
          title="Who lives in the home"
          aside={household.MemberCount > 0 ? `${household.People.length} listed, ${household.MemberCount} stated` : `${household.People.length} listed`}
        >
          <div className="-mx-5 sm:mx-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th scope="col" className="font-normal pb-2 pl-5 sm:pl-0 pr-4">Name</th>
                  <th scope="col" className="font-normal pb-2 pr-4">Relation</th>
                  <th scope="col" className="font-normal pb-2 pr-4">Age</th>
                  <th scope="col" className="font-normal pb-2 pr-5 sm:pr-0">Gender</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 border-t border-slate-800">
                {household.People.map((p) => (
                  <tr key={`${p.Name}-${p.Relation}`}>
                    <td className="py-2.5 pl-5 sm:pl-0 pr-4 text-slate-100">{p.Name}</td>
                    <td className="py-2.5 pr-4 text-slate-300">{p.Relation}</td>
                    <td className="py-2.5 pr-4 text-slate-300 tabular-nums whitespace-nowrap">{ageLabel(p.DOB) || <span className="text-slate-500">Not given</span>}</td>
                    <td className="py-2.5 pr-5 sm:pr-0 text-slate-300">{p.Gender}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Where they live">
          <p className="flex items-start gap-2 text-sm text-slate-200">
            <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
            {home || <span className="text-warning-400">No home address was given.</span>}
          </p>
          {elsewhere.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2 pl-6 text-sm">
              {elsewhere.map((p) => (
                <li key={`${p.Name}-${p.Relation}`} className="text-slate-300">
                  <span className="text-slate-100">{p.Name}</span>
                  {p.OwnAddress && <span className="block text-slate-400">Lives at {addressLine(p.OwnAddress)}</span>}
                  {p.TempAddress && <span className="block text-slate-400">Temporary address: {addressLine(p.TempAddress)}</span>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {/* The decision stays in reach at the bottom of the panel */}
      <footer className="mt-auto px-5 sm:px-6 py-4 border-t border-slate-800 bg-slate-950/40 rounded-b-xl">
        {!canDecide ? (
          <p className="text-sm text-slate-400">Only a Verifier can accept a family or send it back.</p>
        ) : mode === 'send back' ? (
          <div className="flex flex-col gap-3">
            <div>
              <label htmlFor="sendback-reason" className={labelCls}>What does the family need to fix?</label>
              <textarea
                id="sendback-reason"
                ref={reasonRef}
                rows={3}
                maxLength={300}
                value={reason}
                onChange={(e) => { setReason(e.target.value); setError(null); }}
                aria-describedby="sendback-hint"
                aria-invalid={Boolean(error)}
                className={`${fieldCls} !h-auto py-2`}
              />
              <p id="sendback-hint" className="mt-1.5 text-xs text-slate-400">The family reads this, fixes their list and sends it again.</p>
            </div>
            <div className="flex flex-wrap gap-2" aria-label="Start from a common reason">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => { setReason(r); setError(null); }}
                  className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 text-left transition-colors hover:bg-slate-800 hover:text-slate-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                  {r}
                </button>
              ))}
            </div>
            {error && <p role="alert" className="text-sm text-danger-400">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => decide('not accept')} isLoading={busy === 'not accept'} disabled={Boolean(busy)}>Send back to the family</Button>
              <Button variant="ghost" onClick={() => { setMode(null); setError(null); }} disabled={Boolean(busy)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {error && <p role="alert" className="text-sm text-danger-400">{error}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => decide('accept')} isLoading={busy === 'accept'} disabled={Boolean(busy)}>Accept family</Button>
              <Button variant="secondary" onClick={() => setMode('send back')} disabled={Boolean(busy)}>Send back with a reason</Button>
              <span className="w-full sm:w-auto sm:ml-auto text-xs text-slate-500">Accepting opens the rest of the portal to them</span>
            </div>
          </div>
        )}
      </footer>
    </article>
  );
}

export function HouseholdRequests({ households, canDecide, onDecided }) {
  const [selectedId, setSelectedId] = useState(null);
  const [showDetail, setShowDetail] = useState(false); // on a phone, the list and one family take turns

  // Keep a family on screen: the chosen one while it is still waiting, otherwise the one that has waited longest
  const selected = households.find((h) => h.FamilyID === selectedId) || households[0] || null;

  if (households.length === 0) return null;

  const decided = (familyId, text) => {
    // Move straight on to the next family in the list
    const i = households.findIndex((h) => h.FamilyID === familyId);
    const next = households[i + 1] || households[i - 1] || null;
    setSelectedId(next ? next.FamilyID : null);
    if (!next) setShowDetail(false);
    onDecided(familyId, text);
  };

  return (
    <section aria-labelledby="new-families-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="new-families-title" className="text-base font-medium text-white">
          New families <span className="ml-1 text-sm font-normal text-slate-400 tabular-nums">{households.length}</span>
        </h3>
        <p className="text-sm text-slate-400">They can use nothing else in the portal until they are accepted</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[17rem_minmax(0,1fr)] gap-4 items-start">
        <nav aria-label="New families" className={`rounded-xl glass-panel p-2 ${showDetail ? 'hidden lg:block' : ''}`}>
          <FamilyList
            households={households}
            selectedId={selected?.FamilyID}
            onSelect={(id) => { setSelectedId(id); setShowDetail(true); }}
          />
        </nav>
        {selected && (
          <div className={showDetail ? '' : 'hidden lg:block'}>
            <FamilyReview household={selected} canDecide={canDecide} onDecided={decided} onBack={() => setShowDetail(false)} />
          </div>
        )}
      </div>
    </section>
  );
}
