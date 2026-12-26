// signins.js — Which family a sign-in sees (spec §4.1)
// A sign-in sees a family through the person it is linked to (FamilyMember.AccountID). It joins a family that added it
// when the family has verified its email with a one-time code (emailcodes.js) and the person taps "Join my family", and
// leaves the family when that person is removed. Nothing here trusts the browser: the email is the one Google proved
// at sign-in, kept on the account.

const crypto = require('crypto');
const { Member, FamilyMember, Household, MemberDraft, ApplicationDraft, Application, NumberRefusal, EmailCode, EmailOwner, AuditLog } = require('./models');
const { isAdult, emailKey, keyOf } = require('./people');
const { notifyFamily } = require('./notices');

const OFFICE = 'Your email is verified in more than one family. Please contact the Mandal office.';

const newFamilyId = () => 'FAM-' + crypto.randomBytes(5).toString('hex').toUpperCase();

// Whether this account may join a family that added it: only an account that is nobody yet, in a family with nobody in
// it, whose email the family has verified (spec §4.1) on adults not linked to anyone, in exactly one other family.
// `byName` is the family member who verified it, shown as "Suraj Mange has added you"; nothing else about the family.
async function joinOffer(accountId) {
  const account = await Member.findOne({ MemberID: accountId });
  const key = keyOf(account);
  if (!key) return { kind: 'none' };
  if ((await FamilyMember.find({ AccountID: accountId })).some((p) => p.AccountID === accountId)) return { kind: 'none' };
  if ((await FamilyMember.find({ FamilyID: account.FamilyID })).some((p) => p.FamilyID === account.FamilyID)) return { kind: 'none' };
  const listed = (await FamilyMember.find({ EmailKey: key, AccountID: null }))
    .filter((p) => keyOf(p) === key && !p.AccountID && p.EmailVerifiedAt && p.FamilyID !== account.FamilyID && isAdult(p.DOB, p.Relation));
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
  await notifyFamily(familyId, 'family member joined', account.Name, accountId); // the others, not the person joining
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

// The family the owner of this email started themselves, if it may be closed when another family verifies their email
// (owner, 10 Dec 2026): their own sign-in is the one marked Self there, it was never sent to the office (or came back
// not accepted), and nobody in it has an application. Otherwise null: the office handles it.
const isSelfRelation = (relation) => /^self/i.test(relation || '');
async function closableFamilyOf(email, exceptFamilyId) {
  if (!email) return null;
  const key = emailKey(email);
  const account = (await Member.find({ EmailKey: key })).find((m) => keyOf(m) === key);
  if (!account || !account.FamilyID || account.FamilyID === exceptFamilyId) return null;
  const familyId = account.FamilyID;
  const people = (await FamilyMember.find({ FamilyID: familyId })).filter((p) => p.FamilyID === familyId);
  if (!people.some((p) => isSelfRelation(p.Relation) && p.AccountID === account.MemberID)) return null;
  const household = await Household.findOne({ FamilyID: familyId });
  if (household && ['Pending', 'Accepted'].includes(household.Status)) return null;
  if ((await Application.find({ FamilyID: familyId })).some((a) => a.FamilyID === familyId)) return null;
  return { familyId, account, people };
}

// Close that family: everyone in it, its address and half-filled forms are deleted; nobody is asked. Anyone else signed
// in to it is left with an empty family. One line in the activity log, with no personal details.
async function closeFamily(closable, req) {
  const { familyId } = closable;
  await FamilyMember.deleteMany({ FamilyID: familyId });
  await Household.deleteOne({ FamilyID: familyId, Status: { $nin: ['Pending', 'Accepted'] } });
  await MemberDraft.deleteMany({ FamilyID: familyId });
  await ApplicationDraft.deleteOne({ FamilyID: familyId });
  await NumberRefusal.deleteMany({ FamilyID: familyId });
  await EmailCode.deleteMany({ FamilyID: familyId });
  await EmailOwner.deleteMany({ FamilyID: familyId });
  await AuditLog.create({
    ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: familyId, Action: 'family closed', Target: '',
    Detail: { reason: 'their email was verified in another family', people: closable.people.length },
  });
}

module.exports = { newFamilyId, joinOffer, join, releaseSignIn, leaveWithPerson, closableFamilyOf, closeFamily };
