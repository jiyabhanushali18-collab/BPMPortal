// src/utils/family.js — Family member helpers

import { OCCUPATIONS } from './education';
import { i18nT } from '../i18n';

// Children need not have a date of birth recorded; adults do (the oldest adult is the family head)
export const CHILD_RELATIONS = ['Son', 'Daughter', 'Grandson', 'Granddaughter'];
// The gender a relation already says (Son is Male, Mother is Female); null when it says nothing (Self, Spouse, Cousin, Guardian...)
export function genderForRelation(relation) {
  const r = String(relation || '').toLowerCase();
  if (/^(son|father|brother|cousin brother|half-brother|grandfather|grandson|uncle|nephew)(?![a-z])/.test(r)) return 'Male';
  if (/^(daughter|mother|sister|cousin sister|half-sister|grandmother|granddaughter|aunt|niece)(?![a-z])/.test(r)) return 'Female';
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
  if (age >= 1) return i18nT(age === 1 ? '{{age}} yr' : '{{age}} yrs', { age });
  const b = dateParts(dob);
  const months = (today.getFullYear() - b.y) * 12 + (today.getMonth() + 1 - b.m) - (today.getDate() < b.d ? 1 : 0);
  return i18nT(months === 1 ? '{{count}} month' : '{{count}} months', { count: Math.max(months, 0) });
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

// The person in the family who is the signed-in account: the one linked to it, or, for the account that registered the
// family, the person marked Self. Null for an account that joined by a shared email and is linked to nobody (spec §4.1).
export function myRecord(members, me) {
  const linked = members.find((m) => m.AccountID && m.AccountID === me?.MemberID);
  if (linked) return linked;
  // A Registration helper entering a family for someone is never one of its people (spec §4.7)
  return me && !me.JoinedByEmailAt && !me.ActingFor ? members.find((m) => isSelfRelation(m.Relation)) || null : null;
}

const firstNameOf = (name) => String(name || '').trim().split(/\s+/)[0] || '';

// A relation in words (spec §4.2). `short` drops the bracket ("Spouse (Husband / Wife)").
// For staff (no `me`): related to the person marked Self reads as it always has ("Son"); anyone else "Son of Suraj".
// For the family (`me` = the signed-in account): related to you reads "Son"; related to anyone else names them,
// so Suraj sees Ramesh's son as "Son of Ramesh" and his own as "Son".
export function relationOf(member, people = [], { short = false, me = null } = {}) {
  const relation = short ? (member?.Relation || '').replace(/\s*\(.*\)$/, '') : member?.Relation || '';
  const to = member?.RelationTo ? people.find((p) => p.FamilyMemberID === member.RelationTo) || null : null;
  const relText = i18nT(relation);
  const ofName = (name) => i18nT('{{relation}} of {{name}}', { relation: relText, name: firstNameOf(name) });
  if (!me) return to ? ofName(to.Name) : relText;
  const whom = to || people.find((p) => isSelfRelation(p.Relation)) || null;
  const mine = myRecord(people, me);
  if (!whom || isSelfRelation(member?.Relation) || whom.FamilyMemberID === mine?.FamilyMemberID) return relText;
  return ofName(whom.Name);
}

// You first, then the family in the usual order; oldest first within each group, and people with no date of birth last.
// Someone related to another member ("Son of Suraj") comes straight after that member.
export function sortMembers(members) {
  const sorted = sortByRelation(members);
  const isThere = (id) => sorted.some((m) => m.FamilyMemberID === id);
  const top = sorted.filter((m) => !m.RelationTo || !isThere(m.RelationTo));
  const ordered = [];
  const place = (m) => { ordered.push(m); sorted.filter((r) => r.RelationTo === m.FamilyMemberID).forEach(place); };
  top.forEach(place);
  return ordered;
}
function sortByRelation(members) {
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
  if (!member.DOB) missing.push(i18nT('date of birth')); // required for everyone
  if (!member.EducationLevel) missing.push(i18nT('current level of education'));
  if (!member.Occupation || !OCCUPATIONS.includes(member.Occupation)) missing.push(i18nT('occupation'));
  if (isAdultPerson(member.DOB, member.Relation) && !member.Mobile) missing.push(i18nT('mobile number'));
  if (isStudentMember(member) && !member.SchoolCollege) missing.push(i18nT('school or college'));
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
