// routes/family.js — MongoDB / Mongoose Version
// A signed-in user can only see and change their own household (req.user.familyId).
// Anyone in the household can add, edit and remove its members, within the rules below.
const express = require('express');
const router  = express.Router();
const { FamilyMember, Application, getNextSequence } = require('../models');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// What can be chosen. Keep the relations in step with the list in the Add member form.
const RELATIONS = [
  'Self', 'Spouse (Husband / Wife)', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister',
  'Grandfather', 'Grandmother', 'Grandson', 'Granddaughter', 'Daughter-in-law', 'Other Dependent',
];
const GENDERS = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
// Applications that are still going: a person with one of these cannot be removed
const OPEN_STATUSES = ['Submitted', 'In Review', 'Returned for corrections', 'Approved'];

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isSelf = (relation) => /^self/i.test(relation || '');

// Check what was sent and tidy it up. `currentRelation` lets an older saved relation stay as it is when someone is edited.
function cleanDetails(body, currentRelation = null) {
  const name = text(body.name, 100);
  if (!name) return { error: 'Please enter a name.' };

  const relation = typeof body.relation === 'string' ? body.relation : '';
  if (!RELATIONS.includes(relation) && relation !== currentRelation) {
    return { error: 'Please choose a relation from the list.' };
  }

  const gender = body.gender || 'Male';
  if (!GENDERS.includes(gender)) return { error: 'Please choose Male, Female or Other.' };

  const bloodGroup = body.bloodGroup || '';
  if (bloodGroup && !BLOOD_GROUPS.includes(bloodGroup)) return { error: 'Please choose a blood group from the list.' };

  let dob = '';
  if (body.dob) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(body.dob));
    const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
    if (!date || Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1900) return { error: 'Please enter a valid date of birth.' };
    if (date.getTime() > Date.now()) return { error: 'The date of birth cannot be in the future.' };
    dob = `${match[1]}-${match[2]}-${match[3]}`;
  }

  const income = body.annualIncome === '' || body.annualIncome === undefined ? 0 : Number(body.annualIncome);
  if (!Number.isFinite(income) || income < 0 || income > 1e9) return { error: 'Please enter a yearly income of 0 or more.' };

  return {
    value: {
      Name: name,
      Relation: relation,
      DOB: dob,
      Gender: gender,
      BloodGroup: bloodGroup,
      Education: text(body.education, 100),
      SchoolCollege: text(body.schoolCollege, 150),
      IsMarried: !!body.isMarried,
      MedInsurance: !!body.medInsurance,
      MedInsuranceDetails: text(body.medInsuranceDetails, 200),
      Occupation: text(body.occupation, 100),
      AnnualIncome: income,
    },
  };
}

const sameName = (familyId, name) => ({
  FamilyID: familyId,
  Name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
});

// Why this person cannot be removed right now, or null if they can
async function removalBlock(member, familyId) {
  const open = await Application.find({ FamilyID: familyId, StudentID: member.FamilyMemberID, Status: { $in: OPEN_STATUSES } });
  if (open.length > 0) {
    return `${member.Name} has an application in progress, so cannot be removed until it is finished.`;
  }
  if (isSelf(member.Relation)) {
    const others = await FamilyMember.find({ FamilyID: familyId });
    if (others.some((m) => m.FamilyMemberID !== member.FamilyMemberID)) {
      return 'The person who registered the family cannot be removed while others are still in it, because the other relations are recorded from them.';
    }
  }
  return null;
}

router.get('/:familyId', async (req, res) => {
  try {
    const { familyId } = req.params;
    if (familyId !== req.user.familyId) {
      return res.status(403).json({ success: false, message: 'You do not have access to this family.' });
    }
    const members = await FamilyMember.find({ FamilyID: familyId }).sort({ FamilyMemberID: 1 });
    res.json({ success: true, members });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// One person: their details, the applications made for them, and whether they can be removed
router.get('/member/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;
    const member = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    const applications = await Application.find({ FamilyID: familyId, StudentID: id }).sort({ AppID: -1 });
    const reason = await removalBlock(member, familyId);
    res.json({
      success: true,
      member,
      applications: applications.map((a) => ({
        AppID: a.AppID, AppUID: a.AppUID, Category: a.Category, CourseName: a.CourseName, Status: a.Status,
        AmountRequested: a.AmountRequested, SubmittedDate: a.SubmittedDate, CurrentStep: a.CurrentStep,
      })),
      removal: { allowed: reason === null, reason },
    });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/add', async (req, res) => {
  try {
    const cleaned = cleanDetails(req.body);
    if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
    const details = cleaned.value;
    const familyId = req.user.familyId;

    if (await FamilyMember.findOne(sameName(familyId, details.Name))) {
      return res.status(400).json({ success: false, message: 'Family member with this name already exists in family' });
    }
    if (isSelf(details.Relation) && await FamilyMember.findOne({ FamilyID: familyId, Relation: /^self/i })) {
      return res.status(400).json({ success: false, message: 'Someone in this family is already marked as Self.' });
    }

    const newMember = await FamilyMember.create({
      FamilyMemberID: await getNextSequence('familyMemberId'),
      FamilyID: familyId,
      UID: 'UID-' + Math.random().toString(36).substring(2, 8).toUpperCase(),
      ...details,
    });
    res.json({ success: true, member: newMember, message: 'Family member added successfully' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;

    const existing = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!existing) return res.status(404).json({ success: false, message: 'Member not found' });

    const cleaned = cleanDetails(req.body, existing.Relation);
    if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
    const details = cleaned.value;

    if (await FamilyMember.findOne({ ...sameName(familyId, details.Name), FamilyMemberID: { $ne: id } })) {
      return res.status(400).json({ success: false, message: 'Family member with this name already exists in family' });
    }
    if (isSelf(details.Relation) && !isSelf(existing.Relation)
        && await FamilyMember.findOne({ FamilyID: familyId, Relation: /^self/i, FamilyMemberID: { $ne: id } })) {
      return res.status(400).json({ success: false, message: 'Someone in this family is already marked as Self.' });
    }

    const member = await FamilyMember.findOneAndUpdate(
      { FamilyMemberID: id, FamilyID: familyId },
      { $set: details },
      { new: true }
    );
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    res.json({ success: true, member, message: 'Family member updated' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;

    const member = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    // Someone with an application in progress stays until it is finished (spec R12)
    const reason = await removalBlock(member, familyId);
    if (reason) return res.status(409).json({ success: false, message: reason });

    const result = await FamilyMember.deleteOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!result.deletedCount) return res.status(404).json({ success: false, message: 'Member not found' });
    res.json({ success: true, message: 'Member deleted' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
