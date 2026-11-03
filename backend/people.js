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

// A student is decided by occupation (spec R10); older records with only a school written in still count
const isStudent = (person) => person.Occupation === 'Student' || Boolean(person.SchoolCollege) || /student/i.test(person.Occupation || '');

module.exports = { CHILD_RELATIONS, isAdult, isStudent };
