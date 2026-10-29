// src/pages/MemberFormPage.jsx — Add a family member, or edit one when `member` is passed

import { useState, useRef, useEffect } from 'react';
import { FormPage, FormSection } from '../components/layout/FormPage';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { addFamilyMember, updateFamilyMember, fetchFamilyMembers } from '../services/familyService';
import { isChildRelation } from '../utils/family';

const RELATIONS = [
  'Self',
  'Spouse (Husband / Wife)',
  'Son',
  'Daughter',
  'Father',
  'Mother',
  'Brother',
  'Sister',
  'Grandfather',
  'Grandmother',
  'Grandson',
  'Granddaughter',
  'Daughter-in-law',
  'Other Dependent',
];

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
const GENDERS = ['Male', 'Female', 'Other'];

const emptyForm = {
  firstName: '',
  middleName: '',
  lastName: '',
  relation: 'Son',
  dob: '',
  gender: 'Male',
  // Unknown by default — never record a blood group the user didn't choose
  bloodGroup: '',
  education: '',
  schoolCollege: '',
  occupation: '',
  annualIncome: '',
  isMarried: false,
  medInsurance: false,
};

// Fill the form from a saved member (the saved name is one string)
function formFromMember(member) {
  const parts = (member.Name || '').trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || '',
    middleName: parts.slice(1, -1).join(' '),
    lastName: parts.length > 1 ? parts[parts.length - 1] : '',
    relation: member.Relation || 'Son',
    dob: (member.DOB || '').slice(0, 10),
    gender: member.Gender || 'Male',
    bloodGroup: member.BloodGroup || '',
    education: member.Education || '',
    schoolCollege: member.SchoolCollege || '',
    occupation: member.Occupation || '',
    annualIncome: member.AnnualIncome ? String(member.AnnualIncome) : '',
    isMarried: Boolean(member.IsMarried),
    medInsurance: Boolean(member.MedInsurance),
  };
}

// Shared field classes
const fieldCls =
  'w-full h-11 px-3 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100' +
  ' placeholder:text-slate-500 transition-colors' +
  ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:border-brand-500';
const labelCls = 'block text-sm font-medium text-slate-200 mb-1.5';

function Field({ id, label, optional, hint, wide, children }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <label htmlFor={id} className={labelCls}>
        {label}
        {optional && <span className="ml-1 font-normal text-slate-500">(optional)</span>}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export function MemberFormPage({ familyId, member = null, onCancel, onSaved }) {
  const isEdit = Boolean(member);
  const [formData, setFormData] = useState(() => (member ? formFromMember(member) : emptyForm));
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  // Only one person in a family is "Self", so once someone else is, it is not offered again
  const [selfTaken, setSelfTaken] = useState(false);
  const firstInputRef = useRef(null);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    firstInputRef.current?.focus();
    fetchFamilyMembers(familyId)
      .then((list) => setSelfTaken(list.some((m) => /^self/i.test(m.Relation || '') && m.FamilyMemberID !== member?.FamilyMemberID)))
      .catch(() => { /* the server checks this too */ });
  }, [familyId, member]);

  // Date of birth can be left blank for children; adults need it (the oldest adult is the family head)
  const dobOptional = isChildRelation(formData.relation);
  // Keep an older saved relation selectable even if it's no longer in the list
  const available = selfTaken ? RELATIONS.filter((r) => r !== 'Self') : RELATIONS;
  const relationOptions = available.includes(formData.relation) ? available : [formData.relation, ...available];

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const fullName = [formData.firstName, formData.middleName, formData.lastName]
      .filter(Boolean)
      .join(' ')
      .trim();

    if (!fullName) {
      setError('Please enter at least a first name.');
      firstInputRef.current?.focus();
      return;
    }
    if (!formData.dob && !dobOptional) {
      setError('Please enter the date of birth. It is needed to find the family head.');
      document.getElementById('dob')?.focus();
      return;
    }
    if (formData.dob && formData.dob > today) {
      setError('The date of birth cannot be in the future.');
      document.getElementById('dob')?.focus();
      return;
    }

    setIsLoading(true);
    try {
      const payload = {
        familyId,
        name: fullName,
        relation: formData.relation,
        dob: formData.dob,
        gender: formData.gender,
        bloodGroup: formData.bloodGroup,
        education: formData.education,
        schoolCollege: formData.schoolCollege,
        occupation: formData.occupation,
        annualIncome: formData.annualIncome,
        isMarried: formData.isMarried,
        medInsurance: formData.medInsurance,
      };
      const res = isEdit ? await updateFamilyMember(member.FamilyMemberID, payload) : await addFamilyMember(payload);
      if (res?.success) {
        onSaved(isEdit ? `${fullName} was updated.` : `${fullName} was added to your family.`);
      } else {
        setError(res?.message || `Failed to ${isEdit ? 'save' : 'add'} family member.`);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <FormPage
        backLabel="Back to Family Hub"
        onBack={onCancel}
        title={isEdit ? 'Edit family member' : 'Add family member'}
        subtitle={isEdit ? `Changes apply to family ${familyId}.` : `They will be added to family ${familyId}.`}
        actions={
          <>
            <Button variant="ghost" onClick={onCancel} disabled={isLoading}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isLoading}>{isEdit ? 'Save changes' : 'Add member'}</Button>
          </>
        }
      >
        {error && <Alert type="error">{error}</Alert>}

        <FormSection title="Basic details">
          <Field id="firstName" label="First name">
            <input
              ref={firstInputRef}
              id="firstName"
              type="text"
              name="firstName"
              required
              aria-required="true"
              autoComplete="given-name"
              value={formData.firstName}
              onChange={handleChange}
              className={fieldCls}
            />
          </Field>
          <Field id="lastName" label="Surname">
            <input id="lastName" type="text" name="lastName" autoComplete="family-name" value={formData.lastName} onChange={handleChange} className={fieldCls} />
          </Field>

          <Field id="middleName" label="Middle name" optional>
            <input id="middleName" type="text" name="middleName" autoComplete="additional-name" value={formData.middleName} onChange={handleChange} className={fieldCls} />
          </Field>
          <Field id="relation" label="Relation">
            <select id="relation" name="relation" value={formData.relation} onChange={handleChange} className={`${fieldCls} cursor-pointer`}>
              {relationOptions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>

          <fieldset>
            <legend className={labelCls}>Gender</legend>
            <div className="grid grid-cols-3 h-11 p-1 rounded-lg bg-slate-950 border border-slate-800">
              {GENDERS.map((g) => (
                <label
                  key={g}
                  className={`flex items-center justify-center rounded-md text-sm cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${
                    formData.gender === g ? 'bg-slate-900 text-white font-medium shadow-card' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <input type="radio" name="gender" value={g} checked={formData.gender === g} onChange={handleChange} className="sr-only" />
                  {g}
                </label>
              ))}
            </div>
          </fieldset>
          <Field id="dob" label="Date of birth" optional={dobOptional}>
            <input id="dob" type="date" name="dob" min="1900-01-01" max={today} value={formData.dob} onChange={handleChange} autoComplete="bday" className={fieldCls} />
          </Field>

          <Field id="bloodGroup" label="Blood group" optional>
            <select id="bloodGroup" name="bloodGroup" value={formData.bloodGroup} onChange={handleChange} className={`${fieldCls} cursor-pointer`}>
              <option value="">Not known</option>
              {BLOOD_GROUPS.map((bg) => <option key={bg} value={bg}>{bg}</option>)}
            </select>
          </Field>
        </FormSection>

        <FormSection title="Education and work" description="Optional. This is used to fill in applications for you.">
          <Field id="education" label="Education">
            <input id="education" type="text" name="education" placeholder="For example 12th Commerce or B.Tech" value={formData.education} onChange={handleChange} className={fieldCls} />
          </Field>
          <Field id="schoolCollege" label="School or college" hint="Fill this in only if they are studying now.">
            <input id="schoolCollege" type="text" name="schoolCollege" autoComplete="organization" value={formData.schoolCollege} onChange={handleChange} className={fieldCls} />
          </Field>

          <Field id="occupation" label="Occupation">
            <input id="occupation" type="text" name="occupation" placeholder="For example Student or Business" autoComplete="organization-title" value={formData.occupation} onChange={handleChange} className={fieldCls} />
          </Field>
          <Field id="annualIncome" label="Yearly income">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
              <input
                id="annualIncome"
                type="number"
                name="annualIncome"
                inputMode="decimal"
                min="0"
                value={formData.annualIncome}
                onChange={handleChange}
                className={`${fieldCls} pl-7 tabular-nums`}
              />
            </div>
          </Field>

          <div className="sm:col-span-2 flex flex-col sm:flex-row gap-3 sm:gap-8">
            {[
              { name: 'isMarried', label: 'Married' },
              { name: 'medInsurance', label: 'Has medical insurance' },
            ].map((c) => (
              <label key={c.name} className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                <input type="checkbox" name={c.name} checked={formData[c.name]} onChange={handleChange} className="w-4 h-4 rounded accent-brand-600 cursor-pointer" />
                {c.label}
              </label>
            ))}
          </div>
        </FormSection>
      </FormPage>
    </form>
  );
}
