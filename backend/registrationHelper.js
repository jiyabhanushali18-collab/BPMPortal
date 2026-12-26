// registrationHelper.js — a Registration helper enters a family for it (spec §4.7).
// The helper has one family open at a time (Member.ActingFamilyID). While it is open, the server treats the helper as
// working inside that family, so the family's own screens and every rule of them apply unchanged. It stays open only
// while the helper may still work on it: a family they started, that nobody in it has signed in to and joined, and that
// the Verifier has not accepted. This is checked on every request (middleware/auth.js), never taken from the browser.
const { Member, Household, FamilyMember } = require('./models');
const { isHelper } = require('./roles');

const VIA = 'Registration helper';
// A family the helper entered that nobody in it has signed in to this many days later, so the office can phone them
// (owner, 26 Dec 2026). Not a deadline: it only marks them in the helper's list and the Administrator's download.
const NOT_SIGNED_IN_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;
const daysSince = (at, now = Date.now()) => (at ? Math.floor((now - new Date(at).getTime()) / DAY) : null);
// Nobody has signed in and joined, it is not closed, and it was entered at least NOT_SIGNED_IN_DAYS ago
const notSignedIn = (household, signedIn, now = Date.now()) => !signedIn && !household.ClosedAt && (daysSince(household.EnteredBy?.At, now) ?? -1) >= NOT_SIGNED_IN_DAYS;
const FAMILY_ID = /^FAM-[A-Z0-9-]{1,40}$/;

// Whether this helper may work on this family now. Answers the household, or null.
async function mayWorkOn(memberId, familyId) {
  if (typeof familyId !== 'string' || !FAMILY_ID.test(familyId)) return null;
  const household = await Household.findOne({ FamilyID: familyId });
  if (!household || household.FamilyID !== familyId) return null;
  if (household.EnteredBy?.MemberID !== memberId) return null;
  if (household.Status === 'Accepted') return null;
  // Someone in the family has signed in and joined it: it is theirs now
  if ((await Member.find({ FamilyID: familyId })).some((m) => m.FamilyID === familyId)) return null;
  return household;
}

// The family a helper has open, if they may still work on it. A family they may no longer work on is closed.
async function actingFamilyOf(member) {
  if (!member || !isHelper(member.Role) || !member.ActingFamilyID) return null;
  if (await mayWorkOn(member.MemberID, member.ActingFamilyID)) return member.ActingFamilyID;
  await Member.updateOne({ MemberID: member.MemberID }, { $set: { ActingFamilyID: null } });
  return null;
}

// The name to show for a family being entered: the person marked Self, else the first person, else nothing yet
async function familyName(familyId) {
  const people = (await FamilyMember.find({ FamilyID: familyId })).filter((p) => p.FamilyID === familyId);
  const self = people.find((p) => /^self/i.test(p.Relation || '')) || people[0];
  return self ? self.Name : '';
}

module.exports = { VIA, FAMILY_ID, NOT_SIGNED_IN_DAYS, daysSince, notSignedIn, mayWorkOn, actingFamilyOf, familyName };
