// src/components/family/AddFamilyMemberModal.jsx

import { useState, useRef, useEffect } from 'react';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { X } from 'lucide-react';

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
// Date of birth can be left blank for children; adults need it (the oldest adult is the family head)
const CHILD_RELATIONS = ['Son', 'Daughter', 'Grandson', 'Granddaughter'];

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
  'w-full h-10 px-3 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100' +
  ' placeholder:text-slate-500 transition-colors' +
  ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:border-brand-500';
const labelCls = 'block text-sm font-medium text-slate-200 mb-1.5';

function Field({ id, label, optional, children }) {
  return (
    <div>
      <label htmlFor={id} className={labelCls}>
        {label}
        {optional && <span className="ml-1 font-normal text-slate-500">(optional)</span>}
      </label>
      {children}
    </div>
  );
}

// Adds a family member, or edits one when `member` is passed
export function AddFamilyMemberModal({ isOpen, onClose, onMemberAdded, familyId, member = null }) {
  const [formData, setFormData] = useState(emptyForm);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const isEdit = Boolean(member);

  // Start from a clean form (or the member being edited) each time the modal opens,
  // and focus the first input
  const firstInputRef = useRef(null);
  useEffect(() => {
    if (isOpen) {
      setFormData(member ? formFromMember(member) : emptyForm);
      setError(null);
      setTimeout(() => firstInputRef.current?.focus(), 50);
    }
  }, [isOpen, member]);

  if (!isOpen) return null;

  const dobOptional = CHILD_RELATIONS.includes(formData.relation);
  // Keep an older saved relation selectable even if it's no longer in the list
  const relationOptions = RELATIONS.includes(formData.relation) ? RELATIONS : [formData.relation, ...RELATIONS];

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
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

      const res = await onMemberAdded(payload);
      if (res && res.success) {
        onClose();
      } else {
        setError(res?.message || `Failed to ${isEdit ? 'save' : 'add'} family member.`);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // Keyboard: close on Escape
  const handleKeyDown = (e) => {
    if (e.key === 'Escape') onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/50 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-member-title"
      onKeyDown={handleKeyDown}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !isLoading) onClose(); }}
    >
      <div className="w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-xl glass-panel shadow-raised">
        {/* Header */}
        <div className="px-6 pt-5 pb-4 flex items-start justify-between gap-4 border-b border-slate-800">
          <div>
            <h2 id="add-member-title" className="text-lg font-semibold text-white">
              {isEdit ? 'Edit family member' : 'Add family member'}
            </h2>
            <p className="text-sm text-slate-400 mt-0.5">
              {isEdit ? `Changes apply to family ${familyId}.` : `They'll be added to family ${familyId}.`}
            </p>
          </div>
          <button
            onClick={onClose}
            type="button"
            aria-label="Close"
            className="p-1.5 -mr-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col min-h-0">
          <div className="px-6 py-5 overflow-y-auto flex flex-col gap-6">
            {error && <Alert type="error">{error}</Alert>}

            {/* Basic details */}
            <section className="flex flex-col gap-4">
              <h3 className="text-xs font-semibold text-slate-400">Basic details</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  <input
                    id="lastName"
                    type="text"
                    name="lastName"
                    autoComplete="family-name"
                    value={formData.lastName}
                    onChange={handleChange}
                    className={fieldCls}
                  />
                </Field>
              </div>

              <Field id="middleName" label="Middle name" optional>
                <input
                  id="middleName"
                  type="text"
                  name="middleName"
                  autoComplete="additional-name"
                  value={formData.middleName}
                  onChange={handleChange}
                  className={fieldCls}
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field id="relation" label="Relation">
                  <select
                    id="relation"
                    name="relation"
                    value={formData.relation}
                    onChange={handleChange}
                    className={`${fieldCls} cursor-pointer`}
                  >
                    {relationOptions.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </Field>

                <fieldset>
                  <legend className={labelCls}>Gender</legend>
                  <div className="grid grid-cols-3 h-10 p-1 rounded-lg bg-slate-950 border border-slate-800">
                    {GENDERS.map((g) => (
                      <label
                        key={g}
                        className={`flex items-center justify-center rounded-md text-sm cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${
                          formData.gender === g ? 'bg-slate-900 text-white font-medium shadow-card' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <input
                          type="radio"
                          name="gender"
                          value={g}
                          checked={formData.gender === g}
                          onChange={handleChange}
                          className="sr-only"
                        />
                        {g}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field id="dob" label="Date of birth" optional={dobOptional}>
                  <input
                    id="dob"
                    type="date"
                    name="dob"
                    value={formData.dob}
                    onChange={handleChange}
                    autoComplete="bday"
                    className={fieldCls}
                  />
                </Field>
                <Field id="bloodGroup" label="Blood group" optional>
                  <select
                    id="bloodGroup"
                    name="bloodGroup"
                    value={formData.bloodGroup}
                    onChange={handleChange}
                    className={`${fieldCls} cursor-pointer`}
                  >
                    <option value="">Not known</option>
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>{bg}</option>
                    ))}
                  </select>
                </Field>
              </div>
            </section>

            {/* Education & work */}
            <section className="flex flex-col gap-4 pt-5 border-t border-slate-800">
              <h3 className="text-xs font-semibold text-slate-400">
                Education &amp; work <span className="font-normal text-slate-500">(optional)</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field id="education" label="Education">
                  <input
                    id="education"
                    type="text"
                    name="education"
                    placeholder="e.g. 12th Commerce, B.Tech"
                    value={formData.education}
                    onChange={handleChange}
                    className={fieldCls}
                  />
                </Field>
                <Field id="schoolCollege" label="School / college">
                  <input
                    id="schoolCollege"
                    type="text"
                    name="schoolCollege"
                    placeholder="If currently studying"
                    value={formData.schoolCollege}
                    onChange={handleChange}
                    autoComplete="organization"
                    className={fieldCls}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field id="occupation" label="Occupation">
                  <input
                    id="occupation"
                    type="text"
                    name="occupation"
                    placeholder="e.g. Student, Business"
                    value={formData.occupation}
                    onChange={handleChange}
                    autoComplete="organization-title"
                    className={fieldCls}
                  />
                </Field>
                <Field id="annualIncome" label="Annual income">
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500" aria-hidden="true">₹</span>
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
              </div>

              <div className="flex flex-col sm:flex-row gap-3 sm:gap-6">
                {[
                  { name: 'isMarried', label: 'Married' },
                  { name: 'medInsurance', label: 'Has medical insurance' },
                ].map((c) => (
                  <label key={c.name} className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      name={c.name}
                      checked={formData[c.name]}
                      onChange={handleChange}
                      className="w-4 h-4 rounded accent-brand-600 cursor-pointer"
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </section>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-end gap-3">
            <Button variant="ghost" onClick={onClose} disabled={isLoading}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" isLoading={isLoading}>
              {isEdit ? 'Save changes' : 'Add member'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
