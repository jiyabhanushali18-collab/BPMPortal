// signins.js — Which family a sign-in sees (spec §4.1)
// A sign-in sees a family through the person it is linked to (FamilyMember.AccountID). It joins a family that added it
// when the family has verified its email with a one-time code (emailcodes.js) and the person taps "Join my family", and
// leaves the family when that person is removed. Nothing here trusts the browser: the email is the one Google proved
// at sign-in, kept on the account.

const crypto = require('crypto');
const { Member, FamilyMember, Household, MemberDraft, ApplicationDraft, AuditLog } = require('./models');
const { isAdult } = require('./people');
const { notifyFamily } = require('./notices');

const OFFICE = 'Your email is verified in more than one family. Please contact the Mandal office.';

const newFamilyId = () => 'FAM-' + crypto.randomBytes(5).toString('hex').toUpperCase();

// Whether this account may join a family that added it: only an account that is nobody yet, in a family with nobody in
// it, whose email the family has verified (spec §4.1) on adults not linked to anyone, in exactly one other family.
// `byName` is the family member who verified it, shown as "Suraj Mange has added you"; nothing else about the family.
async function joinOffer(accountId) {
  const account = await Member.findOne({ MemberID: accountId });
  const email = account && account.Email;
  if (!email) return { kind: 'none' };
  if ((await FamilyMember.find({ AccountID: accountId })).some((p) => p.AccountID === accountId)) return { kind: 'none' };
  if ((await FamilyMember.find({ FamilyID: account.FamilyID })).some((p) => p.FamilyID === account.FamilyID)) return { kind: 'none' };
  const listed = (await FamilyMember.find({ Email: email, AccountID: null }))
    .filter((p) => p.Email === email && !p.AccountID && p.EmailVerifiedAt && p.FamilyID !== account.FamilyID && isAdult(p.DOB, p.Relation));
  const families = [...new Set(listed.map((p) => p.FamilyID))];
  if (families.length === 0) return { kind: 'none' };
  if (families.length > 1) return { kind: 'office' };
  return { kind: 'join', account, people: listed, familyId: families[0], byName: listed[0].EmailVerifiedByName || '' };
}

// The person taps "Join my family". Answers { error, status } or { familyId }.
async function join(accountId) {
  const offer = await joinOffer(accountId);
  if (offer.kind === 'office') return { status: 409, error: OFFICE };
  if (offer.kind !== 'join') return { status: 404, error: 'No family has verified your email yet. Ask your family to add you with this email and verify it.' };

  // Linked to that person when they are the only one with this email; otherwise the family only
  const familyId = offer.familyId;
  let linked = null;
  if (offer.people.length === 1) {
    linked = await FamilyMember.findOneAndUpdate(
      { FamilyMemberID: offer.people[0].FamilyMemberID, FamilyID: familyId, AccountID: null },
      { $set: { AccountID: accountId } },
      { new: true }
    );
    if (!linked) return { status: 409, error: 'Someone else has just joined as this person. Please contact the Mandal office.' };
  }
  const account = offer.account;
  const oldFamily = account.FamilyID;
  await Member.updateOne({ MemberID: accountId }, { $set: { FamilyID: familyId, JoinedByEmailAt: new Date(), InManyFamilies: false } });
  await dropEmptyFamily(oldFamily);
  await AuditLog.create({ ByMemberID: accountId, ByName: account.Name, FamilyID: familyId, Action: 'joined the family', Target: linked ? linked.Name : account.Name });
  await notifyFamily(familyId, 'family member joined', account.Name);
  return { familyId };
}

// The empty family an account had before joining: its saved address and half-filled forms go, once nobody uses it
async function dropEmptyFamily(familyId) {
  if ((await Member.find({ FamilyID: familyId })).some((m) => m.FamilyID === familyId)) return;
  if ((await FamilyMember.find({ FamilyID: familyId })).some((p) => p.FamilyID === familyId)) return;
  await Household.deleteOne({ FamilyID: familyId, Status: { $nin: ['Pending', 'Accepted'] } });
  await MemberDraft.deleteMany({ FamilyID: familyId });
  await ApplicationDraft.deleteOne({ FamilyID: familyId });
}

// The account linked to this person leaves the family at once (removed):
// it gets a new, empty family. The server reads the family from the account on every request, so this is immediate.
async function releaseSignIn(person) {
  const accountId = person && person.AccountID;
  if (!accountId) return;
  await Member.updateOne({ MemberID: accountId, FamilyID: person.FamilyID }, { $set: { FamilyID: newFamilyId(), JoinedByEmailAt: null } });
}

// A removed person's sign-in leaves the family with them, unless nobody is left in it: then the family is still theirs
async function leaveWithPerson(person) {
  if (!person || !person.AccountID) return;
  if ((await FamilyMember.find({ FamilyID: person.FamilyID })).some((p) => p.FamilyID === person.FamilyID)) await releaseSignIn(person);
}

module.exports = { newFamilyId, joinOffer, join, releaseSignIn, leaveWithPerson };
