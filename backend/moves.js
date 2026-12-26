// moves.js — A person moves from one family to another (spec §4.8; owner, 25 Dec 2026).
// A family adds someone with an email that another family already has. Nothing shows: it is saved and verified like any
// email. The code email tells its owner that giving the code asks to move them. When the family types the right code,
// a move waits for a Verifier, who accepts or declines it. On accept the person's entry leaves the old family, the
// email becomes the new family's, and a sign-in of theirs is free to "Join my family" (spec §4.1). A family left with
// nobody in it is closed and kept for its records. The family they left is told they left, never where.
const { MoveRequest, FamilyMember, Household, Member, EmailOwner, AuditLog, getNextSequence } = require('./models');
const { keyOf } = require('./people');
const { notifyFamily, notifyStaff } = require('./notices');
const signins = require('./signins');
const numbers = require('./numbers');

const WAITING = 'The code is right. This person is already registered with the Mandal, so the office will check the move and let you know.';
const OFFICE = 'This email is registered in more than one place. Please call the Mandal office.';

// The other family's entry that has this email verified: exactly one, or why not
async function holderOf(key, familyId) {
  const entries = (await FamilyMember.find({ EmailKey: key })).filter((p) => keyOf(p) === key && p.EmailVerifiedAt && p.FamilyID !== familyId);
  const families = [...new Set(entries.map((p) => p.FamilyID))];
  if (families.length !== 1) return { error: families.length > 1 ? OFFICE : null };
  // Several people in that family may share the email: the one linked to a sign-in, else the first
  const entry = entries.find((p) => p.AccountID) || entries[0];
  return { entry };
}

// The right code was typed for `person` (in the caller's family), but the email belongs to another family
async function request(req, person, key) {
  const holder = await holderOf(key, person.FamilyID);
  if (holder.error || !holder.entry) return holder.error ? { status: 409, error: holder.error } : null;
  const from = holder.entry;
  const already = await MoveRequest.findOne({ ToFamilyID: person.FamilyID, ToPersonID: person.FamilyMemberID, Status: 'Waiting' });
  if (!already) {
    await MoveRequest.create({
      MoveID: await getNextSequence('moveId'), EmailKey: key,
      ToFamilyID: person.FamilyID, ToPersonID: person.FamilyMemberID, ToPersonName: person.Name,
      FromFamilyID: from.FamilyID, FromPersonID: from.FamilyMemberID, FromPersonName: from.Name,
      ByMemberID: req.user.memberID, ByName: req.user.name,
    });
    await FamilyMember.updateOne({ FamilyMemberID: person.FamilyMemberID, FamilyID: person.FamilyID }, { $set: { MoveWaiting: true } });
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: person.FamilyID, Action: 'move asked for', Target: person.Name });
    await notifyStaff(['Verifier'], { familyId: person.FamilyID, kind: 'move waiting' });
  }
  return { message: WAITING, move: true };
}

// What the Verifier sees: both entries side by side, and the two families by their reference
async function list(status = 'Waiting') {
  const moves = (await MoveRequest.find({ Status: status }).sort({ At: 1 }).limit(100)).filter((m) => m.Status === status);
  const ids = [...new Set(moves.flatMap((m) => [m.FromFamilyID, m.ToFamilyID]))];
  const homes = new Map((await Household.find({ FamilyID: { $in: ids } })).map((h) => [h.FamilyID, h]));
  const ref = (id) => ({ FamilyID: id, FamilyRef: homes.get(id)?.FamilyRef || '', Status: homes.get(id)?.Status || 'Draft' });
  return moves.map((m) => ({
    MoveID: m.MoveID, At: m.At, ByName: m.ByName, Status: m.Status, Reason: m.Reason, DecidedByName: m.DecidedByName, DecidedAt: m.DecidedAt,
    Person: m.ToPersonName, From: { ...ref(m.FromFamilyID), PersonName: m.FromPersonName }, To: ref(m.ToFamilyID),
  }));
}

// The Verifier's answer. `removalBlock` is routes/family.js's own check (an application in progress, and the like).
async function decide(req, moveId, decision, reason, removalBlock) {
  const move = await MoveRequest.findOne({ MoveID: moveId });
  if (!move || move.MoveID !== moveId) return { status: 404, error: 'Move not found.' };
  if (move.Status !== 'Waiting') return { status: 409, error: 'This move has already been decided.' };
  // A staff member never acts on their own household (R25)
  if ([move.FromFamilyID, move.ToFamilyID].includes(req.user.familyId)) {
    return { status: 403, error: 'This move involves your own family, so another Verifier or Administrator must decide it.' };
  }
  const decided = { DecidedBy: req.user.memberID, DecidedByName: req.user.name, DecidedAt: new Date() };
  const toEntry = await FamilyMember.findOne({ FamilyMemberID: move.ToPersonID, FamilyID: move.ToFamilyID });

  if (decision === 'decline') {
    if (!reason) return { status: 400, error: 'Please write why the move is not accepted. The family that asked sees it.' };
    await MoveRequest.updateOne({ MoveID: moveId }, { $set: { Status: 'Declined', Reason: reason, ...decided } });
    if (toEntry) await FamilyMember.updateOne({ FamilyMemberID: toEntry.FamilyMemberID, FamilyID: move.ToFamilyID }, { $set: { MoveWaiting: false } });
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: move.ToFamilyID, Action: 'move not accepted', Target: move.ToPersonName, Detail: { reason } });
    await notifyFamily(move.ToFamilyID, 'move not accepted', move.ToPersonName);
    return { message: 'The move was not accepted. The family that asked is told why.' };
  }

  if (!toEntry) return { status: 409, error: 'The family that asked has removed this person since. Please decline the move.' };
  const fromEntry = await FamilyMember.findOne({ FamilyMemberID: move.FromPersonID, FamilyID: move.FromFamilyID });
  if (fromEntry) {
    const blocked = await removalBlock(fromEntry, move.FromFamilyID);
    if (blocked) return { status: 409, error: `${fromEntry.Name} cannot leave their family yet: ${blocked}` };
  }
  const at = new Date();
  // 1. Out of the old family; a sign-in of theirs there gets a new, empty family, free to join the new one
  if (fromEntry) {
    await FamilyMember.deleteOne({ FamilyMemberID: fromEntry.FamilyMemberID, FamilyID: move.FromFamilyID });
    if (fromEntry.AccountID) {
      const account = await Member.findOne({ MemberID: fromEntry.AccountID });
      if (account && account.FamilyID === move.FromFamilyID) await signins.releaseSignIn(fromEntry);
    }
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: move.FromFamilyID, Action: 'family member moved away', Target: fromEntry.Name });
    await notifyFamily(move.FromFamilyID, 'family member left', fromEntry.Name);
  }
  // 2. The email is the new family's now, and verified there by the code the person gave
  await EmailOwner.updateOne({ EmailKey: move.EmailKey }, { $set: { FamilyID: move.ToFamilyID, At: at } }, { upsert: true });
  await FamilyMember.updateMany(
    { FamilyID: move.ToFamilyID, EmailKey: move.EmailKey },
    { $set: { EmailVerifiedAt: at, EmailVerifiedBy: move.ByMemberID, EmailVerifiedByName: move.ByName, MoveWaiting: false } }
  );
  await MoveRequest.updateOne({ MoveID: moveId }, { $set: { Status: 'Accepted', ...decided } });
  await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: move.ToFamilyID, Action: 'move accepted', Target: move.ToPersonName });
  await notifyFamily(move.ToFamilyID, 'move accepted', move.ToPersonName);
  // The person's own number comes with them, now that the old entry is gone, if the new family is already sent
  const toHome = await Household.findOne({ FamilyID: move.ToFamilyID });
  if (numbers.isSent(toHome) && toEntry.Mobile && !toEntry.MobileShared && !(await numbers.ownedElsewhere(toEntry.Mobile, move.ToFamilyID))) {
    try {
      await FamilyMember.updateOne({ FamilyMemberID: toEntry.FamilyMemberID, FamilyID: move.ToFamilyID }, { $set: { MobileOwned: true } });
    } catch (e) { if (e.code !== 11000) throw e; } // taken at the same moment: the Verifier sees it as a shared number
  }
  // 3. A family left with nobody in it is closed, and kept for its records
  const left = (await FamilyMember.find({ FamilyID: move.FromFamilyID })).filter((p) => p.FamilyID === move.FromFamilyID);
  if (left.length === 0) {
    await Household.updateOne({ FamilyID: move.FromFamilyID }, { $set: { ClosedAt: at, ClosedReason: 'Everyone moved to another family' } });
  }
  return { message: 'The move is done. Both families are told. If the person signs in, they join their new family with one tap.' };
}

module.exports = { WAITING, request, list, decide };
