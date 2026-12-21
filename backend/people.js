// people.js — Small rules about the people in a household, shared by the family routes and the overview

const CHILD_RELATIONS = ['Son', 'Daughter', 'Grandson', 'Granddaughter'];

// 18 or over by date of birth; with no date of birth, by relation (a son or daughter is taken as a child)
function isAdult(dob, relation, today = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!match) return !CHILD_RELATIONS.includes(relation);
  let age = today.getFullYear() - +match[1];
  if (today.getMonth() + 1 < +match[2] || (today.getMonth() + 1 === +match[2] && today.getDate() < +match[3])) age -= 1;
  return age >= 18;
}

// The gender a relation already says (Brother is Male, Cousin sister is Female); null when it says nothing (Self, Spouse,
// Cousin, Guardian, Other...). Keep in step with genderForRelation in frontend/src/utils/family.js.
function genderForRelation(relation) {
  const r = String(relation || '').toLowerCase();
  if (/^(son|father|brother|cousin brother|half-brother|grandfather|grandson|uncle|nephew)(?![a-z])/.test(r)) return 'Male';
  if (/^(daughter|mother|sister|cousin sister|half-sister|grandmother|granddaughter|aunt|niece)(?![a-z])/.test(r)) return 'Female';
  return null;
}

// A student is decided by occupation (spec R10); older records with only a school written in still count
const isStudent = (person) => person.Occupation === 'Student' || Boolean(person.SchoolCollege) || /student/i.test(person.Occupation || '');

// The same mailbox, whatever way it was typed (spec §4.1): Gmail ignores dots and anything after a "+" in the name,
// and googlemail.com is gmail.com. Other providers are only compared without capitals, as a dot can be another person.
function emailKey(email) {
  const plain = String(email || '').trim().toLowerCase();
  const at = plain.lastIndexOf('@');
  if (at < 1) return plain;
  const domain = plain.slice(at + 1);
  if (domain !== 'gmail.com' && domain !== 'googlemail.com') return plain;
  return `${plain.slice(0, at).split('+')[0].replace(/\./g, '')}@gmail.com`;
}
const keyOf = (row) => (row && (row.EmailKey || emailKey(row.Email))) || '';

module.exports = { CHILD_RELATIONS, genderForRelation, isAdult, isStudent, emailKey, keyOf };
