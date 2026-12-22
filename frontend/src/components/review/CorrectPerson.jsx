import { useTr } from "../../i18n";
// CorrectPerson.jsx — The Verifier corrects one person's details on the call, while the family waits (spec §4.5)
// The form is split the way the rule is: spelling, gender and blood group can be fixed freely; the date of birth,
// relation and mobile number only after checking them, and then the Verifier says how. Email is never changed here: it
// needs its owner's code. A changed box says what it was, and the summary shows what the family will see. The server
// checks everything again with the family form's own rules.
import { useMemo, useState } from 'react';
import { correctPerson } from '../../services/staffService';
import { fieldCls, errorCls, labelCls } from '../../utils/formFields';
import { formatDate } from '../../utils/applications';
import { isAdultPerson } from '../../utils/family';
import { CorrectionFrame, Part, Was, ReasonPicker, SaveBar } from './correctionParts';
import { plain, changedCls } from '../../utils/corrections';
const join = p => [p.First, p.Middle, p.Last].map(plain).filter(Boolean).join(' ');
// The saved parts, or the saved name split into first, middle and last
function partsOf(parts, name) {
  if (parts && (parts.First || parts.Middle || parts.Last)) return {
    First: parts.First || '',
    Middle: parts.Middle || '',
    Last: parts.Last || ''
  };
  const words = plain(name).split(' ').filter(Boolean);
  return {
    First: words[0] || '',
    Middle: words.length > 2 ? words.slice(1, -1).join(' ') : '',
    Last: words.length > 1 ? words.at(-1) : ''
  };
}
const FIELD_ERRORS = ['name', 'aadhaarName', 'relation', 'dob', 'mobile', 'reason'];
function NameBoxes({
  label,
  idPrefix,
  value,
  onChange,
  was,
  error,
  extra
}) {
  const tr = useTr();
  const changed = plain(join(value)) !== plain(was);
  return <div role="group" aria-labelledby={`${idPrefix}-label`} className="flex flex-col gap-1.5">
      <p id={`${idPrefix}-label`} className={`${labelCls} !mb-0`}>{tr(label)}</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {[['First', 'First name'], ['Middle', 'Middle name'], ['Last', 'Last name']].map(([key, part]) => <div key={key} className="min-w-0">
            <label htmlFor={`${idPrefix}-${key}`} className="block text-xs text-slate-400 mb-1">{part}</label>
            <input id={`${idPrefix}-${key}`} className={fieldCls + (error ? errorCls : changed ? changedCls : '')} value={value[key]} onChange={e => onChange({
          ...value,
          [key]: e.target.value
        })} autoComplete="off" spellCheck={false} />
          </div>)}
      </div>
      <Was changed={changed} was={was} />
      {extra}
      {error && <p className="text-sm text-danger-400">{tr(error)}</p>}
    </div>;
}

// A labelled box or list, with what it was when changed, and its error
function Field({
  id,
  label,
  changed,
  was,
  error,
  hint,
  children
}) {
  const tr = useTr();
  return <div className="min-w-0">
      <label htmlFor={id} className={labelCls}>{tr(label)}</label>
      {children}
      {tr(hint)}
      <Was changed={changed} was={was} />
      {error && <p className="mt-1 text-sm text-danger-400">{tr(error)}</p>}
    </div>;
}
export function CorrectPerson({
  person,
  familyId,
  lists,
  onCancel,
  onDone
}) {
  const tr = useTr();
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
  const id = person.FamilyMemberID;
  const first = plain(person.Name).split(' ')[0];
  const adult = isAdultPerson(dob, relation);
  const relations = lists.relations.includes(person.Relation) ? lists.relations : [person.Relation, ...lists.relations];
  const digits = plain(mobile).replace(/\s/g, '');
  const differs = (was, now) => plain(was) !== plain(now);

  // What will change, in the words the family will see; the last three need to be checked first
  const changes = useMemo(() => [['Name', person.Name, join(name)], ['Name as on Aadhaar', person.AadhaarName, join(aadhaar)], ['Gender', person.Gender, gender], ['Blood group', person.BloodGroup || 'Not known', bloodGroup || 'Not known'], ['Date of birth', person.DOB && formatDate(person.DOB), dob && formatDate(dob)], ['Relation', person.Relation, relation], ['Mobile number', person.Mobile, adult ? digits : '']].filter(([, was, now]) => plain(was) !== plain(now)), [person, name, aadhaar, gender, bloodGroup, dob, relation, adult, digits]);
  const needsReason = changes.some(([what]) => ['Date of birth', 'Relation', 'Mobile number'].includes(what));
  const save = async () => {
    setBusy(true);
    setError(null);
    setField(null);
    try {
      const res = await correctPerson(familyId, id, {
        firstName: name.First,
        middleName: name.Middle,
        lastName: name.Last,
        aadhaarFirst: aadhaar.First,
        aadhaarMiddle: aadhaar.Middle,
        aadhaarLast: aadhaar.Last,
        relation,
        dob,
        gender,
        bloodGroup,
        mobile: adult ? mobile : '',
        reason: needsReason ? reason : ''
      });
      onDone?.(res?.message || `${first}’s details were corrected.`);
    } catch (err) {
      setError(err.message || 'We could not save the correction. Please try again.');
      setField(err.data?.field || null);
      setBusy(false);
    }
  };
  const errorFor = f => field === f ? error : null;
  return <CorrectionFrame id={`correct-${id}`} title={`Correct ${first}’s details`} busy={busy} onCancel={onCancel} note="Change only what you checked with the family on the call or on a document. The family is told exactly what you changed. The email can only be changed by the family, because it needs its owner’s code.">

      <Part id={`free-${id}`} title={tr("Spelling, gender and blood group")} note="Fix these freely.">
        <NameBoxes label={tr("Name")} idPrefix={`name-${id}`} value={name} onChange={setName} was={person.Name} error={errorFor('name')} />
        <NameBoxes label={tr("Name as on Aadhaar")} idPrefix={`aadhaar-${id}`} value={aadhaar} onChange={setAadhaar} was={person.AadhaarName} error={errorFor('aadhaarName')} extra={<button type="button" onClick={() => setAadhaar({
        ...name
      })} className="self-start py-1 text-xs text-brand-400 underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("Same as the name above")}</button>} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field id={`gender-${id}`} label={tr("Gender")} changed={differs(person.Gender, gender)} was={tr(person.Gender)}>
            <select id={`gender-${id}`} className={fieldCls + (differs(person.Gender, gender) ? changedCls : '')} value={gender} onChange={e => setGender(e.target.value)}>
              {lists.genders.map(g => <option key={g} value={g}>{tr(g)}</option>)}
            </select>
          </Field>
          <Field id={`blood-${id}`} label={tr("Blood group")} changed={differs(person.BloodGroup, bloodGroup)} was={person.BloodGroup || 'Not known'}>
            <select id={`blood-${id}`} className={fieldCls + (differs(person.BloodGroup, bloodGroup) ? changedCls : '')} value={bloodGroup} onChange={e => setBloodGroup(e.target.value)}>
              <option value="">{tr("Not known")}</option>
              {lists.bloodGroups.map(b => <option key={b} value={b}>{tr(b)}</option>)}
            </select>
          </Field>
        </div>
      </Part>

      <Part id={`checked-${id}`} title={tr("Date of birth, relation and mobile number")} note="Change these only after checking the Aadhaar card or another document, or confirming with the family on the call. You will be asked how you checked.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field id={`dob-${id}`} label={tr("Date of birth")} changed={differs(person.DOB, dob)} was={person.DOB && formatDate(person.DOB)} error={errorFor('dob')} hint={dob && <p className="mt-1 text-xs text-slate-400">{tr("That is")}{" "}{formatDate(dob)}</p>}>
            <input id={`dob-${id}`} type="date" className={fieldCls + (errorFor('dob') ? errorCls : differs(person.DOB, dob) ? changedCls : '')} value={dob} onChange={e => setDob(e.target.value)} />
          </Field>
          <Field id={`rel-${id}`} label={tr("Relation")} changed={differs(person.Relation, relation)} was={tr(person.Relation)} error={errorFor('relation')}>
            <select id={`rel-${id}`} className={fieldCls + (errorFor('relation') ? errorCls : differs(person.Relation, relation) ? changedCls : '')} value={relation} onChange={e => setRelation(e.target.value)}>
              {relations.map(r => <option key={r} value={r}>{tr(r)}</option>)}
            </select>
          </Field>
          {adult && <Field id={`mobile-${id}`} label={tr("Mobile number")} changed={differs(person.Mobile, digits)} was={person.Mobile} error={errorFor('mobile')} hint={person.MobileShared && <p className="mt-1 text-xs text-slate-400">{tr("This is another family member’s number.")}</p>}>
              <input id={`mobile-${id}`} inputMode="numeric" autoComplete="off" className={fieldCls + (errorFor('mobile') ? errorCls : differs(person.Mobile, digits) ? changedCls : '')} value={mobile} onChange={e => setMobile(e.target.value.replace(/[^\d ]/g, '').slice(0, 11))} />
            </Field>}
        </div>
        {needsReason && <ReasonPicker name={`reason-${id}`} reasons={lists.reasons} value={reason} onChange={setReason} error={errorFor('reason')} />}
      </Part>

      <SaveBar changes={changes} needsReason={needsReason} reason={reason} busy={busy} error={error && !FIELD_ERRORS.includes(field) ? error : null} onSave={save} onCancel={onCancel} />
    </CorrectionFrame>;
}