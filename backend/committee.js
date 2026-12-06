// committee.js — Positions on the Bharapar Pragati Mandal committee and its 3-year terms (spec §4.2, owner 7 Dec 2026)
// A person's position is their own answer, which the Verifier checks. It never gives a role or a permission (spec §2).
const { getSetting } = require('./settings');

// From the original portal, with how many people may hold each at once (null: no limit)
const POSITIONS = [
  { name: 'Trustee', limit: 6 },
  { name: 'VP', label: 'VP (Vice President)', limit: 1 },
  { name: 'AVP', label: 'AVP (Assistant Vice President)', limit: 1 },
  { name: 'Minister', limit: 1 },
  { name: 'Co-op Team Member', limit: 4 },
  { name: 'Committee Member', limit: null },
];
const POSITION_NAMES = POSITIONS.map((p) => p.name);
const limitOf = (name) => POSITIONS.find((p) => p.name === name)?.limit ?? null;

// The year the current term started; the Administrator changes it when a new term begins
const COMMITTEE_TERM_START = 'committeeTermStart';
const TERM_START_DEFAULT = 2025; // the 2025–2028 term (owner, 7 Dec 2026)
const TERM_YEARS = 3;

// The current term, the three before it, and "Earlier": ['2025-2028', '2022-2025', '2019-2022', '2016-2019', 'Earlier']
function termsFrom(start) {
  return [0, 1, 2, 3].map((n) => `${start - n * TERM_YEARS}-${start - n * TERM_YEARS + TERM_YEARS}`).concat('Earlier');
}
async function currentTerms() {
  return termsFrom(Number(await getSetting(COMMITTEE_TERM_START, TERM_START_DEFAULT)) || TERM_START_DEFAULT);
}

// Posts claimed by more people than they allow, by position and term: { 'Trustee|2025-2028': 7 }
function overLimit(people) {
  const counts = {};
  for (const p of people) {
    if (p.BpmCommittee !== true || !limitOf(p.BpmPosition) || !p.BpmTerm || p.BpmTerm === 'Earlier') continue;
    const key = `${p.BpmPosition}|${p.BpmTerm}`;
    counts[key] = (counts[key] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).filter(([key, n]) => n > limitOf(key.split('|')[0])));
}

module.exports = { POSITIONS, POSITION_NAMES, limitOf, COMMITTEE_TERM_START, TERM_START_DEFAULT, TERM_YEARS, termsFrom, currentTerms, overLimit };
