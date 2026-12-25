// recheck.js — Changes to an accepted family's checked details wait for a Verifier (spec R73; §4.5)
// The Verifier accepts a family after phoning it about who lives in the home: names, relations, dates of birth,
// genders, mobile numbers, addresses and how many people there are. Once accepted, the family stays verified:
// an edit that would change one of those does not change anything yet. The whole edit is sent to the Verifier as
// one set of changes, and is applied only if the Verifier accepts it. If the Verifier sends it back, nothing changes.
// The family keeps using the portal, and applying, on its verified details meanwhile. Only one set waits at a time,
// and the family cannot take it back. Edits that touch none of those details (class, school, job, income and the
// like, which are checked with documents on every application) save at once, as before.

const crypto = require('crypto');
const { Household, FamilyMember, AuditLog, getNextSequence } = require('./models');
const { notifyStaff } = require('./notices');
const signins = require('./signins');
const numbers = require('./numbers');

const dateText = (d) => {
  if (!d) return '';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const PARTS = ['House', 'Street', 'Area', 'Landmark', 'City', 'State', 'Pincode'];
const yesNoText = (v) => (v === true ? 'Yes' : v === false ? 'No' : '');
const plainOf = (x) => (x && typeof x.toObject === 'function' ? x.toObject() : x);
const addressText = (a) => (a ? PARTS.map((k) => String(a[k] || '').trim()).filter(Boolean).join(', ') : '');

// What the Verifier checked about one person, as plain words for each part
const PERSON_FIELDS = [
  ['Name', 'Name', (m) => m.Name || ''],
  ['AadhaarName', 'Name as on Aadhaar', (m) => m.AadhaarName || ''],
  ['Relation', 'Relation', (m) => m.Relation || ''],
  ['DOB', 'Date of birth', (m) => dateText(m.DOB)],
  ['Gender', 'Gender', (m) => m.Gender || ''],
  ['Mobile', 'Mobile number', (m) => m.Mobile || ''],
  ['BpmMember', 'Bharapar Pragati Mandal member', (m) => yesNoText(m.BpmMember)],
  ['BpmLifetimeMember', 'BPM Lifetime member', (m) => yesNoText(m.BpmLifetimeMember)],
  ['BpmDepartment', 'Bharapar Pragati Mandal department', (m) => m.BpmDepartment || ''],
  ['BpmPosition', 'Committee position', (m) => (m.BpmCommittee === true ? [m.BpmPosition, m.BpmTerm].filter(Boolean).join(', ') : yesNoText(m.BpmCommittee))],
  ['OwnAddress', 'Address', (m) => (m.SameAddress === false ? addressText(m.Address) || 'Not given' : 'Same as the home')],
  ['TempAddress', 'Temporary address', (m) => (m.HasTempAddress ? addressText(m.TempAddress) || 'Not given' : 'None')],
];
const snapshot = (m) => Object.fromEntries(PERSON_FIELDS.map(([field, , value]) => [field, value(m)]));
const summary = (m) => {
  const v = snapshot(m);
  return [v.Relation, v.DOB && `born ${v.DOB}`, v.Gender, v.Mobile && `mobile ${v.Mobile}`].filter(Boolean).join(', ');
};

// The checked details an edit would change, old and new
function personChanges(before, set) {
  const was = snapshot(plainOf(before));
  const now = snapshot({ ...plainOf(before), ...set });
  return PERSON_FIELDS.filter(([field]) => was[field] !== now[field]).map(([field, label]) => ({ What: label, Old: was[field], New: now[field] }));
}
// The same for the household: `set` is what the address route would save (Address.House, MemberCount, ...)
function homeChanges(household, set) {
  const address = { ...(plainOf(household?.Address) || {}) };
  for (const [key, value] of Object.entries(set)) if (key.startsWith('Address.')) address[key.slice(8)] = value;
  const found = [];
  const oldAddress = addressText(household?.Address);
  const newAddress = addressText(address);
  if (oldAddress !== newAddress) found.push({ What: 'Home address', Old: oldAddress, New: newAddress });
  if (set.MemberCount !== undefined && Number(set.MemberCount) !== Number(household?.MemberCount || 0)) {
    found.push({ What: 'Number of people in the family', Old: String(household?.MemberCount || 0), New: String(set.MemberCount) });
  }
  return found;
}

const isAccepted = (household) => household?.Status === 'Accepted';
const isPending = (household) => Boolean(isAccepted(household) && household.Proposal && (household.Proposal.Items || []).length > 0);
const waitingFor = (household, personId) => isPending(household) && household.Proposal.Items.some((i) => (personId === 'home' ? i.Kind === 'home' : i.PersonID === personId));

// Send an edit to the Verifier. The family's form sends one `changeSet` id with every request of one save (the
// home address and the person are saved separately), so those join the same set; anything else waits its turn.
async function propose(req, household, item) {
  const setId = typeof req.body?.changeSet === 'string' ? req.body.changeSet.slice(0, 40) : '';
  if (isPending(household)) {
    const p = household.Proposal;
    if (!setId || p.SetID !== setId || p.ByMemberID !== req.user.memberID) {
      return { error: 'Your family already has changes waiting for the office to check. You can make more changes once they are checked.' };
    }
    await Household.updateOne({ FamilyID: household.FamilyID }, { $set: { Proposal: { ...plainOf(p), Items: [...p.Items, item] } } });
    await noteSent(req, household, item);
    return { ok: true };
  }
  const proposal = { SetID: setId || crypto.randomBytes(8).toString('hex'), At: new Date(), ByMemberID: req.user.memberID, ByName: req.user.name, Items: [item] };
  await Household.updateOne({ FamilyID: household.FamilyID }, { $set: { Proposal: proposal, RecheckReason: '', RecheckSentBackAt: null } });
  await notifyStaff(['Verifier'], { familyId: household.FamilyID, kind: 'family changed' });
  await noteSent(req, household, item);
  return { ok: true };
}
// The family's "Recent changes" show a change the moment it is sent, from what to what, not only once it is accepted
// (owner, 26 Dec 2026). Like every edit, the log keeps which details; the values are kept with the family.
async function noteSent(req, household, item) {
  const at = new Date();
  const fields = (item.Changes || []).map((c) => c.What);
  await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: household.FamilyID, Action: 'changes sent to the office', Target: item.Person || '', At: at, ...(fields.length ? { Detail: { fields } } : {}) });
  if (item.Changes?.length) await keepEdit(household.FamilyID, { PersonID: item.PersonID || null, Person: item.Person || '', Changes: item.Changes, ByMemberID: req.user.memberID, ByName: req.user.name, At: at });
}

const SENT_MESSAGE = 'Sent to the office to check. Your family’s details stay as they are until the office accepts the change.';

// Put an accepted set of changes into the family's details. `removalBlock` (routes/family.js) says why someone
// cannot be removed now, as applications may have started since the change was sent.
async function applyProposal(household, removalBlock) {
  const familyId = household.FamilyID;
  for (const item of household.Proposal.Items) {
    if (item.Kind === 'remove') {
      const member = await FamilyMember.findOne({ FamilyMemberID: item.PersonID, FamilyID: familyId });
      if (member) {
        const reason = await removalBlock(member, familyId);
        if (reason) return { error: `${member.Name} cannot be removed now: ${reason}` };
      }
    }
    // A number is checked again now: another family may have been sent with it since (spec §4.1)
    const set = item.Set || {};
    if (['add', 'edit'].includes(item.Kind) && set.Mobile && !set.MobileShared && await numbers.ownedElsewhere(set.Mobile, familyId)) {
      return { error: `The mobile number for ${set.Name || item.Person} is now registered in another family. Please send this change back so the family can fix it.` };
    }
  }
  const done = [];
  for (const item of household.Proposal.Items) {
    if (item.Kind === 'edit') {
      const before = await FamilyMember.findOne({ FamilyMemberID: item.PersonID, FamilyID: familyId });
      await FamilyMember.findOneAndUpdate({ FamilyMemberID: item.PersonID, FamilyID: familyId }, { $set: item.Set }, { new: true });
      const changes = before ? changedDetails(before, item.Set) : [];
      done.push(['family member edited', item.Set.Name || item.Person, changes.map((c) => c.What), changes, item.PersonID]);
    } else if (item.Kind === 'add') {
      await FamilyMember.create({
        FamilyMemberID: await getNextSequence('familyMemberId'), FamilyID: familyId,
        UID: 'UID-' + crypto.randomBytes(4).toString('hex').toUpperCase(), ...item.Set,
      });
      done.push(['family member added', item.Set.Name || item.Person]);
    } else if (item.Kind === 'remove') {
      const person = await FamilyMember.findOne({ FamilyMemberID: item.PersonID, FamilyID: familyId });
      await FamilyMember.deleteOne({ FamilyMemberID: item.PersonID, FamilyID: familyId });
      await signins.leaveWithPerson(person); // their sign-in leaves with them (spec §4.1)
      done.push(['family member removed', item.Person]);
    } else if (item.Kind === 'home') {
      const changes = homeChangedDetails(household, item.Set);
      await Household.updateOne({ FamilyID: familyId }, { $set: item.Set });
      const home = changes.filter((c) => c.What !== 'Number of people in the family');
      const size = changes.filter((c) => c.What === 'Number of people in the family');
      if (home.length > 0) done.push(['home address changed', '', home.map((c) => c.What), home, null]);
      if (size.length > 0) done.push(['family size changed', '', size.map((c) => c.What), size, null]);
    }
  }
  return { done };
}

// What is waiting, as anyone may see it: who sent it and when, and each change from what to what
function changesView(household) {
  if (!isPending(household)) return null;
  const p = household.Proposal;
  return {
    At: p.At, ByName: p.ByName,
    Version: new Date(p.At).getTime(), // sent back with the decision, so a different set is never decided unseen
    Changes: p.Items.flatMap((i) => i.Changes.map((c) => ({ Person: i.Person, ...c }))),
  };
}

// ── What an edit changed, from what to what (spec §13.3; owner, 25 Dec 2026) ──
// "Marital status: Unmarried → Married". The values are kept with the family (Household.EditHistory, deleted with its
// data) for its Recent changes and the Verifier's history; the activity log keeps only the names of the details.
const EVERYDAY_VALUES = [
  ['Email', (m) => m.Email || ''],
  ['No Aadhaar card', (m) => (m.NoAadhaar === true ? 'Yes' : '')],
  ['Blood group', (m) => m.BloodGroup || ''],
  ['Marital status', (m) => m.MaritalStatus || ''],
  ['Level of education', (m) => m.EducationLevel || ''],
  ['Faculty or field of study', (m) => m.Stream || ''],
  ['Course or class', (m) => m.Education || ''],
  ['School or college', (m) => m.SchoolCollege || ''],
  ['Board', (m) => m.Board || ''],
  ['Result', (m) => (m.LastResultPct !== null && m.LastResultPct !== undefined && m.LastResultPct !== '' ? `${m.LastResultPct}%` : m.ResultStatus || '')],
  ['Lives in a hostel', (m) => (m.InHostel === true ? 'Yes' : '')],
  ['Occupation', (m) => [m.Occupation, m.OccupationOther].filter(Boolean).join(': ')],
  ['Status', (m) => m.LifeStatus || ''],
  ['Medical insurance', (m) => yesNoText(m.MedInsurance)],
  ['Hobby', (m) => m.Hobby || ''],
  ['Ambition', (m) => m.Ambition || ''],
];
function changedDetails(before, set) {
  const was = plainOf(before) || {};
  const now = { ...was, ...set };
  const found = personChanges(before, set);
  for (const [label, value] of EVERYDAY_VALUES) {
    if (value(was) !== value(now)) found.push({ What: label, Old: value(was), New: value(now) });
  }
  return found;
}
const changedLabels = (before, set) => changedDetails(before, set).map((c) => c.What);
// The same for the home: the address, the business and the number of people
function homeChangedDetails(household, set) {
  const was = plainOf(household) || {};
  const found = homeChanges(household, set);
  for (const [key, label] of [['BusinessType', 'Business or work'], ['BusinessAddress', 'Business address']]) {
    if (key in set && (was[key] || '') !== (set[key] || '')) found.push({ What: label, Old: was[key] || '', New: set[key] || '' });
  }
  return found;
}
const homeChangedLabels = (household, set) => homeChangedDetails(household, set).map((c) => c.What);
// Keeps what changed with the family: the latest 200 edits
const HISTORY_KEPT = 200;
function keepEdit(familyId, entry) {
  return Household.updateOne({ FamilyID: familyId }, { $push: { EditHistory: { $each: [entry], $slice: -HISTORY_KEPT } } });
}
// "Marital status: Unmarried → Married; School or college: not given → Navjivan School"
const changesText = (changes) => (changes || []).map((c) => `${c.What}: ${c.Old || 'not given'} → ${c.New || 'not given'}`).join('; ');

module.exports = { PERSON_FIELDS, snapshot, summary, personChanges, homeChanges, changedDetails, changedLabels, homeChangedDetails, homeChangedLabels, keepEdit, changesText, isAccepted, isPending, waitingFor, propose, applyProposal, changesView, addressText, SENT_MESSAGE };
