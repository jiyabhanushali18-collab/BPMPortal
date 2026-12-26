// routes/helper.js — a Registration helper's own list: the families they entered, starting one, opening one to work on,
// and closing it again (spec §4.7). The family's details are entered on the family's own screens (routes/family.js).
const router = require('express').Router();
const { Member, Household, FamilyMember, AuditLog } = require('../models');
const { isHelper } = require('../roles');
const { newFamilyId } = require('../signins');
const { mayWorkOn, FAMILY_ID, NOT_SIGNED_IN_DAYS, daysSince, notSignedIn } = require('../registrationHelper');
const { serverError } = require('../serverError');

// Only a Registration helper, checked on the server
router.use((req, res, next) => {
  if (!isHelper(req.user?.role)) return res.status(403).json({ success: false, message: 'You do not have access to this.' });
  next();
});

const LIST_SIZE = 200;
const open = (memberId, familyId) => Member.updateOne({ MemberID: memberId }, { $set: { ActingFamilyID: familyId } });

// The families this helper entered, newest first, and whether each can still be opened
router.get('/families', async (req, res) => {
  try {
    const me = req.user.memberID;
    const homes = (await Household.find({ 'EnteredBy.MemberID': me }).sort({ 'EnteredBy.At': -1 }).limit(LIST_SIZE))
      .filter((h) => h.EnteredBy?.MemberID === me);
    const ids = homes.map((h) => h.FamilyID);
    const [people, accounts] = await Promise.all([
      FamilyMember.find({ FamilyID: { $in: ids } }),
      Member.find({ FamilyID: { $in: ids } }),
    ]);
    const families = homes.map((h) => {
      const mine = people.filter((p) => p.FamilyID === h.FamilyID);
      const self = mine.find((p) => /^self/i.test(p.Relation || '')) || mine[0];
      const takenOver = accounts.some((m) => m.FamilyID === h.FamilyID);
      return {
        FamilyID: h.FamilyID,
        Name: self ? self.Name : '',
        People: mine.length,
        Status: h.Status || 'Draft',
        Reason: h.Status === 'Not accepted' ? h.Reason || '' : '',
        EnteredAt: h.EnteredBy?.At || null,
        TakenOver: takenOver,
        CanOpen: !takenOver && h.Status !== 'Accepted',
        IsOpen: h.FamilyID === req.user.actingFor,
        // Nobody has signed in yet, two weeks or more after it was entered: worth a phone call (owner, 26 Dec 2026)
        DaysSinceEntered: daysSince(h.EnteredBy?.At),
        NotSignedIn: notSignedIn(h, takenOver),
      };
    });
    res.json({ success: true, families, notSignedInDays: NOT_SIGNED_IN_DAYS });
  } catch (e) { serverError(res, e); }
});

// Start a new family and open it. One already started with nobody in it yet is opened instead of making another.
router.post('/families', async (req, res) => {
  try {
    const me = req.user.memberID;
    const started = (await Household.find({ 'EnteredBy.MemberID': me, Status: 'Draft' }))
      .filter((h) => h.EnteredBy?.MemberID === me);
    for (const h of started) {
      const anyone = (await FamilyMember.find({ FamilyID: h.FamilyID })).some((p) => p.FamilyID === h.FamilyID);
      if (!anyone && await mayWorkOn(me, h.FamilyID)) {
        await open(me, h.FamilyID);
        return res.json({ success: true, familyId: h.FamilyID, message: 'Your empty family is open. Add the family’s details.' });
      }
    }
    const familyId = newFamilyId();
    await Household.updateOne(
      { FamilyID: familyId },
      { $set: { Status: 'Draft', EnteredBy: { MemberID: me, Name: req.user.name, At: new Date() } } },
      { upsert: true }
    );
    await open(me, familyId);
    await AuditLog.create({ ByMemberID: me, ByName: req.user.name, FamilyID: familyId, Action: 'family started by a Registration helper', Target: '' });
    res.json({ success: true, familyId, message: 'A new family is open. Add the family’s details.' });
  } catch (e) { serverError(res, e); }
});

// Open one of the helper's families to work on it
router.post('/families/:familyId/open', async (req, res) => {
  try {
    const { familyId } = req.params;
    if (!FAMILY_ID.test(familyId)) return res.status(400).json({ success: false, message: 'Invalid family' });
    if (!(await mayWorkOn(req.user.memberID, familyId))) {
      return res.status(403).json({ success: false, message: 'You cannot open this family. Only families you entered can be opened, and only until the family has signed in or been accepted.' });
    }
    await open(req.user.memberID, familyId);
    res.json({ success: true, familyId });
  } catch (e) { serverError(res, e); }
});

// Finished with the family for now: back to the helper's own account
router.post('/close', async (req, res) => {
  try {
    await Member.updateOne({ MemberID: req.user.memberID }, { $set: { ActingFamilyID: null } });
    res.json({ success: true });
  } catch (e) { serverError(res, e); }
});

module.exports = router;
