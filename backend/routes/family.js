// routes/family.js — MongoDB / Mongoose Version
// A signed-in user can only see and change their own household (req.user.familyId).
// Anyone in the household can add, edit and remove its members.
const express = require('express');
const router  = express.Router();
const { FamilyMember, getNextSequence } = require('../models');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Details a member can have, taken from the request body
function memberDetails(body) {
  const { relation, dob, gender, bloodGroup, education, schoolCollege, isMarried, medInsurance, medInsuranceDetails, occupation, annualIncome } = body;
  return {
    Relation: relation,
    DOB: dob || '',
    Gender: gender || 'Male',
    BloodGroup: bloodGroup || '',
    Education: education || '',
    SchoolCollege: schoolCollege || '',
    IsMarried: !!isMarried,
    MedInsurance: !!medInsurance,
    MedInsuranceDetails: medInsuranceDetails || '',
    Occupation: occupation || '',
    AnnualIncome: parseFloat(annualIncome) || 0
  };
}

const sameName = (familyId, name) => ({
  FamilyID: familyId,
  Name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' }
});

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

router.post('/add', async (req, res) => {
  try {
    const { name, relation } = req.body;
    if (typeof name !== 'string' || !name.trim() || !relation) {
      return res.status(400).json({ success: false, message: 'Name and Relation required' });
    }
    const familyId = req.user.familyId;

    const existing = await FamilyMember.findOne(sameName(familyId, name.trim()));
    if (existing) return res.status(400).json({ success: false, message: 'Family member with this name already exists in family' });

    const familyMemberID = await getNextSequence('familyMemberId');
    const uid = 'UID-' + Math.random().toString(36).substring(2, 8).toUpperCase();

    const newMember = await FamilyMember.create({
      FamilyMemberID: familyMemberID,
      FamilyID: familyId,
      Name: name.trim(),
      UID: uid,
      ...memberDetails(req.body)
    });

    res.json({ success: true, member: newMember, message: 'Family member added successfully' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { name, relation } = req.body;
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    if (typeof name !== 'string' || !name.trim() || !relation) {
      return res.status(400).json({ success: false, message: 'Name and Relation required' });
    }
    const familyId = req.user.familyId;

    const duplicate = await FamilyMember.findOne({ ...sameName(familyId, name.trim()), FamilyMemberID: { $ne: id } });
    if (duplicate) return res.status(400).json({ success: false, message: 'Family member with this name already exists in family' });

    const member = await FamilyMember.findOneAndUpdate(
      { FamilyMemberID: id, FamilyID: familyId },
      { $set: { Name: name.trim(), ...memberDetails(req.body) } },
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
    const result = await FamilyMember.deleteOne({ FamilyMemberID: id, FamilyID: req.user.familyId });
    if (!result.deletedCount) return res.status(404).json({ success: false, message: 'Member not found' });
    res.json({ success: true, message: 'Member deleted' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
