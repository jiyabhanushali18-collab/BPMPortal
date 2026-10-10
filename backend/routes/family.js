// routes/family.js — MongoDB / Mongoose Version
const express = require('express');
const router  = express.Router();
const { FamilyMember, getNextSequence } = require('../models');

router.get('/:familyId', async (req, res) => {
  try {
    const { familyId } = req.params;
    const members = await FamilyMember.find({ FamilyID: familyId }).sort({ FamilyMemberID: 1 });
    res.json({ success: true, members });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/add', async (req, res) => {
  try {
    const { familyId, name, relation, dob, gender, bloodGroup, education, schoolCollege, isMarried, medInsurance, medInsuranceDetails, occupation, annualIncome } = req.body;
    if (!familyId || !name || !relation) return res.status(400).json({ success: false, message: 'FamilyID, Name and Relation required' });

    const existing = await FamilyMember.findOne({
      FamilyID: familyId,
      Name: { $regex: `^${name.trim()}$`, $options: 'i' }
    });
    if (existing) return res.status(400).json({ success: false, message: 'Family member with this name already exists in family' });

    const familyMemberID = await getNextSequence('familyMemberId');
    const uid = 'UID-' + Math.random().toString(36).substring(2, 8).toUpperCase();

    const newMember = await FamilyMember.create({
      FamilyMemberID: familyMemberID,
      FamilyID: familyId,
      Name: name.trim(),
      Relation: relation,
      DOB: dob || '',
      Gender: gender || 'Male',
      BloodGroup: bloodGroup || '',
      Education: education || '',
      SchoolCollege: schoolCollege || '',
      IsMarried: !!isMarried,
      UID: uid,
      MedInsurance: !!medInsurance,
      MedInsuranceDetails: medInsuranceDetails || '',
      Occupation: occupation || '',
      AnnualIncome: parseFloat(annualIncome) || 0
    });

    res.json({ success: true, member: newMember, message: 'Family member added successfully' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await FamilyMember.deleteOne({ FamilyMemberID: id });
    res.json({ success: true, message: 'Member deleted' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
