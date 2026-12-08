// signins.js — Which family a sign-in sees (spec §4.1)
// A sign-in sees a family through the person it is linked to (FamilyMember.AccountID). It joins a family that added it
// when its Google email and that person's own mobile number both match the entry, and leaves the family when that
// person is removed or another member changes the email on that entry. Nothing here trusts the browser: the email is
// the one Google proved at sign-in, kept on the account.

const crypto = require('crypto');
const { Member, FamilyMember, Household, MemberDraft, ApplicationDraft, AuditLog } = require('./models');
const { isAdult } = require('./people');
const { notifyFamily } = require('./notices');

const MAX_TRIES = 3;
const LOCKED = 'Too many wrong numbers. Please ask your family to open your details, check your mobile number and save it. Then try again.';
const OFFICE = 'Your email is listed in more than one family. Please contact the Mandal office.';

const newFamilyId = () => 'FAM-' + crypto.randomBytes(5).toString('hex').toUpperCase();

// A typed number as the 10 digits the form saves: spaces, dashes, +91 or a leading 0 are dropped
function plainMobile(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

const triesOf = (person, accountId) => {
  const tries = person.JoinTries;
  if (!tries) return 0;
  return (typeof tries.get === 'function' ? tries.get(String(accountId)) : tries[String(accountId)]) || 0;
};

// Whether this account may join a family that added it: only an account that is nobody yet, in a family with nobody in
// it, whose email is on adults not linked to anyone, in exactly one other family. Says nothing about that family.
async function joinOffer(accountId) {
  const account = await Member.findOne({ MemberID: accountId });
  const email = account && account.Email;
  if (!email) return { kind: 'none' };
  if ((await FamilyMember.find({ AccountID: accountId })).some((p) => p.AccountID === accountId)) return { kind: 'none' };
  if ((await FamilyMember.find({ FamilyID: account.FamilyID })).some((p) => p.FamilyID === account.FamilyID)) return { kind: 'none' };
  const listed = (await FamilyMember.find({ Email: email, AccountID: null }))
    .filter((p) => p.Email === email && !p.AccountID && p.FamilyID !== account.FamilyID && isAdult(p.DOB, p.Relation));
  const families = [...new Set(listed.map((p) => p.FamilyID))];
  if (families.length === 0) return { kind: 'none' };
  if (families.length > 1) return { kind: 'office' };
  return { kind: 'join', account, people: listed, familyId: families[0] };
}

// Join with the mobile number typed. Every try counts, before the number is looked at, so tries made at the same
// moment cannot get round the limit. Answers { error, status } or { familyId }.
async function join(accountId, typed) {
  const offer = await joinOffer(accountId);
  if (offer.kind === 'office') return { status: 409, error: OFFICE };
  if (offer.kind !== 'join') return { status: 404, error: 'No family has added you with this email yet. Ask your family to add you with this email address.' };
  const mobile = plainMobile(typed);
  if (!/^[6-9]\d{9}$/.test(mobile)) return { status: 400, error: 'Please enter your 10-digit mobile number.' };

  const counted = [];
  for (const person of offer.people) {
    if (triesOf(person, accountId) >= MAX_TRIES) continue;
    const after = await FamilyMember.findOneAndUpdate(
      { FamilyMemberID: person.FamilyMemberID, FamilyID: person.FamilyID },
      { $inc: { [`JoinTries.${accountId}`]: 1 } },
      { new: true }
    );
    if (after && triesOf(after, accountId) <= MAX_TRIES) counted.push(after);
  }
  if (counted.length === 0) return { status: 423, error: LOCKED };
  const matches = counted.filter((p) => p.Mobile && p.Mobile === mobile);
  if (matches.length === 0) {
    const left = MAX_TRIES - Math.min(...counted.map((p) => triesOf(p, accountId)));
    if (left <= 0) return { status: 423, error: LOCKED };
    return { status: 400, error: `That number does not match what your family entered for you. Please check it, or ask your family to check your number. ${left} ${left === 1 ? 'try' : 'tries'} left.` };
  }

  // Linked to that person when only one matches; two people with the same email and number: the family only
  const familyId = offer.familyId;
  let linked = null;
  if (matches.length === 1) {
    linked = await FamilyMember.findOneAndUpdate(
      { FamilyMemberID: matches[0].FamilyMemberID, FamilyID: familyId, AccountID: null },
      { $set: { AccountID: accountId, JoinTries: {} } },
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

// The account linked to this person leaves the family at once (removed, or their email changed by someone else):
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

module.exports = { MAX_TRIES, newFamilyId, plainMobile, joinOffer, join, releaseSignIn, leaveWithPerson };
