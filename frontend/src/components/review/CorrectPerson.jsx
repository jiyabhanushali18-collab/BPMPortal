// CorrectPerson.jsx — The Verifier corrects one person's details on the call, while the family waits (spec §4.5)
// Small mistakes (the spelling of the names, gender, blood group) need no reason; the date of birth, relation and
// mobile number need one, chosen from the server's list. Email is never changed here: it needs its owner's code. Before
// saving, the Verifier sees exactly what will change, and that the family will be told. The server checks everything
// again with the family form's own rules.
import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { Button } from '../common/Button';
import { correctPerson } from '../../services/staffService';
import { fieldCls, errorCls, labelCls } from '../../utils/formFields';
import { formatDate } from '../../utils/applications';
import { isAdultPerson } from '../../utils/family';

const NEEDS_REASON = ['Date of birth', 'Relation', 'Mobile number'];
const plain = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const join = (p) => [p.First, p.Middle, p.Last].map(plain).filter(Boolean).join(' ');
// The saved parts, or the saved name split into first, middle and last
function partsOf(parts, name) {
  if (parts && (parts.First || parts.Middle || parts.Last)) return { First: parts.First || '', Middle: parts.Middle || '', Last: parts.Last || '' };
  const words = plain(name).split(' ').filter(Boolean);
  return { First: words[0] || '', Middle: words.length > 2 ? words.slice(1, -1).join(' ') : '', Last: words.length > 1 ? words.at(-1) : '' };
}

function NameBoxes({ legend, idPrefix, value, onChange, error, extra }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className={labelCls}>{legend}</legend>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {[['First', 'First name'], ['Middle', 'Middle name'], ['Last', 'Last name']].map(([key, label]) => (
          <div key={key} className="min-w-0">
            <label htmlFor={`${idPrefix}-${key}`} className="block text-xs text-slate-400 mb-1">{label}</label>
            <input id={`${idPrefix}-${key}`} className={fieldCls + (error ? errorCls : '')} value={value[key]}
              onChange={(e) => onChange({ ...value, [key]: e.target.value })} autoComplete="off" />
          </div>
        ))}
      </div>
      {extra}
      {error && <p className="text-sm text-danger-400">{error}</p>}
    </fieldset>
  );
}

export function CorrectPerson({ person, familyId, lists, onCancel, onDone }) {
  const [name, setName] = useState(() => partsOf(person.NameParts, person.Name));
  const [aadhaar, setAadhaar] = useState(() => partsOf(person.AadhaarParts, person.AadhaarName));
  const [relation, setRelation] = useState(person.Relation || '');
  const [dob, setDob] = useState(person.DOB || '');
  const [gender, setGender] = useState(person.Gender || '');
  const [bloodGroup, setBloodGroup] = useState(person.BloodGroup || '');
  const [mobile, setMobile] = useState(person.Mobile || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [field, setField] = useState(null);
  const first = plain(person.Name).split(' ')[0];
  const adult = isAdultPerson(dob, relation);
  const relations = lists.relations.includes(person.Relation) ? lists.relations : [person.Relation, ...lists.relations];

  // What will change, in the words the family will see
  const changes = useMemo(() => {
    const rows = [
      ['Name', person.Name, join(name)],
      ['Name as on Aadhaar', person.AadhaarName, join(aadhaar)],
      ['Relation', person.Relation, relation],
      ['Date of birth', person.DOB && formatDate(person.DOB), dob && formatDate(dob)],
      ['Gender', person.Gender, gender],
      ['Blood group', person.BloodGroup || 'Not known', bloodGroup || 'Not known'],
      ['Mobile number', person.Mobile, adult ? plain(mobile).replace(/\s/g, '') : ''],
    ];
    return rows.filter(([, was, now]) => plain(was) !== plain(now));
  }, [person, name, aadhaar, relation, dob, gender, bloodGroup, mobile, adult]);
  const needsReason = changes.some(([what]) => NEEDS_REASON.includes(what));

  const save = async () => {
    setBusy(true);
    setError(null);
    setField(null);
    try {
      const res = await correctPerson(familyId, person.FamilyMemberID, {
        firstName: name.First, middleName: name.Middle, lastName: name.Last,
        aadhaarFirst: aadhaar.First, aadhaarMiddle: aadhaar.Middle, aadhaarLast: aadhaar.Last,
        relation, dob, gender, bloodGroup, mobile: adult ? mobile : '', reason: needsReason ? reason : '',
      });
      onDone?.(res?.message || `${first}’s details were corrected.`);
    } catch (err) {
      setError(err.message || 'We could not save the correction. Please try again.');
      setField(err.data?.field || null);
      setBusy(false);
    }
  };
  const errorFor = (f) => (field === f ? error : null);

  return (
    <div className="mt-3 rounded-xl border border-brand-800/60 bg-slate-950/40 p-4 sm:p-5 flex flex-col gap-4" role="group" aria-labelledby={`correct-${person.FamilyMemberID}`}>
      <div>
        <h4 id={`correct-${person.FamilyMemberID}`} className="text-sm font-semibold text-white">Correct {first}’s details</h4>
        <p className="mt-1 flex items-start gap-2 text-xs text-slate-400">
          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Fix only what you checked with the family on the call or on a document. The family is told exactly what you changed. The email can only be changed by the family, because it needs its owner’s code.</span>
        </p>
      </div>

      <NameBoxes legend="Name" idPrefix={`name-${person.FamilyMemberID}`} value={name} onChange={setName} error={errorFor('name')} />
      <NameBoxes legend="Name as on Aadhaar" idPrefix={`aadhaar-${person.FamilyMemberID}`} value={aadhaar} onChange={setAadhaar} error={errorFor('aadhaarName')}
        extra={<button type="button" onClick={() => setAadhaar({ ...name })} className="self-start text-xs text-brand-400 underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">Same as the name above</button>} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`rel-${person.FamilyMemberID}`} className={labelCls}>Relation</label>
          <select id={`rel-${person.FamilyMemberID}`} className={fieldCls + (errorFor('relation') ? errorCls : '')} value={relation} onChange={(e) => setRelation(e.target.value)}>
            {relations.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          {errorFor('relation') && <p className="mt-1 text-sm text-danger-400">{error}</p>}
        </div>
        <div>
          <label htmlFor={`dob-${person.FamilyMemberID}`} className={labelCls}>Date of birth</label>
          <input id={`dob-${person.FamilyMemberID}`} type="date" className={fieldCls + (errorFor('dob') ? errorCls : '')} value={dob} onChange={(e) => setDob(e.target.value)} />
          {errorFor('dob') && <p className="mt-1 text-sm text-danger-400">{error}</p>}
        </div>
        <div>
          <label htmlFor={`gender-${person.FamilyMemberID}`} className={labelCls}>Gender</label>
          <select id={`gender-${person.FamilyMemberID}`} className={fieldCls} value={gender} onChange={(e) => setGender(e.target.value)}>
            {lists.genders.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`blood-${person.FamilyMemberID}`} className={labelCls}>Blood group</label>
          <select id={`blood-${person.FamilyMemberID}`} className={fieldCls} value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)}>
            <option value="">Not known</option>
            {lists.bloodGroups.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        {adult && (
          <div>
            <label htmlFor={`mobile-${person.FamilyMemberID}`} className={labelCls}>Mobile number</label>
            <input id={`mobile-${person.FamilyMemberID}`} inputMode="numeric" className={fieldCls + (errorFor('mobile') ? errorCls : '')} value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/[^\d ]/g, '').slice(0, 11))} />
            {person.MobileShared && <p className="mt-1 text-xs text-slate-400">This is another family member’s number.</p>}
            {errorFor('mobile') && <p className="mt-1 text-sm text-danger-400">{error}</p>}
          </div>
        )}
      </div>

      {changes.length > 0 && (
        <div className="rounded-lg border border-slate-800 px-4 py-3">
          <p className="text-xs font-medium text-slate-400 mb-1.5">What will change (the family sees this)</p>
          <ul className="flex flex-col gap-1 text-sm">
            {changes.map(([what, was, now]) => (
              <li key={what} className="text-slate-200 break-words">
                <span className="text-slate-400">{what}:</span> {was || 'not given'} <span aria-hidden="true">→</span><span className="sr-only">to</span> <span className="font-medium text-white">{now || 'not given'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {needsReason && (
        <fieldset className="flex flex-col gap-2">
          <legend className={labelCls}>How did you check this?</legend>
          <p className="-mt-1 text-xs text-slate-400">Needed for a date of birth, relation or mobile number. If you could not check it, send the family back instead.</p>
          {lists.reasons.map((r) => (
            <label key={r} className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 cursor-pointer text-sm ${reason === r ? 'border-brand-500 bg-brand-950/30 text-white' : 'border-slate-700 text-slate-200 hover:bg-slate-800'}`}>
              <input type="radio" name={`reason-${person.FamilyMemberID}`} checked={reason === r} onChange={() => setReason(r)} className="accent-brand-500" />
              {r}
            </label>
          ))}
          {errorFor('reason') && <p className="text-sm text-danger-400">{error}</p>}
        </fieldset>
      )}

      {error && !['name', 'aadhaarName', 'relation', 'dob', 'mobile', 'reason'].includes(field) && <p role="alert" className="text-sm text-danger-400">{error}</p>}
      {error && field && <p role="alert" className="sr-only">{error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" onClick={save} isLoading={busy} disabled={changes.length === 0 || (needsReason && !reason)}>
          Save correction
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
        {changes.length === 0 && <span className="text-xs text-slate-500">Nothing changed yet.</span>}
      </div>
    </div>
  );
}
