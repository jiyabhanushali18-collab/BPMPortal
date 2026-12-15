// numbers.js — Who owns a mobile number (spec §4.1; owner, 15 Dec 2026)
// An adult's own number belongs to one family, but only once that family is sent to the office (`MobileOwned`). A
// family still being filled in holds no number, so a mistyped number or a stranger's unsent family blocks nobody. The
// database keeps one family per owned number (index one_sent_family_per_number), so two families sent at the same
// moment cannot both own one.
const { FamilyMember, Household } = require('./models');

const SENT = ['Pending', 'Accepted'];
const isSent = (household) => SENT.includes(household?.Status);
const ownNumber = (m) => Boolean(m.Mobile) && !m.MobileShared;

// Whether a family sent to the office, other than this one, owns the number
async function ownedElsewhere(mobile, familyId) {
  return (await FamilyMember.find({ Mobile: { $in: [mobile] } }))
    .some((m) => m.Mobile === mobile && m.MobileOwned === true && !m.MobileShared && m.FamilyID !== familyId);
}

// When the family is sent: its own numbers become its own. Returns the people whose number another family owns, and
// then nothing changes.
async function claimNumbers(familyId) {
  const people = (await FamilyMember.find({ FamilyID: familyId })).filter((m) => m.FamilyID === familyId && ownNumber(m));
  const taken = [];
  for (const p of people) if (await ownedElsewhere(p.Mobile, familyId)) taken.push(p);
  if (taken.length > 0) return taken;
  try {
    await FamilyMember.updateMany({ FamilyID: familyId, FamilyMemberID: { $in: people.map((p) => p.FamilyMemberID) } }, { $set: { MobileOwned: true } });
  } catch (e) {
    if (e.code !== 11000) throw e;
    await releaseNumbers(familyId); // another family was sent with one of them at the same moment
    return people;
  }
  return [];
}

// A family that is not accepted gives its numbers up until it is sent again
async function releaseNumbers(familyId) {
  await FamilyMember.updateMany({ FamilyID: familyId }, { $set: { MobileOwned: false } });
}

// Numbers of every family already sent become theirs. A number another family owns is left as it is.
async function ownSentNumbers() {
  const sent = (await Household.find({ Status: { $in: SENT } })).map((h) => h.FamilyID);
  const people = (await FamilyMember.find({ FamilyID: { $in: sent } })).filter((m) => ownNumber(m) && m.MobileOwned !== true);
  for (const p of people) {
    try { await FamilyMember.updateOne({ FamilyMemberID: p.FamilyMemberID }, { $set: { MobileOwned: true } }); } catch (e) { if (e.code !== 11000) throw e; }
  }
}

// Once, where the database still has the old rule (every typed number belonged to its family, sent or not): the old
// rule goes, numbers of families already sent become theirs, and the new rule is built. Safe to run on every start.
async function moveToSentOnly() {
  let indexes;
  try { indexes = await FamilyMember.collection.indexes(); } catch { return; } // nobody is listed yet
  if (!indexes.some((i) => i.name === 'one_family_per_number')) return;
  await FamilyMember.collection.dropIndex('one_family_per_number');
  await ownSentNumbers();
  await FamilyMember.createIndexes();
  console.log('Mobile numbers now belong only to families sent to the office.');
}

module.exports = { SENT, isSent, ownedElsewhere, claimNumbers, releaseNumbers, ownSentNumbers, moveToSentOnly };
