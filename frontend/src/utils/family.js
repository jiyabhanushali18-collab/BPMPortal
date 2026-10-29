// src/utils/family.js — Family member helpers

// Children need not have a date of birth recorded; adults do (the oldest adult is the family head)
export const CHILD_RELATIONS = ['Son', 'Daughter', 'Grandson', 'Granddaughter'];
export const isChildRelation = (relation) => CHILD_RELATIONS.includes(relation);

// Someone currently studying: has a school/college listed or "student" as occupation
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

// The head first, then oldest to youngest; people with no date of birth come last, in the order they were added
export function sortMembers(members) {
  const head = getFamilyHead(members);
  return [...members].sort((a, b) => {
    if (head && a.FamilyMemberID === head.FamilyMemberID) return -1;
    if (head && b.FamilyMemberID === head.FamilyMemberID) return 1;
    const ad = dateParts(a.DOB) ? a.DOB : null;
    const bd = dateParts(b.DOB) ? b.DOB : null;
    if (ad && bd) return ad < bd ? -1 : ad > bd ? 1 : 0;
    if (ad) return -1;
    if (bd) return 1;
    return 0;
  });
}

// What is missing that matters, in plain words. Used to nudge the family, never to block them.
export function missingDetails(member) {
  const missing = [];
  const adult = !isChildRelation(member.Relation) && !(getAge(member.DOB) !== null && getAge(member.DOB) < 18);
  if (!member.DOB && adult) missing.push('date of birth');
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
