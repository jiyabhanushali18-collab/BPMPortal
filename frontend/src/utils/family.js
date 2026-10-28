// src/utils/family.js — Family member helpers

// Someone currently studying: has a school/college listed or "student" as occupation
export function isStudentMember(member) {
  return Boolean(member.SchoolCollege || /student/i.test(member.Occupation || ''));
}

export function getAge(dob) {
  if (!dob) return null;
  const birthDate = new Date(dob);
  if (isNaN(birthDate.getTime())) return null;
  const ageDate = new Date(Date.now() - birthDate.getTime());
  return Math.abs(ageDate.getUTCFullYear() - 1970);
}

// The family head is the oldest adult (18+). If no dates of birth are known yet,
// fall back to the person who registered the household ("Self").
export function getFamilyHead(members) {
  const adults = members.filter((m) => (getAge(m.DOB) ?? 0) >= 18);
  if (adults.length) {
    return adults.reduce((oldest, m) => (new Date(m.DOB) < new Date(oldest.DOB) ? m : oldest));
  }
  return members.find((m) => /^self/i.test(m.Relation || '')) || null;
}

export function getInitials(name) {
  return (name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}
