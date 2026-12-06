// familyRef.js — the family reference, like BPM-NANDA-0001 (spec §4.6)
// Given once, when the Mandal accepts a family, and never changed. BPM is fixed; NANDA is the surname of the family head
// at that moment; 0001 counts the families of that surname. The date they joined is kept beside it as JoinedAt.
// Only a label for people to quote. The family ID stays what the server uses to find and protect a family.
const { Household, FamilyMember, RefCounter } = require('./models');
const { isAdult } = require('./people');

// The family head is the oldest adult; with no date of birth known, the person marked Self (spec §4.4)
function headOf(people) {
  const adults = people.filter((p) => p.DOB && isAdult(p.DOB, p.Relation));
  if (adults.length) return adults.reduce((oldest, p) => (p.DOB < oldest.DOB ? p : oldest));
  return people.find((p) => /^self/i.test(p.Relation || '')) || people[0] || null;
}

// The last word of the full name, in capitals, letters and digits only
function surnameKey(name) {
  const last = String(name || '').trim().split(/\s+/).pop() || '';
  return last.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'FAMILY';
}

// A counter for each surname, safe when two families are accepted at the same moment
async function nextNumber(surname) {
  const row = await RefCounter.findByIdAndUpdate(surname, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
  return row.seq;
}

const format = (surname, number) => `BPM-${surname}-${String(number).padStart(4, '0')}`;

// Give an accepted family its reference, once. Returns the reference (the existing one if it already has it).
async function assignReference(household, when = new Date()) {
  if (household.FamilyRef) return household.FamilyRef;
  const people = await FamilyMember.find({ FamilyID: household.FamilyID });
  const surname = surnameKey(headOf(people)?.Name);
  const ref = format(surname, await nextNumber(surname));
  // The date they joined is the day the Mandal accepted them; it is saved once, with the reference
  await Household.updateOne({ FamilyID: household.FamilyID, FamilyRef: { $in: [null, ''] } }, { $set: { FamilyRef: ref, JoinedAt: new Date(when) } });
  return ref;
}

module.exports = { headOf, surnameKey, format, assignReference };
