// duplicates.js — The same person in two families (spec R17, §4.5; owner, 10 Dec 2026)
// A family is never told: the person is saved as usual, so there is nothing to guess at. The Verifier sees a note on
// both families, checks on the call or with the documents, and marks "Not the same person". Until then, nothing for
// that person can be approved or paid, so the Mandal never pays twice. Names are typed by families, so several ways
// of matching are used, each with the same date of birth: the full name, the name as on Aadhaar, or first name and
// surname.

const { FamilyMember } = require('./models');

const plain = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const firstAndLast = (name) => {
  const words = plain(name).split(' ').filter(Boolean);
  return words.length > 1 ? `${words[0]} ${words.at(-1)}` : words[0] || '';
};

function looksSame(a, b) {
  if (!a.DOB || a.DOB !== b.DOB) return false;
  if (plain(a.Name) && plain(a.Name) === plain(b.Name)) return true;
  if (plain(a.AadhaarName) && plain(a.AadhaarName) === plain(b.AadhaarName)) return true;
  return firstAndLast(a.Name) !== '' && firstAndLast(a.Name) === firstAndLast(b.Name);
}

// Cleared by a Verifier, either way round
const cleared = (a, b) => (a.NotSameAs || []).includes(b.FamilyMemberID) || (b.NotSameAs || []).includes(a.FamilyMemberID);

// For each of these people (one family's, or one student), who in another family may be the same person:
// a Map of FamilyMemberID → [{ FamilyMemberID, FamilyID, Name, DOB }]
async function sameElsewhere(people) {
  const dobs = [...new Set(people.map((p) => p.DOB).filter(Boolean))];
  const found = new Map();
  if (dobs.length === 0) return found;
  const ourFamilies = new Set(people.map((p) => p.FamilyID));
  const others = (await FamilyMember.find({ DOB: { $in: dobs } })).filter((o) => dobs.includes(o.DOB) && !ourFamilies.has(o.FamilyID));
  for (const p of people) {
    const matches = others.filter((o) => looksSame(p, o) && !cleared(p, o));
    if (matches.length > 0) {
      found.set(p.FamilyMemberID, matches.map((o) => ({ FamilyMemberID: o.FamilyMemberID, FamilyID: o.FamilyID, Name: o.Name, DOB: o.DOB })));
    }
  }
  return found;
}

module.exports = { looksSame, sameElsewhere };
