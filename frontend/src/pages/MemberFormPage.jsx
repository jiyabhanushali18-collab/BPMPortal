// src/pages/MemberFormPage.jsx — Add a family member, or edit one when `member` is passed

import { useState, useRef, useEffect } from 'react';
import { FormPage, FormSection } from '../components/layout/FormPage';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { addFamilyMember, updateFamilyMember, fetchFamilyMembers, fetchAddress, saveAddress } from '../services/familyService';
import { AddressFields } from '../components/family/AddressFields';
import { EMPTY_ADDRESS, addressComplete, addressProblems } from '../utils/address';
import { isChildRelation, isAdultPerson } from '../utils/family';
import { SelectBox, DateInput, MoneyInput, YesNo } from '../components/common/FormControls';
import { isRealDate, fieldCls, errorCls, labelCls } from '../utils/formFields';
import { EDUCATION_LEVELS, OCCUPATIONS, isEarner, isStudentOccupation } from '../utils/education';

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
  educationLevel: '', // the highest level completed
  occupation: '',
  schoolCollege: '', // a student only
  education: '', // what a student is studying now
  annualIncome: '', // someone who earns only
  isMarried: false,
  medInsurance: false,
  medInsuranceDetails: '',
  mobile: '',
  mobileShared: false,
  sameAddress: true, // lives at the household's address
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
    educationLevel: EDUCATION_LEVELS.includes(member.EducationLevel) ? member.EducationLevel : '',
    occupation: OCCUPATIONS.includes(member.Occupation) ? member.Occupation : '', // an older typed-in one has to be chosen again
    education: member.Education || '',
    schoolCollege: member.SchoolCollege || '',
    annualIncome: member.AnnualIncome ? String(member.AnnualIncome) : '',
    isMarried: Boolean(member.IsMarried),
    medInsurance: Boolean(member.MedInsurance),
    medInsuranceDetails: member.MedInsuranceDetails || '',
    mobile: member.Mobile || '',
    mobileShared: Boolean(member.MobileShared),
    sameAddress: member.SameAddress !== false,
  };
}

function Field({ id, label, optional, hint, error, wide, children }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <label htmlFor={id} className={labelCls}>
        {label}
        {optional && <span className="ml-1 font-normal text-slate-500">(optional)</span>}
      </label>
      {children}
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-danger-400">{error}</p>}
      {hint && !error && <p className="mt-1.5 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export function MemberFormPage({ familyId, member = null, onCancel, onSaved }) {
  const isEdit = Boolean(member);
  const [formData, setFormData] = useState(() => (member ? formFromMember(member) : emptyForm));
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [errors, setErrors] = useState({}); // a message under the box that needs fixing
  // Only one person in a family is "Self", so once someone else is, it is not offered again
  const [selfTaken, setSelfTaken] = useState(false);
  const [family, setFamily] = useState([]); // the others in the household, for "uses someone else's number"
  // The household has one home address. It is asked here only while it is still missing.
  const [addressKnown, setAddressKnown] = useState(null); // null = still finding out
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  // Someone who lives somewhere else gives their own address
  const [ownAddress, setOwnAddress] = useState(() => (member?.Address && member.SameAddress === false
    ? { house: member.Address.House || '', street: member.Address.Street || '', area: member.Address.Area || '', landmark: member.Address.Landmark || '', pincode: member.Address.Pincode || '' }
    : EMPTY_ADDRESS));
  // An optional temporary address, on top of the home address
  const [hasTemp, setHasTemp] = useState(Boolean(member?.HasTempAddress));
  const [tempAddress, setTempAddress] = useState(() => (member?.HasTempAddress && member.TempAddress
    ? { house: member.TempAddress.House || '', street: member.TempAddress.Street || '', area: member.TempAddress.Area || '', landmark: member.TempAddress.Landmark || '', pincode: member.TempAddress.Pincode || '' }
    : EMPTY_ADDRESS));
  const setTempField = (name, value) => {
    setTempAddress((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [`temp-${name}`]: undefined }));
  };
  const firstInputRef = useRef(null);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  useEffect(() => {
    firstInputRef.current?.focus();
    fetchFamilyMembers(familyId)
      .then((list) => {
        setSelfTaken(list.some((m) => /^self/i.test(m.Relation || '') && m.FamilyMemberID !== member?.FamilyMemberID));
        setFamily(list.filter((m) => m.FamilyMemberID !== member?.FamilyMemberID));
        // The first person added is the one registering the family
        if (!member && list.length === 0) setFormData((prev) => ({ ...prev, relation: 'Self' }));
      })
      .catch(() => { /* the server checks this too */ });
    fetchAddress()
      .then((a) => { setAddressKnown(addressComplete(a)); if (a) setAddress({ ...EMPTY_ADDRESS, ...a }); })
      .catch(() => setAddressKnown(true)); // if we cannot tell, do not block the form; the server checks it when registering
  }, [familyId, member]);

  // A mobile number is asked for adults only. Children use the household's number.
  const needsMobile = isAdultPerson(formData.dob, formData.relation);
  // Numbers an adult with no phone can use: the family's own, each listed once
  const familyNumbers = [...new Map(family.filter((m) => m.Mobile && !m.MobileShared).map((m) => [m.Mobile, m])).values()];
  // The person marked Self gives (and can change) the household's address; it is also asked while it is still missing.
  // Everyone else is asked whether they live at that address, and only gives their own if they do not.
  const showAddress = formData.relation === 'Self' || addressKnown === false;
  const showOwnAddress = !showAddress && !formData.sameAddress;
  const setOwnField = (name, value) => {
    setOwnAddress((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [`own-${name}`]: undefined }));
  };
  // Only a student has a school and something they are studying now; only someone who earns has an income
  const isStudent = isStudentOccupation(formData.occupation);
  const earns = isEarner(formData.occupation);
  const setAddressField = (name, value) => {
    setAddress((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [`address-${name}`]: undefined }));
  };

  // Date of birth can be left blank for children; adults need it (the oldest adult is the family head)
  const dobOptional = isChildRelation(formData.relation);
  // Keep an older saved relation selectable even if it's no longer in the list
  const available = selfTaken ? RELATIONS.filter((r) => r !== 'Self') : RELATIONS;
  const relationOptions = available.includes(formData.relation) ? available : [formData.relation, ...available];

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };
  const setField = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const fullName = [formData.firstName, formData.middleName, formData.lastName]
      .filter(Boolean)
      .join(' ')
      .trim();

    const found = {};
    if (!formData.firstName.trim()) found.firstName = 'Please enter the first name.';
    if (!formData.middleName.trim()) found.middleName = 'Please enter the middle name.';
    if (!formData.lastName.trim()) found.lastName = 'Please enter the surname.';
    if (!formData.dob) {
      if (!dobOptional) found.dob = 'Please choose the date of birth. It is needed to find the family head.';
    } else if (!isRealDate(formData.dob)) {
      found.dob = /^\d{4}-\d{2}-\d{2}$/.test(formData.dob)
        ? 'That date does not exist. Please check the day and month.'
        : 'Please choose the day, month and a 4-digit year.';
    } else if (formData.dob > today) {
      found.dob = 'The date of birth cannot be in the future.';
    } else if (formData.dob < '1900-01-01') {
      found.dob = 'Please check the year of birth.';
    }
    if (!formData.educationLevel) found.educationLevel = 'Please choose the highest education level.';
    if (!formData.occupation) found.occupation = 'Please choose an occupation.';
    if (isStudent && !formData.schoolCollege.trim()) found.schoolCollege = 'Please enter the school or college.';
    if (isStudent && !formData.education.trim()) found.education = 'Please enter what they are studying now.';
    if (formData.medInsurance && !formData.medInsuranceDetails.trim()) found.medInsuranceDetails = 'Please enter the insurance company or scheme.';
    if (earns && formData.annualIncome === '') found.annualIncome = 'Please enter the yearly income.';
    if (formData.bloodGroup && !BLOOD_GROUPS.includes(formData.bloodGroup)) found.bloodGroup = 'Please choose a blood group from the list, or choose Not known.';
    if (needsMobile && !/^[6-9]\d{9}$/.test(formData.mobile.replace(/\s+/g, ''))) {
      found.mobile = formData.mobileShared ? 'Please choose a number from your family.' : 'Please enter a 10-digit mobile number.';
    }
    if (showAddress) {
      for (const [name, text] of Object.entries(addressProblems(address))) found[`address-${name}`] = text;
    }
    if (showOwnAddress) {
      for (const [name, text] of Object.entries(addressProblems(ownAddress))) found[`own-${name}`] = text;
    }
    if (hasTemp) {
      for (const [name, text] of Object.entries(addressProblems(tempAddress))) found[`temp-${name}`] = text;
    }
    setErrors(found);
    const parts =['house', 'street', 'area', 'landmark', 'pincode'];
    const first = ['firstName', 'middleName', 'lastName', 'dob', 'mobile', 'bloodGroup', 'educationLevel', 'occupation', 'schoolCollege', 'education', 'annualIncome', 'medInsuranceDetails', ...parts.map((n) => `address-${n}`), ...parts.map((n) => `own-${n}`), ...parts.map((n) => `temp-${n}`)].find((k) => found[k]);
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }

    setIsLoading(true);
    try {
      if (showAddress) {
        const saved = await saveAddress(address);
        if (!saved?.success) {
          setError(saved?.message || 'We could not save the home address. Please try again.');
          return;
        }
      }
      const payload = {
        familyId,
        name: fullName,
        relation: formData.relation,
        dob: formData.dob,
        gender: formData.gender,
        bloodGroup: formData.bloodGroup,
        educationLevel: formData.educationLevel,
        occupation: formData.occupation,
        education: isStudent ? formData.education : '',
        schoolCollege: isStudent ? formData.schoolCollege : '',
        annualIncome: earns ? formData.annualIncome : '',
        isMarried: needsMobile && formData.isMarried,
        medInsurance: formData.medInsurance,
        medInsuranceDetails: formData.medInsurance ? formData.medInsuranceDetails : '',
        mobile: needsMobile ? formData.mobile : '',
        mobileShared: needsMobile && formData.mobileShared,
        sameAddress: showAddress ? true : formData.sameAddress,
        address: showOwnAddress ? ownAddress : undefined,
        hasTempAddress: hasTemp,
        tempAddress: hasTemp ? tempAddress : undefined,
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
          <Field id="relation" label="Relation to you">
            <SelectBox id="relation" name="relation" value={formData.relation} onChange={handleChange} className={fieldCls}>
              {relationOptions.map((r) => <option key={r} value={r}>{r}</option>)}
            </SelectBox>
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

          <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-5">
            <Field id="firstName" label="First name" error={errors.firstName}>
              <input
                ref={firstInputRef}
                id="firstName"
                type="text"
                name="firstName"
                required
                aria-required="true"
                aria-invalid={Boolean(errors.firstName)}
                aria-describedby={errors.firstName ? 'firstName-error' : undefined}
                autoComplete="given-name"
                value={formData.firstName}
                onChange={handleChange}
                className={`${fieldCls}${errors.firstName ? errorCls : ''}`}
              />
            </Field>
            <Field id="middleName" label="Middle name" error={errors.middleName} hint="Usually the father's name.">
              <input
                id="middleName"
                type="text"
                name="middleName"
                required
                aria-required="true"
                aria-invalid={Boolean(errors.middleName)}
                aria-describedby={errors.middleName ? 'middleName-error' : undefined}
                autoComplete="additional-name"
                value={formData.middleName}
                onChange={handleChange}
                className={`${fieldCls}${errors.middleName ? errorCls : ''}`}
              />
            </Field>
            <Field id="lastName" label="Surname" error={errors.lastName}>
              <input
                id="lastName"
                type="text"
                name="lastName"
                required
                aria-required="true"
                aria-invalid={Boolean(errors.lastName)}
                aria-describedby={errors.lastName ? 'lastName-error' : undefined}
                autoComplete="family-name"
                value={formData.lastName}
                onChange={handleChange}
                className={`${fieldCls}${errors.lastName ? errorCls : ''}`}
              />
            </Field>
          </div>

          <Field id="dob" label="Date of birth" optional={dobOptional} error={errors.dob} hint={dobOptional ? undefined : 'The oldest adult is shown as the family head.'}>
            <DateInput id="dob" value={formData.dob} onChange={(v) => setField('dob', v)} error={errors.dob} describedBy={errors.dob ? 'dob-error' : undefined} />
          </Field>

          {needsMobile && (
            <div className="sm:col-span-2">
              <label htmlFor="mobile" className={labelCls}>Mobile number</label>
              {formData.mobileShared ? (
                <SelectBox
                  id="mobile"
                  name="mobile"
                  aria-invalid={Boolean(errors.mobile)}
                  value={formData.mobile}
                  onChange={handleChange}
                  className={`${fieldCls}${errors.mobile ? errorCls : ''}`}
                >
                  <option value="">Choose a number from your family</option>
                  {familyNumbers.map((m) => <option key={m.Mobile} value={m.Mobile}>{m.Name}, {m.Mobile}</option>)}
                </SelectBox>
              ) : (
                <div className="relative sm:max-w-xs">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">+91</span>
                  <input
                    id="mobile"
                    type="tel"
                    name="mobile"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={10}
                    required
                    aria-required="true"
                    aria-invalid={Boolean(errors.mobile)}
                    aria-describedby={errors.mobile ? 'mobile-error' : undefined}
                    value={formData.mobile}
                    onChange={(e) => setField('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
                    className={`${fieldCls} pl-11 tabular-nums${errors.mobile ? errorCls : ''}`}
                  />
                </div>
              )}
              {errors.mobile && <p id="mobile-error" role="alert" className="mt-1.5 text-sm text-danger-400">{errors.mobile}</p>}
              {familyNumbers.length > 0 && (
                <label className="mt-2 flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formData.mobileShared}
                    onChange={(e) => { setFormData((prev) => ({ ...prev, mobileShared: e.target.checked, mobile: '' })); setErrors((prev) => ({ ...prev, mobile: undefined })); }}
                    className="w-4 h-4 rounded accent-brand-600 cursor-pointer"
                  />
                  This person has no phone. Use another family member’s number.
                </label>
              )}
            </div>
          )}

          <Field id="bloodGroup" label="Blood group" optional error={errors.bloodGroup}>
            <SelectBox id="bloodGroup" name="bloodGroup" aria-invalid={Boolean(errors.bloodGroup)} value={formData.bloodGroup} onChange={handleChange} className={`${fieldCls}${errors.bloodGroup ? errorCls : ''}`}>
              <option value="">Not known</option>
              {BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group}</option>)}
            </SelectBox>
          </Field>
        </FormSection>

        {showAddress && (
          <FormSection title="Home address" description="The family's address. You only need to enter it once.">
            <AddressFields value={address} errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('address-')).map(([k, v]) => [k.slice(8), v]))} onChange={setAddressField} />
          </FormSection>
        )}

        {!showAddress && (
          <FormSection title="Address">
            <div className="sm:col-span-2">
              <span id="sameAddress-label" className={labelCls}>Does this person live at the same address?</span>
              <YesNo name="sameAddress" labelledBy="sameAddress-label" value={formData.sameAddress} onChange={(v) => setField('sameAddress', v)} />
              {formData.sameAddress && addressComplete(address) && (
                <address className="mt-3 not-italic text-sm text-slate-300 leading-relaxed">
                  {address.house}, {address.street}, {address.area}, {address.landmark}, PIN {address.pincode}
                </address>
              )}
            </div>
            {showOwnAddress && (
              <AddressFields idPrefix="own" value={ownAddress} errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('own-')).map(([k, v]) => [k.slice(4), v]))} onChange={setOwnField} />
            )}
          </FormSection>
        )}

        <FormSection title="Temporary address" description="Fill this only if this person is staying at another address for some time.">
          <div className="sm:col-span-2">
            <span id="hasTemp-label" className={labelCls}>Does this person also have a temporary address?</span>
            <YesNo name="hasTemp" labelledBy="hasTemp-label" value={hasTemp} onChange={setHasTemp} />
          </div>
          {hasTemp && (
            <AddressFields idPrefix="temp" value={tempAddress} errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('temp-')).map(([k, v]) => [k.slice(5), v]))} onChange={setTempField} />
          )}
        </FormSection>

        <FormSection title="Education and work">
          <Field id="educationLevel" label="Highest education level" error={errors.educationLevel} hint={formData.educationLevel ? undefined : 'The level completed so far.'}>
            <SelectBox id="educationLevel" name="educationLevel" aria-invalid={Boolean(errors.educationLevel)} value={formData.educationLevel} onChange={handleChange} className={`${fieldCls}${errors.educationLevel ? errorCls : ''}`}>
              <option value="">Choose one</option>
              {EDUCATION_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
            </SelectBox>
          </Field>
          <Field id="occupation" label="Occupation" error={errors.occupation}>
            <SelectBox id="occupation" name="occupation" aria-invalid={Boolean(errors.occupation)} value={formData.occupation} onChange={handleChange} className={`${fieldCls}${errors.occupation ? errorCls : ''}`}>
              <option value="">Choose one</option>
              {OCCUPATIONS.map((o) => <option key={o} value={o}>{o}</option>)}
            </SelectBox>
          </Field>

          {isStudent && (
            <>
              <Field id="schoolCollege" label="School or college" error={errors.schoolCollege}>
                <input
                  id="schoolCollege"
                  type="text"
                  name="schoolCollege"
                  required
                  aria-required="true"
                  aria-invalid={Boolean(errors.schoolCollege)}
                  autoComplete="organization"
                  value={formData.schoolCollege}
                  onChange={handleChange}
                  className={`${fieldCls}${errors.schoolCollege ? errorCls : ''}`}
                />
              </Field>
              <Field id="education" label="Studying now" error={errors.education} hint="For example Class 11 Science or B.Tech 2nd year.">
                <input
                  id="education"
                  type="text"
                  name="education"
                  required
                  aria-required="true"
                  aria-invalid={Boolean(errors.education)}
                  value={formData.education}
                  onChange={handleChange}
                  className={`${fieldCls}${errors.education ? errorCls : ''}`}
                />
              </Field>
            </>
          )}

          {earns && (
            <Field id="annualIncome" label="Yearly income" error={errors.annualIncome}>
              <MoneyInput id="annualIncome" value={formData.annualIncome} error={errors.annualIncome} onChange={(v) => setField('annualIncome', v)} />
            </Field>
          )}
        </FormSection>

        <FormSection title="Other details">
          {needsMobile && (
            <div>
              <span id="isMarried-label" className={labelCls}>Married</span>
              <YesNo name="isMarried" labelledBy="isMarried-label" value={formData.isMarried} onChange={(v) => setField('isMarried', v)} />
            </div>
          )}
          <div>
            <span id="medInsurance-label" className={labelCls}>Has medical insurance</span>
            <YesNo name="medInsurance" labelledBy="medInsurance-label" value={formData.medInsurance} onChange={(v) => setField('medInsurance', v)} />
          </div>
          {formData.medInsurance && (
            <Field id="medInsuranceDetails" label="Insurance company or scheme" error={errors.medInsuranceDetails} wide>
              <input
                id="medInsuranceDetails"
                type="text"
                name="medInsuranceDetails"
                required
                aria-required="true"
                aria-invalid={Boolean(errors.medInsuranceDetails)}
                maxLength={200}
                value={formData.medInsuranceDetails}
                onChange={handleChange}
                className={`${fieldCls}${errors.medInsuranceDetails ? errorCls : ''}`}
              />
            </Field>
          )}
        </FormSection>
      </FormPage>
    </form>
  );
}
