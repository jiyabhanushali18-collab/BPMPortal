// routes/family.js — MongoDB / Mongoose Version
// A signed-in user can only see and change their own household (req.user.familyId).
// Anyone in the household can add, edit and remove its members, within the rules below.
const express = require('express');
const crypto = require('crypto');
const router  = express.Router();

// A Registration helper working on a family they entered (spec §4.7) builds the household only: the family's data
// download, its privacy requests and joining stay with the family itself.
router.use((req, res, next) => {
  if (req.user?.actingFor && /^\/(my-data|requests|join)(\/|$)/.test(req.path)) {
    return res.status(403).json({ success: false, message: 'Only the family itself can do this.' });
  }
  next();
});
// A helper's screen says which family it shows (X-Family-Shown). A change sent from a screen showing another family is
// refused, so it never lands in the wrong one: the family closed for them (it was accepted, or the family took it over),
// or another tab opened a different family (owner, 26 Dec 2026). The header can only make the server refuse; who the
// caller is and which family they have open still come from the sign-in and the database.
const FAMILY_CHANGED = 'This page is showing a family that is no longer the one you have open. Nothing was saved. Please reload the page to see where you are.';
router.use((req, res, next) => {
  const shown = req.get('X-Family-Shown');
  // A helper's screens always say it; any change without it, or for another family, is refused
  if (req.method !== 'GET' && (shown || isHelper(req.user?.role)) && shown !== req.user?.familyId) {
    return res.status(409).json({ success: false, code: 'FAMILY_CHANGED', message: FAMILY_CHANGED });
  }
  next();
});
const { AuditLog, Notice, FamilyMember, MemberDraft, Application, ApplicationDraft, ApplicationDocument, Household, Member, NumberRefusal, Payment, PrivacyRequest, getNextSequence, NOTICE_VERSION } = require('../models');
const signins = require('../signins');
const numbers = require('../numbers');
const emailcodes = require('../emailcodes');
const { VIA } = require('../registrationHelper');
const { isHelper } = require('../roles');
const { getSetting, PRIVACY_CONTACT, applicationsOpen } = require('../settings');
const { isAdult, genderForRelation, emailKey, keyOf } = require('../people');
const { serverError } = require('../serverError');
const { notifyStaff } = require('../notices');
const { isCheckDue, lastChecked } = require('../detailsCheck');
const R = require('../recheck');
const { POSITIONS, POSITION_NAMES, currentTerms } = require('../committee');
// Keep the occupations and boards in step with routes/eligibility.js and frontend/src/utils/education.js
const OCCUPATIONS = [
  'Student', 'Salaried job', 'Business', 'Farming', 'Daily wage or labour', 'Homemaker', 'Retired', 'Not working',
  // the rest of the original form's list
  'Retail shop or kirana', 'Wholesale trading', 'IT or software', 'Doctor', 'Engineer', 'Chartered accountant or finance',
  'Lawyer', 'Teacher or professor', 'Hotel, restaurant or catering', 'Government service', 'Self-employed', 'Construction work',
  'Driver or transport', 'Artisan or craftsman', 'Police, military or security', 'Priest or religious work', 'Other',
];
const BOARDS = [
  'SSC / HSC (Maharashtra State Board)', 'GSEB (Gujarat State Board)', 'CBSE', 'ICSE / ISC', 'IB', 'NIOS',
  'Mumbai University', 'Gujarat University', 'Savitribai Phule Pune University', 'GTU', 'Other university',
];

// A person as the family's own screens get them: without the office's same-person checks (whom in other families they
// were compared with, what was decided, and by which Verifier), because a family is told nothing about other families
// (spec §4.1, R17). "Registered in another family" (HeldAsDuplicate) stays: the family is meant to see that one.
const OFFICE_ONLY = ['NotSameAs', 'SameAs', 'SameChecks'];
// No longer asked, so not shown to anyone either, even where an older answer is still stored (owner, 24 Dec 2026)
const NOT_SHOWN = ['MedInsuranceType', 'MedInsuranceDetails', 'MedInsuranceAmount', 'LifeInsuranceAmount', 'AnnualIncome'];
const personForFamily = (m) => {
  if (!m) return m;
  const plain = typeof m.toJSON === 'function' ? m.toJSON() : { ...m };
  for (const key of [...OFFICE_ONLY, ...NOT_SHOWN]) delete plain[key];
  plain.Version = versionOf(plain);
  return plain;
};
// A fingerprint of a person's details as the family's screen got them. The edit form sends it back, and the save is
// refused if someone else changed the person meanwhile, so one person's change is never silently undone by another's
// older form (owner, 26 Dec 2026). A verified email or a sign-in being linked does not count as a change here.
const VERSION_SKIP = new Set(['_id', '__v', 'Version', 'EmailVerifiedAt', 'EmailVerifiedBy', 'EmailVerifiedByName', 'AccountID', 'MoveWaiting']);
function versionOf(plain) {
  const keys = Object.keys(plain).filter((k) => !VERSION_SKIP.has(k)).sort();
  return crypto.createHash('sha256').update(JSON.stringify(keys.map((k) => [k, plain[k]]))).digest('hex').slice(0, 16);
}

// What can be chosen. Keep the relations in step with the list in the Add member form.
const RELATIONS = [
  'Self', 'Spouse (Husband / Wife)', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister',
  'Grandfather', 'Grandmother', 'Grandson', 'Granddaughter',
  'Son-in-law', 'Daughter-in-law', 'Father-in-law', 'Mother-in-law', 'Brother-in-law', 'Sister-in-law',
  'Uncle', 'Aunt', 'Nephew', 'Niece', 'Cousin', 'Cousin brother', 'Cousin sister', 'Guardian',
  // the rest of the original form's list
  'Grandfather (father\'s side)', 'Grandmother (father\'s side)', 'Grandfather (mother\'s side)', 'Grandmother (mother\'s side)',
  'Uncle (Kaka)', 'Aunt (Kaki)', 'Uncle (Mama)', 'Aunt (Mami)', 'Uncle (Fua)', 'Aunt (Foi)', 'Ward', 'Other',
];
// Brought back from the original form (spec §4.2). Keep these in step with frontend/src/utils/education.js.
const MARITAL_STATUSES = ['Unmarried', 'Married', 'Divorced', 'Widowed'];
const LIFE_STATUSES = ['Dependent', 'Earning', 'Studying', 'Retired'];
const RESULT_STATUSES = ['Result known', 'Result awaited', 'First year, no earlier result'];
const BUSINESS_TYPES = [
  'Retail shop or kirana', 'Wholesale trading', 'IT or software services', 'Doctor', 'Chartered accountant or finance', 'Farming',
  'Hotel, restaurant or catering', 'Government service', 'Private job', 'Self-employed', 'Retired or pensioner', 'Homemaker', 'Student', 'Other',
];
// All states and union territories (spec §4.2). Keep in step with frontend/src/utils/education.js.
const STATES = ['Gujarat', 'Maharashtra', 'Rajasthan', 'Madhya Pradesh', 'Karnataka', 'Tamil Nadu', 'Goa', 'Delhi', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Kerala', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Sikkim', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry', 'Other'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GENDERS = ['Male', 'Female', 'Other'];
// Keep these lists in step with frontend/src/utils/education.js (spec section 4.2)
const nth = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
const years = (name, count) => Array.from({ length: count }, (_, i) => `${name} - ${nth(i + 1)} year`);
// The level someone is at now (or the last one they studied), from school to a doctorate
const EDUCATION_LEVELS = [
  'No schooling', 'Playgroup or Nursery', 'Junior KG', 'Senior KG', ...Array.from({ length: 12 }, (_, i) => `${nth(i + 1)} Std`),
  ...years('Diploma or ITI', 3), ...years('Graduation', 5), 'Masters - 1st year', 'Masters - 2nd year', 'Professional degree', 'Doctorate',
];
const FACULTIES = ['Science', 'Commerce', 'Arts', 'Engineering', 'Medical', 'Law', 'Management', 'Computer science or IT', 'Pharmacy', 'Education', 'Others'];
// Faculty or field of study is asked from the 11th Std upwards
const asksFaculty = (level) => EDUCATION_LEVELS.indexOf(level) >= EDUCATION_LEVELS.indexOf('11th Std');
// From a diploma upwards a student also gives the course name (a school student's class is the level itself)
// The youngest age at which each level is possible (PROPOSED; keep in step with frontend/src/utils/education.js)
function minAgeFor(level) {
  const pre = { 'Playgroup or Nursery': 2, 'Junior KG': 3, 'Senior KG': 4 }[level];
  if (pre) return pre;
  const std = /^(\d{1,2})(?:st|nd|rd|th) Std$/.exec(level || '');
  if (std) return +std[1] + 4;
  const year = /^(Diploma or ITI|Graduation|Masters) - (\d)(?:st|nd|rd|th) year$/.exec(level || '');
  if (year) return { 'Diploma or ITI': 13, Graduation: 16, Masters: 19 }[year[1]] + +year[2];
  return { 'Professional degree': 18, Doctorate: 21 }[level] || 0;
}
const MIN_RETIRED_AGE = 35; // PROPOSED
const asksHostel = (level) => EDUCATION_LEVELS.indexOf(level) >= EDUCATION_LEVELS.indexOf('7th Std');
// Whole years on today's date, or null without a date of birth
function ageOn(dob, today = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!m) return null;
  let age = today.getFullYear() - +m[1];
  if (today.getMonth() + 1 < +m[2] || (today.getMonth() + 1 === +m[2] && today.getDate() < +m[3])) age -= 1;
  return age;
}
const isPreSchool = (level) => ['Playgroup or Nursery', 'Junior KG', 'Senior KG'].includes(level); // no results yet
const isCollegeLevel = (level) => EDUCATION_LEVELS.indexOf(level) >= EDUCATION_LEVELS.indexOf('Diploma or ITI - 1st year');
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
// Applications that are still going: a person with one of these cannot be removed
const OPEN_STATUSES = ['Submitted', 'In Review', 'Returned for corrections', 'Approved', ...require('../loanDisbursement').APPROVED_LOAN_STATUSES];

const MOBILE = /^[6-9]\d{9}$/;
const PINCODE = /^\d{6}$/;

// Letters, with a single space, hyphen or apostrophe between them ("Ravi-Kumar", "D'Souza"); never numbers or dots
const ONLY_LETTERS = /^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/;
// The family's own surname is needed, not the community name (as in the original form)
const NOT_A_SURNAME = /\b(bhanushali|bhanusali|bhansali)\b/i;
// Bharapar Pragati Mandal's departments, from the original portal. Keep in step with frontend/src/utils/education.js.
// A department never gives a role or a permission (spec §2).
const BPM_DEPARTMENTS = ['Accounts', 'Agricultural Development', 'Collections', 'Documentation', 'Education', 'Governance', 'Kutch Work / Development', 'Medical', 'Technology', 'Festival / Sports / Events'];
// Phones type curly apostrophes; they are kept as a plain one
const plainName = (v) => v.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ');
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isSelf = (relation) => /^self/i.test(relation || '');

// The three name boxes, tidied; null when none was sent
const NO_PARTS = { First: '', Middle: '', Last: '' };
function partsOf(first, middle, last) {
  const part = (v) => plainName(text(v, 60));
  const parts = { First: part(first), Middle: part(middle), Last: part(last) };
  return parts.First || parts.Middle || parts.Last ? parts : null;
}
const joinParts = (p) => [p.First, p.Middle, p.Last].filter(Boolean).join(' ').slice(0, 100);
// Two saves at once can both pass the checks above; the database refuses the second Self, and this says why
const SELF_TAKEN = 'Someone in this family is already marked as Self.';
const isDuplicate = (e) => e && e.code === 11000;
const NUMBER_TAKEN = 'This number is already registered in another family. Please check the number. If this person lives with you, only one of you should register your home. Talk to them, or call the Mandal office.';
const duplicateMessage = (e) => (e.keyPattern && e.keyPattern.FamilyID ? SELF_TAKEN
  : e.keyPattern && e.keyPattern.Mobile ? NUMBER_TAKEN : 'Something went wrong. Please try again.');

// Check what was sent and tidy it up. `currentRelation` lets an older saved relation stay as it is when someone is edited.
// `terms` is the committee terms that may be chosen now (committee.js)
// Who the person is: name, name as on Aadhaar, relation, gender, blood group and date of birth. A Verifier's correction
// uses this too (routes/officer.js), so both follow the same rules.
function cleanIdentity(body, currentRelation = null) {
  // The form sends the three name boxes; they are kept as typed and joined into the name. Without them, `name` is used.
  const nameParts = partsOf(body.firstName, body.middleName, body.lastName);
  const name = nameParts ? joinParts(nameParts) : plainName(text(body.name, 100));
  if (!name || (nameParts && !nameParts.First)) return { error: 'Please enter a name.' };
  // Letters only, with a space, hyphen or apostrophe between them (owner, 6 Dec 2026)
  if (!ONLY_LETTERS.test(name)) return { error: 'A name can have only letters, with a space, hyphen or apostrophe between them.' };
  if (NOT_A_SURNAME.test(name)) return { error: 'Please use the family surname (for example Mange or Mav), not Bhanushali.' };
  const relation = typeof body.relation === 'string' ? body.relation : '';
  if (!RELATIONS.includes(relation) && relation !== currentRelation) {
    return { error: 'Please choose a relation from the list.' };
  }

  const gender = typeof body.gender === 'string' ? body.gender : ''; // never assumed
  if (!GENDERS.includes(gender)) return { error: 'Please choose Male, Female or Other.' };
  // A relation that says the gender (Brother, Cousin sister, Mother...) must agree with the one chosen, so a slip in
  // either is caught before it is saved. "Other" is never refused.
  const said = genderForRelation(relation);
  if (said && gender !== 'Other' && gender !== said) {
    return { error: `${relation} is ${said.toLowerCase()}, but the gender chosen is ${gender.toLowerCase()}. Please check the relation and the gender.` };
  }

  const bloodGroup = body.bloodGroup || '';
  if (bloodGroup && !BLOOD_GROUPS.includes(bloodGroup)) return { error: 'Please choose a blood group from the list.' };

  // Required for everyone (owner, 6 Dec 2026)
  if (!body.dob) return { error: 'Please enter the date of birth.' };
  let dob = '';
  {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(body.dob));
    const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
    if (!date || Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1900) return { error: 'Please enter a valid date of birth.' };
    if (date.getTime() > Date.now()) return { error: 'The date of birth cannot be in the future.' };
    dob = `${match[1]}-${match[2]}-${match[3]}`;
  }
  // A child may not have an Aadhaar card yet; then there is no name to copy from it (owner, 24 Dec 2026)
  const noAadhaar = body.noAadhaar === true && !isAdult(dob, relation);
  const aadhaarParts = noAadhaar ? null : partsOf(body.aadhaarFirst, body.aadhaarMiddle, body.aadhaarLast);
  const aadhaarName = noAadhaar ? '' : aadhaarParts ? joinParts(aadhaarParts) : plainName(text(body.aadhaarName, 100));
  if (aadhaarName && !ONLY_LETTERS.test(aadhaarName)) return { error: 'The name as on Aadhaar can have only letters, with a space, hyphen or apostrophe between them.' };
  // First and last name are needed; many cards have no middle name (owner, 24 Dec 2026)
  if ((aadhaarParts && !(aadhaarParts.First && aadhaarParts.Last)) || (aadhaarName && aadhaarName.split(' ').length < 2)) {
    return { error: 'Please give the first and last name as on the Aadhaar card.' };
  }
  return { value: { name, nameParts, aadhaarName, aadhaarParts, noAadhaar, relation, gender, bloodGroup, dob } };
}

// The date of birth against the level of education and the occupation, or null when they fit
function ageProblem(dob, educationLevel, occupation) {
  const age = ageOn(dob);
  if (age !== null && age < minAgeFor(educationLevel)) return `${educationLevel} is not possible at ${age}. Please check the level or the date of birth.`;
  if (age !== null && occupation === 'Retired' && age < MIN_RETIRED_AGE) return `Retired is not possible at ${age}. Please check the occupation or the date of birth.`;
  return null;
}

function cleanDetails(body, currentRelation = null, terms = []) {
  const who = cleanIdentity(body, currentRelation);
  if (who.error) return who;
  const { name, nameParts, aadhaarName, aadhaarParts, noAadhaar, relation, gender, bloodGroup, dob } = who.value;

  const educationLevel = typeof body.educationLevel === 'string' ? body.educationLevel : '';
  if (!EDUCATION_LEVELS.includes(educationLevel)) return { error: 'Please choose the current level of education.' };
  // Optional. "Others" needs the name typed in; that name is what is kept.
  let faculty = '';
  if (asksFaculty(educationLevel) && body.stream) {
    if (!FACULTIES.includes(body.stream)) return { error: 'Please choose the faculty or field of study from the list.' };
    faculty = body.stream === 'Others' ? text(body.streamOther, 80) : body.stream;
    if (!faculty) return { error: 'Please type the faculty or field of study.' };
  }

  const occupation = typeof body.occupation === 'string' ? body.occupation : '';
  if (!OCCUPATIONS.includes(occupation)) return { error: 'Please choose an occupation from the list.' };
  // "Other" needs the occupation typed in (owner, 6 Dec 2026)
  const occupationOther = occupation === 'Other' ? text(body.occupationOther, 80).replace(/\s+/g, ' ') : '';
  if (occupation === 'Other' && !occupationOther) return { error: 'Please type the occupation.' };
  const tooYoung = ageProblem(dob, educationLevel, occupation);
  if (tooYoung) return { error: tooYoung };

  // Only a student has a school or college; from a diploma up, also the course name
  const isStudent = occupation === 'Student';
  const schoolCollege = isStudent ? text(body.schoolCollege, 150) : '';
  const studyingNow = isStudent && isCollegeLevel(educationLevel) ? text(body.education, 100) : '';
  if (isStudent && !schoolCollege) return { error: 'Please enter the school or college.' };
  if (isStudent && isCollegeLevel(educationLevel) && !studyingNow) return { error: 'Please enter the course name, for example B.Com or ITI Electrician.' };

  // Only Yes or No: the policy itself is private and is not asked (owner, 24 Dec 2026)
  const medInsurance = body.medInsurance === true;

  // Adults only: marital status (one of the list) and an optional email
  const adult = isAdult(dob, relation);
  // Adults only: membership of Bharapar Pragati Mandal, their own answer (owner, 6 Dec 2026). Yes or No; the Verifier checks it.
  const bpmMember = adult ? body.bpmMember : null;
  if (adult && typeof bpmMember !== 'boolean') return { error: 'Please answer Yes or No to the membership question.' };
  // Adults only: BPM Lifetime membership, their own Yes or No (owner, 7 Dec 2026); the office checks it
  const bpmLifetimeMember = adult ? body.bpmLifetimeMember : null;
  if (adult && typeof bpmLifetimeMember !== 'boolean') return { error: 'Please answer Yes or No to the BPM Lifetime membership question.' };
  const bpmDepartment = bpmMember === true && typeof body.bpmDepartment === 'string' ? body.bpmDepartment : '';
  if (bpmMember === true && !BPM_DEPARTMENTS.includes(bpmDepartment)) return { error: 'Please choose the Bharapar Pragati Mandal department.' };
  // A member says whether they hold a committee position; if so, which one and for which term (owner, 7 Dec 2026)
  const bpmCommittee = bpmMember === true ? body.bpmCommittee : null;
  if (bpmMember === true && typeof bpmCommittee !== 'boolean') return { error: 'Please say whether they hold a position on the committee.' };
  const bpmPosition = bpmCommittee === true && typeof body.bpmPosition === 'string' ? body.bpmPosition : '';
  const bpmTerm = bpmCommittee === true && typeof body.bpmTerm === 'string' ? body.bpmTerm : '';
  if (bpmCommittee === true && !POSITION_NAMES.includes(bpmPosition)) return { error: 'Please choose the position on the committee.' };
  if (bpmCommittee === true && !terms.includes(bpmTerm)) return { error: 'Please choose the term.' };
  let maritalStatus = '';
  if (adult) {
    maritalStatus = typeof body.maritalStatus === 'string' ? body.maritalStatus : '';
    // Never guessed (owner, 24 Dec 2026). An older form sends only Yes or No, which is still an answer.
    if (!maritalStatus && typeof body.isMarried === 'boolean') maritalStatus = body.isMarried ? 'Married' : 'Unmarried';
    if (!maritalStatus) return { error: 'Please choose the marital status.' };
    if (!MARITAL_STATUSES.includes(maritalStatus)) return { error: 'Please choose the marital status from the list.' };
  }
  // Required for everyone 18 and over (owner, 22 Nov 2026); family members may share one
  const email = adult ? text(body.email, 120).toLowerCase() : '';
  if (adult && !email) return { error: 'Please enter an email address. Family members can share one.' };
  if (email && !EMAIL.test(email)) return { error: 'Please enter a correct email address.' };

  // From the original form, all optional: status and life insurance. The Aadhaar number is never asked here (owner, 22 Nov 2026).
  const lifeStatus = typeof body.lifeStatus === 'string' ? body.lifeStatus : '';
  if (lifeStatus && !LIFE_STATUSES.includes(lifeStatus)) return { error: 'Please choose the status from the list.' };
  // A student only, all optional
  const pick = (value, list) => (isStudent && typeof value === 'string' && list.includes(value) ? value : '');
  const boardOther = isStudent && body.board === 'Other university' ? text(body.boardOther, 100).trim().replace(/\s+/g, ' ') : '';
  if (isStudent) {
    for (const [value, list, what] of [[body.board, BOARDS, 'board'], [body.resultStatus, RESULT_STATUSES, 'result status']]) {
      if (value && !list.includes(value)) return { error: `Please choose the ${what} from the list.` };
    }
    if (body.board === 'Other university' && !boardOther) return { error: 'Please type the university name.' };
  }
  let lastResultPct = null;
  if (isStudent && !isPreSchool(educationLevel) && body.lastResultPct !== '' && body.lastResultPct !== undefined && body.lastResultPct !== null) {
    lastResultPct = Number(body.lastResultPct);
    if (!Number.isFinite(lastResultPct) || lastResultPct < 0 || lastResultPct > 100) return { error: 'Please enter the last result as a number from 0 to 100.' };
  }

  return {
    value: {
      Name: name,
      AadhaarName: aadhaarName,
      NoAadhaar: noAadhaar,
      // Without the boxes (an older form), the parts are cleared so they never disagree with the name
      NameParts: nameParts || NO_PARTS,
      AadhaarParts: aadhaarParts || NO_PARTS,
      Relation: relation,
      DOB: dob,
      Gender: gender,
      BloodGroup: bloodGroup,
      EducationLevel: educationLevel,
      Education: studyingNow,
      SchoolCollege: schoolCollege,
      MaritalStatus: maritalStatus,
      IsMarried: maritalStatus === 'Married',
      Email: email,
      EmailKey: emailKey(email),
      MedInsurance: medInsurance,
      MedInsuranceType: '', // no longer asked (owner, 24 Dec 2026); an earlier answer is cleared when the person is saved
      MedInsuranceDetails: '',
      MedInsuranceAmount: 0,
      Occupation: occupation,
      OccupationOther: occupationOther,
      BpmMember: bpmMember,
      BpmLifetimeMember: bpmLifetimeMember,
      BhanuLifeMember: null, // Bhanu Samaj is no longer asked (owner, 7 Dec 2026); an earlier answer is cleared
      BpmDepartment: bpmDepartment,
      BpmCommittee: bpmCommittee,
      BpmPosition: bpmPosition,
      BpmTerm: bpmTerm,
      AnnualIncome: 0, // no longer asked in the family form (owner, 24 Dec 2026); the application asks its own
      Board: isPreSchool(educationLevel) ? '' : body.board === 'Other university' ? boardOther : pick(body.board, BOARDS),
      CurrentClass: '', // now part of the level of education
      Stream: faculty,
      LastResultPct: lastResultPct,
      InHostel: isStudent && asksHostel(educationLevel) && body.inHostel === true,
      ResultStatus: isPreSchool(educationLevel) ? '' : pick(body.resultStatus, RESULT_STATUSES),
      LifeStatus: lifeStatus,
      LifeInsuranceAmount: 0, // no longer asked (owner, 24 Dec 2026)
      Hobby: text(body.hobby, 200),
      Ambition: text(body.ambition, 200),
      Suggestions: '', // no longer asked (owner, 6 Dec 2026); an earlier answer is cleared when the person is saved
    },
  };
}

// Typing a number or an email refuses nothing any more (owner, 25 Dec 2026), so the daily limit on refused contact
// details is retired. The one refusal left, an email the person saving signs in with that another family has, is their
// own email and tells them nothing new; it is still noted, and Administrators are told if one internet connection has
// many in a day. Nobody sees them, the connection is kept only scrambled, and the database removes them after a day.
const MAX_FROM_CONNECTION = 20;
const connectionOf = (req) => crypto.createHash('sha256').update(`${process.env.JWT_SECRET}:connection:${req.ip || ''}`).digest('hex').slice(0, 32);
// Midnight in India, where the families are, so the day starts there whatever the server's clock says
function indiaDayStart(now = new Date()) {
  const india = new Date(now.getTime() + 330 * 60000);
  india.setUTCHours(0, 0, 0, 0);
  return new Date(india.getTime() - 330 * 60000);
}
const refusalKey = (r) => (r.Mobile ? `m:${r.Mobile}` : `e:${r.Email}`);
// `value` is { Mobile } or { Email } (the mailbox)
// Today's refusals: those by this account or in this family, and those from this connection, each as a set of values
async function refusedToday(req, familyId) {
  const since = indiaDayStart();
  const from = connectionOf(req);
  const today = (await NumberRefusal.find({ $or: [{ FamilyID: familyId }, { ByMemberID: req.user.memberID }, { From: from }], At: { $gte: since } }))
    .filter((r) => new Date(r.At) >= since);
  return {
    mine: new Set(today.filter((r) => r.FamilyID === familyId || r.ByMemberID === req.user.memberID).map(refusalKey)),
    here: new Set(today.filter((r) => r.From === from).map(refusalKey)),
  };
}
// When a connection reaches its limit, Administrators are told, with no personal details (spec §4.1)
async function noteRefusal(req, familyId, value) {
  const { here } = await refusedToday(req, familyId);
  await NumberRefusal.create({ FamilyID: familyId, ByMemberID: req.user.memberID, ...value, From: connectionOf(req), At: new Date() });
  if (!here.has(refusalKey(value)) && here.size + 1 === MAX_FROM_CONNECTION) {
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: familyId, Action: 'many contact checks from one connection', Target: '', Detail: { refused: MAX_FROM_CONNECTION } });
    await notifyStaff(['Admin'], { familyId, kind: 'many checks' });
  }
}

// Mobile number rules (spec §4.1, §4.2). Children are not asked. An adult gives their own 10-digit number, or
// says they use another family member's, which must be a number already in the household. An own number belongs to
// one family once that family is sent to the office (numbers.js). One such a family has is saved here all the same and
// checked when this family is sent (below). A family still being filled in holds no number, so it blocks nobody. The same number as someone else's in
// this family is their phone, kept as shared. `sent`: this family is sent to the office, so its own numbers are owned.
async function mobileFor(req, details, familyId, existing = null, sent = false) {
  const body = req.body;
  if (!isAdult(details.DOB, details.Relation)) return { value: { Mobile: '', MobileShared: false, MobileOwned: false } };
  const selfId = existing ? existing.FamilyMemberID : null;
  const mobile = typeof body.mobile === 'string' ? body.mobile.replace(/\s+/g, '') : '';
  if (!MOBILE.test(mobile)) return { error: 'Please enter a 10-digit mobile number.' };
  if (body.mobileShared === true) {
    const others = await FamilyMember.find({ FamilyID: familyId });
    if (!others.some((m) => m.FamilyMemberID !== selfId && m.Mobile === mobile && !m.MobileShared)) {
      return { error: 'Please choose a number that belongs to someone in your family.' };
    }
    return { value: { Mobile: mobile, MobileShared: true, MobileOwned: false } };
  }
  if (existing && existing.Mobile === mobile) {
    const shared = Boolean(existing.MobileShared);
    return { value: { Mobile: mobile, MobileShared: shared, MobileOwned: sent && !shared } };
  }

  const holders = (await FamilyMember.find({ Mobile: { $in: [mobile] } })).filter((m) => m.Mobile === mobile && m.FamilyMemberID !== selfId);
  if (holders.some((m) => m.FamilyID === familyId && !m.MobileShared)) return { value: { Mobile: mobile, MobileShared: true, MobileOwned: false } };
  // A number another family sent to the office owns is saved like any other, and nothing is said (owner, 25 Dec 2026),
  // so typing numbers tells nobody who is registered. It is not this family's yet: it is checked when the family is
  // sent (every email is verified by then), moves with the person when the office accepts a move (spec §4.8), and the
  // Verifier sees "A number is also used by another family" meanwhile.
  if (holders.some((m) => m.FamilyID !== familyId && m.MobileOwned === true && !m.MobileShared)) {
    return { value: { Mobile: mobile, MobileShared: false, MobileOwned: false } };
  }
  return { value: { Mobile: mobile, MobileShared: false, MobileOwned: sent } };
}

// Parent or guardian consent for a child under 18 (spec P21; DPDP Act s.9, Rule 10). Asked once per child and kept;
// who agreed and when come from the sign-in, never from the browser. That an adult is responsible is checked when the
// family is sent to the office: the person marked Self must be 18 or over (see /register).
const GUARDIAN_CONSENT_VERSION = '2026-11-22';
async function guardianConsentFor(body, details, familyId, user, existing = null) {
  const via = user.actingFor ? { Via: VIA } : {}; // given to a Registration helper (spec §4.7)
  if (isAdult(details.DOB, details.Relation)) return { value: {} };
  if (isSelf(details.Relation)) return { error: 'The person marked Self registers the family, so they must be 18 or over.' };
  if (existing?.GuardianConsent?.At) return { value: {} }; // already given; it stays as it was
  if (body.guardianConsent !== true) {
    return { error: user.actingFor ? 'Please confirm that the child\u2019s parent or guardian agreed.' : 'Please confirm that you are this child\u2019s parent or guardian.' };
  }
  return { value: { GuardianConsent: { ByMemberID: user.memberID, ByName: user.name, At: new Date(), Version: GUARDIAN_CONSENT_VERSION, ...via } } };
}

// The email typed for someone (spec §4.1; owner, 15 and 25 Dec 2026). An email belongs to the family it is verified in.
// One that another family has is saved like any other, unverified, so nothing shows; its code decides (emailcodes.js,
// moves.js). An email counted as verified here without a code (the saver's own, or one already verified in this family)
// is claimed now. Returns the answer to send, or null.
async function emailProblem(req, familyId, email, verifiedAt) {
  const key = emailKey(email);
  if (!key) return null;
  if (verifiedAt) {
    if (await emailcodes.claim(key, familyId)) return null;
    await noteRefusal(req, familyId, { Email: key });
    return { status: 400, field: 'email', message: emailcodes.EMAIL_TAKEN };
  }
  // An email another family has is saved like any other, not yet verified, and nothing is said (owner, 25 Dec 2026):
  // so nobody can find out who is registered by typing emails. Its code then asks the office to move the person (§4.8).
  return null;
}
const sendProblem = (res, p) => {
  const { status, ...body } = p;
  return res.status(status).json({ success: false, ...body });
};

// Someone already in this family (spec §4.1). The same person in another family is never refused or mentioned: the
// family is told nothing, and the Verifier sees a note instead (duplicates.js; owner, 10 and 15 Dec 2026).
async function duplicateOf(familyId, details, selfId = null) {
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const firstOf = (n) => String(n || '').trim().split(/\s+/)[0].toLowerCase();
  const ours = (await FamilyMember.find({ FamilyID: familyId })).filter((m) => m.FamilyID === familyId && m.FamilyMemberID !== selfId);
  const here = ours.find((m) => same(m.Name, details.Name) || (details.DOB && m.DOB === details.DOB && firstOf(m.Name) === firstOf(details.Name)));
  if (here) return `${here.Name} is already in your family. Open their profile to change their details.`;
  return null;
}

// Why this person cannot be removed right now, or null if they can
async function removalBlock(member, familyId) {
  const open = await Application.find({ FamilyID: familyId, StudentID: member.FamilyMemberID, Status: { $in: OPEN_STATUSES } });
  if (open.length > 0) {
    return `${member.Name} has an application in progress, so cannot be removed until it is finished.`;
  }
  const others = (await FamilyMember.find({ FamilyID: familyId })).filter((m) => m.FamilyID === familyId && m.FamilyMemberID !== member.FamilyMemberID);
  if (isSelf(member.Relation) && others.length > 0) {
    return 'The person who registered the family cannot be removed while others are still in it, because the other relations are recorded from them.';
  }
  // The people this person added are recorded as related to them, for example "Son of Suraj" (spec §4.2)
  const related = others.filter((m) => m.RelationTo === member.FamilyMemberID);
  if (related.length > 0) {
    return `${member.Name} cannot be removed while ${related.map((m) => m.Name).join(', ')} ${related.length === 1 ? 'is' : 'are'} recorded as related to them. Please remove ${related.length === 1 ? 'that person' : 'those people'} first.`;
  }
  return null;
}

// What the Verifier reads about someone new: "Son of Suraj, born …" when they are related to another member
async function addedSummary(details, familyId) {
  const text = R.summary(details);
  if (!details.RelationTo) return text;
  const to = (await FamilyMember.find({ FamilyID: familyId })).find((m) => m.FamilyID === familyId && m.FamilyMemberID === details.RelationTo);
  return to ? text.replace(details.Relation, `${details.Relation} of ${to.Name}`) : text;
}

// Whom a new person's relation is to (spec §4.2): the family member linked to the signed-in account, unless that is
// the person marked Self or there is none; then Self (null). From the sign-in only, never from the browser.
async function relationToFor(req, details) {
  if (isSelf(details.Relation)) return null;
  const mine = (await FamilyMember.find({ FamilyID: req.user.familyId })).find((m) => m.FamilyID === req.user.familyId && m.AccountID === req.user.memberID);
  return mine && !isSelf(mine.Relation) ? mine.FamilyMemberID : null;
}

const ROLE_TITLE = { Verifier: 'Verifier', Committee: 'Committee member', 'Education Committee Member': 'Education Committee Member', 'Account Committee Member': 'Account Committee Member', Trustee: 'Trustee / Treasurer', 'Education Trustee': 'Education Trustee', 'Account Trustee': 'Account Trustee', Admin: 'Administrator' };
// Applications: only these actions carry a reason the family may read (same rule as the application history)
const REASON_ACTIONS = ['sent back', 'not approved', 'withdrawn'];

// Who decided on a household, as the family may see them: a name, a role and a designation. Never contact details.
async function deciderOf(household) {
  if (!household || !household.DecidedBy) return null;
  const person = await Member.findOne({ MemberID: household.DecidedBy }).select('Name Role Designation');
  return {
    MemberID: household.DecidedBy,
    Name: (person && person.Name) || household.DecidedByName || 'Mandal office',
    RoleTitle: ROLE_TITLE[person && person.Role] || 'Office',
    Designation: (person && person.Designation) || '',
  };
}

// Where this household stands: None (not registered), Pending, Accepted or Not accepted (with the reason)
router.get('/registration/status', async (req, res) => {
  try {
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    res.json({
      success: true,
      status: household && household.Status !== 'Draft' ? household.Status : 'None',
      reason: household && household.Status === 'Not accepted' ? household.Reason : '',
      familyRef: household?.FamilyRef || '', // given when the family is accepted
      applicationsOpen: await applicationsOpen(), // spec R18a
      emailCodes: emailcodes.enabled(), // email codes are on hold (owner, 26 Dec 2026, §0.1)
      joinedAt: household?.JoinedAt || null,
      // Who decided, and when, once it has been decided
      decidedBy: household && ['Accepted', 'Not accepted'].includes(household.Status) ? await deciderOf(household) : null,
      decidedAt: household && ['Accepted', 'Not accepted'].includes(household.Status) ? household.DecidedAt || null : null,
      // How many people the family says are in it, to compare with the people listed (spec R55a). 0 = not said yet.
      memberCount: household?.MemberCount || 0,
      // The yearly check-up (spec R14): due before the next application is sent
      detailsCheck: {
        due: isCheckDue(household),
        lastCheckedAt: lastChecked(household),
        byName: household?.DetailsCheckedAt ? household.DetailsCheckedByName : '',
      },
      // Changes waiting for a Verifier to check them again (spec R73); applying waits until then
      // Changes to checked details waiting for a Verifier (spec R73), or why the last ones were sent back
      recheck: {
        waiting: R.changesView(household),
        sentBack: R.isAccepted(household) && household.RecheckSentBackAt ? { At: household.RecheckSentBackAt, Reason: household.RecheckReason } : null,
      },
    });
  } catch(e) { serverError(res, e); }
});

// Anyone in the household confirms its details are still correct (spec R14). Only for the caller's own,
// accepted household; the family comes from the session, never from the browser.
router.post('/details-check', async (req, res) => {
  try {
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    if (!household || household.Status !== 'Accepted') {
      return res.status(409).json({ success: false, message: 'Your family has not been accepted yet, so there is nothing to check.' });
    }
    const at = new Date();
    await Household.updateOne(
      { FamilyID: req.user.familyId },
      { $set: { DetailsCheckedAt: at, DetailsCheckedBy: req.user.memberID, DetailsCheckedByName: req.user.name } }
    );
    res.json({ success: true, detailsCheck: { due: false, lastCheckedAt: at, byName: req.user.name }, message: 'Thank you. Your family’s details are confirmed.' });
  } catch(e) { serverError(res, e); }
});

// The profile of the person who decided on this household: what they decided for this family, and nothing else about them.
// A family can open only the profile of someone who decided on its own household.
router.get('/people/:memberId', async (req, res) => {
  try {
    const memberId = parseInt(req.params.memberId);
    if (Number.isNaN(memberId)) return res.status(400).json({ success: false, message: 'Invalid request' });
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    if (!household || household.DecidedBy !== memberId || !['Accepted', 'Not accepted'].includes(household.Status)) {
      return res.status(404).json({ success: false, message: 'Person not found' });
    }
    const decisions = [{
      Kind: 'household',
      Action: household.Status === 'Accepted' ? 'accepted' : 'not accepted',
      At: household.DecidedAt,
      Comment: household.Status === 'Not accepted' ? household.Reason : '',
    }];
    // Anything else this person decided for this family's applications
    for (const a of await Application.find({ FamilyID: req.user.familyId }).sort({ AppID: -1 })) {
      for (const h of a.History || []) {
        if (h.ByMemberID === memberId && h.ByRole !== 'Family') {
          decisions.push({
            Kind: 'application', AppID: a.AppID, AppUID: a.AppUID, ApplicantName: a.ApplicantName, Category: a.Category,
            Stage: h.Stage, Action: h.Action, At: h.At, Amount: h.Amount, Comment: REASON_ACTIONS.includes(h.Action) ? h.Comment : '',
          });
        }
      }
    }
    decisions.sort((x, y) => new Date(y.At) - new Date(x.At));
    res.json({ success: true, person: await deciderOf(household), decisions });
  } catch(e) { serverError(res, e); }
});

// The household's one home address. Any member can read and change it; it is asked once, with the first person added.
const ADDRESS_PARTS = [
  ['house', 'House', 'house or flat number', 100],
  ['street', 'Street', 'street', 100],
  ['area', 'Area', 'area', 100],
  ['landmark', 'Landmark', 'landmark', 100],
  ['city', 'City', 'city or village', 100],
];
const addressOf = (household) => {
  const a = (household && household.Address) || {};
  return { house: a.House || '', street: a.Street || '', area: a.Area || '', landmark: a.Landmark || '', city: a.City || '', state: a.State || '', pincode: a.Pincode || '' };
};
const addressComplete = (a) => Object.entries(a).every(([key, v]) => key === 'landmark' || Boolean(v)); // a landmark is optional

// Check an address sent by the browser: every part but the landmark is needed, and the PIN code is 6 digits
function cleanAddress(raw) {
  const body = raw && typeof raw === 'object' ? raw : {};
  const value = {};
  for (const [key, field, label, max] of ADDRESS_PARTS) {
    const part = text(body[key], max);
    if (!part && key !== 'landmark') return { error: `Please enter the ${label}.` };
    value[field] = part;
  }
  if (!STATES.includes(body.state)) return { error: 'Please choose the state.' };
  value.State = body.state;
  const pincode = typeof body.pincode === 'string' ? body.pincode.replace(/\s+/g, '') : '';
  if (!PINCODE.test(pincode)) return { error: 'Please enter the 6-digit PIN code.' };
  value.Pincode = pincode;
  return { value };
}

// Whether this person lives at the household's address. If not, they give their own.
// The person marked Self is the one who gives the household's address, so they always live there.
const NO_ADDRESS = { House: '', Street: '', Area: '', Landmark: '', City: '', State: '', Pincode: '' };
function addressChoice(body, details) {
  if (isSelf(details.Relation) || body.sameAddress !== false) return { value: { SameAddress: true, Address: NO_ADDRESS } };
  const own = cleanAddress(body.address);
  return own.error ? { error: own.error } : { value: { SameAddress: false, Address: own.value } };
}

// An optional temporary address. Nobody has to give one; if they do, every part is needed.
function tempAddressChoice(body) {
  if (body.hasTempAddress !== true) return { value: { HasTempAddress: false, TempAddress: NO_ADDRESS } };
  const temp = cleanAddress(body.tempAddress);
  return temp.error ? { error: `Temporary address: ${temp.error}` } : { value: { HasTempAddress: true, TempAddress: temp.value } };
}

// The family details from the original form, given with the home address (all optional, checked when given)
function cleanFamilyDetails(body) {
  const value = {};
  if (body.businessType !== undefined) {
    if (body.businessType && !BUSINESS_TYPES.includes(body.businessType)) return { error: 'Please choose the nature of business from the list.' };
    const businessTypeOther = body.businessType === 'Other' ? text(body.businessTypeOther, 100).trim().replace(/\s+/g, ' ') : '';
    if (body.businessType === 'Other' && !businessTypeOther) return { error: 'Please type the nature of business.' };
    value.BusinessType = body.businessType === 'Other' ? businessTypeOther : body.businessType || '';
  }
  if (body.businessAddress !== undefined) value.BusinessAddress = text(body.businessAddress, 300);
  if (body.memberCount !== undefined && body.memberCount !== '') {
    const count = Number(body.memberCount);
    if (!Number.isInteger(count) || count < 1 || count > 30) return { error: 'Please enter the number of family members, from 1 to 30.' };
    value.MemberCount = count;
  }
  return { value };
}
const familyDetailsOf = (household) => ({
  businessType: BUSINESS_TYPES.includes(household?.BusinessType) ? household.BusinessType : household?.BusinessType ? 'Other' : '',
  businessTypeOther: household?.BusinessType && !BUSINESS_TYPES.includes(household.BusinessType) ? household.BusinessType : '',
  businessAddress: household?.BusinessAddress || '',
  memberCount: household?.MemberCount ? String(household.MemberCount) : '',
});

router.get('/address', async (req, res) => {
  try {
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    res.json({ success: true, address: addressOf(household), family: familyDetailsOf(household) });
  } catch(e) { serverError(res, e); }
});

// ── Recent changes (spec R16, §13.3) ───────────────────────────
// Anyone in the household can change it, so each change is written to the activity log with the family's ID: who did
// what to whom, and when. Never the old or new values, so the log holds as little personal data as possible.
const HOUSEHOLD_ACTIONS = ['joined the family', 'email verified', 'family closed', 'family member added', 'family member edited', 'family member removed', 'home address changed', 'family size changed', 'family sent to the office',
  // moves between families (spec §4.8): asked, the office's answer (with its reason), and a person moving away
  'move asked for', 'move accepted', 'move not accepted', 'family member moved away',
  // changes to an accepted family: sent, then the office's answer (owner, 26 Dec 2026)
  'changes sent to the office', 'family changes accepted', 'family changes sent back'];
// `fields`: which details changed, by name only, never the values (owner, 25 Dec 2026). `changes`: from what to what,
// kept with the family instead (Household.EditHistory), tied to the log line by the same moment.
const recordChange = async (req, action, person = '', fields = null, changes = null, personId = null) => {
  const at = new Date();
  await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: req.user.familyId, Action: action, Target: person, At: at, ...(fields ? { Detail: { fields } } : {}) });
  if (changes?.length) await R.keepEdit(req.user.familyId, { PersonID: personId, Person: person, Changes: changes, ByMemberID: req.user.memberID, ByName: req.user.name, At: at });
};
const changedText = (fields) => (fields && fields.length ? `Changed: ${fields.join(', ')}` : '');

router.get('/changes', async (req, res) => {
  try {
    const rows = (await AuditLog.find({ FamilyID: req.user.familyId, Action: { $in: HOUSEHOLD_ACTIONS } }).sort({ At: -1 }).limit(30))
      .filter((r) => r.FamilyID === req.user.familyId && HOUSEHOLD_ACTIONS.includes(r.Action));
    // Corrections the Mandal office made on the call, with what changed and how it was checked (spec §4.5)
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    const said = (x) => x || 'not given';
    const corrected = (household?.Corrections || []).map((c) => ({
      At: c.At, By: c.ByName ? `${c.ByName} (Mandal office)` : 'The Mandal office', Action: 'details corrected by the office', Person: c.Person || '',
      Detail: `${(c.Changes || []).map((x) => `${x.What}: ${said(x.Old)} → ${said(x.New)}`).join('; ')}${c.Reason ? ` (${c.Reason.charAt(0).toLowerCase()}${c.Reason.slice(1)})` : ''}`,
    }));
    const OFFICE = ['move accepted', 'move not accepted', 'family member moved away', 'family changes accepted', 'family changes sent back'];
    // From what to what, where the edit kept it (owner, 25 Dec 2026); older lines say only which details
    const kept = new Map((household?.EditHistory || []).filter((x) => x.At).map((x) => [new Date(x.At).getTime(), x]));
    const changes = [...rows.map((r) => ({
      At: r.At, By: OFFICE.includes(r.Action) ? `${r.ByName} (Mandal office)` : r.ByMemberID === req.user.memberID ? 'You' : r.ByName, Action: r.Action,
      Person: OFFICE.includes(r.Action) && r.Target === req.user.familyId ? '' : r.Target,
      Detail: ['move not accepted', 'family changes sent back'].includes(r.Action) && r.Detail?.reason ? `Reason: ${r.Detail.reason}`
        : R.changesText(kept.get(new Date(r.At).getTime())?.Changes) || changedText(r.Detail?.fields),
    })), ...corrected]
      .sort((x, y) => new Date(y.At) - new Date(x.At)).slice(0, 30);
    res.json({ success: true, changes });
  } catch(e) { serverError(res, e); }
});

router.put('/address', async (req, res) => {
  try {
    const cleaned = cleanAddress(req.body);
    if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
    const extra = cleanFamilyDetails(req.body || {});
    if (extra.error) return res.status(400).json({ success: false, message: extra.error });
    const set = { ...Object.fromEntries(Object.entries(cleaned.value).map(([field, value]) => [`Address.${field}`, value])), ...extra.value };
    // An accepted family's address or size waits for a Verifier; the whole edit is held until then (spec R73)
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    if (R.isAccepted(household)) {
      const changes = R.homeChanges(household, set);
      if (changes.length > 0) {
        const sent = await R.propose(req, household, { Kind: 'home', PersonID: null, Person: '', Set: set, Changes: changes });
        if (sent.error) return res.status(409).json({ success: false, message: sent.error });
        return res.json({ success: true, pending: true, message: R.SENT_MESSAGE });
      }
      if (R.waitingFor(household, 'home')) return res.status(409).json({ success: false, message: 'Your home address is waiting for the office to check a change. You can change it again once that is checked.' });
    }
    // The ration card colour is no longer asked (owner, 24 Dec 2026); an earlier answer is cleared on save
    const homeChanges = R.homeChangedDetails(household, set);
    await Household.updateOne({ FamilyID: req.user.familyId }, { $set: { ...set, RationCard: '' } }, { upsert: true });
    if (homeChanges.length > 0) await recordChange(req, 'home address changed', '', homeChanges.map((c) => c.What), homeChanges); // a save that changed nothing is not recorded
    res.json({ success: true, message: 'The home address was saved.' });
  } catch(e) { serverError(res, e); }
});

// How many people are in the family, including anyone studying or working away (spec R55a). Anyone in the family can
// correct it; it is compared with the people listed before the family is sent to the office.
router.put('/member-count', async (req, res) => {
  try {
    const count = Number(req.body.memberCount);
    if (!Number.isInteger(count) || count < 1 || count > 30) {
      return res.status(400).json({ success: false, message: 'Please enter the number of people in your family, from 1 to 30.' });
    }
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    if (R.isAccepted(household) && count !== (household.MemberCount || 0)) {
      const sent = await R.propose(req, household, { Kind: 'home', PersonID: null, Person: '', Set: { MemberCount: count }, Changes: R.homeChanges(household, { MemberCount: count }) });
      if (sent.error) return res.status(409).json({ success: false, message: sent.error });
      return res.json({ success: true, pending: true, memberCount: household.MemberCount || 0, message: R.SENT_MESSAGE }); // spec R73
    }
    const sizeChanged = count !== (household?.MemberCount || 0);
    await Household.updateOne({ FamilyID: req.user.familyId }, { $set: { MemberCount: count } }, { upsert: true });
    if (sizeChanged) await recordChange(req, 'family size changed', '', ['Number of people in the family'], [{ What: 'Number of people in the family', Old: String(household?.MemberCount || 0), New: String(count) }]);
    res.json({ success: true, memberCount: count, message: `Saved: ${count} ${count === 1 ? 'person' : 'people'} in your family.` });
  } catch(e) { serverError(res, e); }
});

// The family says everyone who lives in the home is listed, and sends the household to the office to be accepted.
// Anyone in the household can do this. After a "Not accepted" it is sent again the same way.
router.post('/register', async (req, res) => {
  try {
    if (req.body.allListed !== true) {
      return res.status(400).json({ success: false, message: 'Please tick the box to say everyone who lives in your home is listed.' });
    }
    if (req.body.agreeNotice !== true) {
      return res.status(400).json({ success: false, message: 'Please tick the box to say you have read the privacy notice and agree.' });
    }
    // A Registration helper sends it only with the family's agreement, recorded as given through them (spec §4.7)
    if (req.user.actingFor && req.body.familyAgreed !== true) {
      return res.status(400).json({ success: false, message: 'Please tick the box to say the family agreed and gave these details.' });
    }
    const familyId = req.user.familyId;
    const existing = await Household.findOne({ FamilyID: familyId });
    if (existing && !['Not accepted', 'Draft'].includes(existing.Status)) {
      return res.json({ success: true, status: existing.Status, message: 'Your family is already sent to the Mandal.' });
    }
    const people = await FamilyMember.find({ FamilyID: familyId });
    if (people.length === 0) {
      return res.status(400).json({ success: false, message: 'Please add yourself and the people who live in your home first.' });
    }
    // Someone whose move from another family the office is checking is not "to verify": say what they wait for (§4.8)
    const moving = people.filter((m) => m.MoveWaiting);
    if (moving.length > 0) {
      return res.status(400).json({ success: false, message: `The Mandal office is still checking the move of ${moving.map((m) => m.Name).join(', ')} from another family. You can send your family once the office has answered, or remove them for now.` });
    }
    if (!people.some((m) => isSelf(m.Relation))) {
      return res.status(400).json({ success: false, message: 'Please add yourself to the family first (relation “Self”).' });
    }
    if (!addressComplete(addressOf(existing))) {
      return res.status(400).json({ success: false, message: 'Please add your home address first.' });
    }
    const incomplete = people.filter((m) => !m.DOB || !EDUCATION_LEVELS.includes(m.EducationLevel) || !OCCUPATIONS.includes(m.Occupation));
    if (incomplete.length > 0) {
      return res.status(400).json({ success: false, message: `Please add the date of birth, education level and occupation for ${incomplete.map((m) => m.Name).join(', ')}.` });
    }
    const noPhone = people.filter((m) => isAdult(m.DOB, m.Relation) && !m.Mobile);
    if (noPhone.length > 0) {
      return res.status(400).json({ success: false, message: `Please add a mobile number for ${noPhone.map((m) => m.Name).join(', ')}.` });
    }
    const noEmail = people.filter((m) => isAdult(m.DOB, m.Relation) && !m.Email);
    if (noEmail.length > 0) {
      return res.status(400).json({ success: false, message: `Please add an email address for ${noEmail.map((m) => m.Name).join(', ')}.` });
    }
    // Every email given must be verified with a one-time code first (spec §4.1), except in a family a Registration helper
    // sends: its emails stay "not verified" and are confirmed when each person first signs in (owner, 26 Dec 2026, §4.7).
    // The Verifier's phone call checks the family either way.
    const unverified = people.filter((m) => m.Email && !m.EmailVerifiedAt);
    if (unverified.length > 0 && !req.user.actingFor && emailcodes.enabled()) { // email codes are on hold (§0.1)
      return res.status(400).json({ success: false, message: `Please verify the email for ${unverified.map((m) => m.Name).join(', ')} before sending.` });
    }
    const self = people.find((m) => isSelf(m.Relation));
    if (!isAdult(self.DOB, self.Relation)) {
      return res.status(400).json({ success: false, message: 'The person marked Self registers the family, so they must be 18 or over.' });
    }
    const noConsent = people.filter((m) => !isAdult(m.DOB, m.Relation) && !m.GuardianConsent?.At);
    if (noConsent.length > 0) {
      return res.status(400).json({ success: false, message: `Please open ${noConsent.map((m) => m.Name).join(', ')} and confirm you are their parent or guardian.` });
    }
    // The number the family gave and the people listed must agree, so nobody is left out by mistake (spec R55a)
    const said = existing?.MemberCount || 0;
    if (!said) {
      return res.status(400).json({ success: false, code: 'FAMILY_SIZE', listed: people.length, said: 0, message: 'Please say how many people are in your family, including anyone studying or working away.' });
    }
    if (said !== people.length) {
      // code FAMILY_SIZE: the Family Hub opens a small box to correct the number straight away (owner, 26 Dec 2026)
      return res.status(400).json({
        success: false, code: 'FAMILY_SIZE', listed: people.length, said,
        message: said > people.length
          ? `You said ${said} people are in your family, but ${people.length} ${people.length === 1 ? 'is' : 'are'} listed. Please add the missing ${said - people.length === 1 ? 'person' : 'people'}, or change the number.`
          : `You listed ${people.length} people, but said ${said} ${said === 1 ? 'is' : 'are'} in your family. Please change the number, or remove anyone listed by mistake.`,
      });
    }
    // The family's own numbers become its own now, checked again in case another family was sent with one meanwhile
    const taken = await numbers.claimNumbers(familyId);
    if (taken.length > 0) {
      return res.status(400).json({ success: false, message: `The mobile number for ${taken.map((m) => m.Name).join(', ')} is already registered in another family. Please check it. If this person lives with you, only one of you should register your home. Talk to them, or call the Mandal office.` });
    }
    // The family is named after its own head, never the Registration helper who sent it for them: she is kept as
    // EnteredBy, and in the consent as given through her (spec §4.7; owner, 26 Dec 2026)
    const registeredBy = req.user.actingFor ? { RegisteredBy: null, RegisteredByName: self.Name } : { RegisteredBy: req.user.memberID, RegisteredByName: req.user.name };
    await Household.updateOne(
      { FamilyID: familyId },
      {
        $set: {
          Status: 'Pending', Reason: '', RegisteredAt: new Date(), ...registeredBy,
          // Who agreed to the privacy notice, from the sign-in, and which version (spec P22)
          Consent: { ByMemberID: req.user.memberID, ByName: req.user.name, At: new Date(), Version: NOTICE_VERSION, ...(req.user.actingFor ? { Via: VIA } : {}) },
        },
      },
      { upsert: true }
    );
    await recordChange(req, 'family sent to the office');
    await notifyStaff(['Verifier'], { familyId, kind: 'new family' });
    res.json({ success: true, status: 'Pending', message: req.user.actingFor
      ? 'The family was sent to the Mandal. They can use the portal once it is accepted and they sign in.' // a Registration helper (spec §4.7)
      : 'Your family was sent to the Mandal. You can use the portal once it is accepted.' });
  } catch(e) { serverError(res, e); }
});

// ── The family's data and its requests (spec §13.4) ───────────
// Everything the portal holds about the caller's own family, as one file, and who it is shared with (P10).
// Staff-only notes, who is working on an application, and anything about other families are never in it.
const SHARED_WITH = [
  'The Mandal office: the Verifier, the Education Committee, the Trustee / Treasurer and the Administrator, each seeing only what their step needs.',
  'The services that run the portal: MongoDB Atlas (the database), Render (the server), Vercel (the website), Google (sign-in) and the email service. They store or carry the data for the Mandal and may not use it for anything else.',
];
router.get('/my-data', async (req, res) => {
  try {
    const familyId = req.user.familyId;
    const { forFamily } = require('./applications');
    const [household, people, accounts, apps, docs, payments, requests, draft, memberDrafts, notices] = await Promise.all([
      Household.findOne({ FamilyID: familyId }),
      FamilyMember.find({ FamilyID: familyId }).sort({ FamilyMemberID: 1 }),
      Member.find({ FamilyID: familyId }),
      Application.find({ FamilyID: familyId }).sort({ AppID: 1 }),
      ApplicationDocument.find({ FamilyID: familyId }).sort({ DocID: 1 }),
      Payment.find({ FamilyID: familyId }).sort({ PaidOn: 1 }),
      PrivacyRequest.find({ FamilyID: familyId }).sort({ RequestID: 1 }),
      ApplicationDraft.findOne({ FamilyID: familyId }),
      MemberDraft.find({ FamilyID: familyId }),
      Notice.find({ FamilyID: familyId }).sort({ At: 1 }),
    ]);
    const plain = (d) => { const { _id, __v, ...rest } = typeof d.toObject === 'function' ? d.toObject() : d; return rest; };
    res.json({
      success: true,
      data: {
        madeAt: new Date().toISOString(),
        familyId,
        sharedWith: SHARED_WITH,
        privacyContact: await getSetting(PRIVACY_CONTACT, null),
        signInAccounts: accounts.map((m) => ({ Name: m.Name, Email: m.Email, CreatedAt: m.CreatedAt })),
        family: household ? {
          FamilyRef: household.FamilyRef || '', JoinedAt: household.JoinedAt || null, Status: household.Status, Reason: household.Reason, RegisteredAt: household.RegisteredAt,
          Address: household.Address, BusinessType: household.BusinessType, BusinessAddress: household.BusinessAddress,
          MemberCount: household.MemberCount, DecidedByName: household.DecidedByName, DecidedAt: household.DecidedAt,
          Consent: household.Consent || null,
          // Changes to what the Verifier checked, still waiting to be checked again (spec R73)
          ChangesWaiting: R.changesView(household), ChangesSentBackReason: household.RecheckReason || '',
          // What the Mandal office corrected on the call, old and new (spec §4.5)
          CorrectionsByOffice: (household.Corrections || []).map((c) => ({ Person: c.Person, Changes: c.Changes, Reason: c.Reason, By: c.ByName, At: c.At })),
          // The family's own edits, from what to what (owner, 25 Dec 2026)
          ChangesByFamily: (household.EditHistory || []).map((c) => ({ Person: c.Person, Changes: c.Changes, By: c.ByName, At: c.At })),
        } : null,
        people: people.map((p) => personForFamily(plain(p))),
        // Each application, and the answers as first sent if the family corrected it after it was sent back (their own data)
        applications: apps.map((a) => {
          const { _id, __v, ...rest } = forFamily(a);
          return a.Previous?.Details?.answers ? { ...rest, AnswersBeforeCorrection: a.Previous.Details.answers } : rest;
        }),
        documents: docs.map((d) => ({ AppID: d.AppID, DocType: d.DocType, FileName: d.FileName, Status: d.Status, UploadedAt: d.UploadedAt })),
        payments: payments.map((p) => ({ AppID: p.AppID, Amount: p.Amount, PaidOn: p.PaidOn, Method: p.Method, Reference: p.Reference, PaidTo: p.PaidTo })),
        requests: requests.map(requestForFamily),
        // Only the family's own notices: those for staff about this family stay in the office
        notices: notices.filter((n) => accounts.some((m) => m.MemberID === n.MemberID))
          .map((n) => ({ MemberID: n.MemberID, AppUID: n.AppUID, Kind: n.Kind, Detail: n.Detail || '', At: n.At, ReadAt: n.ReadAt })),
        unsentFamilyMembers: memberDrafts.map((d) => ({ PersonID: d.PersonID, Data: d.Data, SavedByName: d.SavedByName, UpdatedAt: d.UpdatedAt })),
        unsentApplication: draft ? { Step: draft.Step, Answers: draft.Answers, SavedByName: draft.SavedByName, UpdatedAt: draft.UpdatedAt } : null,
      },
    });
  } catch(e) { serverError(res, e); }
});

const REQUEST_KINDS = ['correction', 'erasure', 'complaint'];
const MAX_OPEN_REQUESTS = 5;
const requestForFamily = (r) => ({
  RequestID: r.RequestID, Kind: r.Kind, AppID: r.AppID, Text: r.Text, ByName: r.ByName, At: r.At,
  Status: r.Status, Reply: r.Reply, DecidedByName: r.DecidedByName, DecidedAt: r.DecidedAt,
});

router.get('/requests', async (req, res) => {
  try {
    const requests = await PrivacyRequest.find({ FamilyID: req.user.familyId }).sort({ RequestID: -1 });
    res.json({ success: true, requests: requests.map(requestForFamily), privacyContact: await getSetting(PRIVACY_CONTACT, null) });
  } catch(e) { serverError(res, e); }
});

router.post('/requests', async (req, res) => {
  try {
    const kind = req.body.kind;
    if (!REQUEST_KINDS.includes(kind)) return res.status(400).json({ success: false, message: 'Please choose what the request is about.' });
    const words = text(req.body.text, 2000);
    if (!words) return res.status(400).json({ success: false, message: 'Please write what you would like the office to do.' });
    let appId = null;
    if (kind === 'correction' && req.body.appId !== undefined && req.body.appId !== null && req.body.appId !== '') {
      appId = parseInt(req.body.appId);
      // Only one of the family's own applications can be named
      const named = Number.isNaN(appId) ? null : await Application.findOne({ AppID: appId });
      if (!named || named.FamilyID !== req.user.familyId) {
        return res.status(400).json({ success: false, message: 'Please choose one of your family’s applications.' });
      }
    }
    // At most a few waiting at once, so one account cannot flood the Administrators' inbox and bells
    if (await PrivacyRequest.countDocuments({ FamilyID: req.user.familyId, Status: 'Open' }) >= MAX_OPEN_REQUESTS) {
      return res.status(400).json({ success: false, message: `Your family already has ${MAX_OPEN_REQUESTS} requests waiting. The office will answer those first.` });
    }
    if (kind === 'erasure' && await PrivacyRequest.findOne({ FamilyID: req.user.familyId, Kind: 'erasure', Status: 'Open' })) {
      return res.status(400).json({ success: false, message: 'Your family has already asked for its data to be deleted. The office will reply.' });
    }
    const request = await PrivacyRequest.create({
      RequestID: await getNextSequence('privacyRequestId'),
      FamilyID: req.user.familyId,
      ByMemberID: req.user.memberID,
      ByName: req.user.name,
      Kind: kind,
      AppID: appId,
      Text: words,
    });
    await notifyStaff(['Admin'], { familyId: req.user.familyId, kind: 'new request', detail: kind });
    res.json({ success: true, request: requestForFamily(request), message: 'Your request was sent to the office.' });
  } catch(e) { serverError(res, e); }
});

// The committee positions and terms the member form offers (the term list follows the Administrator's setting)
// ── Joining the family that added you (spec §4.1) ─────────────
// Whether a family has verified this account's email: 'join' (with who verified it, "Suraj Mange has added you"),
// 'office' (verified in more than one family) or 'none'
router.get('/join', async (req, res) => {
  try {
    const offer = await signins.joinOffer(req.user.memberID);
    res.json({ success: true, offer: offer.kind, byName: offer.kind === 'join' ? offer.byName : '' });
  } catch(e) { serverError(res, e); }
});

// The person taps "Join my family"; nothing moves until they do
router.post('/join', async (req, res) => {
  try {
    const result = await signins.join(req.user.memberID);
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    res.json({ success: true, message: 'You have joined your family.' });
  } catch(e) { serverError(res, e); }
});

// ── Verifying an email with a one-time code (spec §4.1) ────────
// Only for a person in the caller's own family; the email comes from that person's entry, never from the browser
const personParam = (req) => (/^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : null);
// An email for someone not saved yet, when the person started a family of their own (VERIFY_EMAIL_FIRST above)
router.post('/email-code/new/send', async (req, res) => {
  try {
    const result = await emailcodes.sendCodeToEmail(req, req.body.email);
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    res.json({ success: true, message: result.message, ...(result.debugCode ? { debugCode: result.debugCode } : {}) });
  } catch(e) { serverError(res, e); }
});

router.post('/email-code/new/verify', async (req, res) => {
  try {
    const result = await emailcodes.verifyCodeForEmail(req, req.body.email, typeof req.body.code === 'string' ? req.body.code.slice(0, 20) : '');
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    res.json({ success: true, message: result.message });
  } catch(e) { serverError(res, e); }
});

router.post('/email-code/:id/send', async (req, res) => {
  try {
    const id = personParam(req);
    if (id === null) return res.status(400).json({ success: false, message: 'Invalid member' });
    const result = await emailcodes.sendCode(req, id);
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    res.json({ success: true, message: result.message, ...(result.debugCode ? { debugCode: result.debugCode } : {}) });
  } catch(e) { serverError(res, e); }
});

router.post('/email-code/:id/verify', async (req, res) => {
  try {
    const id = personParam(req);
    if (id === null) return res.status(400).json({ success: false, message: 'Invalid member' });
    const result = await emailcodes.verifyCode(req, id, typeof req.body.code === 'string' ? req.body.code.slice(0, 20) : '');
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    // move: the person is in another family, so the office checks the move first (spec §4.8)
    res.json({ success: true, message: result.message, ...(result.move ? { move: true } : {}) });
  } catch(e) { serverError(res, e); }
});

router.get('/committee', async (req, res) => {
  try {
    res.json({ success: true, positions: POSITIONS.map((p) => ({ name: p.name, label: p.label || p.name, limit: p.limit })), terms: await currentTerms() });
  } catch(e) { serverError(res, e); }
});

// ── The half-filled "add family member" form (spec §4.2). Only the signed-in person's own household reads or changes it. ──
const DRAFT_GROUPS = ['form', 'address', 'family', 'own', 'where']; // 'where' is the step the person had reached
const DRAFT_KEYS = 60;
const DRAFT_TEXT = 4000;
const NEVER_KEPT = ['guardianConsent']; // consent must be given each time, never restored
// Only five flat lists of short names and plain values are kept, so nothing odd reaches the database. The form checks it all when it is saved.
function cleanMemberDraft(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const clean = {};
  for (const [group, values] of Object.entries(data)) {
    if (!DRAFT_GROUPS.includes(group) || !values || typeof values !== 'object' || Array.isArray(values)) return null;
    const entries = Object.entries(values).filter(([key]) => !NEVER_KEPT.includes(key));
    if (entries.length > DRAFT_KEYS) return null;
    clean[group] = {};
    for (const [key, value] of entries) {
      if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(key)) return null;
      const plain = value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))
        || (typeof value === 'string' && value.length <= DRAFT_TEXT);
      if (!plain) return null;
      clean[group][key] = value;
    }
  }
  return clean;
}
// Once the person is saved (or sent to the office), what was half-filled is no longer needed
const dropDraft = (familyId, personId) => MemberDraft.deleteOne({ FamilyID: familyId, PersonID: personId }).catch(() => {});
const personIdOf = (req) => (/^\d{1,9}$/.test(req.params.personId) ? Number(req.params.personId) : null);
// Someone new (0) is kept as the signed-in person's own, so nobody is handed another's half-typed form; it is stored
// under minus their account number. A family keeps only one half-filled form, the latest (owner, 26 Dec 2026).
const draftSlot = (req, personId) => (personId === 0 ? -req.user.memberID : personId);

// What is half-filled, for the reminder on the Family Hub: who it is for and when, never the details
router.get('/member-drafts', async (req, res) => {
  try {
    const latest = (await MemberDraft.find({ FamilyID: req.user.familyId })).sort((a, b) => new Date(b.UpdatedAt) - new Date(a.UpdatedAt))[0];
    const drafts = latest && (latest.PersonID > 0 || latest.PersonID === -req.user.memberID) ? [latest] : [];
    res.json({
      success: true,
      drafts: drafts.map((d) => ({ PersonID: Math.max(d.PersonID, 0), Name: String(d.Data?.form?.firstName || '').slice(0, 60), UpdatedAt: d.UpdatedAt })),
    });
  } catch(e) { serverError(res, e); }
});

router.get('/member-draft/:personId', async (req, res) => {
  try {
    const personId = personIdOf(req);
    if (personId === null) return res.status(400).json({ success: false, message: 'Invalid request' });
    const d = await MemberDraft.findOne({ FamilyID: req.user.familyId, PersonID: draftSlot(req, personId) });
    res.json({ success: true, draft: d ? { Data: d.Data || {}, SavedByName: d.SavedByName, Mine: d.SavedBy === req.user.memberID, UpdatedAt: d.UpdatedAt } : null });
  } catch(e) { serverError(res, e); }
});

router.put('/member-draft/:personId', async (req, res) => {
  try {
    const personId = personIdOf(req);
    const data = cleanMemberDraft(req.body?.data);
    if (personId === null || !data) return res.status(400).json({ success: false, message: 'We could not save what you typed.' });
    // Someone already in the family, and only from this household
    if (personId > 0 && !(await FamilyMember.findOne({ FamilyMemberID: personId, FamilyID: req.user.familyId }))) {
      return res.status(404).json({ success: false, message: 'Member not found' });
    }
    await MemberDraft.updateOne(
      { FamilyID: req.user.familyId, PersonID: draftSlot(req, personId) },
      { $set: { Data: data, SavedBy: req.user.memberID, SavedByName: req.user.name, UpdatedAt: new Date() } },
      { upsert: true }
    );
    // Only the latest half-filled form is kept for the family (owner, 26 Dec 2026)
    await MemberDraft.deleteMany({ FamilyID: req.user.familyId, PersonID: { $ne: draftSlot(req, personId) } });
    res.json({ success: true });
  } catch(e) { serverError(res, e); }
});

router.delete('/member-draft/:personId', async (req, res) => {
  try {
    const personId = personIdOf(req);
    if (personId === null) return res.status(400).json({ success: false, message: 'Invalid request' });
    await MemberDraft.deleteOne({ FamilyID: req.user.familyId, PersonID: draftSlot(req, personId) });
    res.json({ success: true });
  } catch(e) { serverError(res, e); }
});

router.get('/:familyId', async (req, res) => {
  try {
    const { familyId } = req.params;
    if (familyId !== req.user.familyId) {
      return res.status(403).json({ success: false, message: 'You do not have access to this family.' });
    }
    const members = await FamilyMember.find({ FamilyID: familyId }).sort({ FamilyMemberID: 1 });
    res.json({ success: true, members: members.map(personForFamily) });
  } catch(e) { serverError(res, e); }
});

// One person: their details, the applications made for them, and whether they can be removed
router.get('/member/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;
    const member = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    const applications = await Application.find({ FamilyID: familyId, StudentID: id }).sort({ AppID: -1 });
    const reason = await removalBlock(member, familyId);
    res.json({
      success: true,
      member: personForFamily(member),
      applications: applications.map((a) => ({
        AppID: a.AppID, AppUID: a.AppUID, Category: a.Category, CourseName: a.CourseName, Status: a.Status,
        AmountRequested: a.AmountRequested, SubmittedDate: a.SubmittedDate, CurrentStep: a.CurrentStep,
      })),
      removal: { allowed: reason === null, reason },
    });
  } catch(e) { serverError(res, e); }
});

router.post('/add', async (req, res) => {
  try {
    const cleaned = cleanDetails(req.body, null, await currentTerms());
    if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
    const details = cleaned.value;
    const familyId = req.user.familyId;
    details.RelationTo = await relationToFor(req, details); // "Relation to you": the person adding them
    const household = await Household.findOne({ FamilyID: familyId });
    // In an accepted family the person waits for a Verifier (below), so their email is verified with a code afterwards
    const verified = R.isAccepted(household) ? { ...emailcodes.NOT_VERIFIED } : await emailcodes.verificationFor(req, details.Email, familyId);
    const problem = await emailProblem(req, familyId, details.Email, verified.EmailVerifiedAt);
    if (problem) return sendProblem(res, problem);
    const phone = await mobileFor(req, details, familyId, null, numbers.isSent(household));
    if (phone.error) return res.status(400).json({ success: false, field: phone.field, message: phone.error });
    Object.assign(details, phone.value);
    const where = addressChoice(req.body, details);
    if (where.error) return res.status(400).json({ success: false, message: where.error });
    Object.assign(details, where.value);
    const temp = tempAddressChoice(req.body);
    if (temp.error) return res.status(400).json({ success: false, message: temp.error });
    Object.assign(details, temp.value);
    const consent = await guardianConsentFor(req.body, details, familyId, req.user);
    if (consent.error) return res.status(400).json({ success: false, message: consent.error });
    Object.assign(details, consent.value);

    const duplicate = await duplicateOf(familyId, details);
    if (duplicate) return res.status(400).json({ success: false, field: 'firstName', message: duplicate });
    if (isSelf(details.Relation) && await FamilyMember.findOne({ FamilyID: familyId, Relation: /^self/i })) {
      return res.status(400).json({ success: false, message: SELF_TAKEN });
    }

    // Someone new in an accepted family is added only once a Verifier accepts them (spec R73)
    if (R.isAccepted(household)) {
      const sent = await R.propose(req, household, {
        Kind: 'add', PersonID: null, Person: details.Name, Set: details,
        Changes: [{ What: 'Added to the family', Old: '', New: await addedSummary(details, familyId) }],
      });
      if (sent.error) return res.status(409).json({ success: false, message: sent.error });
      await dropDraft(familyId, -req.user.memberID);
      return res.json({ success: true, pending: true, message: R.SENT_MESSAGE });
    }

    Object.assign(details, verified);
    // The person who adds themselves as Self is that person (spec §4.1): only when it is the email they sign in with,
    // and their account is nobody yet. Someone recording another person as Self is never linked to them.
    // Never a Registration helper entering a family for someone: her sign-in is never tied to it (spec §4.7)
    if (!req.user.actingFor && isSelf(details.Relation) && details.Email && details.EmailVerifiedBy === req.user.memberID
        && !(await FamilyMember.find({ AccountID: req.user.memberID })).some((m) => m.AccountID === req.user.memberID)) {
      const account = await Member.findOne({ MemberID: req.user.memberID });
      if (account && keyOf(account) === emailKey(details.Email)) details.AccountID = req.user.memberID;
    }
    const newMember = await FamilyMember.create({
      FamilyMemberID: await getNextSequence('familyMemberId'),
      FamilyID: familyId,
      UID: 'UID-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      ...details,
    });
    await recordChange(req, 'family member added', newMember.Name);
    await dropDraft(familyId, -req.user.memberID);
    res.json({ success: true, member: personForFamily(newMember), message: 'Family member added successfully' });
  } catch(e) {
    if (isDuplicate(e)) return res.status(400).json({ success: false, message: duplicateMessage(e) });
    serverError(res, e);
  }
});

router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;

    const existing = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!existing) return res.status(404).json({ success: false, message: 'Member not found' });
    // Someone else changed this person after this form was opened: nothing is saved over their change
    if (typeof req.body.version === 'string' && req.body.version && req.body.version !== personForFamily(existing).Version) {
      return res.status(409).json({ success: false, code: 'PERSON_CHANGED', message: `Someone changed ${existing.Name}’s details after you opened this form. Nothing was saved. Please go back and open ${existing.Name} again to see the latest, then make your change.` });
    }

    const cleaned = cleanDetails(req.body, existing.Relation, (await currentTerms()).concat(existing.BpmTerm || [])); // a saved older term can stay
    if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
    const details = cleaned.value;
    if (isSelf(details.Relation)) details.RelationTo = null; // whom it is to never changes on an edit, except to Self
    const household = await Household.findOne({ FamilyID: familyId });
    const phone = await mobileFor(req, details, familyId, existing, numbers.isSent(household));
    if (phone.error) return res.status(400).json({ success: false, field: phone.field, message: phone.error });
    Object.assign(details, phone.value);
    const where = addressChoice(req.body, details);
    if (where.error) return res.status(400).json({ success: false, message: where.error });
    Object.assign(details, where.value);
    const temp = tempAddressChoice(req.body);
    if (temp.error) return res.status(400).json({ success: false, message: temp.error });
    Object.assign(details, temp.value);
    const consent = await guardianConsentFor(req.body, details, familyId, req.user, existing);
    if (consent.error) return res.status(400).json({ success: false, message: consent.error });
    Object.assign(details, consent.value);
    // Only the person themselves changes the email of someone who signs in with it, so nobody else can take their
    // place (spec §4.1). A changed email waits for a code again.
    if (existing.AccountID && existing.AccountID !== req.user.memberID && emailKey(details.Email) !== keyOf(existing)) {
      const first = String(existing.Name || '').split(' ')[0];
      return res.status(400).json({ success: false, field: 'email', message: `Only ${first} can change this email, because ${first} signs in with it. If ${first} has lost that account, please call the Mandal office.` });
    }
    Object.assign(details, await emailcodes.verificationFor(req, details.Email, familyId, existing));
    if (emailKey(details.Email) !== keyOf(existing)) { // a changed email is checked like a new one (spec §4.1)
      const problem = await emailProblem(req, familyId, details.Email, details.EmailVerifiedAt);
      if (problem) return sendProblem(res, problem);
    }

    const duplicate = await duplicateOf(familyId, details, id);
    if (duplicate) return res.status(400).json({ success: false, field: 'firstName', message: duplicate });
    // Self stays Self once anyone else's relation is recorded from them, or every relation would point at nobody
    // (spec §4.2). Who becomes Self when the head dies or moves out is for the office (open decision).
    if (isSelf(existing.Relation) && !isSelf(details.Relation)
        && (await FamilyMember.find({ FamilyID: familyId })).some((m) => m.FamilyID === familyId && m.FamilyMemberID !== id && m.RelationTo == null)) {
      const first = String(existing.Name || '').split(' ')[0];
      return res.status(400).json({ success: false, field: 'relation', message: `${first} is marked Self, and everyone else’s relation is recorded from them, so this cannot be changed.` });
    }
    if (isSelf(details.Relation) && !isSelf(existing.Relation)
        && await FamilyMember.findOne({ FamilyID: familyId, Relation: /^self/i, FamilyMemberID: { $ne: id } })) {
      return res.status(400).json({ success: false, message: SELF_TAKEN });
    }

    // In an accepted family, an edit to a checked detail is held, whole, until a Verifier accepts it (spec R73)
    if (R.isAccepted(household)) {
      const changes = R.personChanges(existing, details);
      if (changes.length > 0) {
        const sent = await R.propose(req, household, { Kind: 'edit', PersonID: id, Person: existing.Name, Set: details, Changes: changes });
        if (sent.error) return res.status(409).json({ success: false, message: sent.error });
        await dropDraft(familyId, id);
        return res.json({ success: true, pending: true, member: personForFamily(existing), message: R.SENT_MESSAGE });
      }
      if (R.waitingFor(household, id)) {
        return res.status(409).json({ success: false, message: `${existing.Name} has a change waiting for the office to check. You can edit them again once it is checked.` });
      }
    }
    const changes = R.changedDetails(existing, details); // which details, from what to what
    const member = await FamilyMember.findOneAndUpdate(
      { FamilyMemberID: id, FamilyID: familyId },
      { $set: details },
      { new: true }
    );
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });
    if (changes.length > 0) await recordChange(req, 'family member edited', member.Name, changes.map((c) => c.What), changes, id); // a save that changed nothing is not recorded
    await dropDraft(familyId, id);

    res.json({ success: true, member: personForFamily(member), message: 'Family member updated' });
  } catch(e) {
    if (isDuplicate(e)) return res.status(400).json({ success: false, message: duplicateMessage(e) });
    serverError(res, e);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;

    const member = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    // Someone with an application in progress stays until it is finished (spec R12)
    const reason = await removalBlock(member, familyId);
    if (reason) return res.status(409).json({ success: false, message: reason });

    // In an accepted family, removing someone waits for a Verifier (spec R73)
    const household = await Household.findOne({ FamilyID: familyId });
    if (R.isAccepted(household)) {
      const sent = await R.propose(req, household, {
        Kind: 'remove', PersonID: id, Person: member.Name, Set: {},
        Changes: [{ What: 'Removed from the family', Old: R.summary(member), New: '' }],
      });
      if (sent.error) return res.status(409).json({ success: false, message: sent.error });
      return res.json({ success: true, pending: true, message: R.SENT_MESSAGE });
    }
    const result = await FamilyMember.deleteOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!result.deletedCount) return res.status(404).json({ success: false, message: 'Member not found' });
    await signins.leaveWithPerson(member);
    await recordChange(req, 'family member removed', member.Name);
    res.json({ success: true, message: 'Member deleted' });
  } catch(e) { serverError(res, e); }
});

module.exports = router;
module.exports.removalBlock = removalBlock; // also when a Verifier accepts a removal (recheck.js)
module.exports.RELATIONS = RELATIONS;
// A Verifier's correction follows the family form's rules (routes/officer.js; spec §4.5)
Object.assign(module.exports, { cleanIdentity, ageProblem, duplicateOf, BLOOD_GROUPS, GENDERS, cleanAddress, cleanFamilyDetails, STATES, BUSINESS_TYPES });
