// src/utils/family.js — Family member helpers

import { OCCUPATIONS } from './education';

// Children need not have a date of birth recorded; adults do (the oldest adult is the family head)
export const CHILD_RELATIONS = ['Son', 'Daughter', 'Grandson', 'Granddaughter'];
// The gender a relation already says (Son is Male, Mother is Female); null when it says nothing (Self, Spouse, Cousin, Guardian...)
export function genderForRelation(relation) {
  const r = String(relation || '').toLowerCase();
  if (/^(son|father|brother|half-brother|grandfather|grandson|uncle|nephew)(?![a-z])/.test(r)) return 'Male';
  if (/^(daughter|mother|sister|half-sister|grandmother|granddaughter|aunt|niece)(?![a-z])/.test(r)) return 'Female';
  return null;
}

// The occupation in words: what was typed when it is "Other"
export const occupationText = (member) => (member.Occupation === 'Other' && member.OccupationOther ? member.OccupationOther : member.Occupation || '');

export const isChildRelation = (relation) => CHILD_RELATIONS.includes(relation);

// Whether a mobile number is asked for: 18 or over by date of birth; with no date of birth, by relation (as on the server)
export function isAdultPerson(dob, relation, today = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!match) return !isChildRelation(relation);
  let age = today.getFullYear() - +match[1];
  if (today.getMonth() + 1 < +match[2] || (today.getMonth() + 1 === +match[2] && today.getDate() < +match[3])) age -= 1;
  return age >= 18;
}

// Someone currently studying: has a school/college listed or "student" as occupation
// (Older records with only a school written in are still taken as students until they are edited.)
export function isStudentMember(member) {
  return Boolean(member.SchoolCollege || /student/i.test(member.Occupation || ''));
}

// "YYYY-MM-DD" (or a full ISO date) as year, month, day, without any time zone effects
function dateParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return match ? { y: +match[1], m: +match[2], d: +match[3] } : null;
}

// Age in whole years, correct on and around the birthday. Null if there is no usable date of birth.
export function getAge(dob, today = new Date()) {
  const b = dateParts(dob);
  if (!b) return null;
  let age = today.getFullYear() - b.y;
  const monthDiff = today.getMonth() + 1 - b.m;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < b.d)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

// "20 yrs", "8 months" for babies, or null
export function ageLabel(dob, today = new Date()) {
  const age = getAge(dob, today);
  if (age === null) return null;
  if (age >= 1) return `${age} ${age === 1 ? 'yr' : 'yrs'}`;
  const b = dateParts(dob);
  const months = (today.getFullYear() - b.y) * 12 + (today.getMonth() + 1 - b.m) - (today.getDate() < b.d ? 1 : 0);
  return `${Math.max(months, 0)} ${months === 1 ? 'month' : 'months'}`;
}

// The family head is the oldest adult (18+). If no dates of birth are known yet,
// fall back to the person who registered the household ("Self").
export function getFamilyHead(members) {
  const adults = members.filter((m) => (getAge(m.DOB) ?? 0) >= 18);
  if (adults.length) {
    return adults.reduce((oldest, m) => (m.DOB < oldest.DOB ? m : oldest));
  }
  return members.find((m) => /^self/i.test(m.Relation || '')) || null;
}

// How a family is usually listed: you, your spouse, your children, then parents, grandparents, brothers and sisters, others
const RELATION_ORDER = [
  /^self/i, /^spouse/i, /^(son|daughter)$/i, /^(father|mother)$/i, /^(grandfather|grandmother)$/i,
  /^(grandson|granddaughter|daughter-in-law)$/i, /^(brother|sister)$/i,
];
const relationRank = (relation) => {
  const i = RELATION_ORDER.findIndex((re) => re.test(relation || ''));
  return i === -1 ? RELATION_ORDER.length : i;
};

export const isSelfRelation = (relation) => /^self/i.test(relation || '');

// You first, then the family in the usual order; oldest first within each group, and people with no date of birth last
export function sortMembers(members) {
  return [...members].sort((a, b) => {
    const byRelation = relationRank(a.Relation) - relationRank(b.Relation);
    if (byRelation !== 0) return byRelation;
    const ad = dateParts(a.DOB) ? a.DOB : null;
    const bd = dateParts(b.DOB) ? b.DOB : null;
    if (ad && bd) return ad < bd ? -1 : ad > bd ? 1 : 0;
    if (ad) return -1;
    if (bd) return 1;
    return (a.FamilyMemberID || 0) - (b.FamilyMemberID || 0);
  });
}

// What is missing that matters, in plain words. Used to nudge the family, never to block them.
export function missingDetails(member) {
  const missing = [];
  if (!member.DOB) missing.push('date of birth'); // required for everyone
  if (!member.EducationLevel) missing.push('current level of education');
  if (!member.Occupation || !OCCUPATIONS.includes(member.Occupation)) missing.push('occupation');
  if (isAdultPerson(member.DOB, member.Relation) && !member.Mobile) missing.push('mobile number');
  if (isStudentMember(member) && !member.SchoolCollege) missing.push('school or college');
  return missing;
}

export function getInitials(name) {
  return (name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}
