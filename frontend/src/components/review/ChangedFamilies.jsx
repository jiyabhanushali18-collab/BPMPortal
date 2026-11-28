// src/components/review/ChangedFamilies.jsx — Accepted families whose checked details changed (spec R73)
// A change to a name, relation, date of birth, gender, phone number, address, who is in the family or how many
// people there are waits here. Nothing has changed in the family's details yet: accepting puts the change in,
// sending it back leaves the details as they were and tells the family why. Only a Verifier decides; an
// Administrator can look. Laid out like "New families": the list beside the family being checked.

import { useState, useEffect, useRef } from 'react';
import { Phone, ChevronLeft } from 'lucide-react';
import { decideHouseholdChanges } from '../../services/staffService';
import { Button } from '../common/Button';
import { formatDate } from '../../utils/applications';
import { fieldCls, labelCls } from '../../utils/formFields';

const waitingLabel = (days) => (days === 0 ? 'Today' : `${days} ${days === 1 ? 'day' : 'days'}`);
const spacedNumber = (n) => (/^\d{10}$/.test(n || '') ? `${n.slice(0, 5)} ${n.slice(5)}` : n);
const familyName = (f) => f.RegisteredByName || f.FamilyID;

function FamilyList({ families, selectedId, onSelect }) {
  return (
    <ul className="flex flex-col gap-1" aria-label="Families with changes">
      {families.map((f) => {
        const selected = f.FamilyID === selectedId;
        return (
          <li key={f.FamilyID}>
            <button
              type="button"
              onClick={() => onSelect(f.FamilyID)}
              aria-current={selected ? 'true' : undefined}
              className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                selected ? 'bg-slate-800 ring-1 ring-inset ring-slate-700' : 'hover:bg-slate-800/60'
              }`}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className={`truncate text-sm ${selected ? 'font-medium text-white' : 'text-slate-200'}`}>{familyName(f)}</span>
                <span className="shrink-0 text-xs text-slate-500 tabular-nums">{waitingLabel(f.WaitingDays)}</span>
              </span>
              <span className="mt-0.5 block text-xs text-slate-400 tabular-nums">
                {f.Changes.length} {f.Changes.length === 1 ? 'change' : 'changes'}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function FamilyChanges({ family, canDecide, onDecided, onBack }) {
  const [mode, setMode] = useState(null); // null, or 'send back' while the reason is written
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const reasonRef = useRef(null);

  useEffect(() => { setMode(null); setReason(''); setError(null); }, [family.FamilyID, family.Version]);
  useEffect(() => { if (mode) reasonRef.current?.focus(); }, [mode]);

  const decide = async (decision) => {
    if (decision === 'send back' && !reason.trim()) {
      setError('Please write why, so the family knows. They will read it.');
      reasonRef.current?.focus();
      return;
    }
    setBusy(decision);
    setError(null);
    try {
      const res = await decideHouseholdChanges(family.FamilyID, decision, family.Version, reason);
      if (res?.success) onDecided(family.FamilyID, res.message);
      else setError(res?.message || 'We could not save this. Please try again.');
    } catch (err) {
      setError(err.message || 'We could not save this. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const callable = family.People.filter((p) => p.Mobile && !p.MobileShared);

  return (
    <article className="rounded-xl glass-panel" aria-labelledby="changed-family-title">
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
          <h3 id="changed-family-title" className="text-lg font-semibold text-white">{familyName(family)}’s family</h3>
          <p className="mt-0.5 text-sm text-slate-400">
            Sent by {family.ByName} on {formatDate(family.At)}
            <span aria-hidden="true"> · </span>
            <span className="font-mono text-xs text-slate-500">{family.FamilyID}</span>
          </p>
        </div>
        {canDecide ? (
          mode !== 'send back' && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => decide('accept')} isLoading={busy === 'accept'} disabled={Boolean(busy)}>Accept changes</Button>
              <Button variant="secondary" onClick={() => { setMode('send back'); setError(null); }} disabled={Boolean(busy)}>Send back</Button>
            </div>
          )
        ) : (
          <p className="text-sm text-slate-500">Only a Verifier can accept or send back changes</p>
        )}
        {error && mode !== 'send back' && <p role="alert" className="basis-full text-sm text-danger-400">{error}</p>}
      </header>

      {canDecide && mode === 'send back' && (
        <div className="px-5 sm:px-6 py-4 border-b border-slate-800 bg-slate-800/30 flex flex-col gap-3">
          <div>
            <label htmlFor="changes-reason" className={labelCls}>Why are these changes not accepted?</label>
            <textarea
              id="changes-reason"
              ref={reasonRef}
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => { setReason(e.target.value); setError(null); }}
              aria-describedby="changes-hint"
              aria-invalid={Boolean(error)}
              className={`${fieldCls} !h-auto py-2`}
            />
            <p id="changes-hint" className="mt-1.5 text-xs text-slate-500">The family reads this. Their details stay as they were.</p>
          </div>
          {error && <p role="alert" className="text-sm text-danger-400">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" onClick={() => decide('send back')} isLoading={busy === 'send back'} disabled={Boolean(busy)}>Send back to the family</Button>
            <Button variant="ghost" onClick={() => { setMode(null); setError(null); }} disabled={Boolean(busy)}>Cancel</Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_16rem]">
        <section className="px-5 sm:px-6 py-3 min-w-0" aria-labelledby="what-changed-title">
          <h4 id="what-changed-title" className="text-sm font-medium text-slate-200">What they want to change</h4>
          <p className="mt-0.5 text-xs text-slate-500">Nothing has changed yet. Accepting puts these into the family’s details.</p>
          <ul className="mt-2 divide-y divide-slate-800 border-t border-slate-800">
            {family.Changes.map((c, i) => (
              <li key={i} className="py-3">
                <p className="text-sm text-slate-100">{[c.Person, c.What].filter(Boolean).join(': ')}</p>
                <dl className="mt-1 grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
                  {c.Old && (<><dt className="text-slate-500">Now</dt><dd className="text-slate-300 break-words">{c.Old}</dd></>)}
                  {c.New && (<><dt className="text-slate-500">Wanted</dt><dd className="text-white font-medium break-words">{c.New}</dd></>)}
                </dl>
              </li>
            ))}
          </ul>
        </section>
        <aside className="px-5 sm:px-6 py-4 border-t md:border-t-0 md:border-l border-slate-800" aria-label="Numbers to call">
          <h4 className="text-xs text-slate-500">Call to check</h4>
          {callable.length > 0 ? (
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {callable.map((p) => (
                <li key={`${p.Name}-${p.Relation}`}>
                  <a
                    href={`tel:+91${p.Mobile}`}
                    className="inline-flex flex-wrap items-center gap-x-1.5 rounded-md px-1 py-0.5 text-sm text-slate-200 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    aria-label={`Call ${p.Name} on ${spacedNumber(p.Mobile)}`}
                  >
                    <Phone className="w-3.5 h-3.5 text-brand-400" strokeWidth={1.75} aria-hidden="true" />
                    <span className="tabular-nums">{spacedNumber(p.Mobile)}</span>
                    <span className="text-slate-500">{p.Name}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-sm text-slate-400">No number to call</p>
          )}
        </aside>
      </div>
    </article>
  );
}

export function ChangedFamilies({ families, canDecide, onDecided }) {
  const [selectedId, setSelectedId] = useState(null);
  const [showDetail, setShowDetail] = useState(false);
  const selected = families.find((f) => f.FamilyID === selectedId) || families[0] || null;
  if (families.length === 0) return null;

  const decided = (familyId, text) => {
    const i = families.findIndex((f) => f.FamilyID === familyId);
    const next = families[i + 1] || families[i - 1] || null;
    setSelectedId(next ? next.FamilyID : null);
    if (!next) setShowDetail(false);
    onDecided(familyId, text);
  };

  return (
    <section aria-labelledby="changed-families-title" className="flex flex-col gap-3">
      <h3 id="changed-families-title" className="sr-only">Changed families</h3>
      <div className="grid grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)] gap-4 items-start">
        <nav aria-label="Changed families" className={`rounded-xl glass-panel p-2 lg:sticky lg:top-4 ${showDetail ? 'hidden lg:block' : ''}`}>
          <p className="px-3 pt-1 pb-2 text-xs text-slate-500">Oldest first. These families are verified; their changes wait for you.</p>
          <FamilyList families={families} selectedId={selected?.FamilyID} onSelect={(id) => { setSelectedId(id); setShowDetail(true); }} />
        </nav>
        {selected && (
          <div className={showDetail ? '' : 'hidden lg:block'}>
            <FamilyChanges family={selected} canDecide={canDecide} onDecided={decided} onBack={() => setShowDetail(false)} />
          </div>
        )}
      </div>
    </section>
  );
}
