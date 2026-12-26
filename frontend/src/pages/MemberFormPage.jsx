import { i18nT, useTr } from "../i18n";
// src/pages/MemberFormPage.jsx — Add a family member, or edit one when `member` is passed

import { useState, useRef, useEffect, useCallback } from 'react';
import { FormPage, FormSection } from '../components/layout/FormPage';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { addFamilyMember, updateFamilyMember, fetchFamilyMembers, fetchAddressAndFamily, saveAddress, fetchMemberDraft, saveMemberDraft, deleteMemberDraft, fetchCommittee } from '../services/familyService';
import { getStoredToken } from '../utils/storage';
import { AddressFields } from '../components/family/AddressFields';
import { EMPTY_ADDRESS, addressComplete, addressProblems, addressFromSaved, addressLine } from '../utils/address';
import { VerifyFirst } from '../components/family/EmailChecks';
import { isAdultPerson, getFamilyHead, genderForRelation, ageLabel, isSelfRelation, myRecord } from '../utils/family';
import { SelectBox, DateInput, MoneyInput, YesNo } from '../components/common/FormControls';
import { isRealDate, fieldCls, errorCls, labelCls } from '../utils/formFields';
import { formatDate } from '../utils/applications';
import { EDUCATION_LEVELS, FACULTIES, needsFaculty, isCollegeLevel, isPreSchool, legacyLevel, minAgeFor, MIN_RETIRED_AGE, asksHostel, tidySurname, BPM_DEPARTMENTS, NOT_A_SURNAME, OCCUPATIONS, SURNAMES, MARITAL_STATUSES, BOARDS, LIFE_STATUSES, RESULT_STATUSES, BUSINESS_TYPES } from '../utils/education';

// Whole years from a date of birth ("YYYY-MM-DD"), or null while it is not a full date
function ageFrom(dob) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!m) return null;
  const now = new Date();
  let age = now.getFullYear() - Number(m[1]);
  if (now.getMonth() + 1 < Number(m[2]) || now.getMonth() + 1 === Number(m[2]) && now.getDate() < Number(m[3])) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

// The number of people in the family is the first question on the first person's form (spec R55a)
const EMPTY_FAMILY = { memberCount: '', businessType: '', businessTypeOther: '', businessAddress: '' };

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
  'Son-in-law',
  'Daughter-in-law',
  'Father-in-law',
  'Mother-in-law',
  'Brother-in-law',
  'Sister-in-law',
  'Uncle',
  'Aunt',
  'Nephew',
  'Niece',
  'Cousin',
  'Cousin brother',
  'Cousin sister',
  'Guardian',
  // the rest of the original form's list
  "Grandfather (father's side)",
  "Grandmother (father's side)",
  "Grandfather (mother's side)",
  "Grandmother (mother's side)",
  'Uncle (Kaka)',
  'Aunt (Kaki)',
  'Uncle (Mama)',
  'Aunt (Mami)',
  'Uncle (Fua)',
  'Aunt (Foi)',
  'Ward',
  'Other',
];

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
const GENDERS = ['Male', 'Female', 'Other'];
const emptyForm = {
  firstName: '',
  middleName: '',
  lastName: '',
  surnamePick: '',
  // one of the surnames, or 'Other' to type it in
  // The name as printed on the Aadhaar card, in three parts like the name above (saved together as one name)
  aadhaarFirst: '',
  aadhaarMiddle: '',
  // may be left blank: many cards have no middle name (owner, 24 Dec 2026)
  aadhaarLast: '',
  noAadhaar: false,
  // under 18 only
  relation: 'Son',
  dob: '',
  gender: '',
  // chosen by the person (or set by a relation like Son); never assumed
  // Unknown by default — never record a blood group the user didn't choose
  bloodGroup: '',
  studying: null,
  // asked first in Studies and work: Yes makes them a Student (spec R10); null = not answered
  educationLevel: '',
  // the level they are at now, or the last one they studied
  stream: '',
  // faculty or field of study, from the 11th Std up
  streamOther: '',
  // typed in when the faculty is "Others"
  occupation: '',
  schoolCollege: '',
  // a student only
  education: '',
  // what a student is studying now
  occupationOther: '',
  // typed in when the occupation is "Other"
  // someone who earns only
  maritalStatus: '',
  // adults only
  email: '',
  // adults only, optional
  lifeStatus: '',
  resultStatus: '',
  // a student only
  medInsurance: null,
  // Yes or No must be chosen; never assumed
  board: '',
  // a student only, all optional
  boardOther: '',
  lastResultPct: '',
  inHostel: false,
  hobby: '',
  // anyone, all optional
  ambition: '',
  mobile: '',
  mobileShared: false,
  sameAddress: true,
  // lives at the household's address
  bpmMember: null,
  // adults: member of Bharapar Pragati Mandal? Yes or No, never assumed
  bpmLifetimeMember: null,
  // adults: BPM Lifetime member? Yes or No, never assumed
  bpmDepartment: '',
  // asked when they are a Bharapar Pragati Mandal member
  bpmCommittee: null,
  // a member: do they hold a position on the committee? Yes or No, never assumed
  bpmPosition: '',
  // on the committee: which position
  bpmTerm: '' // on the committee: which 3-year term
};

// The name boxes for a saved name: as they were typed, or for an older record (one string) split by words
function nameBoxes(member) {
  const kept = member.NameParts;
  if (kept?.First) return {
    first: kept.First,
    middle: kept.Middle || '',
    last: kept.Last || ''
  };
  const parts = (member.Name || '').trim().split(/\s+/).filter(Boolean);
  return {
    first: parts[0] || '',
    middle: parts.slice(1, -1).join(' '),
    last: parts.length > 1 ? parts[parts.length - 1] : ''
  };
}

// Fill the form from a saved member
function formFromMember(member) {
  const name = nameBoxes(member);
  return {
    firstName: name.first,
    middleName: name.middle,
    lastName: name.last,
    surnamePick: name.last ? SURNAMES.includes(name.last) ? name.last : 'Other' : '',
    ...aadhaarParts(member.AadhaarName, member.AadhaarParts),
    noAadhaar: Boolean(member.NoAadhaar),
    relation: member.Relation || 'Son',
    dob: (member.DOB || '').slice(0, 10),
    gender: member.Gender || '',
    bloodGroup: member.BloodGroup || '',
    // A Student is studying; an older record with only a school written in is too (R10); any other job is not
    studying: member.Occupation === 'Student' || !OCCUPATIONS.includes(member.Occupation) && Boolean(member.SchoolCollege) ? true : OCCUPATIONS.includes(member.Occupation) ? false : null,
    educationLevel: EDUCATION_LEVELS.includes(member.EducationLevel) ? member.EducationLevel : legacyLevel(member),
    // A faculty from the list is chosen; anything else saved is shown as Others, with what was typed
    stream: FACULTIES.includes(member.Stream) && member.Stream !== 'Others' ? member.Stream : member.Stream ? 'Others' : '',
    streamOther: member.Stream && !(FACULTIES.includes(member.Stream) && member.Stream !== 'Others') ? member.Stream : '',
    occupationOther: member.Occupation === 'Other' ? member.OccupationOther || '' : '',
    occupation: OCCUPATIONS.includes(member.Occupation) ? member.Occupation : '',
    // an older typed-in one has to be chosen again
    education: member.Education || '',
    schoolCollege: member.SchoolCollege || '',
    maritalStatus: MARITAL_STATUSES.includes(member.MaritalStatus) ? member.MaritalStatus : member.IsMarried ? 'Married' : '',
    email: member.Email || '',
    lifeStatus: member.LifeStatus === 'Studying' ? '' : member.LifeStatus || '',
    // a student's status is Studying, so it is not asked
    resultStatus: member.ResultStatus || '',
    medInsurance: Boolean(member.MedInsurance),
    board: BOARDS.includes(member.Board) ? member.Board : member.Board ? 'Other university' : '',
    boardOther: member.Board && !BOARDS.includes(member.Board) ? member.Board : '',
    lastResultPct: member.LastResultPct === null || member.LastResultPct === undefined ? '' : String(member.LastResultPct),
    inHostel: Boolean(member.InHostel),
    hobby: member.Hobby || '',
    ambition: member.Ambition || '',
    mobile: member.Mobile || '',
    mobileShared: Boolean(member.MobileShared),
    sameAddress: member.SameAddress !== false,
    bpmMember: typeof member.BpmMember === 'boolean' ? member.BpmMember : null,
    bpmLifetimeMember: typeof member.BpmLifetimeMember === 'boolean' ? member.BpmLifetimeMember : null,
    bpmDepartment: BPM_DEPARTMENTS.includes(member.BpmDepartment) ? member.BpmDepartment : '',
    bpmCommittee: typeof member.BpmCommittee === 'boolean' ? member.BpmCommittee : null,
    bpmPosition: member.BpmPosition || '',
    bpmTerm: member.BpmTerm || ''
  };
}

// Names: letters, with a single space, hyphen or apostrophe between them ("Ravi-Kumar", "D'Souza"); never numbers or dots
// (owner, 6 Dec 2026). Kept in step with the server.
const ONLY_LETTERS = /^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/;
// What a name box keeps as it is typed: letters, spaces, hyphens and apostrophes (a phone's curly one becomes plain),
// one between letters at a time, never at the start
const cleanName = value => value.replace(/[\u2018\u2019]/g, "'").replace(/[^A-Za-z '-]/g, '').replace(/([ '-])[ '-]+/g, '$1').replace(/^[ '-]+/, '');
const LAST_STEP = 4;
const STEPS = ['About', 'Home', 'Studies', 'Extras'];
const ADDRESS_PARTS = ['house', 'street', 'area', 'landmark', 'city', 'state', 'pincode'];
// Which step a box is on
function stepOf(key) {
  if (key === 'memberCount' || key === 'businessType' || key === 'businessTypeOther' || key.startsWith('address-') || key.startsWith('own-')) return 2;
  if (['studying', 'educationLevel', 'stream', 'streamOther', 'occupation', 'occupationOther', 'schoolCollege', 'education', 'boardOther', 'lastResultPct'].includes(key)) return 3;
  if (['medInsurance', 'guardianConsent', 'bpmMember', 'bpmLifetimeMember', 'bpmDepartment', 'bpmCommittee', 'bpmPosition', 'bpmTerm', 'maritalStatus'].includes(key)) return 4;
  return 1;
}

// The family head's surname, to suggest for a new person (null if there is nobody yet)
function surnameSuggestion(list) {
  const head = list.length > 0 ? getFamilyHead(list) : null;
  const words = (head?.Name || '').trim().split(/\s+/).filter(Boolean);
  return words.length > 1 ? {
    from: words[0],
    surname: words[words.length - 1]
  } : null;
}
const firstNameOf = name => String(name || '').trim().split(/\s+/)[0] || 'them';

// A saved Aadhaar name in its three boxes: as typed, or for an older record the first word, the last word, and anything between
function aadhaarParts(saved, kept) {
  if (kept?.First) return {
    aadhaarFirst: kept.First,
    aadhaarMiddle: kept.Middle || '',
    aadhaarLast: kept.Last || ''
  };
  const words = String(saved || '').trim().split(/\s+/).filter(Boolean);
  return {
    aadhaarFirst: words[0] || '',
    aadhaarMiddle: words.length > 2 ? words.slice(1, -1).join(' ') : '',
    aadhaarLast: words.length > 1 ? words[words.length - 1] : ''
  };
}

// Keep only the boxes this form has, so a kept form can never add anything else
const known = (saved, shape) => Object.fromEntries(Object.entries(saved || {}).filter(([key]) => key in shape));
function Field({
  id,
  label,
  optional,
  hint,
  error,
  wide,
  children,
  after
}) {
  const tr = useTr();
  return <div className={wide ? 'sm:col-span-2' : undefined}>
      <label htmlFor={id} className={labelCls}>
        {tr(label)}
        {optional && <span className="ml-1 font-normal text-slate-500">{tr("(optional)")}</span>}
      </label>
      {children}
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-danger-400">{tr(error)}</p>}
      {hint && !error && <p className="mt-1.5 text-xs text-slate-400">{tr(hint)}</p>}
      {after}
    </div>;
}
export function MemberFormPage({
  familyId,
  me = null,
  member = null,
  accepted = false,
  openAt = null,
  onCancel,
  onSaved,
  onOpenPerson
}) {
  const tr = useTr();
  const isEdit = Boolean(member);
  // Someone who signs in with their own account: only they change their email (spec §4.1)
  const emailLocked = Boolean(isEdit && member?.AccountID && member.AccountID !== me?.MemberID);
  const [formData, setFormData] = useState(() => member ? formFromMember(member) : emptyForm);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  // This person started a family of their own: their email is verified first, then they are saved (spec §4.1)
  const [verifyFirst, setVerifyFirst] = useState(null);
  const [resave, setResave] = useState(false);
  const formRef = useRef(null);
  const saveEarly = useRef(false); // "Save changes" pressed on an earlier step, while editing
  const [errors, setErrors] = useState({}); // a message under the box that needs fixing
  // Only one person in a family is "Self", so once someone else is, it is not offered again
  const [selfTaken, setSelfTaken] = useState(false);
  const [family, setFamily] = useState([]); // the others in the household, for "uses someone else's number"
  // The household has one home address. It is asked here only while it is still missing.
  const [addressKnown, setAddressKnown] = useState(null); // null = still finding out
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  // Given with the home address: nature of business and how many are in the family
  const [familyDetails, setFamilyDetails] = useState(EMPTY_FAMILY);
  const setFamilyField = (name, value) => {
    setFamilyDetails(prev => ({
      ...prev,
      [name]: value
    }));
    setErrors(prev => ({
      ...prev,
      [name]: undefined
    }));
  };
  // Someone who lives somewhere else gives their own address
  const [ownAddress, setOwnAddress] = useState(() => member?.Address && member.SameAddress === false ? addressFromSaved(member.Address) : EMPTY_ADDRESS);
  // A new person's surname is suggested from the family head's, for any relation; they can change it (spec §4.2)
  const [suggestedFrom, setSuggestedFrom] = useState('');
  const surnameTouched = useRef(false);
  // What was typed is kept on the server as it is typed, so it is not lost if the page closes or the sign-in ends
  const personId = member ? member.FamilyMemberID : 0; // 0 = someone new
  const [loadsDone, setLoadsDone] = useState(0); // the people and the home address have both arrived
  const [draft, setDraft] = useState(undefined); // undefined = still finding out, null = none kept
  const [restoredAt, setRestoredAt] = useState(null);
  const [restoredBy, setRestoredBy] = useState(null); // someone else in the family typed what was kept
  const applied = useRef(false);
  const [step, setStep] = useState(1); // the form is shown in four short steps
  const touched = useRef(false); // the person has changed something themselves
  const finished = useRef(false); // saved or sent: nothing more to keep
  const unsaved = useRef(null);
  const saveTimer = useRef(null);
  const saving = useRef(Promise.resolve());
  const firstInputRef = useRef(null);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  useEffect(() => {
    firstInputRef.current?.focus();
    fetchFamilyMembers(familyId).then(list => {
      setSelfTaken(list.some(m => /^self/i.test(m.Relation || '') && m.FamilyMemberID !== member?.FamilyMemberID));
      setFamily(list.filter(m => m.FamilyMemberID !== member?.FamilyMemberID));
      // The first person added is the one registering the family
      if (!member && list.length === 0) setFormData(prev => ({
        ...prev,
        relation: 'Self'
      }));
      const suggestion = !member ? surnameSuggestion(list) : null;
      if (suggestion && !surnameTouched.current) {
        setSuggestedFrom(suggestion.from);
        setFormData(prev => prev.surnamePick ? prev : {
          ...prev,
          surnamePick: SURNAMES.includes(suggestion.surname) ? suggestion.surname : 'Other',
          lastName: suggestion.surname
        });
      }
    }).catch(() => {/* the server checks this too */}).finally(() => setLoadsDone(n => n + 1));
    fetchAddressAndFamily().then(({
      address: a,
      family: f
    }) => {
      setAddressKnown(addressComplete(a));
      if (a) setAddress({
        ...EMPTY_ADDRESS,
        ...a
      });
      setFamilyDetails({
        ...EMPTY_FAMILY,
        ...f
      });
    }).catch(() => setAddressKnown(true)) // if we cannot tell, do not block the form; the server checks it when registering
    .finally(() => setLoadsDone(n => n + 1));
  }, [familyId, member]);

  // The committee positions and terms (the term list follows the Administrator's setting)
  const [committee, setCommittee] = useState({
    positions: [],
    terms: []
  });
  useEffect(() => {
    fetchCommittee().then(setCommittee).catch(() => {/* the questions show once the lists arrive; the server checks the answers */});
  }, []);
  // A saved older term stays selectable when someone is edited
  const termChoices = formData.bpmTerm && !committee.terms.includes(formData.bpmTerm) ? [formData.bpmTerm, ...committee.terms] : committee.terms;
  useEffect(() => {
    fetchMemberDraft(personId).then(setDraft).catch(() => setDraft(null));
  }, [personId]);

  // Put back what was kept, once the saved details have arrived (so they cannot overwrite it)
  useEffect(() => {
    if (!draft || applied.current || loadsDone < 2) return;
    applied.current = true;
    const d = draft.Data || {};
    setFormData(prev => ({
      ...prev,
      ...known(d.form, emptyForm)
    }));
    if (d.address) setAddress(prev => ({
      ...prev,
      ...known(d.address, EMPTY_ADDRESS)
    }));
    if (d.family) setFamilyDetails(prev => ({
      ...prev,
      ...known(d.family, EMPTY_FAMILY)
    }));
    if (d.own) setOwnAddress(prev => ({
      ...prev,
      ...known(d.own, EMPTY_ADDRESS)
    }));
    surnameTouched.current = true; // what was kept is not replaced by a suggestion
    const stepKept = Number(d.where?.step);
    if (Number.isInteger(stepKept) && stepKept >= 1 && stepKept <= LAST_STEP) setStep(stepKept); // back where they stopped
    setSuggestedFrom('');
    setRestoredAt(draft.UpdatedAt);
    setRestoredBy(draft.Mine === false ? draft.SavedByName || '' : null);
  }, [draft, loadsDone]);

  // Opened to change one answer (the Family page's "Correct the number"): go to its step, even over a kept draft's
  const jumped = useRef(false);
  useEffect(() => {
    if (!openAt || jumped.current || loadsDone < 2 || draft === undefined) return;
    jumped.current = true;
    setStep(stepOf(openAt));
    setTimeout(() => document.getElementById(openAt)?.focus(), 0);
  }, [openAt, draft, loadsDone]);
  const saveNow = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const next = unsaved.current;
    // Nothing to keep, or signed out (the session has ended, so it stays only on this screen)
    if (!next || !getStoredToken()) return;
    unsaved.current = null;
    saving.current = saveMemberDraft(personId, next).catch(() => {/* kept on screen; the next change tries again */});
  }, [personId]);
  // Forget anything waiting, and let a save already sent finish, before the person is saved
  const stopSaving = async () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    unsaved.current = null;
    await saving.current;
  };
  useEffect(() => () => {
    if (!finished.current) saveNow();
  }, [saveNow]); // leaving the form keeps what is typed

  // A mobile number is asked for adults only. Children use the household's number.
  const needsMobile = isAdultPerson(formData.dob, formData.relation);
  // Never filled in for them, except that a spouse is married until they say otherwise (owner, 24 Dec 2026)
  const maritalStatus = formData.maritalStatus || (formData.relation.startsWith('Spouse') ? 'Married' : '');
  // A child under 18 needs a parent's or guardian's consent, given once (spec P21). Once given, it is shown, not asked again.
  const consentGiven = member?.GuardianConsent?.At ? member.GuardianConsent : null;
  const needsConsent = !needsMobile && formData.relation !== 'Self' && !consentGiven;
  const [guardianConsent, setGuardianConsent] = useState(false);
  // Numbers an adult with no phone can use: the family's own, each listed once
  const familyNumbers = [...new Map(family.filter(m => m.Mobile && !m.MobileShared).map(m => [m.Mobile, m])).values()];
  // The person marked Self gives (and can change) the household's address; it is also asked while it is still missing.
  // Everyone else is asked whether they live at that address, and only gives their own if they do not.
  const showAddress = formData.relation === 'Self' || addressKnown === false;
  const showOwnAddress = !showAddress && !formData.sameAddress;
  const setOwnField = (name, value) => {
    setOwnAddress(prev => ({
      ...prev,
      [name]: value
    }));
    setErrors(prev => ({
      ...prev,
      [`own-${name}`]: undefined
    }));
  };
  // "Studying now?" decides the rest of Studies and work: a student gives the school and class, anyone else the job.
  // Only someone who earns has an income.
  // By age (only when the date of birth is known): under 3 is too young for school, so nothing is asked here;
  // under 14 and not studying, no occupation is asked (owner, 6 Dec 2026)
  const age = isRealDate(formData.dob) ? ageFrom(formData.dob) : null;
  const tooYoung = age !== null && age < 3;
  const noJobAsked = age !== null && age < 14;
  // The age shown under the date of birth: "14 years", "1 year", or "8 months" for a baby; none for a date in the future
  const shownAge = age === null ? '' : age >= 1 ? `${age} ${age === 1 ? 'year' : 'years'}` : ageLabel(formData.dob) || '';
  const isStudent = !tooYoung && formData.studying === true;
  // A child may not have a card yet: ticked, nothing is asked or saved (owner, 24 Dec 2026)
  const mayLackAadhaar = age !== null && !needsMobile;
  const noAadhaar = mayLackAadhaar && formData.noAadhaar;
  // A gentle check, never a block: the Aadhaar name usually has the first name or the surname in it
  const aadhaarFull = [formData.aadhaarFirst, formData.aadhaarMiddle, formData.aadhaarLast].map(p => p.trim()).filter(Boolean).join(' ');
  const aadhaarWords = aadhaarFull.toLowerCase();
  const firstTyped = formData.firstName.trim();
  const surnameTyped = formData.lastName.trim();
  const aadhaarHint = aadhaarWords.trim() && firstTyped && !aadhaarWords.includes(firstTyped.toLowerCase()) && !(surnameTyped && aadhaarWords.includes(surnameTyped.toLowerCase())) ? `This does not include ${firstTyped}${surnameTyped ? ` or ${surnameTyped}` : ''}. Please check it is exactly as on the card.` : 'Exactly as printed on the card. We never ask for the Aadhaar number.';
  // One tap copies the name above, for the many people whose card shows the same name
  const copyNameToAadhaar = () => {
    setFormData(prev => ({
      ...prev,
      aadhaarFirst: prev.firstName.trim(),
      aadhaarMiddle: prev.middleName.trim(),
      aadhaarLast: tidySurname(prev.lastName)
    }));
    setErrors(prev => ({
      ...prev,
      aadhaarFirst: undefined,
      aadhaarMiddle: undefined,
      aadhaarLast: undefined
    }));
    touched.current = true;
  };
  const asksJob = !tooYoung && formData.studying === false && !noJobAsked;
  const setStudying = yes => {
    setFormData(prev => ({
      ...prev,
      studying: yes,
      occupation: yes ? 'Student' : prev.occupation === 'Student' ? '' : prev.occupation
    }));
    setErrors(prev => ({
      ...prev,
      studying: undefined,
      occupation: undefined
    }));
  };
  // Keep what is typed a moment after the person stops typing (only once they have changed something themselves)
  useEffect(() => {
    if (!touched.current || finished.current) return;
    unsaved.current = {
      form: formData,
      where: {
        step
      },
      ...(showAddress ? {
        address,
        family: familyDetails
      } : {}),
      ...(showOwnAddress ? {
        own: ownAddress
      } : {})
    };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(saveNow, 1500);
  }, [formData, address, familyDetails, ownAddress, showAddress, showOwnAddress, step, saveNow]);
  // Put the form back as if nothing had been typed
  const startAgain = async () => {
    await stopSaving();
    touched.current = false;
    surnameTouched.current = false;
    setStep(1);
    await deleteMemberDraft(personId).catch(() => {/* nothing kept, or offline */});
    setRestoredAt(null);
    setErrors({});
    setGuardianConsent(false);
    setFormData(member ? formFromMember(member) : {
      ...emptyForm,
      relation: family.length === 0 ? 'Self' : emptyForm.relation
    });
    setOwnAddress(member?.Address && member.SameAddress === false ? addressFromSaved(member.Address) : EMPTY_ADDRESS);
    const suggestion = !member ? surnameSuggestion(family) : null;
    if (suggestion) {
      setSuggestedFrom(suggestion.from);
      setFormData(prev => ({
        ...prev,
        surnamePick: SURNAMES.includes(suggestion.surname) ? suggestion.surname : 'Other',
        lastName: suggestion.surname
      }));
    }
    fetchAddressAndFamily().then(({
      address: a,
      family: f
    }) => {
      setAddress(a ? {
        ...EMPTY_ADDRESS,
        ...a
      } : EMPTY_ADDRESS);
      setFamilyDetails({
        ...EMPTY_FAMILY,
        ...f
      });
    }).catch(() => {/* the saved details stay as they are */});
  };
  const setAddressField = (name, value) => {
    setAddress(prev => ({
      ...prev,
      [name]: value
    }));
    setErrors(prev => ({
      ...prev,
      [`address-${name}`]: undefined
    }));
  };

  // Date of birth can be left blank for children; adults need it (the oldest adult is the family head)
  // Keep an older saved relation selectable even if it's no longer in the list
  // "Relation to you" (spec §4.2): a new person is related to whoever adds them; the server records it from the sign-in.
  // Someone already saved keeps whom their relation is to: the person marked Self, or the member who added them.
  const everyone = member ? [...family, member] : family;
  const mine = myRecord(everyone, me);
  const selfPerson = everyone.find(m => isSelfRelation(m.Relation)) || null;
  const relationTo = member ? member.RelationTo ? everyone.find(m => m.FamilyMemberID === member.RelationTo) || null : selfPerson : mine && !isSelfRelation(mine.Relation) ? mine : selfPerson;
  const relationLabel = isEdit && isSelfRelation(member.Relation) && member.FamilyMemberID !== mine?.FamilyMemberID ? 'Relation' : me?.ActingFor && !relationTo ? 'Relation' : !relationTo || relationTo.FamilyMemberID === mine?.FamilyMemberID ? 'Relation to you' : `Relation to ${firstNameOf(relationTo.Name)}`;
  // Self is the person who registered the family: only offered while nobody is, and never for someone related to another member
  const notSelf = selfTaken || Boolean(relationTo && !isSelfRelation(relationTo.Relation));
  // Self stays Self once anyone else's relation is recorded from them (spec §4.2)
  const selfFixed = Boolean(isEdit && isSelfRelation(member.Relation) && family.some(m => m.FamilyMemberID !== member.FamilyMemberID && m.RelationTo == null));
  const available = selfFixed ? ['Self'] : notSelf ? RELATIONS.filter(r => r !== 'Self') : RELATIONS;
  const relationOptions = available.includes(formData.relation) ? available : [formData.relation, ...available];
  const handleChange = e => {
    const {
      name,
      value,
      type,
      checked
    } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
    setErrors(prev => ({
      ...prev,
      [name]: undefined
    }));
  };
  // Name boxes take letters, spaces, hyphens and apostrophes only, as they are typed or pasted: anything else never enters the box
  const handleNameChange = e => {
    const {
      name,
      value
    } = e.target;
    const clean = cleanName(value);
    setFormData(prev => ({
      ...prev,
      [name]: clean
    }));
    setErrors(prev => ({
      ...prev,
      [name]: undefined
    })); // anything else is simply left out, without a message
  };
  const setField = (name, value) => {
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
    setErrors(prev => ({
      ...prev,
      [name]: undefined
    }));
  };

  // Every box belongs to one of the four steps
  const stepCls = n => step === n ? 'flex flex-col gap-6' : 'hidden';
  const stepTitles = ['About them', showAddress ? 'Your family and home' : 'Where they live', 'Studies and work', 'Other details'];
  // Moving between steps also counts once something was kept, so the step is kept too
  const goTo = n => {
    if (applied.current) touched.current = true;
    setStep(n);
    window.scrollTo({
      top: 0
    });
  };
  const problemFields = ['gender', 'firstName', 'middleName', 'surnamePick', 'lastName', 'dob', 'aadhaarFirst', 'aadhaarMiddle', 'aadhaarLast', 'bloodGroup', 'memberCount', 'businessType', ...ADDRESS_PARTS.map(n => `address-${n}`), ...ADDRESS_PARTS.map(n => `own-${n}`), 'studying', 'educationLevel', 'stream', 'streamOther', 'occupation', 'occupationOther', 'schoolCollege', 'education', 'lastResultPct', 'mobile', 'email', 'maritalStatus', 'medInsurance', 'guardianConsent', 'bpmMember', 'bpmLifetimeMember', 'bpmDepartment', 'bpmCommittee', 'bpmPosition', 'bpmTerm'];
  const firstProblem = (found, onlyStep = null) => problemFields.find(k => found[k] && (onlyStep === null || stepOf(k) === onlyStep));
  // This person, if already in the family: the same full name, or the same first name and date of birth
  // (the server's rule, spec §4.1; it checks again when saving)
  const twin = (() => {
    const plain = name => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const typed = tidySurname(formData.lastName);
    const surname = SURNAMES.find(n => n.toLowerCase() === typed.toLowerCase()) || typed;
    const name = plain([formData.firstName, formData.middleName, surname].join(' '));
    if (!plain(formData.firstName)) return null;
    return family.find(m => plain(m.Name) === name || formData.dob && (m.DOB || '').slice(0, 10) === formData.dob && plain(m.Name).split(' ')[0] === plain(formData.firstName).split(' ')[0]) || null;
  })();
  // The half-filled form was for someone who is already listed, so it goes with them
  const openTwin = async () => {
    finished.current = true;
    await stopSaving();
    if (!isEdit) await deleteMemberDraft(personId).catch(() => {/* the Family page can discard it */});
    onOpenPerson(twin);
  };

  // Next: check this step only, so a mistake shows up where it was made
  const goNext = () => {
    const found = validate();
    const first = firstProblem(found, step);
    if (first) {
      setErrors(prev => ({
        ...prev,
        ...Object.fromEntries(Object.keys(found).filter(k => stepOf(k) === step).map(k => [k, found[k]]))
      }));
      document.getElementById(first)?.focus();
      return;
    }
    if (step === 1 && twin) {
      setErrors(prev => ({
        ...prev,
        firstName: i18nT('{{name}} is already in your family. Open their profile to change their details.', {
          name: twin.Name
        })
      }));
      document.getElementById('firstName')?.focus();
      return;
    }
    if (step === 1) setErrors(prev => ({
      ...prev,
      firstName: undefined
    }));
    goTo(step + 1);
  };

  // Everything that is wrong with the form, as { box id: message }
  const validate = () => {
    const found = {};
    if (!GENDERS.includes(formData.gender)) found.gender = 'Please choose the gender.';
    else {
      // A relation that says the gender must agree with it (as the server checks); "Other" is never refused
      const said = genderForRelation(formData.relation);
      if (said && formData.gender !== 'Other' && formData.gender !== said) {
        found.gender = `${formData.relation} is ${said.toLowerCase()}, but ${formData.gender.toLowerCase()} is chosen. Please check the relation and the gender.`;
      }
    }
    const firstWord = formData.firstName.trim();
    const surnameWords = [...SURNAMES, formData.lastName.trim()].filter(Boolean).map(s => s.toLowerCase());
    if (!firstWord) found.firstName = 'Please enter the first name.';else if (!/\s/.test(firstWord) && !ONLY_LETTERS.test(firstWord)) found.firstName = 'Please use letters only. A hyphen or apostrophe must be between letters.';else if (/\s/.test(firstWord)) found.firstName = 'Please enter the first name only. Put the father’s name in Middle name and the family name in Surname.';else if (NOT_A_SURNAME.test(firstWord)) found.firstName = 'Please enter the first name, not Bhanushali.';else if (surnameWords.includes(firstWord.toLowerCase())) found.firstName = 'This is a surname. Please enter the first name only, and choose the surname below.';
    // Name as on Aadhaar: first and last name; many cards have no middle name (owner, 24 Dec 2026)
    const lettersOnly = 'Please use letters only, as on the card. A hyphen or apostrophe must be between letters.';
    const tidy = v => v.trim().replace(/\s+/g, ' ');
    if (!noAadhaar) {
      if (!tidy(formData.aadhaarFirst)) found.aadhaarFirst = 'Please enter the first name as on the Aadhaar card.';else if (!ONLY_LETTERS.test(tidy(formData.aadhaarFirst))) found.aadhaarFirst = lettersOnly;
      if (tidy(formData.aadhaarMiddle) && !ONLY_LETTERS.test(tidy(formData.aadhaarMiddle))) found.aadhaarMiddle = lettersOnly;
      if (!tidy(formData.aadhaarLast)) found.aadhaarLast = 'Please enter the last name as on the Aadhaar card.';else if (!ONLY_LETTERS.test(tidy(formData.aadhaarLast))) found.aadhaarLast = lettersOnly;
    }
    if (!formData.middleName.trim()) found.middleName = 'Please enter the middle name.';else if (!ONLY_LETTERS.test(formData.middleName.trim().replace(/\s+/g, ' '))) found.middleName = 'Please use letters only. A hyphen or apostrophe must be between letters.';else if (NOT_A_SURNAME.test(formData.middleName)) found.middleName = 'Please enter the middle name, not Bhanushali.';
    if (!formData.surnamePick) found.surnamePick = 'Please choose the surname, or choose Other.';else if (!formData.lastName.trim()) found.lastName = 'Please type the surname.';else if (!ONLY_LETTERS.test(formData.lastName.trim().replace(/\s+/g, ' '))) found.lastName = 'Please use letters only. A hyphen or apostrophe must be between letters.';else if (NOT_A_SURNAME.test(formData.lastName)) found.lastName = 'Please type your family surname (for example Mange or Mav), not Bhanushali.';
    if (!formData.dob) {
      found.dob = 'Please choose the date of birth.';
    } else if (!isRealDate(formData.dob)) {
      found.dob = /^\d{4}-\d{2}-\d{2}$/.test(formData.dob) ? 'That date does not exist. Please check the day and month.' : 'Please choose the day, month and a 4-digit year.';
    } else if (formData.dob > today) {
      found.dob = 'The date of birth cannot be in the future.';
    } else if (formData.dob < '1900-01-01') {
      found.dob = 'Please check the year of birth.';
    }
    if (tooYoung) {/* nothing is asked in Studies and work */} else if (formData.studying === null) found.studying = 'Please choose Yes or No.';else if (!formData.educationLevel) found.educationLevel = isStudent ? 'Please choose the class or year they are in now.' : 'Please choose the last level they studied.';
    if (needsFaculty(formData.educationLevel) && formData.stream === 'Others' && !formData.streamOther.trim()) found.streamOther = 'Please type the faculty or field of study.';
    if (asksJob && !formData.occupation) found.occupation = 'Please choose an occupation.';else if (asksJob && formData.occupation === 'Other' && !formData.occupationOther.trim()) found.occupationOther = 'Please type the occupation.';else if (asksJob && formData.occupation === 'Retired' && age !== null && age < MIN_RETIRED_AGE) found.occupation = `Retired is not possible at ${age}. Please check the occupation or the date of birth.`;
    // A level this person is too young for is a mistake (only checked when the date of birth is known)
    if (!found.educationLevel && !tooYoung && formData.educationLevel && age !== null && age < minAgeFor(formData.educationLevel)) {
      found.educationLevel = `${formData.educationLevel} is not possible at ${age}. Please check the level or the date of birth.`;
    }
    if (isStudent && !formData.schoolCollege.trim()) found.schoolCollege = 'Please enter the school or college.';
    if (isStudent && isCollegeLevel(formData.educationLevel) && !formData.education.trim()) found.education = 'Please enter the course name.';
    if (isStudent && !isPreSchool(formData.educationLevel) && formData.board === 'Other university' && !formData.boardOther.trim()) found.boardOther = 'Please type the university name.';
    if (formData.medInsurance === null) found.medInsurance = 'Please choose Yes or No.';
    if (needsMobile && !maritalStatus) found.maritalStatus = 'Please choose the marital status.';
    if (needsMobile && formData.bpmMember === null) found.bpmMember = 'Please choose Yes or No.';
    if (needsMobile && formData.bpmLifetimeMember === null) found.bpmLifetimeMember = 'Please choose Yes or No.';
    if (needsMobile && formData.bpmMember === true && !formData.bpmDepartment) found.bpmDepartment = 'Please choose the department.';
    if (needsMobile && formData.bpmMember === true && formData.bpmCommittee === null) found.bpmCommittee = 'Please choose Yes or No.';
    if (needsMobile && formData.bpmMember === true && formData.bpmCommittee === true && !formData.bpmPosition) found.bpmPosition = 'Please choose the position.';
    if (needsMobile && formData.bpmMember === true && formData.bpmCommittee === true && !formData.bpmTerm) found.bpmTerm = 'Please choose the term.';
    if (needsMobile && !formData.email.trim()) found.email = 'Please enter an email address. Family members can share one.';else if (needsMobile && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) found.email = 'Please enter a correct email address.';
    if (showAddress && !familyDetails.memberCount) found.memberCount = 'Please enter how many people are in your family.';else if (showAddress && !(Number(familyDetails.memberCount) >= 1 && Number(familyDetails.memberCount) <= 30)) found.memberCount = 'Please enter a number from 1 to 30.';
    if (showAddress && !familyDetails.businessType) found.businessType = 'Please choose the nature of business.';
    if (showAddress && familyDetails.businessType === 'Other' && !familyDetails.businessTypeOther.trim()) found.businessTypeOther = 'Please type the nature of business.';
    if (isStudent && !isPreSchool(formData.educationLevel) && formData.lastResultPct !== '' && !(Number(formData.lastResultPct) >= 0 && Number(formData.lastResultPct) <= 100)) found.lastResultPct = 'Please enter a number from 0 to 100.';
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
    if (needsConsent && !guardianConsent) found.guardianConsent = me?.ActingFor ? 'Please confirm that the child’s parent or guardian agreed.' : 'Please confirm that you are this child’s parent or guardian.';
    return found;
  };

  // Once their email is verified, save them again from the last step
  useEffect(() => {
    if (!resave) return;
    if (step !== LAST_STEP) {
      setStep(LAST_STEP);
      return;
    }
    setResave(false);
    formRef.current?.requestSubmit();
  }, [resave, step]);
  const handleSubmit = async e => {
    e.preventDefault();
    setError(null);
    // Enter on an early step goes to the next step; the last one saves, and so does "Save changes" while editing
    if (step < LAST_STEP && !saveEarly.current) {
      goNext();
      return;
    }
    saveEarly.current = false;

    // A typed surname is tidied, and one that is really a listed surname (in other capitals) becomes that one
    const typed = tidySurname(formData.lastName);
    const surname = SURNAMES.find(n => n.toLowerCase() === typed.toLowerCase()) || typed;
    const fullName = [formData.firstName.trim(), formData.middleName.trim().replace(/\s+/g, ' '), surname].filter(Boolean).join(' ').trim();
    const found = validate();
    setErrors(found);
    const first = firstProblem(found);
    if (first) {
      setStep(stepOf(first));
      setTimeout(() => document.getElementById(first)?.focus(), 0);
      return;
    }
    setIsLoading(true);
    await stopSaving();
    // One save is one set of changes: in an accepted family, the home address and the person go to the office together (spec R73)
    const changeSet = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      if (showAddress) {
        const saved = await saveAddress({
          ...address,
          ...familyDetails,
          changeSet
        });
        if (!saved?.success) {
          setError(saved?.message || 'We could not save the home address. Please try again.');
          return;
        }
      }
      const payload = {
        changeSet,
        familyId,
        // Each box is kept as typed, so a two-word surname reopens in the surname box
        firstName: formData.firstName.trim(),
        middleName: formData.middleName.trim().replace(/\s+/g, ' '),
        lastName: surname,
        noAadhaar,
        aadhaarFirst: noAadhaar ? '' : formData.aadhaarFirst.trim().replace(/\s+/g, ' '),
        aadhaarMiddle: noAadhaar ? '' : formData.aadhaarMiddle.trim().replace(/\s+/g, ' '),
        aadhaarLast: noAadhaar ? '' : formData.aadhaarLast.trim().replace(/\s+/g, ' '),
        relation: formData.relation,
        dob: formData.dob,
        gender: formData.gender,
        bloodGroup: formData.bloodGroup,
        educationLevel: tooYoung ? 'No schooling' : formData.educationLevel,
        occupation: isStudent ? 'Student' : asksJob ? formData.occupation : 'Not working',
        occupationOther: asksJob && formData.occupation === 'Other' ? formData.occupationOther.trim().replace(/\s+/g, ' ') : '',
        education: isStudent && isCollegeLevel(formData.educationLevel) ? formData.education.trim() : '',
        schoolCollege: isStudent ? formData.schoolCollege : '',
        maritalStatus: needsMobile ? maritalStatus : '',
        email: needsMobile ? formData.email.trim() : '',
        medInsurance: formData.medInsurance === true,
        board: isStudent && !isPreSchool(formData.educationLevel) ? formData.board : '',
        boardOther: isStudent && !isPreSchool(formData.educationLevel) && formData.board === 'Other university' ? formData.boardOther.trim() : '',
        stream: !tooYoung && needsFaculty(formData.educationLevel) ? formData.stream : '',
        streamOther: !tooYoung && needsFaculty(formData.educationLevel) && formData.stream === 'Others' ? formData.streamOther.trim() : '',
        lastResultPct: isStudent && !isPreSchool(formData.educationLevel) ? formData.lastResultPct : '',
        inHostel: isStudent && asksHostel(formData.educationLevel) && formData.inHostel,
        lifeStatus: isStudent ? 'Studying' : '',
        // "Status" is no longer asked (owner, 6 Dec 2026); a student is Studying
        resultStatus: isStudent && !isPreSchool(formData.educationLevel) ? formData.resultStatus : '',
        hobby: tooYoung ? '' : formData.hobby,
        ambition: tooYoung ? '' : formData.ambition,
        guardianConsent: needsConsent ? guardianConsent : undefined,
        mobile: needsMobile ? formData.mobile : '',
        mobileShared: needsMobile && formData.mobileShared,
        bpmMember: needsMobile ? formData.bpmMember : null,
        bpmLifetimeMember: needsMobile ? formData.bpmLifetimeMember : null,
        bpmDepartment: needsMobile && formData.bpmMember === true ? formData.bpmDepartment : '',
        bpmCommittee: needsMobile && formData.bpmMember === true ? formData.bpmCommittee : null,
        bpmPosition: needsMobile && formData.bpmMember === true && formData.bpmCommittee === true ? formData.bpmPosition : '',
        bpmTerm: needsMobile && formData.bpmMember === true && formData.bpmCommittee === true ? formData.bpmTerm : '',
        sameAddress: showAddress ? true : formData.sameAddress,
        address: showOwnAddress ? ownAddress : undefined
      };
      // The person as this form found them: the save is refused if someone else changed them since
      const res = isEdit ? await updateFamilyMember(member.FamilyMemberID, { ...payload, version: member.Version || '' }) : await addFamilyMember(payload);
      if (res?.success) {
        finished.current = true; // the server has cleared what was kept
        // An accepted family's change to checked details waits for the office; its details stay as they are until then
        onSaved(res.pending ? res.message : isEdit ? `${fullName} was updated.` : `${fullName} was added to your family.`);
      } else {
        setError(res?.message || `Failed to ${isEdit ? 'save' : 'add'} family member.`);
      }
    } catch (err) {
      if (err.data?.code === 'VERIFY_EMAIL_FIRST') setVerifyFirst(err.data.email || null);
      // The server names the box when the person is already in this family or another one (spec §4.1)
      if (err.data?.field) {
        const field = err.data.field;
        setErrors(prev => ({
          ...prev,
          [field]: err.message
        }));
        setStep(stepOf(field));
        setTimeout(() => document.getElementById(field)?.focus(), 0);
        return;
      }
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };
  return <form ref={formRef} onSubmit={handleSubmit} onChange={() => {
    touched.current = true;
  }} noValidate>
      <FormPage backLabel="Back to Family Hub" onBack={onCancel} title={isEdit ? tr("Edit family member") : tr("Add family member")} subtitle={accepted ? `Your family is verified. ${isEdit ? 'A change to a name, relation, date of birth, gender, phone number or address' : 'A new person'} goes to the office to check first, with everything else you change here. Until the office accepts it, your details stay as they are.` : isEdit ? `Changes apply to family ${familyId}.` : `They will be added to family ${familyId}.`} actions={<>
            <Button variant="ghost" onClick={onCancel} disabled={isLoading}>{tr("Close and finish later")}</Button>
            <div className="flex items-center gap-2">
              {step > 1 && <Button variant="secondary" onClick={() => goTo(step - 1)} disabled={isLoading}>{tr("Back")}</Button>}
              {step < LAST_STEP && isEdit && <Button variant="secondary" onClick={goNext} disabled={isLoading}>{tr("Next")}</Button>}
              {/* Separate keys: otherwise React reuses the "Next" button as the submit button in the middle of the click that
                  opens the last step, and the browser sends the form at once, showing that step's errors before anything is filled */}
              {step < LAST_STEP && !isEdit ? <Button key="next" variant="primary" onClick={goNext}>{tr("Next")}</Button> : <Button key="submit" variant="primary" type="submit" className="whitespace-nowrap" isLoading={isLoading} onClick={() => {
          saveEarly.current = true;
        }}>{isEdit ? tr("Save changes") : tr("Add member")}</Button>}
            </div>
          </>}>
        {error && <Alert type="error">{tr(error)}</Alert>}
        {restoredAt && <Alert type="info" title={restoredBy !== null ? `${restoredBy || tr("Someone in your family")} ${tr("started these changes earlier")}` : tr("We kept what you typed earlier")}>{restoredBy !== null ? tr("You can carry on from where they stopped") : tr("You can carry on from where you stopped")}{formatDate(restoredAt) ? ` (${formatDate(restoredAt)})` : ''}.{' '}
            <button type="button" onClick={startAgain} className="font-medium underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("Start again")}</button>
          </Alert>}

        <nav aria-label={tr("Steps")} className="flex flex-col gap-2">
          <ol className="flex gap-1.5">
            {STEPS.map((label, i) => {
            const n = i + 1;
            return <li key={label} className="flex-1">
                  <button type="button" onClick={() => goTo(n)} aria-label={`Go to step ${n}: ${stepTitles[i]}`} aria-current={n === step ? 'step' : undefined} className="group w-full h-6 flex items-center cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                    <span className={`block w-full h-1 rounded-full transition-colors ${n <= step ? 'chart-mark' : 'bg-slate-800 group-hover:bg-slate-700'}`} />
                  </button>
                </li>;
          })}
          </ol>
          <p className="text-xs text-slate-400">{tr("Step")}{" "}{step}{" "}{tr("of")}{" "}{LAST_STEP}</p>
          <h2 className="font-display text-[22px] leading-7 text-white">{stepTitles[step - 1]}</h2>
          {step === 1 && !isEdit && <p className="text-sm text-slate-400">{tr("Your answers are saved as you go, so you can stop and come back.")}</p>}
        </nav>

        <div className={stepCls(1)}>
          <FormSection title={tr("Basic details")}>
            <Field id="relation" label={relationLabel} hint={selfFixed ? `${firstNameOf(member.Name)} is marked Self, and everyone else’s relation is recorded from them, so this cannot be changed.` : undefined}>
              <SelectBox id="relation" name="relation" value={formData.relation} onChange={e => {
              // A relation like Son or Mother already says the gender; it can still be changed below
              const said = genderForRelation(e.target.value);
              if (said) setField('gender', said);
              handleChange(e);
            }} className={fieldCls}>
                {relationOptions.map(r => <option key={r} value={r}>{tr(r)}</option>)}
              </SelectBox>
            </Field>

            <fieldset aria-describedby={errors.gender ? 'gender-error' : undefined}>
              <legend className={labelCls}>{tr("Gender")}</legend>
              <div className={`grid grid-cols-3 h-11 p-1 rounded-lg bg-slate-950 border ${errors.gender ? 'border-danger-500' : 'border-slate-800'}`}>
                {GENDERS.map(g => <label key={g} className={`flex items-center justify-center rounded-md text-sm cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${formData.gender === g ? 'segment-on' : 'text-slate-400 hover:text-slate-200'}`}>
                    <input id={g === GENDERS[0] ? 'gender' : undefined} type="radio" name="gender" value={g} checked={formData.gender === g} onChange={handleChange} className="sr-only" />
                    {tr(g)}
                  </label>)}
              </div>
              {errors.gender && <p id="gender-error" role="alert" className="mt-1.5 text-sm text-danger-400">{errors.gender}</p>}
            </fieldset>

            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-5">
              <Field id="firstName" label={tr("First name")} error={errors.firstName} after={errors.firstName && twin && onOpenPerson && <button type="button" onClick={openTwin} className="mt-2 text-sm font-medium text-brand-300 underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{i18nT('Open {{name}}’s details', {
                name: firstNameOf(twin.Name)
              })}</button>}>
                <input ref={firstInputRef} id="firstName" type="text" name="firstName" required aria-required="true" aria-invalid={Boolean(errors.firstName)} aria-describedby={errors.firstName ? 'firstName-error' : undefined} autoComplete="given-name" value={formData.firstName} onChange={handleNameChange} className={`${fieldCls}${errors.firstName ? errorCls : ''}`} />
              </Field>
              <Field id="middleName" label={tr("Middle name")} error={errors.middleName} hint={tr("Usually the father's name.")}>
                <input id="middleName" type="text" name="middleName" required aria-required="true" aria-invalid={Boolean(errors.middleName)} aria-describedby={errors.middleName ? 'middleName-error' : undefined} autoComplete="additional-name" value={formData.middleName} onChange={handleNameChange} className={`${fieldCls}${errors.middleName ? errorCls : ''}`} />
              </Field>
              <Field id="surnamePick" label={tr("Surname")} error={errors.surnamePick} hint={suggestedFrom ? `Suggested from ${suggestedFrom}’s surname. Please change it if this person’s is different.` : undefined}>
                <SelectBox id="surnamePick" name="surnamePick" required aria-required="true" aria-invalid={Boolean(errors.surnamePick)} value={formData.surnamePick} onChange={e => {
                surnameTouched.current = true;
                setSuggestedFrom('');
                const pick = e.target.value;
                setFormData(prev => ({
                  ...prev,
                  surnamePick: pick,
                  lastName: pick === 'Other' ? SURNAMES.includes(prev.lastName) ? '' : prev.lastName : pick
                }));
                setErrors(prev => ({
                  ...prev,
                  surnamePick: undefined,
                  lastName: undefined
                }));
              }} className={`${fieldCls}${errors.surnamePick ? errorCls : ''}`}>
                  <option value="">{tr("Choose one")}</option>
                  {SURNAMES.map(n => <option key={n} value={n}>{n}</option>)}
                  <option value="Other">{tr("Other (type it)")}</option>
                </SelectBox>
              </Field>
              {formData.surnamePick === 'Other' && <Field id="lastName" label={tr("Type the surname")} error={errors.lastName}>
                  <input id="lastName" type="text" name="lastName" required aria-required="true" aria-invalid={Boolean(errors.lastName)} aria-describedby={errors.lastName ? 'lastName-error' : undefined} autoComplete="family-name" value={formData.lastName} onChange={e => {
                surnameTouched.current = true;
                setSuggestedFrom('');
                handleNameChange(e);
              }} className={`${fieldCls}${errors.lastName ? errorCls : ''}`} />
                </Field>}
            </div>

            <Field id="dob" label={tr("Date of birth")} error={errors.dob} hint={shownAge ? undefined : tr("The oldest adult is shown as the family head.")}>
              <DateInput id="dob" value={formData.dob} onChange={v => setField('dob', v)} error={errors.dob} describedBy={errors.dob ? 'dob-error' : shownAge ? 'dob-age' : undefined} />
              {/* The age, as soon as a whole, real date is chosen: in months for a baby */}
              {shownAge && !errors.dob && <p id="dob-age" aria-live="polite" className="mt-2 text-sm text-slate-300">{tr("Age:")}{" "}<span className="font-medium text-white">{shownAge}</span>
                </p>}
            </Field>

            {/* Name as on Aadhaar card: three boxes like the name above, saved together as one name */}
            <fieldset className="sm:col-span-2" aria-labelledby="aadhaar-title">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-2">
                <span id="aadhaar-title" className="text-sm font-medium text-slate-200">{tr("Name as on Aadhaar card")}</span>
                {!noAadhaar && <Button size="sm" variant="secondary" onClick={copyNameToAadhaar} disabled={!formData.firstName.trim()}>{tr("Same as the name above")}</Button>}
              </div>
              {mayLackAadhaar && <label className="mb-3 flex items-center gap-3 text-sm text-slate-200 cursor-pointer select-none">
                  <input id="noAadhaar" type="checkbox" name="noAadhaar" checked={formData.noAadhaar} onChange={handleChange} className="w-4 h-4 rounded accent-brand-600 cursor-pointer" />
                  {tr("No Aadhaar card yet")}
                </label>}
              {!noAadhaar && <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-5">
                <Field id="aadhaarFirst" label={tr("First name")} error={errors.aadhaarFirst}>
                  <input id="aadhaarFirst" type="text" name="aadhaarFirst" required aria-required="true" aria-invalid={Boolean(errors.aadhaarFirst)} aria-describedby={errors.aadhaarFirst ? 'aadhaarFirst-error' : 'aadhaar-hint'} autoComplete="off" maxLength={60} value={formData.aadhaarFirst} onChange={handleNameChange} className={`${fieldCls}${errors.aadhaarFirst ? errorCls : ''}`} />
                </Field>
                <Field id="aadhaarMiddle" label={tr("Middle name")} optional error={errors.aadhaarMiddle} hint={tr("Leave blank if the card has none.")}>
                  <input id="aadhaarMiddle" type="text" name="aadhaarMiddle" aria-invalid={Boolean(errors.aadhaarMiddle)} aria-describedby={errors.aadhaarMiddle ? 'aadhaarMiddle-error' : 'aadhaar-hint'} autoComplete="off" maxLength={60} value={formData.aadhaarMiddle} onChange={handleNameChange} className={`${fieldCls}${errors.aadhaarMiddle ? errorCls : ''}`} />
                </Field>
                <Field id="aadhaarLast" label={tr("Last name")} error={errors.aadhaarLast}>
                  <input id="aadhaarLast" type="text" name="aadhaarLast" required aria-required="true" aria-invalid={Boolean(errors.aadhaarLast)} aria-describedby={errors.aadhaarLast ? 'aadhaarLast-error' : 'aadhaar-hint'} autoComplete="off" maxLength={60} value={formData.aadhaarLast} onChange={handleNameChange} className={`${fieldCls}${errors.aadhaarLast ? errorCls : ''}`} />
                </Field>
              </div>
              <p id="aadhaar-hint" className="mt-1.5 text-xs text-slate-400">{aadhaarHint}</p>
              </>}
            </fieldset>

            <Field id="bloodGroup" label={tr("Blood group")} optional error={errors.bloodGroup}>
              <SelectBox id="bloodGroup" name="bloodGroup" aria-invalid={Boolean(errors.bloodGroup)} value={formData.bloodGroup} onChange={handleChange} className={`${fieldCls}${errors.bloodGroup ? errorCls : ''}`}>
                <option value="">{tr("Not known")}</option>
                {BLOOD_GROUPS.map(group => <option key={group} value={group}>{tr(group)}</option>)}
              </SelectBox>
            </Field>
          </FormSection>

          {needsMobile && <FormSection title={tr("Contact")}>
            {needsMobile && <div className="sm:col-span-2">
                <label htmlFor="mobile" className={labelCls}>{tr("Mobile number")}</label>
                {formData.mobileShared ? <SelectBox id="mobile" name="mobile" aria-invalid={Boolean(errors.mobile)} value={formData.mobile} onChange={handleChange} className={`${fieldCls}${errors.mobile ? errorCls : ''}`}>
                    <option value="">{tr("Choose a number from your family")}</option>
                    {familyNumbers.map(m => <option key={m.Mobile} value={m.Mobile}>{m.Name}, {m.Mobile}</option>)}
                  </SelectBox> : <div className="relative sm:max-w-xs">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">+91</span>
                    <input id="mobile" type="tel" name="mobile" inputMode="numeric" autoComplete="tel-national" maxLength={10} required aria-required="true" aria-invalid={Boolean(errors.mobile)} aria-describedby={errors.mobile ? 'mobile-error' : undefined} value={formData.mobile} onChange={e => setField('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} className={`${fieldCls} pl-11 tabular-nums${errors.mobile ? errorCls : ''}`} />
                  </div>}
                {errors.mobile && <p id="mobile-error" role="alert" className="mt-1.5 text-sm text-danger-400">{errors.mobile}</p>}
                {familyNumbers.length > 0 && <label className="mt-2 flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                    <input type="checkbox" checked={formData.mobileShared} onChange={e => {
                setFormData(prev => ({
                  ...prev,
                  mobileShared: e.target.checked,
                  mobile: ''
                }));
                setErrors(prev => ({
                  ...prev,
                  mobile: undefined
                }));
              }} className="w-4 h-4 rounded accent-brand-600 cursor-pointer" />{tr("This person has no phone. Use another family member’s number.")}{" "}</label>}
              </div>}

            {needsMobile && <Field id="email" label={tr("Email address")} error={errors.email} hint={emailLocked ? `Only ${firstNameOf(member.Name)} can change this email, because they sign in with it.` : tr("Family members can share one email address. A new email is verified with a code we send to it.")}>
                <input id="email" type="email" name="email" required aria-required="true" readOnly={emailLocked} inputMode="email" autoComplete="email" maxLength={120} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'email-error' : undefined} value={formData.email} onChange={handleChange} className={`${fieldCls}${errors.email ? errorCls : ''}${emailLocked ? ' cursor-not-allowed' : ''}`} />
              </Field>}
            {needsMobile && verifyFirst && formData.email.trim().toLowerCase() === verifyFirst && <VerifyFirst email={verifyFirst} onVerified={() => {
            setVerifyFirst(null);
            setErrors(prev => ({
              ...prev,
              email: undefined
            }));
            setResave(true);
          }} />}

            </FormSection>}

        </div>

        <div className={stepCls(2)}>
          {showAddress && <FormSection title={tr("Your family")} description={tr("Asked once, by the person who registers the family. We check it against the people you add.")}>
              <Field id="memberCount" label={tr("How many people are in your family?")} error={errors.memberCount} hint={tr("Count everyone, including yourself and anyone studying or working away from home.")}>
                {/* Typed, not chosen from a list: digits only, 1 to 30 (as the server checks) */}
                <input id="memberCount" type="text" name="memberCount" inputMode="numeric" autoComplete="off" maxLength={2} required aria-required="true" aria-invalid={Boolean(errors.memberCount)} aria-describedby={errors.memberCount ? 'memberCount-error' : undefined} value={familyDetails.memberCount} onChange={e => setFamilyField('memberCount', e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 2))} className={`${fieldCls} w-24 tabular-nums${errors.memberCount ? errorCls : ''}`} />
              </Field>
            </FormSection>}

          {showAddress && <FormSection title={tr("Home address")} description={tr("The family's address. You only need to enter it once.")}>
              <AddressFields value={address} errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('address-')).map(([k, v]) => [k.slice(8), v]))} onChange={setAddressField} />
            </FormSection>}

          {showAddress && <FormSection title={tr("About the family")}>
              <Field id="businessType" label={tr("Nature of business")} error={errors.businessType}>
                <SelectBox id="businessType" name="businessType" aria-invalid={Boolean(errors.businessType)} value={familyDetails.businessType} onChange={e => setFamilyField('businessType', e.target.value)} className={`${fieldCls}${errors.businessType ? errorCls : ''}`}>
                  <option value="">{tr("Choose one")}</option>
                  {BUSINESS_TYPES.map(b => <option key={b} value={b}>{tr(b)}</option>)}
                </SelectBox>
              </Field>
              {familyDetails.businessType === 'Other' && <Field id="businessTypeOther" label={tr("Type the nature of business")} error={errors.businessTypeOther}>
                  <input id="businessTypeOther" type="text" name="businessTypeOther" required aria-required="true" aria-invalid={Boolean(errors.businessTypeOther)} aria-describedby={errors.businessTypeOther ? 'businessTypeOther-error' : undefined} maxLength={100} autoComplete="off" value={familyDetails.businessTypeOther} onChange={e => setFamilyField('businessTypeOther', e.target.value)} className={`${fieldCls}${errors.businessTypeOther ? errorCls : ''}`} />
                </Field>}
              <Field id="businessAddress" label={tr("Business address")} optional wide>
                <input id="businessAddress" type="text" name="businessAddress" maxLength={300} value={familyDetails.businessAddress} onChange={e => setFamilyField('businessAddress', e.target.value)} className={fieldCls} />
              </Field>
            </FormSection>}

          {!showAddress && <FormSection title={tr("Address")}>
              <div className="sm:col-span-2">
                <span id="sameAddress-label" className={labelCls}>{tr("Does this person live at the same address?")}</span>
                <p className="mt-1 text-xs text-slate-400">{tr("If they live somewhere else, even for a while, choose No and give that address.")}</p>
                <YesNo name="sameAddress" labelledBy="sameAddress-label" value={formData.sameAddress} onChange={v => setField('sameAddress', v)} />
                {formData.sameAddress && addressComplete(address) && <address className="mt-3 not-italic text-sm text-slate-300 leading-relaxed">
                    {addressLine(address)}
                  </address>}
              </div>
              {showOwnAddress && <AddressFields idPrefix="own" value={ownAddress} errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('own-')).map(([k, v]) => [k.slice(4), v]))} onChange={setOwnField} />}
            </FormSection>}

        </div>

        <div className={stepCls(3)}>
          <FormSection title={tr("Studies and work")}>
            {tooYoung ? <p className="sm:col-span-2 text-sm text-slate-300">
                {formData.firstName.trim() || tr("This child")}{" "}{tr("is too young for school, so there is nothing to fill in here.")}{" "}</p> : <>
              <div className="sm:col-span-2">
                <span id="studying-label" className={labelCls}>{tr("Is")}{" "}{formData.firstName.trim() || tr("this person")}{" "}{tr("studying now?")}</span>
                <p className="mt-1 mb-2 text-xs text-slate-400">{tr("At a school, college or any course.")}</p>
                <YesNo id="studying" name="studying" labelledBy="studying-label" describedBy={errors.studying ? 'studying-error' : undefined} value={formData.studying} onChange={setStudying} />
                {errors.studying && <p id="studying-error" role="alert" className="mt-1.5 text-sm text-danger-400">{errors.studying}</p>}
              </div>

              {formData.studying !== null && <Field id="educationLevel" label={isStudent ? tr("Current level of education") : tr("Highest level studied")} error={errors.educationLevel} hint={isStudent ? tr("The class or year they are in now.") : tr("The last class or year they studied.")}>
                  <SelectBox id="educationLevel" name="educationLevel" aria-invalid={Boolean(errors.educationLevel)} value={formData.educationLevel} onChange={handleChange} className={`${fieldCls}${errors.educationLevel ? errorCls : ''}`}>
                    <option value="">{tr("Choose one")}</option>
                    {EDUCATION_LEVELS.map(level => <option key={level} value={level}>{tr(level)}</option>)}
                  </SelectBox>
                </Field>}
              {formData.studying !== null && needsFaculty(formData.educationLevel) && <Field id="stream" label={tr("Faculty / field of study")} optional>
                  <SelectBox id="stream" name="stream" value={formData.stream} onChange={handleChange} className={fieldCls}>
                    <option value="">{tr("Choose one")}</option>
                    {FACULTIES.map(fac => <option key={fac} value={fac}>{tr(fac)}</option>)}
                  </SelectBox>
                </Field>}
              {formData.studying !== null && needsFaculty(formData.educationLevel) && formData.stream === 'Others' && <Field id="streamOther" label={tr("Type the faculty or field of study")} error={errors.streamOther}>
                  <input id="streamOther" type="text" name="streamOther" required aria-required="true" aria-invalid={Boolean(errors.streamOther)} aria-describedby={errors.streamOther ? 'streamOther-error' : undefined} maxLength={80} autoComplete="off" value={formData.streamOther} onChange={handleChange} className={`${fieldCls}${errors.streamOther ? errorCls : ''}`} />
                </Field>}

              {/* A student: where and what they study. Never an occupation or an income. */}
              {isStudent && <>
                  <Field id="schoolCollege" label={isCollegeLevel(formData.educationLevel) ? tr("College or institute") : tr("School or college")} error={errors.schoolCollege}>
                    <input id="schoolCollege" type="text" name="schoolCollege" required aria-required="true" aria-invalid={Boolean(errors.schoolCollege)} autoComplete="off" value={formData.schoolCollege} onChange={handleChange} className={`${fieldCls}${errors.schoolCollege ? errorCls : ''}`} />
                  </Field>
                  {isCollegeLevel(formData.educationLevel) && <Field id="education" label={tr("Course name")} error={errors.education} hint={tr("For example B.Com, B.Tech Civil or ITI Electrician.")}>
                      <input id="education" type="text" name="education" required aria-required="true" aria-invalid={Boolean(errors.education)} maxLength={100} value={formData.education} onChange={handleChange} className={`${fieldCls}${errors.education ? errorCls : ''}`} />
                    </Field>}
                  {!isPreSchool(formData.educationLevel) && <Field id="board" label={isCollegeLevel(formData.educationLevel) ? tr("University or board") : tr("Education board")} optional>
                      <SelectBox id="board" name="board" value={formData.board} onChange={handleChange} className={fieldCls}>
                        <option value="">{tr("Choose one")}</option>
                        {BOARDS.map(b => <option key={b} value={b}>{tr(b)}</option>)}
                      </SelectBox>
                    </Field>}
                  {!isPreSchool(formData.educationLevel) && formData.board === 'Other university' && <Field id="boardOther" label={tr("Type the university name")} error={errors.boardOther}>
                      <input id="boardOther" type="text" name="boardOther" required aria-required="true" aria-invalid={Boolean(errors.boardOther)} aria-describedby={errors.boardOther ? 'boardOther-error' : undefined} maxLength={100} autoComplete="off" value={formData.boardOther} onChange={handleChange} className={`${fieldCls}${errors.boardOther ? errorCls : ''}`} />
                    </Field>}
                  {!isPreSchool(formData.educationLevel) && <>
                      <Field id="resultStatus" label={tr("Last result")} optional>
                        <SelectBox id="resultStatus" name="resultStatus" value={formData.resultStatus} onChange={handleChange} className={fieldCls}>
                          <option value="">{tr("Choose one")}</option>
                          {RESULT_STATUSES.map(r => <option key={r} value={r}>{tr(r)}</option>)}
                        </SelectBox>
                      </Field>
                      <Field id="lastResultPct" label={tr("Last result, in %")} optional error={errors.lastResultPct} hint={Number(formData.lastResultPct) >= 75 ? tr("Brilliant student: 75% or more.") : tr("Leave it empty if the result is not out yet.")}>
                        <input id="lastResultPct" type="text" name="lastResultPct" inputMode="decimal" autoComplete="off" aria-invalid={Boolean(errors.lastResultPct)} value={formData.lastResultPct} onChange={e => setField('lastResultPct', e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} className={`${fieldCls} tabular-nums sm:max-w-[10rem]${errors.lastResultPct ? errorCls : ''}`} />
                      </Field>
                    </>}
                  {asksHostel(formData.educationLevel) && <div className="sm:col-span-2">
                      <span id="inHostel-label" className={labelCls}>{tr("Does the student stay in a hostel, away from home?")}</span>
                      <YesNo name="inHostel" labelledBy="inHostel-label" value={formData.inHostel} onChange={v => setField('inHostel', v)} />
                    </div>}
                </>}

              {/* Not studying: what they do, and the income only if they earn. Not asked under 14. */}
              {asksJob && <>
                  <Field id="occupation" label={tr("Occupation")} error={errors.occupation}>
                    <SelectBox id="occupation" name="occupation" aria-invalid={Boolean(errors.occupation)} value={formData.occupation} onChange={handleChange} className={`${fieldCls}${errors.occupation ? errorCls : ''}`}>
                      <option value="">{tr("Choose one")}</option>
                      {OCCUPATIONS.filter(o => o !== 'Student').map(o => <option key={o} value={o}>{tr(o)}</option>)}
                    </SelectBox>
                  </Field>
                  {formData.occupation === 'Other' && <Field id="occupationOther" label={tr("Type the occupation")} error={errors.occupationOther} hint={tr("For example Electrician or Tailor.")}>
                      <input id="occupationOther" type="text" name="occupationOther" required aria-required="true" aria-invalid={Boolean(errors.occupationOther)} aria-describedby={errors.occupationOther ? 'occupationOther-error' : undefined} maxLength={80} autoComplete="off" value={formData.occupationOther} onChange={handleChange} className={`${fieldCls}${errors.occupationOther ? errorCls : ''}`} />
                    </Field>}
                </>}
            </>}
          </FormSection>

        </div>

        <div className={stepCls(4)}>
          <FormSection title={tr("Other details")}>
            {needsMobile && <Field id="maritalStatus" label={tr("Marital status")} error={errors.maritalStatus}>
                <SelectBox id="maritalStatus" name="maritalStatus" aria-invalid={Boolean(errors.maritalStatus)} value={maritalStatus} onChange={handleChange} className={fieldCls}>
                  <option value="" disabled>{tr("Choose one")}</option>
                  {MARITAL_STATUSES.map(m => <option key={m} value={m}>{tr(m)}</option>)}
                </SelectBox>
              </Field>}
            <div>
              <span id="medInsurance-label" className={labelCls}>{tr("Has medical insurance")}</span>
              <YesNo id="medInsurance" name="medInsurance" labelledBy="medInsurance-label" describedBy={errors.medInsurance ? 'medInsurance-error' : undefined} value={formData.medInsurance} onChange={v => setField('medInsurance', v)} />
              {errors.medInsurance && <p id="medInsurance-error" role="alert" className="mt-1.5 text-sm text-danger-400">{errors.medInsurance}</p>}
            </div>
          </FormSection>

          {!needsMobile && formData.relation !== 'Self' && <FormSection title={tr("Parent or guardian consent")}>
              {consentGiven ? <p className="sm:col-span-2 text-sm text-slate-300">{tr("Given by")}{" "}<span className="text-white">{consentGiven.ByName}</span>{" "}{tr("on")}{" "}{formatDate(consentGiven.At)}.
                </p> : <div className="sm:col-span-2">
                  <label className="flex items-start gap-3 text-sm text-slate-200 cursor-pointer select-none">
                    <input id="guardianConsent" type="checkbox" checked={guardianConsent} onChange={e => {
                setGuardianConsent(e.target.checked);
                setErrors(prev => ({
                  ...prev,
                  guardianConsent: undefined
                }));
              }} aria-invalid={Boolean(errors.guardianConsent)} aria-describedby="guardianConsent-hint" className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer" />
                    {me?.ActingFor ? <span>{formData.firstName.trim() || tr("This child")}{tr("’s parent or guardian told me they agree to the Mandal keeping these details and using them to register the family and to decide any application for")}{" "}{formData.firstName.trim() || tr("them")}.
                    </span> : <span>{tr("I am")}{" "}{formData.firstName.trim() || tr("this child")}{tr("’s parent or guardian. I agree to the Mandal keeping these details and using them to register our family and to decide any application for")}{" "}{formData.firstName.trim() || tr("them")}.
                    </span>}
                  </label>
                  <p id="guardianConsent-hint" className="mt-1.5 ml-7 text-xs text-slate-400">{tr("Needed for everyone under 18. It is recorded with your name and today’s date.")}{" "}</p>
                  {errors.guardianConsent && <p role="alert" className="mt-1.5 ml-7 text-sm text-danger-400">{errors.guardianConsent}</p>}
                </div>}
            </FormSection>}

          {/* Not asked of a child under 3 */}
          {!tooYoung && <FormSection title={tr("Interests")} description={tr("All optional.")}>
              <Field id="hobby" label={tr("Hobby or interest")} optional>
                <input id="hobby" type="text" name="hobby" maxLength={200} value={formData.hobby} onChange={handleChange} className={fieldCls} />
              </Field>
              <Field id="ambition" label={tr("What do they want to become?")} optional>
                <input id="ambition" type="text" name="ambition" maxLength={200} value={formData.ambition} onChange={handleChange} className={fieldCls} />
              </Field>
            </FormSection>}

          {/* Membership: adults only, their own answer, checked by the Verifier (spec R15). The department comes later. */}
          {needsMobile && <FormSection title={tr("Membership")} description={tr("Your own answer. The office checks it.")}>
              {[['bpmMember', `Is ${formData.firstName.trim() || 'this person'} a member of Bharapar Pragati Mandal?`], ['bpmLifetimeMember', `Does ${formData.firstName.trim() || 'this person'} have a BPM Lifetime membership?`]].map(([key, question]) => <div key={key} className="sm:col-span-2">
                  <span id={`${key}-label`} className={labelCls}>{question}</span>
                  <YesNo id={key} name={key} labelledBy={`${key}-label`} describedBy={errors[key] ? `${key}-error` : undefined} value={formData[key]} onChange={v => setField(key, v)} />
                  {errors[key] && <p id={`${key}-error`} role="alert" className="mt-1.5 text-sm text-danger-400">{errors[key]}</p>}
                  {key === 'bpmMember' && formData.bpmMember === true && <div className="mt-4 sm:max-w-sm">
                      <Field id="bpmDepartment" label={i18nT("Which department?")} error={errors.bpmDepartment}>
                        <SelectBox id="bpmDepartment" name="bpmDepartment" aria-invalid={Boolean(errors.bpmDepartment)} value={formData.bpmDepartment} onChange={handleChange} className={`${fieldCls}${errors.bpmDepartment ? errorCls : ''}`}>
                          <option value="">{i18nT("Choose one")}</option>
                          {BPM_DEPARTMENTS.map(d => <option key={d} value={d}>{tr(d)}</option>)}
                        </SelectBox>
                      </Field>
                    </div>}
                  {/* A member: a position on the committee, and for which 3-year term (owner, 7 Dec 2026) */}
                  {key === 'bpmMember' && formData.bpmMember === true && committee.terms.length > 0 && <div className="mt-5">
                      <span id="bpmCommittee-label" className={labelCls}>{i18nT("Does")}{" "}{formData.firstName.trim() || tr("this person")}{" "}{i18nT("hold a position on the Mandal committee?")}</span>
                      <YesNo id="bpmCommittee" name="bpmCommittee" labelledBy="bpmCommittee-label" describedBy={errors.bpmCommittee ? 'bpmCommittee-error' : undefined} value={formData.bpmCommittee} onChange={v => setField('bpmCommittee', v)} />
                      {errors.bpmCommittee && <p id="bpmCommittee-error" role="alert" className="mt-1.5 text-sm text-danger-400">{errors.bpmCommittee}</p>}
                      {formData.bpmCommittee === true && <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
                          <Field id="bpmPosition" label={i18nT("Position")} error={errors.bpmPosition}>
                            <SelectBox id="bpmPosition" name="bpmPosition" aria-invalid={Boolean(errors.bpmPosition)} value={formData.bpmPosition} onChange={handleChange} className={`${fieldCls}${errors.bpmPosition ? errorCls : ''}`}>
                              <option value="">{i18nT("Choose one")}</option>
                              {committee.positions.map(p => <option key={p.name} value={p.name}>{tr(p.label)}</option>)}
                            </SelectBox>
                          </Field>
                          <Field id="bpmTerm" label={i18nT("Term")} error={errors.bpmTerm}>
                            <SelectBox id="bpmTerm" name="bpmTerm" aria-invalid={Boolean(errors.bpmTerm)} value={formData.bpmTerm} onChange={handleChange} className={`${fieldCls}${errors.bpmTerm ? errorCls : ''}`}>
                              <option value="">{i18nT("Choose one")}</option>
                              {termChoices.map(t => <option key={t} value={t}>{t === committee.terms[0] ? `${t.replace('-', ' to ')} (current term)` : t.replace('-', ' to ')}</option>)}
                            </SelectBox>
                          </Field>
                        </div>}
                    </div>}
                </div>)}
            </FormSection>}
        </div>

      </FormPage>
    </form>;
}
