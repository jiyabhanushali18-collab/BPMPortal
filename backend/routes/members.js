// routes/members.js — MongoDB / Mongoose Version
const express = require('express');
const router  = express.Router();
const { Member, FamilyMember } = require('../models');

router.get('/search/name', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) return res.json({ success: true, results: [] });
    const results = await FamilyMember.find({
      Name: { $regex: q, $options: 'i' }
    }).select('Name Relation FamilyID').limit(10);
    res.json({ success: true, results });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const memberID = parseInt(req.params.id);
    const member = await Member.findOne({ MemberID: memberID }).select('-PasswordHash');
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });
    res.json({ success: true, member });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:id/bpm', async (req, res) => {
  try {
    const memberID = parseInt(req.params.id);
    const { isBPMMember, bpmDept, bpmPosition, bpmMemberSince } = req.body;
    
    const member = await Member.findOneAndUpdate(
      { MemberID: memberID },
      {
        IsBPMMember: !!isBPMMember,
        BPMDept: bpmDept || '',
        BPMPosition: bpmPosition || '',
        BPMMemberSince: bpmMemberSince || ''
      },
      { new: true }
    ).select('-PasswordHash');
    
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });
    res.json({ success: true, member, message: 'BPM Details Updated' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
