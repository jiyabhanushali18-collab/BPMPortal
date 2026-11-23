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
                    <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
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

// One person in the home: name and facts on the left, one thing on the right (their number to call, or why there
// is none). A problem with the number is said once, under the name, where it belongs.
function PersonRow({ person }) {
  const adult = isAdultPerson(person.DOB, person.Relation);
  const facts = [person.Relation, ageLabel(person.DOB) || 'age not given', person.Gender].filter(Boolean).join(' · ');
  const calls = person.Mobile && !person.MobileShared;
  return (
    <li className="py-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
      <div className="min-w-0">
        <p className="text-sm text-slate-100">{person.Name}</p>
        <p className="text-xs text-slate-500">{facts}</p>
        {person.MobileInOtherHousehold && (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-warning-400">
            <AlertTriangle className="w-3 h-3 flex-shrink-0" strokeWidth={2} aria-hidden="true" />
            Number also used by another family
          </p>
        )}
      </div>
      {calls ? (
        <a
          href={`tel:+91${person.Mobile}`}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-slate-200 tabular-nums whitespace-nowrap transition-colors duration-150 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          aria-label={`Call ${person.Name} on ${spacedNumber(person.Mobile)}`}
        >
          <Phone className="w-3.5 h-3.5 text-brand-400" strokeWidth={1.75} aria-hidden="true" />
          {spacedNumber(person.Mobile)}
        </a>
      ) : (
        <span className={`px-2 text-xs text-right ${!person.Mobile && adult ? 'text-warning-400' : 'text-slate-500'}`}>
          {person.Mobile ? 'Uses a family number' : 'No number'}
        </span>
      )}
    </li>
  );
}

// A short block in the side column
function Side({ title, note, children }) {
  return (
    <section>
      <h4 className="flex items-center gap-2 text-xs text-slate-500">
        {title}
        {note && <span className="inline-flex items-center gap-1 text-warning-400"><AlertTriangle className="w-3 h-3" strokeWidth={2} aria-hidden="true" />{note}</span>}
      </h4>
      <div className="mt-1.5">{children}</div>
    </section>
  );
}

// One family, laid out in the order a Verifier works: decide at the top (always in view), then what to check, then
// the people to call, with the address beside them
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
  const concerns = concernsFor(household);
  const home = household.Address ? addressLine(household.Address) : '';
  const elsewhere = household.People.filter((p) => p.OwnAddress || p.TempAddress);
  const counted = household.MemberCount > 0 ? `${household.People.length} listed, ${household.MemberCount} stated` : `${household.People.length} listed`;
  const countOff = household.MemberCount > 0 && household.MemberCount !== household.People.length;
  const addressOk = Boolean(household.Address) && addressComplete(addressFromSaved(household.Address));

  return (
    <article className="rounded-xl glass-panel" aria-labelledby="family-title">
      {/* Who, and the decision, side by side at the top */}
      <header className="px-5 sm:px-6 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="lg:hidden mb-2 -ml-1 inline-flex items-center gap-1 rounded text-sm text-slate-400 hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <ChevronLeft className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            All families
          </button>
          <h3 id="family-title" className="text-lg font-semibold text-white">{familyName(household)}’s family</h3>
          <p className="mt-0.5 text-sm text-slate-400">
            Sent {formatDate(household.RegisteredAt)}, waiting {waitingLabel(household.WaitingDays).toLowerCase()}
            <span aria-hidden="true"> · </span>
            <span className="font-mono text-xs text-slate-500">{household.FamilyID}</span>
          </p>
          {concerns.length > 0 && (
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-warning-300" title={concerns.join('. ')}>
              <AlertTriangle className="w-4 h-4 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {concerns.length === 1 ? '1 thing to check, marked below' : `${concerns.length} things to check, marked below`}
              <span className="sr-only">: {concerns.join('. ')}</span>
            </p>
          )}
        </div>
        {canDecide ? (
          mode !== 'send back' && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => decide('accept')} isLoading={busy === 'accept'} disabled={Boolean(busy)}>Accept family</Button>
              <Button variant="secondary" onClick={() => { setMode('send back'); setError(null); }} disabled={Boolean(busy)}>Send back</Button>
            </div>
          )
        ) : (
          <p className="text-sm text-slate-500">Only a Verifier can accept a family or send it back</p>
        )}
        {error && mode !== 'send back' && <p role="alert" className="basis-full text-sm text-danger-400">{error}</p>}
      </header>

      {/* Sending back: the reason is written right here, under the buttons that opened it */}
      {canDecide && mode === 'send back' && (
        <div className="px-5 sm:px-6 py-4 border-b border-slate-800 bg-slate-800/30 flex flex-col gap-3">
          <div>
            <label htmlFor="sendback-reason" className={labelCls}>What does the family need to fix?</label>
            <textarea
              id="sendback-reason"
              ref={reasonRef}
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => { setReason(e.target.value); setError(null); }}
              aria-describedby="sendback-hint"
              aria-invalid={Boolean(error)}
              className={`${fieldCls} !h-auto py-2`}
            />
            <p id="sendback-hint" className="mt-1.5 text-xs text-slate-500">The family reads this, fixes their list and sends it again.</p>
          </div>
          <div className="flex flex-wrap gap-2" aria-label="Start from a common reason">
            {REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => { setReason(r); setError(null); }}
                className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 text-left transition-colors duration-150 hover:bg-slate-800 hover:text-slate-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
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
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_16rem]">
        {/* Everyone in the home, with the numbers to call */}
        <section className="px-5 sm:px-6 py-3 min-w-0" aria-labelledby="people-title">
          <div className="flex items-baseline justify-between gap-3">
            <h4 id="people-title" className="text-sm font-medium text-slate-200">Who lives in the home</h4>
            <span className={`inline-flex items-center gap-1 text-xs tabular-nums ${countOff ? 'text-warning-400' : 'text-slate-500'}`}>
              {countOff && <AlertTriangle className="w-3 h-3" strokeWidth={2} aria-hidden="true" />}
              {counted}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">Call to check who they are, and that everyone in the home is listed</p>
          <ul className="mt-2 divide-y divide-slate-800 border-t border-slate-800">
            {household.People.map((p) => <PersonRow key={`${p.Name}-${p.Relation}`} person={p} />)}
          </ul>
        </section>

        {/* Where they live, and the account they used */}
        {/* Where they live, beside the people */}
        <aside className="px-5 sm:px-6 py-4 flex flex-col gap-4 border-t md:border-t-0 md:border-l border-slate-800" aria-label="About this family">
          <Side title="Home address" note={addressOk ? null : 'Incomplete'}>
            <p className="flex items-start gap-2 text-sm text-slate-200">
              <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
              {home || <span className="text-warning-400">Not given</span>}
            </p>
          </Side>
          {elsewhere.length > 0 && (
            <Side title="Living elsewhere">
              <ul className="flex flex-col gap-2 text-sm">
                {elsewhere.map((p) => (
                  <li key={`${p.Name}-${p.Relation}`}>
                    <span className="text-slate-100">{p.Name}</span>
                    {p.OwnAddress && <span className="block text-slate-400">{addressLine(p.OwnAddress)}</span>}
                    {p.TempAddress && <span className="block text-slate-400">Temporary: {addressLine(p.TempAddress)}</span>}
                  </li>
                ))}
              </ul>
            </Side>
          )}
          {signedIn?.Email && (
            <Side title="Signed in as">
              <p className="text-sm text-slate-300 break-all">{signedIn.Email}</p>
            </Side>
          )}
        </aside>
      </div>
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
    <section aria-labelledby="new-families-title" className="flex flex-col gap-3">
      <h3 id="new-families-title" className="sr-only">New families</h3>

      <div className="grid grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)] gap-4 items-start">
        <nav aria-label="New families" className={`rounded-xl glass-panel p-2 lg:sticky lg:top-4 ${showDetail ? 'hidden lg:block' : ''}`}>
          <p className="px-3 pt-1 pb-2 text-xs text-slate-500">Oldest first. They can use nothing else in the portal until accepted.</p>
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
