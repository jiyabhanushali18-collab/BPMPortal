// duplicates.js — The same person in two families (spec R17, §4.1; owner, 10 and 15 Dec 2026)
// A family is never told: the person is saved as usual, so there is nothing to guess at. The Verifier sees a note on
// both families, with why, checks on the call or with the documents, and marks "Not the same person" or "Same person".
// Until then, nothing for that person can be approved or paid, so the Mandal never pays twice. Names and dates are
// typed by families, so small spelling differences and mixed-up dates of birth are looked for too. A false alarm (twins
// called Jay and Jai) costs the Verifier one click. Only families sent to the office count.

const { FamilyMember, Household } = require('./models');
const { SENT } = require('./numbers');

const plain = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const wordsOf = (name) => plain(name).split(' ').filter(Boolean);
const firstAndLast = (name) => {
  const words = wordsOf(name);
  return words.length > 1 ? `${words[0]} ${words.at(-1)}` : words[0] || '';
};
// How many letters must be changed, added or removed to turn one word into the other
function edits(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
// A little different: one letter in a word of up to 6 letters, two in a longer one. Words under 3 letters must match.
const near = (a, b) => a === b || (Math.min(a.length, b.length) >= 3 && edits(a, b) <= (Math.max(a.length, b.length) <= 6 ? 1 : 2));
const dateParts = (d) => String(d).split('-').map(Number); // [year, month, day]
const DAY = 86400000;
const daysApart = (a, b) => Math.abs(new Date(a) - new Date(b)) / DAY;
const NEAR_DAYS = 120; // born within about 4 months

// Why two people may be the same person, in plain words, or null
function looksSame(a, b) {
  if (!a.DOB || !b.DOB || !plain(a.Name) || !plain(b.Name)) return null;
  const sameName = plain(a.Name) === plain(b.Name);
  const sameFirstAndLast = firstAndLast(a.Name) === firstAndLast(b.Name);
  if (a.DOB === b.DOB) {
    if (sameName) return 'Same name and date of birth';
    if (plain(a.AadhaarName) && plain(a.AadhaarName) === plain(b.AadhaarName)) return 'Same name as on Aadhaar and date of birth';
    if (sameFirstAndLast) return 'Same first name, surname and date of birth';
    const [wa, wb] = [wordsOf(a.Name), wordsOf(b.Name)];
    // Only one of the first name and the surname may be spelled differently; the other must be the same
    const [first, last] = [[wa[0], wb[0]], [wa.at(-1), wb.at(-1)]];
    if (wa.length > 1 && wb.length > 1 && (first[0] === first[1] || last[0] === last[1]) && near(...first) && near(...last)) return 'Name spelled a little differently, same date of birth';
    return null;
  }
  const [ya, ma, da] = dateParts(a.DOB);
  const [yb, mb, db] = dateParts(b.DOB);
  if (sameFirstAndLast && ya === yb && ma === db && da === mb) return 'Same name; day and month of birth swapped';
  if (sameFirstAndLast && ma === mb && da === db && Math.abs(ya - yb) === 1) return 'Same name; year of birth one apart';
  if (sameName && wordsOf(a.Name).length >= 3 && daysApart(a.DOB, b.DOB) <= NEAR_DAYS) return 'Same first name, father’s name and surname; born within 4 months';
  return null;
}

// Decided by a Verifier, either way round: not the same person, or the same person
const decided = (a, b) => [...(a.NotSameAs || []), ...(a.SameAs || [])].includes(b.FamilyMemberID)
  || [...(b.NotSameAs || []), ...(b.SameAs || [])].includes(a.FamilyMemberID);

// The dates of birth to look at around one: every match above is within a year and a day of it
const shifted = (dob, days) => new Date(new Date(dob).getTime() + days * DAY).toISOString().slice(0, 10);

// For each of these people (one family's, a page of families', or one student), who in another family may be the same
// person: a Map of FamilyMemberID → [{ FamilyMemberID, FamilyID, Name, DOB, AadhaarName, Gender, Relation, Why }]
// One search for all of them, however many families they come from (19 Dec 2026)
async function sameElsewhere(people) {
  const found = new Map();
  const dated = people.filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(String(p.DOB || '')));
  if (dated.length === 0) return found;
  const candidates = (await FamilyMember.find({ $or: dated.map((p) => ({ DOB: { $gte: shifted(p.DOB, -367), $lte: shifted(p.DOB, 367) } })) }))
    .filter((o) => o.DOB);
  // Only families sent to the office count: one still being filled in cannot apply or be paid, and the Verifier cannot
  // open it, so it never holds anyone (owner, 15 Dec 2026)
  const ids = [...new Set(candidates.map((o) => o.FamilyID))];
  const sent = new Set((await Household.find({ FamilyID: { $in: ids }, Status: { $in: SENT } }))
    .filter((h) => ids.includes(h.FamilyID) && SENT.includes(h.Status)).map((h) => h.FamilyID));
  const others = candidates.filter((o) => sent.has(o.FamilyID));
  for (const p of dated) {
    const matches = others.flatMap((o) => {
      if (o.FamilyID === p.FamilyID) return []; // only another family
      const why = decided(p, o) ? null : looksSame(p, o);
      return why ? [{ FamilyMemberID: o.FamilyMemberID, FamilyID: o.FamilyID, Name: o.Name, DOB: o.DOB, AadhaarName: o.AadhaarName || '', Gender: o.Gender || '', Relation: o.Relation || '', Why: why }] : [];
    });
    if (matches.length > 0) found.set(p.FamilyMemberID, matches);
  }
  return found;
}

module.exports = { looksSame, sameElsewhere };
