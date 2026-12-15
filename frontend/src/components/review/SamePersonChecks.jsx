// SamePersonChecks.jsx — People who may be the same person as someone in another family (spec R17, §4.1)
// Families type names and dates by hand, so one person can end up in two families. The family is never told. The
// Verifier compares the two entries side by side, sees why they were matched, is told what each choice will do, and
// decides: two different people, or the same person (and which family they belong to). Until then, nothing for that
// person is approved or paid. What was decided is listed under "Already checked", with who and when, and can be undone.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, RotateCcw } from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { markNotSame, markSame, undoSameCheck } from '../../services/staffService';
import { formatDate } from '../../utils/applications';

const HOME_STATUS = { Pending: 'Waiting to be accepted', Accepted: 'Accepted' };
const plain = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const pairKey = (x) => `${x.PersonID}-${x.OtherID}`;
const firstName = (name) => String(name || '').split(' ')[0];

function FamilyLink({ familyId }) {
  return (
    <Link to={`/families/${encodeURIComponent(familyId)}`} className="font-mono text-brand-400 underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
      {familyId}
    </Link>
  );
}

// The two entries side by side. A row that differs says so in words, not by colour alone.
function Compare({ x, familyId }) {
  const rows = [
    ['Name', x.Person, x.OtherName],
    ['Name as on Aadhaar', x.PersonAadhaar, x.OtherAadhaar],
    ['Date of birth', formatDate(x.PersonDOB), formatDate(x.DOB)],
    ['Gender', x.PersonGender, x.OtherGender],
    ['Relation in the family', x.PersonRelation, x.OtherRelation],
    ['Applications', String(x.PersonApps ?? 0), String(x.OtherApps ?? 0)],
  ];
  const head = 'text-xs font-medium text-slate-400';
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/40 overflow-hidden">
      <div className="grid grid-cols-2 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-4 px-4 py-2.5 border-b border-slate-800">
        <span className={`hidden sm:block ${head}`} aria-hidden="true" />
        <div className="min-w-0">
          <p className={head}>In this family</p>
          <p className="text-sm text-slate-200 font-mono">{familyId}</p>
        </div>
        <div className="min-w-0">
          <p className={head}>In the other family</p>
          <p className="text-sm text-slate-200"><FamilyLink familyId={x.OtherFamilyID} /></p>
          <p className="text-xs text-slate-400">
            {[x.OtherFamilyBy && `${x.OtherFamilyBy}’s family`, HOME_STATUS[x.OtherFamilyStatus]].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      <dl className="divide-y divide-slate-800/70">
        {rows.map(([label, a, b]) => {
          const differs = plain(a) !== plain(b);
          return (
            <div key={label} className="grid grid-cols-2 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-1 px-4 py-2">
              <dt className="col-span-2 sm:col-span-1 flex items-center gap-2 text-xs text-slate-400">
                {label}
                {differs && <Badge size="sm" variant="warning">Different</Badge>}
              </dt>
              <dd className={`min-w-0 text-sm break-words ${differs ? 'text-white font-medium' : 'text-slate-300'}`}>{a || 'Not given'}</dd>
              <dd className={`min-w-0 text-sm break-words ${differs ? 'text-white font-medium' : 'text-slate-300'}`}>{b || 'Not given'}</dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

// What a choice will do, said before it is made
function WillHappen({ items }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-3">
      <p className="text-xs font-medium text-slate-400 mb-1.5">What will happen</p>
      <ul className="list-disc pl-5 flex flex-col gap-1 text-sm text-slate-200">
        {items.map((t) => <li key={t}>{t}</li>)}
      </ul>
    </div>
  );
}

function PairCard({ x, familyId, canDecide, onDone }) {
  const [step, setStep] = useState(null); // 'different' or 'same' while the Verifier confirms
  const [keep, setKeep] = useState(null); // the FamilyMemberID of the entry in the family they belong to
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const here = firstName(x.Person);

  const save = async (action, message) => {
    setBusy(true);
    setError(null);
    try {
      const res = await action();
      onDone?.(res?.message || message);
    } catch (err) {
      setError(err.message || 'We could not save this. Please try again.');
      setBusy(false);
    }
  };
  const back = () => { setStep(null); setKeep(null); setError(null); };
  const keptHere = keep === x.PersonID;
  const heldFamily = keptHere ? x.OtherFamilyID : familyId;
  const heldName = keptHere ? x.OtherName : x.Person;

  return (
    <li className="rounded-xl border border-warning-800/50 bg-slate-900/60 p-4 flex flex-col gap-3">
      <p className="flex items-start gap-2 text-sm text-warning-200">
        <Info className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span><span className="font-semibold">Why they were matched:</span> {x.Why}</span>
      </p>
      <Compare x={x} familyId={familyId} />

      {canDecide && step === null && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-slate-100">After checking, are they the same person?</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => setStep('different')}
              className="text-left rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
              <span className="block text-sm font-semibold text-white">No, two different people</span>
              <span className="block text-xs text-slate-400 mt-0.5">The note goes away and nothing is held.</span>
            </button>
            <button type="button" onClick={() => setStep('same')}
              className="text-left rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
              <span className="block text-sm font-semibold text-white">Yes, the same person</span>
              <span className="block text-xs text-slate-400 mt-0.5">You then choose the family they belong to.</span>
            </button>
          </div>
        </div>
      )}

      {canDecide && step === 'different' && (
        <div className="flex flex-col gap-3">
          <WillHappen items={[
            `${x.Person} (${familyId}) and ${x.OtherName} (${x.OtherFamilyID}) are kept as two different people.`,
            'This note goes away for these two, and nothing for them is held because of it.',
            'Neither family is told. You can undo this later under “Already checked”.',
          ]} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" isLoading={busy}
              onClick={() => save(() => markNotSame(x.PersonID, x.OtherID), `Marked: ${x.Person} and ${x.OtherName} are different people.`)}>
              Confirm: different people
            </Button>
            <Button size="sm" variant="ghost" onClick={back} disabled={busy}>Back</Button>
          </div>
        </div>
      )}

      {canDecide && step === 'same' && (
        <div className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium text-slate-100 mb-1">Which family does {here} really belong to?</legend>
            {[
              [x.PersonID, `This family (${familyId})`, `${here} stays here. The entry in ${x.OtherFamilyID} is held.`],
              [x.OtherID, `Family ${x.OtherFamilyID}${x.OtherFamilyBy ? ` (${x.OtherFamilyBy}’s family)` : ''}`, `${here} belongs there. The entry here is held.`],
            ].map(([id, title, note]) => (
              <label key={id} className={`flex items-start gap-3 rounded-lg border px-4 py-3 cursor-pointer ${keep === id ? 'border-brand-500 bg-brand-950/30' : 'border-slate-700 bg-slate-900 hover:bg-slate-800'}`}>
                <input type="radio" name={`keep-${pairKey(x)}`} checked={keep === id} onChange={() => setKeep(id)} className="mt-1 accent-brand-500" />
                <span>
                  <span className="block text-sm font-semibold text-white">{title}</span>
                  <span className="block text-xs text-slate-400 mt-0.5">{note}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {keep !== null && (
            <WillHappen items={[
              `In family ${heldFamily}: nothing can be approved or paid for ${heldName}. That family sees on ${firstName(heldName)}’s page: “The office found that ${firstName(heldName)} is registered in another family. Please call the Mandal office.”`,
              `In family ${keptHere ? familyId : x.OtherFamilyID}: nothing changes, and the family is not told.`,
              'Removing the extra entry is done as usual, by the family or the office. You can undo this later under “Already checked”.',
            ]} />
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" isLoading={busy} disabled={keep === null}
              onClick={() => save(() => markSame(x.PersonID, x.OtherID, keep), 'Marked: the same person.')}>
              Confirm: same person
            </Button>
            <Button size="sm" variant="ghost" onClick={back} disabled={busy}>Back</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger-400">{error}</p>}
    </li>
  );
}

// One decision already made, with who and when, and Undo
function CheckedRow({ c, canDecide, onDone }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const outcome = !c.Same
    ? { badge: 'Different people', variant: 'default', text: 'Nothing is held for this.' }
    : c.KeptHere
      ? { badge: `Same person · belongs here`, variant: 'success', text: `The entry in ${c.OtherFamilyID} is held.` }
      : { badge: `Same person · belongs to ${c.OtherFamilyID}`, variant: 'warning', text: 'The entry here is held: nothing can be approved or paid for them in this family.' };
  const undo = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await undoSameCheck(c.PersonID, c.OtherID);
      onDone?.(res?.message || 'Undone.');
    } catch (err) {
      setError(err.message || 'We could not undo this. Please try again.');
      setBusy(false);
    }
  };
  return (
    <li className="py-3 flex flex-col gap-2">
      <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:justify-between">
        <div className="min-w-0 flex flex-col gap-1">
          <p className="text-sm text-slate-100">
            {c.Person} (here) and {c.OtherName} in family <FamilyLink familyId={c.OtherFamilyID} />
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge size="sm" variant={outcome.variant}>{outcome.badge}</Badge>
            <span className="text-xs text-slate-400">{outcome.text}</span>
          </div>
          {(c.ByName || c.At) && (
            <p className="text-xs text-slate-500">Decided{c.ByName ? ` by ${c.ByName}` : ''}{c.At ? `, ${formatDate(c.At)}` : ''}</p>
          )}
        </div>
        {canDecide && !confirming && (
          <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => setConfirming(true)}>Undo</Button>
        )}
      </div>
      {canDecide && confirming && (
        <div className="rounded-lg border border-slate-700 bg-slate-950/40 px-4 py-3 flex flex-col gap-2">
          <p className="text-sm text-slate-200">
            Undo this decision? The note comes back on both families, and nothing for {firstName(c.Person)} can be approved or paid until it is decided again.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" isLoading={busy} onClick={undo}>Yes, undo</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger-400">{error}</p>}
    </li>
  );
}

export function SamePersonChecks({ items = [], checked = [], canDecide, familyId, onDone }) {
  if (items.length === 0 && checked.length === 0) return null;
  return (
    <>
      {items.length > 0 && (
        <section className="rounded-xl border border-warning-800/60 bg-warning-950/30 px-5 py-4 flex flex-col gap-3" aria-labelledby="same-title">
          <h2 id="same-title" className="flex items-center gap-2 text-sm font-semibold text-warning-200">
            <AlertTriangle className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            Possibly the same person in another family
            <Badge size="sm" variant="warning">{items.length}</Badge>
          </h2>
          <p className="text-sm text-warning-300">
            Families type names and dates by hand, so one person can end up in two families. Compare the two entries,
            then ask on the call (date of birth, parents’ names) or check the Aadhaar card. The family was not told.
            Until you decide, nothing for this person can be approved or paid.
          </p>
          <ul className="flex flex-col gap-3">
            {items.map((x) => <PairCard key={pairKey(x)} x={x} familyId={familyId} canDecide={canDecide} onDone={onDone} />)}
          </ul>
        </section>
      )}
      {checked.length > 0 && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 px-5 py-4" aria-labelledby="checked-title">
          <h2 id="checked-title" className="flex items-center gap-2 text-sm font-semibold text-white">
            <CheckCircle2 className="w-4 h-4 text-success-400" strokeWidth={1.75} aria-hidden="true" />
            Already checked: the same person in another family
          </h2>
          <ul className="divide-y divide-slate-800">
            {checked.map((c) => <CheckedRow key={pairKey(c)} c={c} canDecide={canDecide} onDone={onDone} />)}
          </ul>
        </section>
      )}
    </>
  );
}
